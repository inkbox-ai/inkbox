"""Group connections on shared numbers: wire contracts and client-side validation."""

import json
from pathlib import Path
from unittest.mock import MagicMock
from uuid import UUID

import httpx
import pytest

from inkbox import InkboxAPIError, IMessageGroupConnection
from inkbox._http import HttpTransport
from inkbox.imessage import IMessageGroupConnection as GroupConnection
from inkbox.imessage.resources import IMessagesResource

FIXTURE = Path(__file__).parents[3] / "tests/fixtures/imessage-group-connections.json"
G = json.loads(FIXTURE.read_text())
OWNER = G["identity_id"]
CODE = G["code"]
ID = G["pending"]["id"]


def test_create_sends_only_the_agent_and_returns_the_number_and_code():
    http = MagicMock()
    http.post.return_value = G["pending"]
    resource = IMessagesResource(http)
    result = resource.create_group_connection(agent_identity_id=OWNER)
    http.post.assert_called_once_with(
        "/group-connections", json={"agent_identity_id": OWNER}
    )
    assert GroupConnection is IMessageGroupConnection
    assert isinstance(result, IMessageGroupConnection)
    assert result.origin == "code"
    assert (result.id, result.agent_identity_id) == (UUID(ID), UUID(OWNER))
    assert (result.organization_id, result.number, result.code) == (
        "org_example",
        "+12025550190",
        CODE,
    )
    assert (result.status, result.release_reason) == ("pending", None)
    assert result.expires_at.isoformat().startswith("2026-10-01T12:10")
    assert result.conversation_id is None and result.group_name is None
    assert result.linked_at is None and result.released_at is None
    assert result.created_at.isoformat().startswith("2026-10-01T12:00")
    assert result.updated_at.isoformat().startswith("2026-10-01T12:00")
    resource.create_group_connection(agent_identity_id=UUID(OWNER))
    http.post.assert_called_with(
        "/group-connections", json={"agent_identity_id": OWNER}
    )


def test_create_rejects_an_invalid_agent_before_requesting():
    http = MagicMock()
    resource = IMessagesResource(http)
    with pytest.raises(ValueError):
        resource.create_group_connection(agent_identity_id="agent")
    with pytest.raises(TypeError):
        resource.create_group_connection(agent_identity_id=OWNER, contact_id=OWNER)
    http.post.assert_not_called()


def test_get_and_list_parse_active_and_released_connections():
    http = MagicMock()
    http.get.side_effect = [G["active"], G["expired"], [G["pending"], G["direct"]], []]
    resource = IMessagesResource(http)
    active = resource.get_group_connection(ID)
    http.get.assert_called_with(f"/group-connections/{ID}")
    assert active.status == "active" and active.group_name is None
    assert active.code is None
    assert active.conversation_id == UUID(G["active"]["conversation_id"])
    assert active.linked_at.isoformat().startswith("2026-10-01T12:03")
    expired = resource.get_group_connection(UUID(ID))
    assert (expired.status, expired.release_reason, expired.code) == (
        "released",
        "expired",
        None,
    )
    assert expired.released_at.isoformat().startswith("2026-10-01T12:12")
    rows = resource.list_group_connections(agent_identity_id=OWNER)
    http.get.assert_called_with(
        "/group-connections", params={"agent_identity_id": OWNER}
    )
    assert [row.status for row in rows] == ["pending", "active"]
    direct = rows[1]
    assert direct.origin == "direct"
    assert direct.expires_at is None and direct.code is None
    assert direct.linked_at == direct.created_at
    assert resource.list_group_connections() == []
    http.get.assert_called_with("/group-connections", params={})


def test_change_number_and_delete_use_the_connection_path():
    http = MagicMock()
    http.post.return_value = G["changed"]
    resource = IMessagesResource(http)
    changed = resource.change_group_connection_number(ID)
    http.post.assert_called_once_with(f"/group-connections/{ID}/change-number")
    assert (str(changed.id), changed.number, changed.code) == (
        ID,
        G["changed"]["number"],
        CODE,
    )
    assert changed.expires_at.isoformat().startswith("2026-10-01T12:15")
    assert resource.delete_group_connection(ID) is None
    http.delete.assert_called_once_with(f"/group-connections/{ID}")
    for method in (
        resource.get_group_connection,
        resource.change_group_connection_number,
        resource.delete_group_connection,
    ):
        with pytest.raises(ValueError):
            method("not-a-uuid")
    assert http.post.call_count == 1
    assert http.delete.call_count == 1
    http.get.assert_not_called()


def test_create_sends_no_idempotency_key_and_keeps_the_api_error_detail():
    requests = []

    def handler(request):
        requests.append(request)
        return httpx.Response(429, json={"detail": G["rate_limit_error"]})

    http = HttpTransport("test-only", "https://inkbox.ai/api/v1/imessage")
    http._client.close()
    http._client = httpx.Client(
        base_url="https://inkbox.ai/api/v1/imessage",
        transport=httpx.MockTransport(handler),
    )
    try:
        with pytest.raises(InkboxAPIError) as caught:
            IMessagesResource(http).create_group_connection(agent_identity_id=OWNER)
    finally:
        http.close()
    assert caught.value.status_code == 429
    assert caught.value.detail["error"] == "imessage_group_connection_rate_limited"
    assert caught.value.detail == G["rate_limit_error"]
    assert len(requests) == 1
    assert requests[0].url.path == "/api/v1/imessage/group-connections"
    assert "idempotency-key" not in requests[0].headers
    assert json.loads(requests[0].content) == {"agent_identity_id": OWNER}


def test_create_and_change_number_keep_the_rate_limit_error_and_retry_after():
    requests = []

    def handler(request):
        requests.append(request)
        return httpx.Response(
            429, json={"detail": G["rate_limit_error"]}, headers={"Retry-After": "3600"}
        )

    http = HttpTransport("test-only", "https://inkbox.ai/api/v1/imessage")
    http._client.close()
    http._client = httpx.Client(
        base_url="https://inkbox.ai/api/v1/imessage",
        transport=httpx.MockTransport(handler),
    )
    resource = IMessagesResource(http)
    try:
        for call in (
            lambda: resource.create_group_connection(agent_identity_id=OWNER),
            lambda: resource.change_group_connection_number(ID),
        ):
            with pytest.raises(InkboxAPIError) as caught:
                call()
            assert caught.value.status_code == 429
            assert caught.value.detail == G["rate_limit_error"]
            assert caught.value.retry_after_seconds == 3600
    finally:
        http.close()
    assert [request.url.path for request in requests] == [
        "/api/v1/imessage/group-connections",
        f"/api/v1/imessage/group-connections/{ID}/change-number",
    ]


def test_released_connection_keeps_history():
    http = MagicMock()
    http.get.return_value = G["disconnected"]
    resource = IMessagesResource(http)
    released = resource.get_group_connection(ID)
    assert released.release_reason == "disconnected"
    assert released.conversation_id == UUID(G["active"]["conversation_id"])
    assert released.number == G["active"]["number"]
    assert released.linked_at is not None


def test_number_change_is_not_retried_after_an_uncertain_response():
    http = MagicMock()
    http.post.side_effect = httpx.ReadTimeout("timeout")
    with pytest.raises(httpx.ReadTimeout):
        IMessagesResource(http).change_group_connection_number(ID)
    http.post.assert_called_once_with(f"/group-connections/{ID}/change-number")
