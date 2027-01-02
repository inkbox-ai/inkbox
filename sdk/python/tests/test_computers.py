"""Computer lifecycle, exec, files, forks, URL ownership and computer webhooks."""

import base64
import json
from unittest.mock import MagicMock

import httpx
import pytest

from inkbox import InkboxAPIError, UrlManagementOwnerOnlyError
from inkbox._http import HttpTransport
from inkbox.computers import ComputersResource
from inkbox.identities.resources.identities import IdentitiesResource
from inkbox.identities.types import AgentIdentitySummary
from inkbox.webhook_subscriptions import _assert_known_event_prefixes
from sample_data_identities import IDENTITY_DICT

BASE = "https://inkbox.ai/api/v1"
MACHINE = {
    "id": "m1", "organization_id": "org", "identity_id": "i1", "template_id": "t1", "name": "box",
    "tier": "small", "vcpus": 1, "memory_mib": 4096, "disk_bytes": 1, "desired": "running",
    "observed": "running", "version": 3, "sleep_mode": "always_on", "idle_timeout_seconds": 600,
    "last_activity_at": "2026-12-01T00:00:00Z", "default_port": None, "ports": [], "ports_version": 1,
}


def _http(handler):
    http = HttpTransport("test-only", BASE)
    http._client.close()
    http._client = httpx.Client(base_url=BASE, transport=httpx.MockTransport(handler))
    return http


def _b64(text: str) -> str:
    return base64.b64encode(text.encode()).decode()


def test_create_names_the_owner_only_when_given_and_always_sends_a_key():
    http = MagicMock()
    http.post.return_value = {"machine": MACHINE, "operation_id": "op"}
    resource = ComputersResource(http)
    resource.create(name="box", template_id="t1", shape_id="s1", idempotency_key="k1")
    http.post.assert_called_once_with(
        "/computers/machines", json={"name": "box", "template_id": "t1", "shape_id": "s1"},
        headers={"Idempotency-Key": "k1"},
    )
    resource.create(name="box", template_id="t1", shape_id="s1", identity_id="i1")
    kwargs = http.post.call_args.kwargs
    assert kwargs["json"]["identity_id"] == "i1"
    assert kwargs["headers"]["Idempotency-Key"]


def test_reads_update_and_lifecycle_use_machine_paths():
    http = MagicMock()
    http.get.return_value = {"items": [MACHINE]}
    resource = ComputersResource(http)
    assert resource.list(after="m0", limit=10) == [MACHINE]
    http.get.assert_called_with("/computers/machines", params={"after": "m0", "limit": 10})
    http.get.return_value = MACHINE
    assert resource.get("m/1")["identity_id"] == "i1"
    http.get.assert_called_with("/computers/machines/m%2F1")

    resource.update("m1", expected_version=3, name="renamed")
    http.patch.assert_called_with("/computers/machines/m1", json={"expected_version": 3, "name": "renamed"})
    resource.update("m1", expected_ports_version=1, ports=[{"port": 8080, "public": False}], default_port=None)
    http.patch.assert_called_with("/computers/machines/m1", json={
        "expected_ports_version": 1, "ports": [{"port": 8080, "public": False}], "default_port": None,
    })

    resource.start("m1", idempotency_key="s")
    http.post.assert_called_with("/computers/machines/m1/actions/start", json={}, headers={"Idempotency-Key": "s"})
    resource.stop("m1", idempotency_key="t")
    http.post.assert_called_with("/computers/machines/m1/actions/stop", json={}, headers={"Idempotency-Key": "t"})
    resource.delete("m1", idempotency_key="d")
    http.delete_with_response.assert_called_once_with("/computers/machines/m1", headers={"Idempotency-Key": "d"})


def test_snapshot_and_fork_send_versioned_bodies():
    http = MagicMock()
    resource = ComputersResource(http)
    resource.create_snapshot("m1", expected_version=3, idempotency_key="s")
    http.post.assert_called_with("/computers/machines/m1/snapshots", json={"expected_version": 3},
                                 headers={"Idempotency-Key": "s"})
    resource.fork("m1", snapshot_id="snap", name="copy", expected_version=4, idempotency_key="f")
    http.post.assert_called_with(
        "/computers/machines/m1/forks",
        json={"snapshot_id": "snap", "destination_name": "copy", "expected_version": 4},
        headers={"Idempotency-Key": "f"},
    )


def test_exec_waits_for_the_result_and_joins_streamed_output():
    seen = []
    receipt = {"exec_id": "e1", "state": "exited", "exit_code": 3, "signal": None, "stdout_bytes": 11,
               "stderr_bytes": 4, "stdout_truncated": False, "stderr_truncated": False}
    events = [
        {"type": "exec", "receipt": {**receipt, "state": "running", "exit_code": None},
         "stdout": {"data_base64": _b64("hello "), "next_offset": 6},
         "stderr": {"data_base64": "", "next_offset": 0}},
        {"type": "exec", "receipt": receipt, "stdout": {"data_base64": _b64("world"), "next_offset": 11},
         "stderr": {"data_base64": _b64("oops"), "next_offset": 4}},
    ]

    def handler(request):
        seen.append((request.method, request.url.path, request.headers.get("idempotency-key")))
        if request.method == "POST":
            body = json.loads(request.content)
            assert body == {"argv": ["/bin/sh", "-c", "echo hi"], "env": {}, "cwd": "/",
                            "timeout_ms": 300000, "output_limit_bytes": 1048576}
            return httpx.Response(202, json={"id": "e1", "operation_id": "op"})
        if request.url.path.endswith("/operations/op"):
            return httpx.Response(200, json={"id": "op", "state": "succeeded"})
        if request.url.path.endswith("/events"):
            body = "".join(f"id: {i}\nevent: exec\ndata: {json.dumps(e)}\n\n" for i, e in enumerate(events, 1))
            return httpx.Response(200, text=body, headers={"content-type": "text/event-stream"})
        return httpx.Response(200, json={"id": "e1", "receipt": receipt, "terminal": True})

    result = ComputersResource(_http(handler)).exec("m1", "echo hi", idempotency_key="run-once")
    assert result == {"id": "e1", "state": "exited", "exit_code": 3, "signal": None, "stdout": "hello world",
                      "stderr": "oops", "stdout_truncated": False, "stderr_truncated": False}
    assert seen[0] == ("POST", "/api/v1/computers/machines/m1/execs", "run-once")
    assert [path for _, path, _ in seen[1:]] == [
        "/api/v1/computers/operations/op", "/api/v1/computers/execs/e1", "/api/v1/computers/execs/e1/events",
    ]


def test_exec_reports_failed_when_the_command_never_starts():
    http = MagicMock()
    http.post.return_value = {"id": "e1", "operation_id": "op"}
    http.get.return_value = {"id": "op", "state": "failed", "error_code": "operation_failed"}
    result = ComputersResource(http).exec("m1", ["/usr/bin/true"])
    assert result["state"] == "failed" and result["exit_code"] is None
    assert http.post.call_args.kwargs["json"]["argv"] == ["/usr/bin/true"]
    http.iter_sse.assert_not_called()


@pytest.mark.parametrize("operation", [
    {"id": "op", "state": "outcome_unknown", "error_code": "worker_replaced"},
    {"id": "op", "state": "failed", "error_code": "outcome_unknown"},
])
def test_exec_reports_uncertain_dispatch_as_outcome_unknown(operation):
    http = MagicMock()
    http.post.return_value = {"id": "e1", "operation_id": "op"}
    http.get.return_value = operation
    assert ComputersResource(http).exec("m1", "make")["state"] == "outcome_unknown"
    http.iter_sse.assert_not_called()


@pytest.mark.parametrize(("receipt", "passes", "expected"), [
    ({"state": "exited", "exit_code": 0, "stdout_bytes": 5}, [["he"], ["he", "llo"]],
     {"state": "exited", "exit_code": 0, "stdout": "hello", "stdout_truncated": False}),
    ({"state": "exited", "exit_code": 0, "stdout_bytes": 5}, [["he"]] * 3,
     {"state": "exited", "exit_code": 0, "stdout": "he", "stdout_truncated": True}),
    ({"state": "outcome_unknown"}, [["hello"]],
     {"state": "outcome_unknown", "exit_code": None, "stdout": "hello", "stdout_truncated": False}),
])
def test_exec_uses_the_terminal_receipt_and_rereads_short_output(receipt, passes, expected):
    http = MagicMock()
    http.post.return_value = {"id": "e1", "operation_id": "op"}
    http.get.side_effect = [{"id": "op", "state": "succeeded"}, {"id": "e1", "terminal": True, "receipt": receipt}]
    streamed = {"state": "exited", "exit_code": 0, "stdout_bytes": 5}
    http.iter_sse.side_effect = [iter([{"receipt": streamed, "stdout": {"data_base64": _b64(text)}} for text in pass_])
                                 for pass_ in passes]
    result = ComputersResource(http).exec("m1", "make")
    assert {key: result[key] for key in expected} == expected
    assert http.iter_sse.call_count == len(passes)


def test_read_file_follows_offsets_until_eof():
    offsets = []

    def handler(request):
        offset = int(request.url.params["offset"])
        offsets.append(offset)
        assert request.url.params["path"] == "/tmp/a.txt"
        chunk, eof = (b"abc", "false") if offset == 0 else (b"def", "true")
        return httpx.Response(200, content=chunk, headers={"x-next-offset": str(offset + 3), "x-eof": eof})

    assert ComputersResource(_http(handler)).read_file("m1", "/tmp/a.txt") == b"abcdef"
    assert offsets == [0, 3]


def test_write_file_sends_raw_bytes_and_waits_for_the_write():
    seen = []

    def handler(request):
        seen.append(request)
        if request.method == "PUT":
            return httpx.Response(202, json={"operation_id": "op"})
        return httpx.Response(200, json={"id": "op", "state": "succeeded", "error_code": None})

    result = ComputersResource(_http(handler)).write_file("m1", "/tmp/a.txt", "hi", mode=0o644, idempotency_key="w")
    assert result["state"] == "succeeded"
    put = seen[0]
    assert put.content == b"hi" and put.headers["content-type"] == "application/octet-stream"
    assert put.headers["idempotency-key"] == "w"
    assert dict(put.url.params) == {"path": "/tmp/a.txt", "mode": "420"}


@pytest.mark.parametrize("body", [
    {"detail": {"error": "url_management_owner_only", "message": "Only the owner can change URLs."}},
    {"error": {"code": "url_management_owner_only", "message": "url management owner only", "retryable": False}},
])
def test_owner_only_url_changes_raise_a_typed_error(body):
    http = _http(lambda request: httpx.Response(403, json=body))
    with pytest.raises(UrlManagementOwnerOnlyError) as caught:
        ComputersResource(http).update("m1", expected_ports_version=1, ports=[])
    assert caught.value.status_code == 403


def test_url_management_round_trips_on_identities():
    assert AgentIdentitySummary._from_dict(IDENTITY_DICT).url_management == "agent"
    assert AgentIdentitySummary._from_dict({**IDENTITY_DICT, "url_management": "owner_only"}).url_management == "owner_only"
    http = MagicMock()
    http.patch.return_value = {**IDENTITY_DICT, "url_management": "owner_only"}
    assert IdentitiesResource(http).update("agent", url_management="owner_only").url_management == "owner_only"
    http.patch.assert_called_once_with("/agent", json={"url_management": "owner_only"})
    with pytest.raises(ValueError):
        IdentitiesResource(http).update("agent", url_management="locked")  # type: ignore[arg-type]


def test_computer_events_are_subscribable():
    _assert_known_event_prefixes(["computer.failed", "computer.started"])


def test_hosting_accepts_longer_idle_and_always_on():
    http = MagicMock()
    http.put.return_value = {"mode": "inkbox", "identity_id": "i1", "idle_timeout_seconds": 3600, "idle_stop_enabled": False}
    update = {"expected_generation": 1, "harness": "pi", "idle_timeout_seconds": 3600, "idle_stop_enabled": False}
    config = IdentitiesResource(http).update_hosting("agent", update)
    assert (config.idle_timeout_seconds, config.idle_stop_enabled) == (3600, False)
    http.put.assert_called_once_with("/agent/hosting", json=update)


def test_pi_is_a_hosted_harness_in_the_capability_contract():
    from pathlib import Path
    wire = json.loads((Path(__file__).resolve().parents[3] / "contracts/hosting-capabilities.json").read_text())
    http = MagicMock()
    http.get.return_value = wire
    pi = next(item for item in ComputersResource(http).hosting_capabilities()["items"] if item["harness"] == "pi")
    assert {provider["id"] for provider in pi["providers"]} == {"openai", "anthropic"}


def test_computer_webhook_payload_uses_timestamp_like_other_events():
    from typing import get_type_hints
    from inkbox import ComputerWebhookPayload
    assert set(get_type_hints(ComputerWebhookPayload)) == {"id", "event_type", "timestamp", "data"}


def test_fork_then_activate_with_the_published_generation():
    http = MagicMock()
    http.get.return_value = {**MACHINE, "id": "m2", "observed": "quarantined", "version": 2,
                             "activation_generation": "g7"}
    resource = ComputersResource(http)
    child = resource.get("m2")
    assert child["activation_generation"] == "g7"
    resource.activate("m2", generation=child["activation_generation"], expected_version=child["version"],
                      idempotency_key="a")
    http.post.assert_called_once_with(
        "/computers/machines/m2/actions/activate",
        json={"expected_version": 2, "generation": "g7", "acknowledge_copied_secrets": True},
        headers={"Idempotency-Key": "a"},
    )


@pytest.mark.parametrize(("status", "code"), [(409, "hosted_computer"), (409, "identity_paused"), (503, "identity_lookup_unavailable")])
def test_computer_error_codes_surface_on_the_error(status, code):
    body = {"error": {"code": code, "message": code.replace("_", " "), "retryable": status == 503, "request_id": "r"}}
    http = _http(lambda request: httpx.Response(status, json=body))
    with pytest.raises(InkboxAPIError) as caught:
        ComputersResource(http).create(name="box", template_id="t1", shape_id="s1", identity_id="i1")
    assert caught.value.detail["code"] == code and code in str(caught.value)


def test_exec_pages_and_versioned_transfers():
    requests = []

    def handle(request):
        requests.append(request)
        if request.method == 'GET' and '/files/' in request.url.path:
            return httpx.Response(200, content=b'\xff\x00')
        return httpx.Response(200, json={'operation_id': 'op'})

    api = ComputersResource(_http(handle))
    api.create(name='build', template_id='t', shape_id='s', expected_disk_bytes=42)
    assert json.loads(requests[-1].content)['expected_disk_bytes'] == 42
    api.list_execs('m', after='e', limit=3)
    assert requests[-1].url.path.endswith('/machines/m/execs')
    assert dict(requests[-1].url.params) == {'after': 'e', 'limit': '3'}
    api.exec_events('e', after=7)
    assert requests[-1].url.path.endswith('/execs/e/events')
    assert dict(requests[-1].url.params) == {'snapshot': 'true', 'after': '7'}
    api.get_exec('e')
    assert requests[-1].url.path.endswith('/execs/e')
    assert api.cancel_exec('e') == {'operation_id': 'op'}
    assert requests[-1].url.path.endswith('/execs/e/cancel')
    file = {'transfer_id': 't', 'path': '/a & b', 'disk_generation': 'initial'}
    api.inspect_file('m', file)
    assert json.loads(requests[-1].content) == {**file, 'action': 'inspect'}
    assert api.read_file_chunk('m', file, version='v', offset=3) == b'\xff\x00'
    assert requests[-1].url.path.endswith('/files/transfers/t')
    assert dict(requests[-1].url.params) == {'path': '/a & b', 'disk_generation': 'initial', 'offset': '3', 'version': 'v'}
    api.write_file_chunk('m', file, b'', offset=0)
    assert requests[-1].method == 'PUT' and requests[-1].content == b''
    assert 'version' not in requests[-1].url.params
    api.publish_file('m', file, size_bytes=0, sha256='a' * 64, idempotency_key='publish')
    assert requests[-1].headers['idempotency-key'] == 'publish'
    assert json.loads(requests[-1].content) == {**file, 'action': 'publish', 'size_bytes': 0, 'sha256': 'a' * 64}
    api.abort_file_transfer('m', file)
    assert json.loads(requests[-1].content) == {**file, 'action': 'abort'}
    api.delete_file('m', file, version='v', idempotency_key='remove')
    assert requests[-1].method == 'DELETE' and requests[-1].headers['idempotency-key'] == 'remove'
    assert json.loads(requests[-1].content) == {**file, 'version': 'v'}
    api.delete_if_unchanged('m', expected_version=3, expected_disk_generation='initial')
    assert dict(requests[-1].url.params) == {'expected_version': '3', 'expected_disk_generation': 'initial'}
    api.restore_file('m', file, version='v', idempotency_key='restore')
    assert requests[-1].method == 'POST' and requests[-1].headers['idempotency-key'] == 'restore'
    assert json.loads(requests[-1].content) == {**file, 'version': 'v', 'action': 'restore'}
