"""Group connections on shared numbers: wire contracts and client-side validation."""

import json
from pathlib import Path
from unittest.mock import MagicMock
from uuid import UUID

import httpx
import pytest

from inkbox import InkboxAPIError, WhatsAppGroupConnection
from inkbox._http import HttpTransport
from inkbox.whatsapp import WhatsAppResource

G = json.loads((Path(__file__).parents[3] / "tests/fixtures/whatsapp-group-connections.json").read_text())
OWNER = G["identity_id"]
SPONSOR = G["sponsor_number"]
CONTACT = G["contact_id"]
ID = G["pending"]["id"]


def test_create_sends_exactly_one_sponsor_field_and_no_key():
    http = MagicMock()
    http.post.return_value = G["pending"]
    resource = WhatsAppResource(http)
    result = resource.create_group_connection(agent_identity_id=OWNER, sponsor_number=SPONSOR)
    http.post.assert_called_once_with(
        "/group-connections", json={"agent_identity_id": OWNER, "sponsor_number": SPONSOR}
    )
    assert isinstance(result, WhatsAppGroupConnection)
    assert (result.id, result.agent_identity_id) == (UUID(ID), UUID(OWNER))
    assert (result.organization_id, result.sponsor_number, result.number) == ("org_example", SPONSOR, "+15555550190")
    assert (result.status, result.release_reason) == ("pending", None)
    assert result.expires_at.isoformat().startswith("2026-10-01T12:10")
    assert result.conversation_id is None and result.group_name is None
    assert result.linked_at is None and result.released_at is None
    assert result.created_at.isoformat().startswith("2026-10-01T12:00")
    assert result.updated_at.isoformat().startswith("2026-10-01T12:00")
    resource.create_group_connection(agent_identity_id=UUID(OWNER), contact_id=UUID(CONTACT))
    http.post.assert_called_with("/group-connections", json={"agent_identity_id": OWNER, "contact_id": CONTACT})


@pytest.mark.parametrize(
    "kwargs",
    [
        {},
        {"sponsor_number": SPONSOR, "contact_id": CONTACT},
        {"sponsor_number": "+15555550101,+15555550102"},
        {"sponsor_number": "5555550101"},
        {"contact_id": "not-a-uuid"},
    ],
)
def test_create_rejects_invalid_sponsor_before_requesting(kwargs):
    http = MagicMock()
    resource = WhatsAppResource(http)
    with pytest.raises(ValueError):
        resource.create_group_connection(agent_identity_id=OWNER, **kwargs)
    with pytest.raises(ValueError):
        resource.create_group_connection(agent_identity_id="agent", sponsor_number=SPONSOR)
    http.post.assert_not_called()


def test_get_and_list_parse_active_and_released_connections():
    http = MagicMock()
    http.get.side_effect = [G["active"], G["expired"], [G["pending"], G["active"]], []]
    resource = WhatsAppResource(http)
    active = resource.get_group_connection(ID)
    http.get.assert_called_with(f"/group-connections/{ID}")
    assert active.status == "active" and active.group_name == "Project garden"
    assert active.conversation_id == UUID(G["active"]["conversation_id"])
    assert active.linked_at.isoformat().startswith("2026-10-01T12:03")
    expired = resource.get_group_connection(UUID(ID))
    assert (expired.status, expired.release_reason) == ("released", "expired")
    assert expired.released_at.isoformat().startswith("2026-10-01T12:10")
    rows = resource.list_group_connections(agent_identity_id=OWNER)
    http.get.assert_called_with("/group-connections", params={"agent_identity_id": OWNER})
    assert [row.status for row in rows] == ["pending", "active"]
    assert resource.list_group_connections() == []
    http.get.assert_called_with("/group-connections", params={})


def test_change_number_and_delete_use_the_connection_path():
    http = MagicMock()
    http.post.return_value = G["changed"]
    resource = WhatsAppResource(http)
    changed = resource.change_group_connection_number(ID)
    http.post.assert_called_once_with(f"/group-connections/{ID}/change-number")
    assert (str(changed.id), changed.number) == (ID, G["changed"]["number"])
    assert changed.expires_at.isoformat().startswith("2026-10-01T12:15")
    assert resource.delete_group_connection(ID) is None
    http.delete.assert_called_once_with(f"/group-connections/{ID}")
    for method in (resource.get_group_connection, resource.change_group_connection_number, resource.delete_group_connection):
        with pytest.raises(ValueError):
            method("not-a-uuid")
    assert http.post.call_count == 1 and http.delete.call_count == 1 and http.get.call_count == 0


def test_create_sends_no_idempotency_key_and_keeps_the_quota_error_detail():
    requests = []

    def handler(request):
        requests.append(request)
        return httpx.Response(409, json={"detail": G["quota_error"]})

    http = HttpTransport("test-only", "https://inkbox.ai/api/v1/whatsapp")
    http._client.close()
    http._client = httpx.Client(
        base_url="https://inkbox.ai/api/v1/whatsapp", transport=httpx.MockTransport(handler)
    )
    try:
        with pytest.raises(InkboxAPIError) as caught:
            WhatsAppResource(http).create_group_connection(agent_identity_id=OWNER, sponsor_number=SPONSOR)
    finally:
        http.close()
    assert caught.value.status_code == 409
    assert caught.value.detail["error"] == "whatsapp_group_quota_exceeded"
    assert caught.value.detail["policy_key"] == "whatsapp.groups_per_agent_identity"
    assert caught.value.detail["limit"] == 1
    assert len(requests) == 1
    assert requests[0].url.path == "/api/v1/whatsapp/group-connections"
    assert "idempotency-key" not in requests[0].headers
    assert json.loads(requests[0].content) == {"agent_identity_id": OWNER, "sponsor_number": SPONSOR}


def test_create_and_change_number_keep_the_rate_limit_error_and_retry_after():
    requests = []

    def handler(request):
        requests.append(request)
        return httpx.Response(429, json={"detail": G["rate_limit_error"]}, headers={"Retry-After": "3600"})

    http = HttpTransport("test-only", "https://inkbox.ai/api/v1/whatsapp")
    http._client.close()
    http._client = httpx.Client(
        base_url="https://inkbox.ai/api/v1/whatsapp", transport=httpx.MockTransport(handler)
    )
    resource = WhatsAppResource(http)
    try:
        for call in (
            lambda: resource.create_group_connection(agent_identity_id=OWNER, sponsor_number=SPONSOR),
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
        "/api/v1/whatsapp/group-connections",
        f"/api/v1/whatsapp/group-connections/{ID}/change-number",
    ]


def test_media_upload_forwards_the_group_conversation_and_rejects_two_selectors():
    conversation = G["active"]["conversation_id"]
    http = MagicMock()
    http.post_multipart.return_value = {
        "id": "40000000-0000-4000-8000-000000000004", "filename": "a.png",
        "content_type": "image/png", "size": 3, "status": "ready", "url": None,
    }
    resource = WhatsAppResource(http)
    resource.upload_media(content=b"png", filename="a.png", agent_identity_id=OWNER, conversation_id=conversation)
    assert http.post_multipart.call_args.kwargs["params"] == {
        "agent_identity_id": OWNER, "conversation_id": conversation,
    }
    resource.upload_media(content=b"png", filename="a.png", agent_identity_id=OWNER, conversation_id=UUID(conversation))
    assert http.post_multipart.call_args.kwargs["params"]["conversation_id"] == conversation
    resource.upload_media(content=b"png", filename="a.png", agent_identity_id=OWNER)
    assert http.post_multipart.call_args.kwargs["params"] == {"agent_identity_id": OWNER}
    for invalid in (
        {"conversation_id": "not-a-uuid"},
        {"conversation_id": conversation, "recipient_number": SPONSOR},
    ):
        with pytest.raises(ValueError):
            resource.upload_media(content=b"png", filename="a.png", **invalid)
    assert http.post_multipart.call_count == 3


def test_identity_media_upload_forwards_the_group_conversation():
    from inkbox.agent_identity import AgentIdentity

    conversation = G["active"]["conversation_id"]
    inkbox = MagicMock()
    identity = AgentIdentity.__new__(AgentIdentity)
    identity._inkbox = inkbox
    identity._data = MagicMock(id=UUID(OWNER))
    identity.upload_whatsapp_media(content=b"png", filename="a.png", conversation_id=conversation)
    inkbox.whatsapp.upload_media.assert_called_once_with(
        content=b"png", filename="a.png", content_type=None, agent_identity_id=identity.id,
        recipient_number=None, conversation_id=conversation,
    )
