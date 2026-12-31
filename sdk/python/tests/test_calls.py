"""
sdk/python/tests/test_calls.py

Tests for CallsResource (identity-centered).
"""

from uuid import UUID

import httpx
import pytest

from inkbox._http import HttpTransport
from inkbox.exceptions import InkboxAPIError
from inkbox.phone.resources.calls import CallsResource
from inkbox.phone.types import (
    CallMode,
    CallOrigin,
    HostedAgentAuthorityMode,
    OnScreener,
    OnVoicemail,
    PhoneCall,
    PhoneCallWithRateLimit,
    RateLimitInfo,
    VoicemailDetection,
)
from sample_data import (
    PHONE_CALL_BLOCKED_DICT,
    PHONE_CALL_DICT,
    PHONE_TRANSCRIPT_DICT,
    POST_CALL_ACTION_ITEM_2_DICT,
    POST_CALL_ACTION_ITEM_DICT,
    RATE_LIMIT_INFO_DICT,
)


IDENTITY_ID = "eeee5555-0000-0000-0000-000000000001"
CALL_ID = "bbbb2222-0000-0000-0000-000000000001"


class TestCallsList:
    def test_returns_calls(self, client, transport):
        transport.get.return_value = [PHONE_CALL_DICT]

        calls = client._calls.list(limit=5)

        transport.get.assert_called_once_with(
            "/calls",
            params={"limit": 5, "offset": 0},
        )
        assert len(calls) == 1
        assert calls[0].direction == "outbound"
        assert calls[0].remote_phone_number == "+15551234567"

    def test_default_limit_and_offset(self, client, transport):
        transport.get.return_value = []

        client._calls.list()

        transport.get.assert_called_once_with(
            "/calls",
            params={"limit": 50, "offset": 0},
        )

    def test_agent_identity_id_passed_through(self, client, transport):
        transport.get.return_value = []

        client._calls.list(agent_identity_id=IDENTITY_ID, limit=10, offset=20)

        transport.get.assert_called_once_with(
            "/calls",
            params={
                "limit": 10,
                "offset": 20,
                "agent_identity_id": IDENTITY_ID,
            },
        )

    def test_is_blocked_omitted_by_default(self, client, transport):
        """When the caller doesn't pass is_blocked, it doesn't appear in the params."""
        transport.get.return_value = []

        client._calls.list()

        transport.get.assert_called_once_with(
            "/calls",
            params={"limit": 50, "offset": 0},
        )

    def test_is_blocked_true_passes_through(self, client, transport):
        """is_blocked=True surfaces the admin-side blocked-only listing."""
        transport.get.return_value = [PHONE_CALL_BLOCKED_DICT]

        calls = client._calls.list(is_blocked=True)

        transport.get.assert_called_once_with(
            "/calls",
            params={"limit": 50, "offset": 0, "is_blocked": True},
        )
        assert len(calls) == 1
        assert calls[0].is_blocked is True

    def test_is_blocked_false_passes_through(self, client, transport):
        """is_blocked=False narrows admin/JWT view to only non-blocked rows."""
        transport.get.return_value = [PHONE_CALL_DICT]

        calls = client._calls.list(is_blocked=False)

        transport.get.assert_called_once_with(
            "/calls",
            params={"limit": 50, "offset": 0, "is_blocked": False},
        )
        assert calls[0].is_blocked is False

    def test_agent_identity_id_accepts_uuid(self, client, transport):
        """UUID objects are stringified before hitting the wire."""
        transport.get.return_value = []

        client._calls.list(agent_identity_id=UUID(IDENTITY_ID))

        transport.get.assert_called_once_with(
            "/calls",
            params={"limit": 50, "offset": 0, "agent_identity_id": IDENTITY_ID},
        )

    def test_date_filters_pass_through(self, client, transport):
        transport.get.return_value = []

        client._calls.list(
            start_datetime="2026-07-01",
            end_datetime="2026-07-25",
            tz="America/New_York",
        )

        transport.get.assert_called_once_with(
            "/calls",
            params={
                "limit": 50,
                "offset": 0,
                "start_datetime": "2026-07-01",
                "end_datetime": "2026-07-25",
                "tz": "America/New_York",
            },
        )

    def test_is_blocked_default_when_field_missing(self, client, transport):
        """Older server responses without is_blocked deserialize to False (back-compat)."""
        old_payload = {k: v for k, v in PHONE_CALL_DICT.items() if k != "is_blocked"}
        transport.get.return_value = [old_payload]

        calls = client._calls.list()

        assert calls[0].is_blocked is False


class TestCallsGet:
    def test_returns_call(self, client, transport):
        transport.get.return_value = PHONE_CALL_DICT

        call = client._calls.get(CALL_ID)

        transport.get.assert_called_once_with(f"/calls/{CALL_ID}")
        assert call.id == UUID(CALL_ID)
        assert call.status == "completed"
        assert call.client_websocket_url == "wss://agent.example.com/ws"
        assert call.started_at is not None
        assert call.ended_at is not None


class TestCallsHangup:
    def test_posts_hangup_and_returns_call(self, client, transport):
        # Teardown is async at the carrier: the row can come back still live.
        transport.post.return_value = {
            **PHONE_CALL_DICT,
            "status": "answered",
            "hangup_reason": "local",
            "ended_at": None,
        }

        call = client._calls.hangup(CALL_ID)

        transport.post.assert_called_once_with(f"/calls/{CALL_ID}/hangup")
        assert call.id == UUID(CALL_ID)
        assert call.status == "answered"
        assert call.hangup_reason == "local"
        assert call.ended_at is None

    def test_accepts_uuid(self, client, transport):
        transport.post.return_value = PHONE_CALL_DICT

        client._calls.hangup(UUID(CALL_ID))

        transport.post.assert_called_once_with(f"/calls/{CALL_ID}/hangup")


class TestCallsTransfer:
    CONNECTION = {
        "id": "22222222-2222-4222-8222-000000000002",
        "kind": "handoff",
        "trigger": "agent_tool",
        "status": "requested",
        "target_type": "phone",
        "target": "+14155550123",
        "requested_at": "2026-12-28T12:00:00Z",
    }

    def test_posts_number_and_returns_connection(self, client, transport):
        transport.post.return_value = self.CONNECTION

        connection = client._calls.transfer(CALL_ID, to_number="+14155550123", idempotency_key="retry-1")

        transport.post.assert_called_once_with(
            f"/calls/{CALL_ID}/transfer",
            json={"to_number": "+14155550123"},
            headers={"Idempotency-Key": "retry-1"},
        )
        assert connection.status == "requested"
        assert connection.target == "+14155550123"
        assert connection.connected_at is None

    def test_posts_contact_without_key(self, client, transport):
        transport.post.return_value = self.CONNECTION

        client._calls.transfer(UUID(CALL_ID), contact_id=UUID(CALL_ID))

        transport.post.assert_called_once_with(
            f"/calls/{CALL_ID}/transfer", json={"contact_id": CALL_ID}, headers=None,
        )

    @pytest.mark.parametrize("destination", [{}, {"to_number": "+14155550123", "contact_id": CALL_ID}])
    def test_requires_exactly_one_destination(self, client, transport, destination):
        with pytest.raises(ValueError, match="exactly one"):
            client._calls.transfer(CALL_ID, **destination)
        transport.post.assert_not_called()


class TestCallsTranscripts:
    def test_returns_transcripts(self, client, transport):
        second = {
            **PHONE_TRANSCRIPT_DICT,
            "id": "cccc3333-0000-0000-0000-000000000002",
            "seq": 1,
            "ts_ms": 3000,
            "party": "remote",
            "text": "I need help with my account.",
        }
        transport.get.return_value = [PHONE_TRANSCRIPT_DICT, second]

        transcripts = client._calls.transcripts(CALL_ID)

        transport.get.assert_called_once_with(f"/calls/{CALL_ID}/transcripts")
        assert len(transcripts) == 2
        assert transcripts[0].seq == 0
        assert transcripts[0].party == "local"
        assert transcripts[0].text == "Hello, how can I help you?"
        assert transcripts[0].ts_ms == 1500
        assert transcripts[0].call_id == UUID(CALL_ID)
        assert transcripts[1].seq == 1
        assert transcripts[1].party == "remote"

    def test_empty_transcripts(self, client, transport):
        transport.get.return_value = []

        transcripts = client._calls.transcripts(CALL_ID)

        assert transcripts == []


class TestCallsToolInvocations:
    def test_returns_paginated_safe_activity(self, client, transport):
        invocation_id = "dddd4444-0000-0000-0000-000000000001"
        transport.get.return_value = {
            "items": [
                {
                    "id": invocation_id,
                    "call_id": CALL_ID,
                    "tool_name": "send_email",
                    "status": "succeeded",
                    "result": {"status": "sent"},
                    "started_at": "2026-07-29T01:02:03+00:00",
                    "completed_at": "2026-07-29T01:02:04+00:00",
                    "arguments": {"to": "jane@example.com", "subject": "Hi"},
                }
            ],
            "limit": 25,
            "offset": 50,
            "has_more": True,
        }

        page = client._calls.tool_invocations(CALL_ID, limit=25, offset=50)

        transport.get.assert_called_once_with(
            f"/calls/{CALL_ID}/tool-invocations",
            params={"limit": 25, "offset": 50},
        )
        assert page.limit == 25
        assert page.offset == 50
        assert page.has_more is True
        assert page.items[0].id == UUID(invocation_id)
        assert page.items[0].tool_name == "send_email"
        assert page.items[0].status.value == "succeeded"
        assert page.items[0].result == {"status": "sent"}
        assert page.items[0].completed_at is not None
        assert page.items[0].arguments == {"to": "jane@example.com", "subject": "Hi"}

    def test_defaults_pagination(self, client, transport):
        transport.get.return_value = {
            "items": [],
            "limit": 50,
            "offset": 0,
            "has_more": False,
        }

        page = client._calls.tool_invocations(UUID(CALL_ID))

        transport.get.assert_called_once_with(
            f"/calls/{CALL_ID}/tool-invocations",
            params={"limit": 50, "offset": 0},
        )
        assert page.items == []


class TestCallsPlace:
    def test_place_dedicated_call(self, client, transport):
        transport.post.return_value = {
            **PHONE_CALL_DICT,
            "status": "ringing",
            "started_at": None,
            "ended_at": None,
        }

        call = client._calls.place(
            to_number="+15551234567",
            from_number="+18335794607",
            client_websocket_url="wss://agent.example.com/ws",
        )

        transport.post.assert_called_once_with(
            "/place-call",
            json={
                "to_number": "+15551234567",
                "origination": "dedicated_number",
                "mode": "client_websocket",
                "from_number": "+18335794607",
                "client_websocket_url": "wss://agent.example.com/ws",
            },
        )
        assert call.status == "ringing"

    def test_place_shared_call(self, client, transport):
        transport.post.return_value = PHONE_CALL_DICT

        client._calls.place(
            to_number="+15551234567",
            origination=CallOrigin.SHARED_IMESSAGE_NUMBER,
            agent_identity_id=IDENTITY_ID,
        )

        transport.post.assert_called_once_with(
            "/place-call",
            json={
                "to_number": "+15551234567",
                "origination": "shared_imessage_number",
                "mode": "client_websocket",
                "agent_identity_id": IDENTITY_ID,
            },
        )

    def test_optional_fields_omitted_when_none(self, client, transport):
        transport.post.return_value = PHONE_CALL_DICT

        client._calls.place(to_number="+15551234567")

        _, kwargs = transport.post.call_args
        # mode is always sent (server-side default mirrored on the wire);
        # reason only rides hosted placements.
        assert kwargs["json"] == {
            "to_number": "+15551234567",
            "origination": "dedicated_number",
            "mode": "client_websocket",
        }

    def test_voicemail_detection_forwarded_only_when_set(self, client, transport):
        transport.post.return_value = PHONE_CALL_DICT

        client._calls.place(
            to_number="+15551234567",
            voicemail_detection=VoicemailDetection.DISABLED,
        )

        _, kwargs = transport.post.call_args
        assert kwargs["json"]["voicemail_detection"] == "disabled"
        assert "on_voicemail" not in kwargs["json"]
        assert "voicemail_message" not in kwargs["json"]

    def test_on_voicemail_and_message_forwarded_when_set(self, client, transport):
        transport.post.return_value = PHONE_CALL_DICT

        client._calls.place(
            to_number="+15551234567",
            mode=CallMode.HOSTED_AGENT,
            reason="Confirm the appointment.",
            on_voicemail=OnVoicemail.LEAVE_MESSAGE,
            voicemail_message="Please call us back.",
        )

        _, kwargs = transport.post.call_args
        assert kwargs["json"]["on_voicemail"] == "leave_message"
        assert kwargs["json"]["voicemail_message"] == "Please call us back."
        assert "voicemail_detection" not in kwargs["json"]

    def test_on_screener_forwarded_only_when_set(self, client, transport):
        transport.post.return_value = PHONE_CALL_DICT

        client._calls.place(
            to_number="+15551234567",
            mode=CallMode.HOSTED_AGENT,
            reason="Confirm the appointment.",
            on_voicemail=OnVoicemail.HANG_UP,
            on_screener=OnScreener.HANG_UP,
        )

        _, kwargs = transport.post.call_args
        assert kwargs["json"]["on_screener"] == "hang_up"
        assert kwargs["json"]["on_voicemail"] == "hang_up"

        client._calls.place(to_number="+15551234567")

        _, kwargs = transport.post.call_args
        assert "on_screener" not in kwargs["json"]

    def test_on_screener_string_passed_verbatim(self, client, transport):
        transport.post.return_value = PHONE_CALL_DICT

        client._calls.place(
            to_number="+15551234567",
            mode="hosted_agent",
            reason="Confirm the appointment.",
            on_screener="answer",
        )

        _, kwargs = transport.post.call_args
        assert kwargs["json"]["on_screener"] == "answer"

    def test_on_voicemail_string_passed_verbatim(self, client, transport):
        transport.post.return_value = PHONE_CALL_DICT

        client._calls.place(to_number="+15551234567", on_voicemail="ignore")

        _, kwargs = transport.post.call_args
        assert kwargs["json"]["on_voicemail"] == "ignore"
        assert "voicemail_message" not in kwargs["json"]

    def test_string_origination_passed_verbatim(self, client, transport):
        """A raw string origination is forwarded as-is (no enum coercion)."""
        transport.post.return_value = PHONE_CALL_DICT

        client._calls.place(
            to_number="+15551234567",
            origination="shared_imessage_number",
            agent_identity_id=IDENTITY_ID,
        )

        _, kwargs = transport.post.call_args
        assert kwargs["json"]["origination"] == "shared_imessage_number"

    def test_agent_identity_id_accepts_uuid(self, client, transport):
        """UUID objects are stringified in the request body."""
        transport.post.return_value = PHONE_CALL_DICT

        client._calls.place(
            to_number="+15551234567",
            origination=CallOrigin.SHARED_IMESSAGE_NUMBER,
            agent_identity_id=UUID(IDENTITY_ID),
        )

        _, kwargs = transport.post.call_args
        assert kwargs["json"]["agent_identity_id"] == IDENTITY_ID

    def test_response_parses_rate_limit_and_origin(self, client, transport):
        """The place-call response carries rate-limit info and the call origin."""
        transport.post.return_value = {
            **PHONE_CALL_DICT,
            "local_phone_number": None,
            "origin": "shared_imessage_number",
            "rate_limit": RATE_LIMIT_INFO_DICT,
        }

        call = client._calls.place(
            to_number="+15551234567",
            origination=CallOrigin.SHARED_IMESSAGE_NUMBER,
            agent_identity_id=IDENTITY_ID,
        )

        assert call.origin is CallOrigin.SHARED_IMESSAGE_NUMBER
        assert call.local_phone_number is None
        assert call.rate_limit.calls_used == 3
        assert call.rate_limit.calls_remaining == 7
        assert call.rate_limit.calls_limit == 10
        assert call.rate_limit.minutes_used == 12.5
        assert call.rate_limit.minutes_remaining == 47.5
        assert call.rate_limit.minutes_limit == 60

    def test_response_without_rate_limit_parses_to_none(self, client, transport):
        """Older responses without rate_limit deserialize with rate_limit=None."""
        transport.post.return_value = PHONE_CALL_DICT

        call = client._calls.place(to_number="+15551234567")

        assert call.rate_limit is None
        assert call.origin is CallOrigin.DEDICATED_NUMBER


class TestCallsPlaceHosted:
    def test_omitted_authority_inherits_saved_default(self, client, transport):
        transport.post.return_value = {
            **PHONE_CALL_DICT,
            "mode": "hosted_agent",
            "reason": "Book a cleaning next week, mornings preferred",
            "hosted_agent_authority_mode": "yolo",
        }

        call = client._calls.place(
            to_number="+15551234567",
            from_number="+18335794607",
            mode=CallMode.HOSTED_AGENT,
            reason="Book a cleaning next week, mornings preferred",
        )

        transport.post.assert_called_once_with(
            "/place-call",
            json={
                "to_number": "+15551234567",
                "origination": "dedicated_number",
                "mode": "hosted_agent",
                "from_number": "+18335794607",
                "reason": "Book a cleaning next week, mornings preferred",
            },
        )
        assert call.mode == "hosted_agent"
        assert call.reason == "Book a cleaning next week, mornings preferred"
        assert call.hosted_agent_authority_mode is HostedAgentAuthorityMode.YOLO

    @pytest.mark.parametrize(
        "authority_mode",
        [
            HostedAgentAuthorityMode.CONTACT_SCOPED,
            HostedAgentAuthorityMode.YOLO,
        ],
    )
    def test_explicit_authority_override_forwarded_and_parsed(
        self,
        client,
        transport,
        authority_mode,
    ):
        transport.post.return_value = {
            **PHONE_CALL_DICT,
            "mode": "hosted_agent",
            "hosted_agent_authority_mode": authority_mode.value,
        }

        call = client._calls.place(
            to_number="+15551234567",
            mode=CallMode.HOSTED_AGENT,
            hosted_agent_authority_mode=authority_mode,
            reason="Coordinate the appointment",
        )

        _, kwargs = transport.post.call_args
        assert kwargs["json"]["hosted_agent_authority_mode"] == authority_mode.value
        assert call.hosted_agent_authority_mode is authority_mode

    def test_string_mode_passed_verbatim(self, client, transport):
        """A raw string mode is forwarded as-is (no enum coercion)."""
        transport.post.return_value = PHONE_CALL_DICT

        client._calls.place(
            to_number="+15551234567",
            mode="hosted_agent",
            reason="Ask about opening hours",
        )

        _, kwargs = transport.post.call_args
        assert kwargs["json"]["mode"] == "hosted_agent"

    def test_reason_omitted_when_none(self, client, transport):
        transport.post.return_value = PHONE_CALL_DICT

        client._calls.place(to_number="+15551234567", mode=CallMode.HOSTED_AGENT)

        _, kwargs = transport.post.call_args
        assert "reason" not in kwargs["json"]

    def test_hosted_with_ws_url_is_forwarded_not_gated(self, client, transport):
        """The SDK never client-gates the hosted/ws-url conflict — the server 422s."""
        transport.post.return_value = PHONE_CALL_DICT

        client._calls.place(
            to_number="+15551234567",
            client_websocket_url="wss://agent.example.com/ws",
            mode=CallMode.HOSTED_AGENT,
            reason="Confirm the appointment",
        )

        _, kwargs = transport.post.call_args
        assert kwargs["json"]["client_websocket_url"] == "wss://agent.example.com/ws"
        assert kwargs["json"]["mode"] == "hosted_agent"

    def test_mode_defaults_when_missing_from_response(self, client, transport):
        """Older responses without mode/reason parse to the client_websocket default."""
        old_payload = {
            k: v for k, v in PHONE_CALL_DICT.items() if k not in ("mode", "reason")
        }
        transport.post.return_value = old_payload

        call = client._calls.place(to_number="+15551234567")

        assert call.mode == "client_websocket"
        assert call.reason is None
        assert call.hosted_agent_authority_mode is HostedAgentAuthorityMode.CONTACT_SCOPED


class TestPostCallActionItems:
    """Post-call action items are surfaced inline on the parsed call resource."""

    def test_inline_actions_parse_in_seq_order(self):
        # A Voice AI call carries its open action items inline, seq-ascending.
        call = PhoneCall._from_dict(
            {
                **PHONE_CALL_DICT,
                "post_call_action_items": [
                    POST_CALL_ACTION_ITEM_DICT,
                    POST_CALL_ACTION_ITEM_2_DICT,
                ],
            }
        )

        assert len(call.post_call_action_items) == 2
        assert call.post_call_action_items[0].seq == 1
        assert call.post_call_action_items[0].action == "Book cleaning Tue 9:30am"
        assert (
            call.post_call_action_items[0].details
            == "Dr. Chen's office confirmed availability."
        )
        # Only open items reach the wire.
        assert all(a.status == "open" for a in call.post_call_action_items)
        assert call.post_call_action_items[1].details is None

    def test_missing_key_yields_empty_list(self):
        # Client-websocket calls (and Voice AI calls with no open items) omit it.
        call = PhoneCall._from_dict(PHONE_CALL_DICT)

        assert call.post_call_action_items == []


def _calls_resource_returning(status_code: int, body: dict | list) -> CallsResource:
    """Build a CallsResource over a real HttpTransport backed by a canned response."""
    http = HttpTransport(api_key="sk-test", base_url="https://phone.test")
    # Swap in a mock wire so the real _raise_for_status path runs.
    http._client = httpx.Client(
        base_url="https://phone.test",
        transport=httpx.MockTransport(
            lambda request: httpx.Response(status_code, json=body)
        ),
    )
    return CallsResource(http)


class TestCallsPlaceErrors:
    def test_409_no_shared_connection_surfaces(self):
        calls = _calls_resource_returning(
            409,
            {"detail": {"error": "no_shared_connection", "message": "no active shared line"}},
        )

        with pytest.raises(InkboxAPIError) as info:
            calls.place(
                to_number="+15551234567",
                origination=CallOrigin.SHARED_IMESSAGE_NUMBER,
                agent_identity_id=IDENTITY_ID,
            )

        err = info.value
        assert type(err) is InkboxAPIError
        assert err.status_code == 409
        assert err.detail["error"] == "no_shared_connection"

    def test_422_validation_error_surfaces(self):
        detail = [
            {
                "loc": ["body", "from_number"],
                "msg": "from_number is required for dedicated_number origination",
                "type": "value_error",
            },
        ]
        calls = _calls_resource_returning(422, {"detail": detail})

        with pytest.raises(InkboxAPIError) as info:
            calls.place(to_number="+15551234567")

        err = info.value
        assert err.status_code == 422
        assert err.detail == detail

    def test_422_hosted_reason_required_surfaces(self):
        """Server-side hosted validation (reason required) surfaces verbatim."""
        detail = [
            {
                "loc": ["body", "reason"],
                "msg": "reason is required with mode=hosted_agent",
                "type": "value_error",
            },
        ]
        calls = _calls_resource_returning(422, {"detail": detail})

        with pytest.raises(InkboxAPIError) as info:
            calls.place(
                to_number="+15551234567",
                from_number="+18335794607",
                mode=CallMode.HOSTED_AGENT,
            )

        err = info.value
        assert err.status_code == 422
        assert err.detail == detail

    def test_503_hosted_agent_at_capacity_surfaces(self):
        """The hosted concurrency guard's 503 is surfaced verbatim."""
        calls = _calls_resource_returning(
            503, {"detail": {"error": "hosted_agent_at_capacity"}}
        )

        with pytest.raises(InkboxAPIError) as info:
            calls.place(
                to_number="+15551234567",
                from_number="+18335794607",
                mode=CallMode.HOSTED_AGENT,
                reason="Confirm the appointment",
            )

        err = info.value
        assert err.status_code == 503
        assert err.detail["error"] == "hosted_agent_at_capacity"


def test_external_tool_history_keeps_source_unknown_and_missing_payloads():
    from inkbox.phone.types import HostedAgentToolInvocationPage

    page = HostedAgentToolInvocationPage._from_dict({"items": [{
        "id": CALL_ID, "call_id": CALL_ID, "tool_name": "search", "status": "unknown", "result": None,
        "started_at": None, "completed_at": None, "source": "external_mcp", "connection_id": CALL_ID,
        "server_url": "https://mcp.example.com/mcp", "arguments_available": False, "result_available": False,
        "observed_at": "2026-10-30T00:00:00+00:00",
    }], "limit": 50, "offset": 0, "has_more": False, "incomplete": True})
    assert page.incomplete
    tool = page.items[0]
    assert tool.status.value == "unknown" and tool.source == "external_mcp"
    assert tool.server_url == "https://mcp.example.com/mcp"
    assert tool.started_at is None and tool.observed_at is not None
    assert tool.arguments_available is False and tool.result_available is False
    assert tool.arguments is None


@pytest.mark.parametrize("timeout", [0, 4.5, 60])
def test_outbound_greeting_wait_request(client, transport, timeout):
    transport.post.return_value = {**PHONE_CALL_DICT, "outbound_greeting_wait_seconds": timeout}
    result = client._calls.place(to_number="+15551234567", mode=CallMode.HOSTED_AGENT,
                                 reason="Confirm an appointment.", outbound_greeting_wait_seconds=timeout)
    assert transport.post.call_args.kwargs["json"]["outbound_greeting_wait_seconds"] == timeout
    assert not hasattr(result, "outbound_greeting_wait_seconds")


@pytest.mark.parametrize("fields", [{}, {"outbound_greeting_wait_seconds": None}])
def test_outbound_greeting_wait_legacy_response(fields):
    assert not hasattr(PhoneCall._from_dict({**PHONE_CALL_DICT, **fields}), "outbound_greeting_wait_seconds")


@pytest.mark.parametrize("timeout", [float("nan"), float("inf"), -float("inf")])
def test_nonfinite_opening_timeout_rejected_before_http(client, transport, timeout):
    with pytest.raises(ValueError, match="must be finite"):
        client._calls.place(to_number="+15551234567", mode=CallMode.HOSTED_AGENT,
                            reason="Confirm an appointment.", outbound_greeting_wait_seconds=timeout)
    transport.post.assert_not_called()


def test_place_sends_caller_id_and_parses_it_back(client, transport):
    transport.post.return_value = {**PHONE_CALL_DICT, "caller_id": "+14155550102"}

    call = client._calls.place(
        to_number="+15551234567",
        from_number="+18335794607",
        caller_id="+14155550102",
    )

    transport.post.assert_called_once_with(
        "/place-call",
        json={
            "to_number": "+15551234567",
            "origination": "dedicated_number",
            "mode": "client_websocket",
            "from_number": "+18335794607",
            "caller_id": "+14155550102",
        },
    )
    assert call.caller_id == "+14155550102"
    # The line the call ran on is unchanged.
    assert call.local_phone_number == "+18335794607"


def test_place_omits_caller_id_when_not_given(client, transport):
    transport.post.return_value = PHONE_CALL_DICT

    client._calls.place(to_number="+15551234567", from_number="+18335794607")

    assert "caller_id" not in transport.post.call_args.kwargs["json"]


@pytest.mark.parametrize("fields", [{}, {"caller_id": None}])
def test_call_without_caller_id_reads_as_none(fields):
    """A missing or null caller ID means the call presented the line's number."""
    assert PhoneCall._from_dict({**PHONE_CALL_DICT, **fields}).caller_id is None


def test_positional_rate_limit_still_binds_after_caller_id():
    """caller_id is keyword-only, so the positional slot after connections stays rate_limit."""
    base = PhoneCall._from_dict(PHONE_CALL_DICT)
    positional = [
        base.id,
        base.local_phone_number,
        base.remote_phone_number,
        base.direction,
        base.status,
        base.client_websocket_url,
        base.use_inkbox_tts,
        base.use_inkbox_stt,
        base.hangup_reason,
        base.started_at,
        base.ended_at,
        base.created_at,
        base.updated_at,
        base.is_blocked,
        base.origin,
        base.mode,
        base.reason,
        base.hosted_agent_authority_mode,
        base.voicemail_detection,
        base.on_voicemail,
        base.post_call_action_items,
        base.forwardings,
        base.connections,
    ]
    rate_limit = RateLimitInfo._from_dict(RATE_LIMIT_INFO_DICT)

    call = PhoneCallWithRateLimit(*positional, rate_limit)

    assert call.rate_limit is rate_limit
    assert call.caller_id is None
    assert PhoneCall(*positional).caller_id is None


def test_place_response_keeps_caller_id_and_rate_limit():
    """The place-call parser carries both the caller ID and the rate limit."""
    call = PhoneCallWithRateLimit._from_dict(
        {**PHONE_CALL_DICT, "caller_id": "+15551230000", "rate_limit": RATE_LIMIT_INFO_DICT}
    )

    assert call.caller_id == "+15551230000"
    assert call.rate_limit.calls_limit == RATE_LIMIT_INFO_DICT["calls_limit"]
