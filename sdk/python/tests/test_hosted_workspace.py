import json
from pathlib import Path
from unittest.mock import MagicMock

import httpx
import pytest
from inkbox._http import HttpTransport
from inkbox.hosted_workspace import HostedWorkspace
from inkbox.exceptions import InkboxAPIError

FIXTURES = Path(__file__).resolve().parents[3] / "contracts"


@pytest.mark.parametrize("action", ["pause", "resume"])
def test_continuation_actions_preserve_idempotency_and_do_not_fallback(action):
    requests = []

    def respond(request):
        requests.append(request)
        return httpx.Response(409, json={"detail": {"code": "checkpoint_incompatible"}})

    with HttpTransport("synthetic-key", "https://example.test") as transport:
        transport._client.close()
        transport._client = httpx.Client(base_url="https://example.test", transport=httpx.MockTransport(respond))
        workspace = HostedWorkspace(transport, "example-agent")
        with pytest.raises(InkboxAPIError):
            getattr(workspace, action)(idempotency_key="continuation-once")
    assert len(requests) == 1
    assert requests[0].url.path.endswith(f"/hosting/workspace/actions/{action}")
    assert requests[0].headers["Idempotency-Key"] == "continuation-once"
    assert json.loads(requests[0].content) == {}


def test_rename_forwards_title_and_idempotency_key():
    http = MagicMock()
    HostedWorkspace(http, "example-agent").rename_conversation(
        "conversation", "Inbox review", idempotency_key="rename-once"
    )
    http.patch.assert_called_once_with(
        "/example-agent/hosting/chat/conversations/conversation",
        json={"title": "Inbox review"}, headers={"Idempotency-Key": "rename-once"},
    )


@pytest.mark.parametrize('disk_bytes', [None, 16 * 1024 ** 3])
def test_resize_preserves_machine_version_and_omitted_disk_size(disk_bytes):
    http = MagicMock()
    HostedWorkspace(http, 'example').resize(
        'v1-cpu2-ram8gb', expected_version=4, idempotency_key='resize-once', disk_bytes=disk_bytes,
    )
    body = {'shape_id': 'v1-cpu2-ram8gb', 'expected_version': 4}
    if disk_bytes is not None:
        body['disk_bytes'] = disk_bytes
    http.post.assert_called_once_with('/example/hosting/workspace/resize', json=body,
                                      headers={'Idempotency-Key': 'resize-once'})


def test_versioned_response_and_cursor_are_forwarded_without_replay():
    http = MagicMock()
    workspace = HostedWorkspace(http, "example-agent")
    answer = {"kind": "approval", "decision": "deny"}
    workspace.respond(
        "conversation", "request", 3, answer, idempotency_key="answer-once"
    )
    http.post.assert_called_once_with(
        "/example-agent/hosting/chat/conversations/conversation/interactions/request/response",
        json={"expected_version": 3, "response": answer},
        headers={"Idempotency-Key": "answer-once"},
    )
    workspace.messages("conversation", snapshot="snapshot-token", after="page-token")
    assert http.get.call_args.kwargs["params"] == {
        "after": "page-token",
        "snapshot": "snapshot-token",
        "limit": 50,
    }


def test_page_through_schedule_runs_and_query_their_output():
    requests = []

    def respond(request):
        requests.append(request)
        return httpx.Response(200, json={"items": [{"turn_id": "turn"}], "next_cursor": "older"})

    with HttpTransport("synthetic-key", "https://example.test") as transport:
        transport._client.close()
        transport._client = httpx.Client(base_url="https://example.test", transport=httpx.MockTransport(respond))
        workspace = HostedWorkspace(transport, "example")
        first = workspace.schedule_history("schedule/id")
        workspace.schedule_history("schedule/id", after=first["next_cursor"], limit=20)
        workspace.messages("conversation", turn_id=first["items"][0]["turn_id"], after="page", snapshot="snap")
        workspace.messages("conversation", message_id="msg")

    assert requests[1].url.raw_path.split(b"?")[0].endswith(b"/schedules/schedule%2Fid/occurrences")
    assert dict(requests[1].url.params) == {"after": "older", "limit": "20"}
    assert dict(requests[2].url.params) == {"turn_id": "turn", "after": "page", "snapshot": "snap", "limit": "50"}
    assert dict(requests[3].url.params) == {"message_id": "msg", "limit": "50"}


def test_shared_events_stream_and_close():
    events = json.loads((FIXTURES / "events-v1.json").read_text())
    body = ": heartbeat\r\n\r\n" + "".join(
        "id: " + e["cursor"] + "\r\ndata: " + json.dumps(e) + "\r\n\r\n" for e in events
    )
    requests = []

    def respond(request):
        requests.append(request)
        return httpx.Response(
            200, headers={"content-type": "text/event-stream"}, content=body
        )

    with HttpTransport("synthetic-key", "https://example.test") as transport:
        transport._client.close()
        transport._client = httpx.Client(
            base_url="https://example.test", transport=httpx.MockTransport(respond)
        )
        assert (
            list(
                HostedWorkspace(transport, "example-agent").stream_events(
                    "conversation", after="resume-token"
                )
            )
            == events
        )
    assert len(requests) == 1
    assert requests[0].url.params["after"] == "resume-token"
    assert requests[0].headers["Accept"] == "text/event-stream"


def test_stream_rejects_oversized_frame():
    with HttpTransport("synthetic-key", "https://example.test") as transport:
        transport._client.close()
        transport._client = httpx.Client(
            base_url="https://example.test",
            transport=httpx.MockTransport(
                lambda _: httpx.Response(200, content=b"data: " + b"x" * 1048576)
            ),
        )
        with pytest.raises(ValueError, match="limit"):
            list(transport.iter_sse("/events"))


def test_stream_reset_is_an_actionable_error_without_replay():
    with HttpTransport("synthetic-key", "https://example.test") as transport:
        transport._client.close()
        transport._client = httpx.Client(
            base_url="https://example.test",
            transport=httpx.MockTransport(lambda _: httpx.Response(
                200, content='event: stream.reset\ndata: {"code":"event_cursor_expired","status":410}\n\n'
            )),
        )
        with pytest.raises(InkboxAPIError) as error:
            list(transport.iter_sse("/events"))
        assert error.value.status_code == 410
        assert error.value.detail["code"] == "event_cursor_expired"


@pytest.mark.parametrize("model", [None, "gpt-6.1-sol"])
def test_turn_model_is_forwarded_only_when_selected(model):
    http = MagicMock()
    workspace = HostedWorkspace(http, "example-agent")
    content = [{"type": "text", "text": "Hello"}]
    workspace.send("conversation", content, idempotency_key="turn-once", model=model)
    expected = {"content": content}
    if model is not None:
        expected["model"] = model
    assert http.post.call_args.kwargs["json"] == expected


def test_permission_mode_uses_chat_patch_and_validates_mode():
    http = MagicMock()
    workspace = HostedWorkspace(http, "example-agent")
    workspace.set_permission_mode("conversation", "yolo", idempotency_key="mode-once")
    http.patch.assert_called_once_with(
        "/example-agent/hosting/chat/conversations/conversation",
        json={"permission_mode": "yolo"}, headers={"Idempotency-Key": "mode-once"},
    )
    with pytest.raises(ValueError, match="mode must"):
        workspace.set_permission_mode("conversation", "invalid", idempotency_key="mode-twice")
    assert http.patch.call_count == 1


def test_authoritative_operation_history_and_file_request_fixtures():
    wire = json.loads((Path(__file__).resolve().parents[3] / 'contracts/hosted-workspace-v1.json').read_text())
    http = MagicMock()
    workspace = HostedWorkspace(http, 'example')
    http.get.return_value = wire['operation']
    assert workspace.operation('operation') == wire['operation']
    http.get.return_value = wire['schedule_history']
    assert workspace.schedule_history('schedule') == wire['schedule_history']
    workspace.send('conversation', wire['file_turn']['content'], idempotency_key='once')
    assert http.post.call_args.kwargs['json'] == wire['file_turn']


def test_conversations_forward_optional_origin_and_cursor():
    http = MagicMock()
    workspace = HostedWorkspace(http, "example-agent")
    workspace.conversations(after="cursor", limit=2, origin="chat")
    http.get.assert_called_once_with("/example-agent/hosting/chat/conversations",
        params={"after": "cursor", "limit": 2, "origin": "chat"})


@pytest.mark.parametrize("case", ["offline_pause", "offline_delete", "resume_pending", "legacy_receipt", "offline_page", "synchronized_page"])
def test_schedule_control_wire_compatibility(case):
    wire = json.loads((FIXTURES / "schedule-control-v1.json").read_text())[case]
    with HttpTransport("synthetic-key", "https://example.test") as transport:
        transport._client.close()
        transport._client = httpx.Client(
            base_url="https://example.test",
            transport=httpx.MockTransport(lambda _: httpx.Response(200, json=wire)),
        )
        workspace = HostedWorkspace(transport, "example-agent")
        if case.endswith("page"):
            result = workspace.schedules()
        elif case == "offline_delete":
            result = workspace.delete_schedule(wire["schedule_id"], 1, idempotency_key="delete-once")
        else:
            result = workspace.update_schedule(wire["schedule_id"], 1, {"enabled": case == "resume_pending"}, idempotency_key="update-once")
        assert result == wire


def test_workspace_credit_fixtures_describe_a_recurring_usage_limit():
    for case in json.loads((FIXTURES / "workspace-v1.json").read_text()):
        funding = case["workspace"].get("funding") or {}
        credits = funding.get("credits")
        if not credits:
            continue
        assert credits["one_time"] is False
        assert credits["available_microusd"] == max(credits["grant_microusd"] - credits["settled_microusd"], 0)
        for blocker in funding["blockers"]:
            if blocker["code"] in {"included_credits_exhausted", "included_credits_unavailable", "model_capacity_reserved"}:
                assert blocker["actions"] == ["manage_model_key", "refresh_status"]
                assert "API key" in blocker["message"]
