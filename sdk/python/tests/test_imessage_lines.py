"""Organization line management, search, and backwards-compatible reads."""

import json
from pathlib import Path
from typing import get_type_hints
from unittest.mock import MagicMock, call
from uuid import UUID

import httpx
import pytest

from inkbox import (
    IMessage,
    IMessageAssignment,
    IMessageConnection,
    IMessageConversation,
    IMessageConversationSummary,
    IMessageLine,
    IMessageReaction,
)
from inkbox._http import HttpTransport
from inkbox.exceptions import InkboxAPIError
from inkbox.imessage.resources import IMessagesResource
from inkbox.webhooks import (
    IMessageWebhookMessage,
    IMessageWebhookReaction,
    PhoneIncomingCallWebhookPayload,
    WebhookPhoneCall,
    WhatsAppWebhookMessage,
    WhatsAppWebhookReaction,
)

FIXTURES = Path(__file__).parents[3] / "tests/fixtures"
F = json.loads((FIXTURES / "imessage-lines.json").read_text())


def test_lines_and_one_atomic_claim_per_attempt():
    http = MagicMock()
    http.get.return_value = F["inventory"]
    http.post.return_value = F["added"]
    resource = IMessagesResource(http)
    result = resource.list_lines()
    http.get.assert_called_once_with("/lines")
    assert result.inkbox_shared.agent_count == 1
    assert result.lines[1].agent_identity_id is None
    assert result.lines[2].agent_handle == "assistant"
    for _ in range(2):
        added = resource.add_lines(idempotency_key="claim")
        assert added.lines == result.lines[:1]
    assert (
        http.post.call_args_list
        == [call("/lines", json={"quantity": 1}, headers={"Idempotency-Key": "claim"})]
        * 2
    )
    resource.add_lines(quantity=10, idempotency_key="batch")
    http.post.assert_called_with(
        "/lines", json={"quantity": 10}, headers={"Idempotency-Key": "batch"}
    )


def test_invalid_claims_and_search_do_not_send():
    http = MagicMock()
    resource = IMessagesResource(http)
    for quantity in (0, 11, True, 1.5):
        with pytest.raises(ValueError):
            resource.add_lines(quantity=quantity, idempotency_key="new")
    for key in ("", "a" * 256):
        with pytest.raises(ValueError):
            resource.add_lines(idempotency_key=key)
    for options in (
        {"include_ended": True, "q": " "},
        {"include_ended": True, "status": "no_messages", "q": "agent"},
        {"limit": 101},
        {"participants": []},
    ):
        with pytest.raises(ValueError):
            resource.search_connections(**options)
    assert not http.mock_calls


def test_share_and_stop_sharing_keep_the_same_line():
    http = MagicMock()
    spare = F["inventory"]["lines"][1]
    http.patch.side_effect = [F["shared"], spare]
    resource = IMessagesResource(http)
    shared = resource.share_line(spare["id"])
    assert shared.line_type == "organization_shared"
    assert resource.stop_sharing_line(shared.id).line_type == "dedicated"
    assert http.patch.call_args_list == [
        call(f"/lines/{spare['id']}", json={"line_type": kind})
        for kind in ("organization_shared", "dedicated")
    ]


def test_search_pages_keep_filters_and_distinguish_groups_and_ended_rows():
    http = MagicMock()
    http.get.side_effect = [
        F["page"],
        {"items": [F["future"]], "has_groups": True},
        F["counts"],
    ]
    resource = IMessagesResource(http)
    agent = F["counts"]["agents"][0]["agent_identity_id"]
    filters = dict(
        q="+1 (202)",
        include_ended=True,
        agent_identity_id=UUID(agent),
        sort="oldest",
        limit=4,
    )
    page = resource.search_connections(**filters)
    assert page.connected_count == 2 and page.no_messages_count == 1
    assert page.items[1].code_expires_at.minute == 10
    assert (
        page.items[2].end_reason == "line_unshared" and not page.items[2].can_disconnect
    )
    assert (
        page.items[3].end_reason is None and page.items[3].line_type == "inkbox_shared"
    )
    following = resource.search_connections(**filters, cursor=page.next_cursor)
    http.get.assert_called_with(
        "/connections",
        params={**filters, "agent_identity_id": agent, "cursor": "page+/="},
    )
    assert following.next_cursor is None and following.connected_count is None
    future = following.items[0]
    assert (
        future.local_number,
        future.line_type,
        future.status,
        future.end_reason,
    ) == (None, "future_line", "future_status", "future_reason")
    assert resource.get_connection_counts().agents[0].agent_identity_id == UUID(agent)
    http.get.assert_called_with("/connections/counts")


def test_exact_addresses_can_include_ended_rows_without_a_query():
    http = MagicMock()
    http.get.return_value = F["page"]
    people = ["+12025550101", "pat@example.com"]
    IMessagesResource(http).search_connections(participants=people, include_ended=True)
    http.get.assert_called_once_with(
        "/connections",
        params={"limit": 50, "participants": people, "include_ended": True},
    )


def test_one_connection_reads_back_after_it_ended():
    http = MagicMock()
    ended = F["page"]["items"][2]
    http.get.return_value = ended
    row = IMessagesResource(http).get_connection(ended["id"])
    http.get.assert_called_once_with(f"/connections/{ended['id']}")
    assert (row.id, row.end_reason) == (UUID(ended["id"]), "line_unshared")
    with pytest.raises(ValueError):
        IMessagesResource(http).get_connection("counts")


@pytest.mark.parametrize("status", [402, 403, 409, 503])
def test_claim_keeps_errors_without_a_second_request(status):
    requests = []

    def respond(request):
        requests.append(request)
        return httpx.Response(
            status,
            json={"detail": {"error": "line_error", "message": "Cannot add lines."}},
        )

    base_url = "https://inkbox.ai/api/v1/imessage"
    http = HttpTransport("test-only", base_url)
    http._client.close()
    http._client = httpx.Client(
        base_url=base_url, transport=httpx.MockTransport(respond)
    )
    try:
        with pytest.raises(InkboxAPIError) as caught:
            IMessagesResource(http).add_lines(idempotency_key="claim")
        assert caught.value.status_code == status
        assert len(requests) == 1
    finally:
        http.close()


def test_line_metadata_on_old_and_new_reads_and_webhooks():
    reaction = IMessageReaction._from_dict(F["reaction"])
    assert reaction.local_number is None and reaction.line_type == "inkbox_shared"
    fixture = json.loads((FIXTURES / "imessage_sender_addresses.json").read_text())
    for model, name in [
        (IMessage, "message"),
        (IMessageAssignment, "assignment"),
        (IMessageConversation, "conversation"),
        (IMessageConversationSummary, "conversation"),
    ]:
        assert model._from_dict(fixture[name]).line_type is None
        row = model._from_dict(
            {**fixture[name], "line_type": "new", "local_number": "+12025550101"}
        )
        assert (row.line_type, row.local_number) == ("new", "+12025550101")
    for model, data in [(IMessageLine, F["shared"]), (IMessageConnection, F["future"])]:
        legacy = model._from_dict(
            {
                k: v
                for k, v in data.items()
                if k not in {"line_type", "status", "end_reason"}
            }
        )
        assert legacy.line_type is legacy.status is None
    for wire in (
        IMessageWebhookMessage,
        IMessageWebhookReaction,
        WhatsAppWebhookMessage,
        WhatsAppWebhookReaction,
        WebhookPhoneCall,
        PhoneIncomingCallWebhookPayload,
    ):
        hints = get_type_hints(wire)
        assert hints["line_type"] == str | None
        assert (
            hints[
                "local_phone_number"
                if wire in (WebhookPhoneCall, PhoneIncomingCallWebhookPayload)
                else "local_number"
            ]
            == str | None
        )
