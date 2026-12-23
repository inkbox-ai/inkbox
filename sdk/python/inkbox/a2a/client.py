"""Stateless A2A 1.0 client with strict credential-origin pinning."""

from __future__ import annotations

import time
import uuid
from typing import Any
from urllib.parse import urlsplit, urlunsplit

import httpx

from inkbox._proxy import proxy_mounts
from inkbox._http import CONNECT_RETRIES
from inkbox.response_metadata import ResponseObserver, _observe_response
from inkbox.a2a.types import (
    A2ACard,
    A2AResolvedTarget,
    A2ASendResult,
    A2AWireMessage,
    A2AWireTask,
    A2AWireTaskPage,
    A2AWireTaskState,
)
from inkbox.exceptions import InkboxError
from inkbox.whoami.types import (
    AUTH_SUBTYPE_API_KEY_AGENT_SCOPED_CLAIMED,
    AUTH_SUBTYPE_API_KEY_AGENT_SCOPED_UNCLAIMED,
)

# An agent key can call A2A agents before and after its human verifies it.
_CALLER_AUTH_SUBTYPES = frozenset({
    AUTH_SUBTYPE_API_KEY_AGENT_SCOPED_CLAIMED,
    AUTH_SUBTYPE_API_KEY_AGENT_SCOPED_UNCLAIMED,
})


class A2AProtocolError(InkboxError):
    """A standard A2A JSON-RPC error returned by the remote agent.

    A limit that was reached arrives this way. An HTTP error response raises
    ``httpx.HTTPStatusError`` instead.
    """

    def __init__(self, code: int, message: str, data: Any = None) -> None:
        super().__init__(f"A2A error {code}: {message}")
        self.code = code
        self.data = data


def _raise_for_rpc_status(response: httpx.Response) -> None:
    """Raise for an HTTP error response, keeping the agent's reason in the message.

    An agent that will not take the call answers with an HTTP error whose
    ``detail`` says why.
    """
    if response.is_success:
        return
    message = f"A2A RPC request failed with HTTP {response.status_code}"
    try:
        detail = response.json().get("detail")
    except Exception:
        detail = None
    if isinstance(detail, dict):
        detail = detail.get("message")
    if isinstance(detail, str) and detail:
        message = f"{message}: {detail}"
    raise httpx.HTTPStatusError(message, request=response.request, response=response)


def _canonical_url(value: str) -> str:
    parsed = urlsplit(value)
    if parsed.username or parsed.password or parsed.fragment:
        raise ValueError("A2A URLs cannot contain credentials or fragments")
    local = parsed.hostname in {"localhost", "127.0.0.1"}
    if parsed.scheme != "https" and not (parsed.scheme == "http" and local):
        raise ValueError("A2A URLs must use HTTPS")
    if not parsed.hostname:
        raise ValueError("A2A URL must include a host")
    host = parsed.hostname.lower()
    port = parsed.port
    default_port = 443 if parsed.scheme == "https" else 80
    netloc = host if port in {None, default_port} else f"{host}:{port}"
    path = parsed.path or "/"
    return urlunsplit((parsed.scheme.lower(), netloc, path, parsed.query, ""))


def _origin(value: str) -> str:
    parsed = urlsplit(_canonical_url(value))
    return f"{parsed.scheme}://{parsed.netloc}"


class A2AClient:
    """Call standard A2A 1.0 agents without storing remote task state."""

    def __init__(
        self,
        *,
        api_key: str,
        platform_base_url: str,
        timeout: float = 30.0,
        response_observer: ResponseObserver | None = None,
    ) -> None:
        self._api_key = api_key
        self._platform_origin = _origin(platform_base_url)
        self._client = httpx.Client(
            timeout=timeout,
            follow_redirects=False,
            transport=httpx.HTTPTransport(retries=CONNECT_RETRIES),
            mounts=proxy_mounts(CONNECT_RETRIES),
        )
        self._next_id = 0
        self._response_observer = response_observer
        self._notice_collector: ResponseObserver | None = None

    def close(self) -> None:
        self._client.close()

    def __enter__(self) -> A2AClient:
        return self

    def __exit__(self, *_: object) -> None:
        self.close()

    def fetch_card(
        self,
        card_url: str,
        *,
        credential: str | None = None,
    ) -> A2AResolvedTarget:
        canonical_card_url = _canonical_url(card_url)
        card_origin = _origin(canonical_card_url)
        headers = (
            {"X-API-Key": self._api_key}
            if card_origin == self._platform_origin
            else None
        )
        response = self._client.get(canonical_card_url, headers=headers)
        _observe_response(response, self._notice_collector, self._response_observer, allow_body=False)
        if 300 <= response.status_code < 400:
            raise InkboxError("A2A Agent Card redirects are refused")
        response.raise_for_status()
        card_data = response.json()
        interfaces = card_data.get("supportedInterfaces", [])
        selected = next(
            (
                item
                for item in interfaces
                if item.get("protocolVersion") == "1.0"
                and str(item.get("protocolBinding", "")).upper() == "JSONRPC"
            ),
            None,
        )
        if selected is None:
            raise ValueError("Agent Card does not advertise A2A 1.0 JSON-RPC")
        rpc_url = _canonical_url(selected["url"])
        rpc_origin = _origin(rpc_url)
        if credential is not None and rpc_origin != card_origin:
            raise ValueError(
                "External A2A credentials require matching card and RPC origins"
            )
        pinned_credential = credential
        if card_origin == self._platform_origin:
            if rpc_origin != self._platform_origin:
                raise ValueError("Inkbox Agent Card points to a non-Inkbox RPC origin")
            pinned_credential = self._api_key
        return A2AResolvedTarget(
            card_url=canonical_card_url,
            rpc_url=rpc_url,
            protocol_version="1.0",
            card=A2ACard(card_data),
            credential=pinned_credential,
        )

    def send(
        self,
        target: A2AResolvedTarget,
        *,
        text: str | None = None,
        parts: list[dict[str, Any]] | None = None,
        message_id: str | None = None,
        context_id: str | None = None,
        task_id: str | None = None,
    ) -> A2ASendResult:
        """Send a message or task request to an A2A agent.

        ``context_id`` without ``task_id`` starts a new task in an existing
        context. ``task_id`` continues that task; ``context_id`` may also be
        supplied to assert that the task belongs to the expected context.
        """
        if (text is None) == (parts is None):
            raise ValueError("Pass exactly one of text or parts")
        message: dict[str, Any] = {
            "messageId": message_id or str(uuid.uuid4()),
            "role": "ROLE_USER",
            "parts": [{"text": text}] if text is not None else parts,
        }
        if context_id:
            message["contextId"] = context_id
        if task_id:
            message["taskId"] = task_id
        result = self._rpc(
            target,
            "SendMessage",
            {
                "message": message,
                "configuration": {"returnImmediately": True},
            },
        )
        task = result.get("task")
        if isinstance(task, dict):
            return A2ASendResult(kind="task", task=A2AWireTask(task))
        message = result.get("message")
        if isinstance(message, dict):
            return A2ASendResult(kind="message", message=A2AWireMessage(message))
        # Accept direct payloads from older A2A implementations.
        if "status" in result and "id" in result:
            return A2ASendResult(kind="task", task=A2AWireTask(result))
        return A2ASendResult(kind="message", message=A2AWireMessage(result))

    def get_task(
        self,
        target: A2AResolvedTarget,
        task_id: str,
        *,
        history_length: int | None = None,
    ) -> A2AWireTask:
        return self._get_task(
            target,
            task_id,
            history_length=history_length,
            request_timeout=None,
        )

    def _get_task(
        self,
        target: A2AResolvedTarget,
        task_id: str,
        *,
        history_length: int | None,
        request_timeout: float | None,
    ) -> A2AWireTask:
        params: dict[str, Any] = {"id": task_id}
        if history_length is not None:
            params["historyLength"] = history_length
        result = self._rpc(
            target,
            "GetTask",
            params,
            request_timeout=request_timeout,
        )
        task = result.get("task")
        return A2AWireTask(task if isinstance(task, dict) else result)

    def list_tasks(
        self,
        target: A2AResolvedTarget,
        *,
        context_id: str | None = None,
        status: A2AWireTaskState | str | None = None,
        status_timestamp_after: str | None = None,
        cursor: str | None = None,
        page_size: int = 50,
        history_length: int | None = None,
    ) -> A2AWireTaskPage:
        params: dict[str, Any] = {"pageSize": page_size}
        if context_id:
            params["contextId"] = context_id
        if status:
            params["status"] = status.value if isinstance(status, A2AWireTaskState) else status
        if status_timestamp_after is not None:
            params["statusTimestampAfter"] = status_timestamp_after
        if cursor:
            params["pageToken"] = cursor
        if history_length is not None:
            params["historyLength"] = history_length
        data = self._rpc(target, "ListTasks", params)
        return A2AWireTaskPage(
            tasks=[A2AWireTask(item) for item in data.get("tasks", [])],
            next_page_token=data.get("nextPageToken") or None,
            page_size=int(data.get("pageSize", page_size)),
            total_size=int(data.get("totalSize", 0)),
        )

    def cancel(self, target: A2AResolvedTarget, task_id: str) -> A2AWireTask:
        result = self._rpc(target, "CancelTask", {"id": task_id})
        task = result.get("task")
        return A2AWireTask(task if isinstance(task, dict) else result)

    def wait(
        self,
        target: A2AResolvedTarget,
        task_id: str,
        *,
        timeout: float = 120.0,
        interval: float = 5.0,
    ) -> A2AWireTask:
        deadline = time.monotonic() + timeout
        while True:
            remaining = deadline - time.monotonic()
            if remaining <= 0:
                raise TimeoutError(
                    f"A2A task {task_id} did not stop before timeout"
                )
            try:
                task = self._get_task(
                    target,
                    task_id,
                    history_length=None,
                    request_timeout=remaining,
                )
            except httpx.TimeoutException as exc:
                raise TimeoutError(
                    f"A2A task {task_id} did not stop before timeout"
                ) from exc
            if task.state in {
                A2AWireTaskState.COMPLETED,
                A2AWireTaskState.FAILED,
                A2AWireTaskState.CANCELED,
                A2AWireTaskState.REJECTED,
                A2AWireTaskState.INPUT_REQUIRED,
                A2AWireTaskState.AUTH_REQUIRED,
            }:
                return task
            remaining = deadline - time.monotonic()
            if remaining <= 0:
                raise TimeoutError(f"A2A task {task_id} did not stop before timeout")
            time.sleep(min(interval, remaining))

    def _rpc(
        self,
        target: A2AResolvedTarget,
        method: str,
        params: dict[str, Any],
        *,
        request_timeout: float | None = None,
    ) -> dict[str, Any]:
        if _canonical_url(target.rpc_url) != target.rpc_url:
            raise ValueError("A2A target RPC URL is not canonical")
        self._next_id += 1
        headers = {
            "Accept": "application/json",
            "Content-Type": "application/json",
            "A2A-Version": "1.0",
        }
        if target.credential:
            headers["X-API-Key"] = target.credential
        request_kwargs: dict[str, Any] = {
            "headers": headers,
            "json": {
                "jsonrpc": "2.0",
                "id": self._next_id,
                "method": method,
                "params": params,
            },
        }
        if request_timeout is not None:
            request_kwargs["timeout"] = request_timeout
        response = self._client.post(target.rpc_url, **request_kwargs)
        _observe_response(response, self._notice_collector, self._response_observer, allow_body=False)
        if 300 <= response.status_code < 400:
            raise InkboxError("A2A RPC redirects are refused")
        _raise_for_rpc_status(response)
        payload = response.json()
        if "error" in payload:
            error = payload["error"]
            raise A2AProtocolError(
                int(error.get("code", -32603)),
                str(error.get("message", "Unknown A2A error")),
                error.get("data"),
            )
        return payload["result"]
