"""
sdk/python/tests/test_agent_identity.py

Tests for AgentIdentity convenience methods.
"""

import pytest
from types import SimpleNamespace
from unittest.mock import MagicMock, patch
from uuid import UUID

from sample_data_identities import IDENTITY_DETAIL_DICT
from sample_data_mail import MESSAGE_DETAIL_DICT, THREAD_DETAIL_DICT

from inkbox.agent_identity import AgentIdentity
from inkbox.identities.types import _AgentIdentityData
from inkbox.mail.exceptions import InkboxError
from inkbox.mail.types import ForwardMode, MessageDetail, ThreadDetail
from inkbox.phone.types import (
    CallMode,
    CallOrigin,
    IncomingCallAction,
    IncomingCallActionConfig,
    OnScreener,
    OnVoicemail,
    PhoneCall,
    PhoneCallWithRateLimit,
    HostedAgentToolInvocationPage,
    PhoneTranscript,
    TextConversationUpdateResult,
    TextMessage,
)


def _identity_with_mailbox():
    """Return an AgentIdentity backed by a mock Inkbox client."""
    data = _AgentIdentityData._from_dict(IDENTITY_DETAIL_DICT)
    inkbox = MagicMock()
    return AgentIdentity(data, inkbox), inkbox


def _identity_without_mailbox():
    """Return an AgentIdentity with no mailbox assigned."""
    detail = {**IDENTITY_DETAIL_DICT, "mailbox": None}
    data = _AgentIdentityData._from_dict(detail)
    inkbox = MagicMock()
    return AgentIdentity(data, inkbox), inkbox


def _identity_without_phone():
    """Return an AgentIdentity with no phone number assigned."""
    detail = {**IDENTITY_DETAIL_DICT, "phone_number": None}
    data = _AgentIdentityData._from_dict(detail)
    inkbox = MagicMock()
    return AgentIdentity(data, inkbox), inkbox


def test_a2a_client_inherits_parent_request_timeout():
    identity, inkbox = _identity_with_mailbox()
    inkbox._api_key = "ApiKey_secret"
    inkbox._base_url = "https://inkbox.ai"
    inkbox._timeout = 7.25
    inkbox.whoami.return_value = SimpleNamespace(
        auth_type="api_key",
        auth_subtype="api_key.agent_scoped.claimed",
        scope=f"agent_identity:{identity.id}",
    )

    with patch("inkbox.agent_identity.A2AClient") as client_class:
        identity.a2a_client()

    client_class.assert_called_once_with(
        api_key="ApiKey_secret",
        platform_base_url="https://inkbox.ai",
        timeout=7.25,
    )


def test_a2a_client_accepts_an_unclaimed_agent_key():
    identity, inkbox = _identity_with_mailbox()
    inkbox.whoami.return_value = SimpleNamespace(
        auth_type="api_key",
        auth_subtype="api_key.agent_scoped.unclaimed",
        scope=f"agent_identity:{identity.id}",
    )

    with patch("inkbox.agent_identity.A2AClient") as client_class:
        assert identity.a2a_client() is client_class.return_value


@pytest.mark.parametrize(
    "auth_subtype,scope",
    [
        ("api_key.admin_scoped", "organization:org-1"),
        ("api_key.agent_scoped.claimed", "agent_identity:another-identity"),
    ],
)
def test_a2a_client_rejects_keys_that_are_not_this_identity(auth_subtype, scope):
    identity, inkbox = _identity_with_mailbox()
    inkbox.whoami.return_value = SimpleNamespace(
        auth_type="api_key",
        auth_subtype=auth_subtype,
        scope=scope,
    )

    with pytest.raises(InkboxError, match="this identity's agent-scoped API key"):
        identity.a2a_client()


def test_a2a_set_accept_unclaimed_callers_sends_exact_setting():
    identity, inkbox = _identity_with_mailbox()

    identity.a2a_set_accept_unclaimed_callers(True)

    inkbox._a2a.update_settings.assert_called_once_with(
        identity.agent_handle,
        accept_unclaimed_callers=True,
    )


def test_a2a_human_contact_methods_delegate_with_exact_arguments():
    identity, inkbox = _identity_with_mailbox()
    contact_id = UUID("33333333-3333-3333-3333-333333333333")

    listed = identity.a2a_list_human_contacts()
    requested = identity.a2a_request_human_contact("user_123")
    identity.a2a_remove_human_contact(contact_id)

    assert listed is inkbox._a2a.human_contacts.return_value
    assert requested is inkbox._a2a.request_human_contact.return_value
    inkbox._a2a.human_contacts.assert_called_once_with(identity.agent_handle)
    inkbox._a2a.request_human_contact.assert_called_once_with(
        identity.agent_handle,
        user_id="user_123",
    )
    inkbox._a2a.remove_human_contact.assert_called_once_with(
        identity.agent_handle,
        str(contact_id),
    )


def test_a2a_update_context_delegates_with_exact_name():
    identity, inkbox = _identity_with_mailbox()
    context_id = UUID("22222222-2222-2222-2222-222222222222")

    identity.a2a_update_context(context_id, name="Analyse Überprüfung")

    inkbox._a2a.update_context.assert_called_once_with(
        identity.agent_handle,
        str(context_id),
        name="Analyse Überprüfung",
    )


class TestAgentIdentityGetMessage:
    def test_get_message_returns_message_detail(self):
        identity, inkbox = _identity_with_mailbox()
        message_id = MESSAGE_DETAIL_DICT["id"]
        inkbox._messages.get.return_value = MessageDetail._from_dict(MESSAGE_DETAIL_DICT)

        result = identity.get_message(message_id)

        inkbox._messages.get.assert_called_once_with("sales-agent@inkbox.ai", message_id)
        assert isinstance(result, MessageDetail)
        assert str(result.id) == message_id
        assert result.body_text == "Hi there, this is a test message body."

    def test_get_message_requires_mailbox(self):
        identity, _ = _identity_without_mailbox()

        with pytest.raises(InkboxError, match="has no mailbox"):
            identity.get_message("bbbb2222-0000-0000-0000-000000000001")


class TestAgentIdentityMarkEmailsUnread:
    def test_mark_emails_unread_delegates_per_message(self):
        identity, inkbox = _identity_with_mailbox()

        identity.mark_emails_unread(["msg-1", "msg-2"])

        assert inkbox._messages.mark_unread.call_count == 2
        inkbox._messages.mark_unread.assert_any_call("sales-agent@inkbox.ai", "msg-1")
        inkbox._messages.mark_unread.assert_any_call("sales-agent@inkbox.ai", "msg-2")

    def test_mark_emails_unread_requires_mailbox(self):
        identity, _ = _identity_without_mailbox()

        with pytest.raises(InkboxError, match="has no mailbox"):
            identity.mark_emails_unread(["msg-1"])


class TestAgentIdentityForwardEmail:
    def test_forward_email_delegates_to_messages_resource(self):
        identity, inkbox = _identity_with_mailbox()
        inkbox._messages.forward.return_value = MagicMock()

        identity.forward_email(
            "bbbb2222-0000-0000-0000-000000000001",
            to=["fwd@example.com"],
            mode=ForwardMode.WRAPPED,
            subject="Fwd: see this",
            body_text="FYI",
            include_original_attachments=False,
        )

        inkbox._messages.forward.assert_called_once_with(
            "sales-agent@inkbox.ai",
            "bbbb2222-0000-0000-0000-000000000001",
            to=["fwd@example.com"],
            cc=None,
            bcc=None,
            mode=ForwardMode.WRAPPED,
            subject="Fwd: see this",
            body_text="FYI",
            body_html=None,
            additional_attachments=None,
            include_original_attachments=False,
            reply_to=None,
            track_opens=False,
            idempotency_key=None,
        )

    def test_forward_email_requires_mailbox(self):
        identity, _ = _identity_without_mailbox()

        with pytest.raises(InkboxError, match="has no mailbox"):
            identity.forward_email(
                "bbbb2222-0000-0000-0000-000000000001",
                to=["fwd@example.com"],
            )


class TestAgentIdentityGetThread:
    def test_get_thread_returns_thread_detail(self):
        identity, inkbox = _identity_with_mailbox()
        thread_id = THREAD_DETAIL_DICT["id"]
        inkbox._threads.get.return_value = ThreadDetail._from_dict(THREAD_DETAIL_DICT)

        result = identity.get_thread(thread_id)

        inkbox._threads.get.assert_called_once_with("sales-agent@inkbox.ai", thread_id)
        assert isinstance(result, ThreadDetail)
        assert str(result.id) == thread_id
        assert len(result.messages) == 1

    def test_get_thread_requires_mailbox(self):
        identity, _ = _identity_without_mailbox()

        with pytest.raises(InkboxError, match="has no mailbox"):
            identity.get_thread("eeee5555-0000-0000-0000-000000000001")


PHONE_NUMBER_ID = UUID("bbbb2222-0000-0000-0000-000000000001")
IDENTITY_UUID = UUID("eeee5555-0000-0000-0000-000000000001")
CALL_ID = "bbbb2222-0000-0000-0000-000000000001"


class TestAgentIdentitySendText:
    def test_send_text_delegates_to_texts_resource(self):
        identity, inkbox = _identity_with_mailbox()
        inkbox._texts.send.return_value = MagicMock(spec=TextMessage)

        identity.send_text(to="+15551234567", text="Hello!")

        inkbox._texts.send.assert_called_once_with(
            PHONE_NUMBER_ID, to="+15551234567", text="Hello!",
        )

    def test_send_text_can_reply_to_conversation(self):
        identity, inkbox = _identity_with_mailbox()
        inkbox._texts.send.return_value = MagicMock(spec=TextMessage)
        conv_id = UUID("eeee1111-0000-0000-0000-0000000000fa")

        identity.send_text(conversation_id=conv_id, text="Reply all")

        inkbox._texts.send.assert_called_once_with(
            PHONE_NUMBER_ID, conversation_id=conv_id, text="Reply all",
        )

    def test_send_text_passes_voice_note_options_only_when_set(self):
        identity, inkbox = _identity_with_mailbox()
        inkbox._texts.send.return_value = MagicMock(spec=TextMessage)

        identity.send_text(to="+15551234567", text="Hello!", send_as_voice_note=True, fallback_to_text=False)

        inkbox._texts.send.assert_called_once_with(
            PHONE_NUMBER_ID, to="+15551234567", text="Hello!",
            send_as_voice_note=True, fallback_to_text=False,
        )

    def test_send_text_requires_phone(self):
        identity, _ = _identity_without_phone()

        with pytest.raises(InkboxError, match="no phone number assigned"):
            identity.send_text(to="+15551234567", text="Hello!")


class TestAgentIdentityMarkTextRead:
    def test_mark_text_read_delegates_to_texts_resource(self):
        identity, inkbox = _identity_with_mailbox()
        inkbox._texts.update.return_value = MagicMock(spec=TextMessage)

        identity.mark_text_read("txt-1")

        inkbox._texts.update.assert_called_once_with(
            PHONE_NUMBER_ID, "txt-1", is_read=True,
        )

    def test_mark_text_read_requires_phone(self):
        identity, _ = _identity_without_phone()

        with pytest.raises(InkboxError, match="no phone number assigned"):
            identity.mark_text_read("txt-1")


class TestAgentIdentityMarkTextConversationRead:
    def test_mark_text_conversation_read_delegates_to_texts_resource(self):
        identity, inkbox = _identity_with_mailbox()
        inkbox._texts.update_conversation.return_value = TextConversationUpdateResult(
            remote_phone_number="+15551234567",
            conversation_id=None,
            is_read=True,
            updated_count=3,
        )

        result = identity.mark_text_conversation_read("+15551234567")

        inkbox._texts.update_conversation.assert_called_once_with(
            PHONE_NUMBER_ID, "+15551234567", is_read=True,
        )
        assert result.updated_count == 3

    def test_mark_text_conversation_read_requires_phone(self):
        identity, _ = _identity_without_phone()

        with pytest.raises(InkboxError, match="no phone number assigned"):
            identity.mark_text_conversation_read("+15551234567")


class TestAgentIdentityPlaceCall:
    def test_place_call_dedicated_uses_own_number(self):
        identity, inkbox = _identity_with_mailbox()
        inkbox._calls.place.return_value = MagicMock(spec=PhoneCallWithRateLimit)

        result = identity.place_call(
            to_number="+15551234567",
            client_websocket_url="wss://agent.example.com/ws",
        )

        inkbox._calls.place.assert_called_once_with(
            to_number="+15551234567",
            origination=CallOrigin.DEDICATED_NUMBER,
            from_number="+18335794607",
            client_websocket_url="wss://agent.example.com/ws",
            mode=CallMode.CLIENT_WEBSOCKET,
            reason=None,
        )
        assert result is inkbox._calls.place.return_value

    def test_place_call_dedicated_string_origination(self):
        # A raw "dedicated_number" string takes the same dedicated path.
        identity, inkbox = _identity_with_mailbox()
        inkbox._calls.place.return_value = MagicMock(spec=PhoneCallWithRateLimit)

        identity.place_call(to_number="+15551234567", origination="dedicated_number")

        inkbox._calls.place.assert_called_once_with(
            to_number="+15551234567",
            origination="dedicated_number",
            from_number="+18335794607",
            client_websocket_url=None,
            mode=CallMode.CLIENT_WEBSOCKET,
            reason=None,
        )

    def test_place_call_dedicated_requires_phone(self):
        identity, _ = _identity_without_phone()

        with pytest.raises(InkboxError, match="no phone number assigned"):
            identity.place_call(to_number="+15551234567")

    def test_place_call_shared_scopes_by_identity_id(self):
        identity, inkbox = _identity_with_mailbox()
        inkbox._calls.place.return_value = MagicMock(spec=PhoneCallWithRateLimit)

        identity.place_call(
            to_number="+15551234567",
            origination=CallOrigin.SHARED_IMESSAGE_NUMBER,
            client_websocket_url="wss://agent.example.com/ws",
        )

        # Shared origination sends the identity id and no from_number.
        inkbox._calls.place.assert_called_once_with(
            to_number="+15551234567",
            origination=CallOrigin.SHARED_IMESSAGE_NUMBER,
            agent_identity_id=IDENTITY_UUID,
            client_websocket_url="wss://agent.example.com/ws",
            mode=CallMode.CLIENT_WEBSOCKET,
            reason=None,
        )

    def test_place_call_shared_does_not_require_phone(self):
        # Shared-number calls work for identities with no dedicated number.
        identity, inkbox = _identity_without_phone()
        inkbox._calls.place.return_value = MagicMock(spec=PhoneCallWithRateLimit)

        identity.place_call(
            to_number="+15551234567",
            origination=CallOrigin.SHARED_IMESSAGE_NUMBER,
        )

        inkbox._calls.place.assert_called_once_with(
            to_number="+15551234567",
            origination=CallOrigin.SHARED_IMESSAGE_NUMBER,
            agent_identity_id=IDENTITY_UUID,
            client_websocket_url=None,
            mode=CallMode.CLIENT_WEBSOCKET,
            reason=None,
        )

    def test_place_call_forwards_voicemail_detection_when_set(self):
        identity, inkbox = _identity_with_mailbox()
        inkbox._calls.place.return_value = MagicMock(spec=PhoneCallWithRateLimit)

        identity.place_call(
            to_number="+15551234567",
            voicemail_detection="disabled",
        )

        inkbox._calls.place.assert_called_once_with(
            to_number="+15551234567",
            origination=CallOrigin.DEDICATED_NUMBER,
            from_number="+18335794607",
            client_websocket_url=None,
            mode=CallMode.CLIENT_WEBSOCKET,
            reason=None,
            voicemail_detection="disabled",
        )

    def test_place_call_forwards_on_voicemail_and_message_dedicated(self):
        identity, inkbox = _identity_with_mailbox()
        inkbox._calls.place.return_value = MagicMock(spec=PhoneCallWithRateLimit)

        identity.place_call(
            to_number="+15551234567",
            mode=CallMode.HOSTED_AGENT,
            reason="Confirm the appointment.",
            on_voicemail=OnVoicemail.LEAVE_MESSAGE,
            voicemail_message="Please call us back.",
        )

        inkbox._calls.place.assert_called_once_with(
            to_number="+15551234567",
            origination=CallOrigin.DEDICATED_NUMBER,
            from_number="+18335794607",
            client_websocket_url=None,
            mode=CallMode.HOSTED_AGENT,
            reason="Confirm the appointment.",
            on_voicemail=OnVoicemail.LEAVE_MESSAGE,
            voicemail_message="Please call us back.",
        )

    def test_place_call_forwards_on_voicemail_shared(self):
        # The iMessage branch forwards the same options without from_number.
        identity, inkbox = _identity_without_phone()
        inkbox._calls.place.return_value = MagicMock(spec=PhoneCallWithRateLimit)

        identity.place_call(
            to_number="+15551234567",
            origination=CallOrigin.SHARED_IMESSAGE_NUMBER,
            on_voicemail="hang_up",
        )

        inkbox._calls.place.assert_called_once_with(
            to_number="+15551234567",
            origination=CallOrigin.SHARED_IMESSAGE_NUMBER,
            agent_identity_id=IDENTITY_UUID,
            client_websocket_url=None,
            mode=CallMode.CLIENT_WEBSOCKET,
            reason=None,
            on_voicemail="hang_up",
        )

    def test_place_call_forwards_on_screener_dedicated(self):
        identity, inkbox = _identity_with_mailbox()
        inkbox._calls.place.return_value = MagicMock(spec=PhoneCallWithRateLimit)

        identity.place_call(
            to_number="+15551234567",
            mode=CallMode.HOSTED_AGENT,
            reason="Confirm the appointment.",
            on_voicemail=OnVoicemail.HANG_UP,
            on_screener=OnScreener.HANG_UP,
        )

        inkbox._calls.place.assert_called_once_with(
            to_number="+15551234567",
            origination=CallOrigin.DEDICATED_NUMBER,
            from_number="+18335794607",
            client_websocket_url=None,
            mode=CallMode.HOSTED_AGENT,
            reason="Confirm the appointment.",
            on_voicemail=OnVoicemail.HANG_UP,
            on_screener=OnScreener.HANG_UP,
        )

    def test_place_call_forwards_on_screener_shared(self):
        # The iMessage branch forwards the same option without from_number.
        identity, inkbox = _identity_without_phone()
        inkbox._calls.place.return_value = MagicMock(spec=PhoneCallWithRateLimit)

        identity.place_call(
            to_number="+15551234567",
            origination=CallOrigin.SHARED_IMESSAGE_NUMBER,
            mode=CallMode.HOSTED_AGENT,
            reason="Confirm the appointment.",
            on_voicemail="hang_up",
            on_screener="hang_up",
        )

        inkbox._calls.place.assert_called_once_with(
            to_number="+15551234567",
            origination=CallOrigin.SHARED_IMESSAGE_NUMBER,
            agent_identity_id=IDENTITY_UUID,
            client_websocket_url=None,
            mode=CallMode.HOSTED_AGENT,
            reason="Confirm the appointment.",
            on_voicemail="hang_up",
            on_screener="hang_up",
        )


class TestAgentIdentityListCalls:
    def test_list_calls_scopes_to_identity_with_defaults(self):
        identity, inkbox = _identity_with_mailbox()
        inkbox._calls.list.return_value = [MagicMock(spec=PhoneCall)]

        result = identity.list_calls()

        inkbox._calls.list.assert_called_once_with(
            agent_identity_id=IDENTITY_UUID,
            limit=50,
            offset=0,
            is_blocked=None,
            start_datetime=None,
            end_datetime=None,
            tz=None,
        )
        assert result is inkbox._calls.list.return_value

    def test_list_calls_forwards_filters(self):
        identity, inkbox = _identity_with_mailbox()
        inkbox._calls.list.return_value = []

        identity.list_calls(limit=10, offset=20, is_blocked=True)

        inkbox._calls.list.assert_called_once_with(
            agent_identity_id=IDENTITY_UUID,
            limit=10,
            offset=20,
            is_blocked=True,
            start_datetime=None,
            end_datetime=None,
            tz=None,
        )


class TestAgentIdentityListTranscripts:
    def test_list_transcripts_delegates_to_calls_resource(self):
        identity, inkbox = _identity_with_mailbox()
        inkbox._calls.transcripts.return_value = [MagicMock(spec=PhoneTranscript)]

        result = identity.list_transcripts(CALL_ID)

        inkbox._calls.transcripts.assert_called_once_with(CALL_ID)
        assert result is inkbox._calls.transcripts.return_value


class TestAgentIdentityListToolInvocations:
    def test_delegates_to_calls_resource(self):
        identity, inkbox = _identity_with_mailbox()
        inkbox._calls.tool_invocations.return_value = MagicMock(
            spec=HostedAgentToolInvocationPage
        )

        result = identity.list_tool_invocations(CALL_ID, limit=10, offset=20)

        inkbox._calls.tool_invocations.assert_called_once_with(
            CALL_ID,
            limit=10,
            offset=20,
        )
        assert result is inkbox._calls.tool_invocations.return_value


class TestAgentIdentityIncomingCallAction:
    def test_get_scopes_to_identity(self):
        identity, inkbox = _identity_with_mailbox()
        inkbox._incoming_call_action.get.return_value = MagicMock(
            spec=IncomingCallActionConfig
        )

        result = identity.get_incoming_call_action()

        inkbox._incoming_call_action.get.assert_called_once_with(
            agent_identity_id=IDENTITY_UUID,
        )
        assert result is inkbox._incoming_call_action.get.return_value

    def test_set_forwards_all_fields(self):
        identity, inkbox = _identity_with_mailbox()
        inkbox._incoming_call_action.set.return_value = MagicMock(
            spec=IncomingCallActionConfig
        )

        result = identity.set_incoming_call_action(
            incoming_call_action=IncomingCallAction.WEBHOOK,
            client_websocket_url="wss://agent.example.com/ws",
            incoming_call_webhook_url="https://hooks.example.com/incoming-call",
        )

        inkbox._incoming_call_action.set.assert_called_once_with(
            incoming_call_action=IncomingCallAction.WEBHOOK,
            agent_identity_id=IDENTITY_UUID,
            client_websocket_url="wss://agent.example.com/ws",
            incoming_call_webhook_url="https://hooks.example.com/incoming-call",
        )
        assert result is inkbox._incoming_call_action.set.return_value

    def test_set_minimal_forwards_none_optionals(self):
        # The delegator always passes the optionals; the resource drops Nones.
        identity, inkbox = _identity_with_mailbox()
        inkbox._incoming_call_action.set.return_value = MagicMock(
            spec=IncomingCallActionConfig
        )

        identity.set_incoming_call_action(incoming_call_action="auto_reject")

        inkbox._incoming_call_action.set.assert_called_once_with(
            incoming_call_action="auto_reject",
            agent_identity_id=IDENTITY_UUID,
            client_websocket_url=None,
            incoming_call_webhook_url=None,
        )


class TestAgentIdentityProvisionPhoneNumber:
    def test_forwards_country_and_state(self) -> None:
        identity, inkbox = _identity_without_phone()
        inkbox._ids_resource.get.return_value = _AgentIdentityData._from_dict(
            IDENTITY_DETAIL_DICT
        )

        identity.provision_phone_number(state="ON", country="CA")

        inkbox._numbers.provision.assert_called_once_with(
            agent_handle=identity.agent_handle,
            type=None,
            state="ON",
            country="CA",
            area_code=None,
            sender_id=None,
        )

    def test_country_defaults_to_none(self) -> None:
        identity, inkbox = _identity_without_phone()
        inkbox._ids_resource.get.return_value = _AgentIdentityData._from_dict(
            IDENTITY_DETAIL_DICT
        )

        identity.provision_phone_number()

        inkbox._numbers.provision.assert_called_once_with(
            agent_handle=identity.agent_handle,
            type=None,
            state=None,
            country=None,
            area_code=None,
            sender_id=None,
        )

    def test_forwards_area_code(self) -> None:
        identity, inkbox = _identity_without_phone()
        inkbox._ids_resource.get.return_value = _AgentIdentityData._from_dict(
            IDENTITY_DETAIL_DICT
        )

        identity.provision_phone_number(country="US", area_code="415")

        inkbox._numbers.provision.assert_called_once_with(
            agent_handle=identity.agent_handle,
            type=None,
            state=None,
            country="US",
            area_code="415",
            sender_id=None,
        )

    def test_provision_uk_defaults_type_to_none(self) -> None:
        identity, inkbox = _identity_without_phone()
        inkbox._ids_resource.get.return_value = _AgentIdentityData._from_dict(
            IDENTITY_DETAIL_DICT
        )

        identity.provision_phone_number(country="GB", area_code="741")

        inkbox._numbers.provision.assert_called_once_with(
            agent_handle=identity.agent_handle,
            type=None,
            state=None,
            country="GB",
            area_code="741",
            sender_id=None,
        )

    def test_provision_passes_sender_id(self) -> None:
        identity, inkbox = _identity_without_phone()
        inkbox._ids_resource.get.return_value = _AgentIdentityData._from_dict(
            IDENTITY_DETAIL_DICT
        )

        identity.provision_phone_number(sender_id="3f6c1b2e-5a4d-4e8f-9b7a-2c1d0e9f8a71")

        inkbox._numbers.provision.assert_called_once_with(
            agent_handle=identity.agent_handle,
            type=None,
            state=None,
            country=None,
            area_code=None,
            sender_id="3f6c1b2e-5a4d-4e8f-9b7a-2c1d0e9f8a71",
        )


class TestAgentIdentityUpdate:
    @pytest.mark.parametrize("handle", ["new-handle", "sales-agent", None])
    def test_update_rejects_handle_before_http(self, handle):
        identity, inkbox = _identity_with_mailbox()
        with pytest.raises(TypeError, match="new_handle"):
            identity.update(new_handle=handle)
        inkbox._ids_resource.update.assert_not_called()

    def test_profile_update_uses_detailed_response(self):
        identity, inkbox = _identity_with_mailbox()
        updated = {**IDENTITY_DETAIL_DICT, "display_name": "New Display"}
        inkbox._ids_resource.update.return_value = _AgentIdentityData._from_dict(updated)

        identity.update(display_name="New Display")

        inkbox._ids_resource.get.assert_not_called()
        assert identity.display_name == "New Display"
        assert identity.agent_handle == IDENTITY_DETAIL_DICT["agent_handle"]
        assert identity.tunnel.tunnel_name == IDENTITY_DETAIL_DICT["tunnel"]["tunnel_name"]
        assert identity.mailbox.email_address == IDENTITY_DETAIL_DICT["mailbox"]["email_address"]

    def test_number_claim_uses_detailed_response(self):
        identity, inkbox = _identity_with_mailbox()
        inkbox._ids_resource.update.return_value = _AgentIdentityData._from_dict(
            IDENTITY_DETAIL_DICT
        )

        identity.update(
            claim_imessage_number=True,
            idempotency_key="claim-sales-line",
        )

        inkbox._ids_resource.update.assert_called_once_with(
            "sales-agent",
            claim_imessage_number=True,
            idempotency_key="claim-sales-line",
        )
        inkbox._ids_resource.get.assert_not_called()
        assert identity.imessage_number is not None

    def test_explicit_null_detach_uses_detailed_response(self):
        identity, inkbox = _identity_with_mailbox()
        shared_detail = {**IDENTITY_DETAIL_DICT, "imessage_number": None}
        inkbox._ids_resource.update.return_value = _AgentIdentityData._from_dict(
            shared_detail
        )

        identity.update(imessage_number_id=None)

        inkbox._ids_resource.update.assert_called_once_with(
            "sales-agent", imessage_number_id=None
        )
        inkbox._ids_resource.get.assert_not_called()
        assert identity.imessage_number is None

    def test_disabling_imessage_uses_detailed_response(self):
        identity, inkbox = _identity_with_mailbox()
        shared_detail = {
            **IDENTITY_DETAIL_DICT,
            "imessage_enabled": False,
            "imessage_number": None,
        }
        inkbox._ids_resource.update.return_value = _AgentIdentityData._from_dict(
            shared_detail
        )

        identity.update(imessage_enabled=False)

        inkbox._ids_resource.get.assert_not_called()
        assert identity.imessage_number is None


@pytest.mark.parametrize("origin", list(CallOrigin))
@pytest.mark.parametrize("timeout", [0, 4.5])
def test_identity_forwards_outbound_greeting_wait(origin, timeout):
    identity, client = _identity_with_mailbox()
    identity.place_call(to_number="+15551234567", origination=origin,
                        mode=CallMode.HOSTED_AGENT, reason="Confirm an appointment.",
                        outbound_greeting_wait_seconds=timeout)
    assert client._calls.place.call_args.kwargs["outbound_greeting_wait_seconds"] == timeout


@pytest.mark.parametrize("origin", list(CallOrigin))
def test_identity_forwards_caller_id(origin):
    identity, client = _identity_with_mailbox()
    identity.place_call(to_number="+15551234567", origination=origin,
                        caller_id="+14155550102")
    assert client._calls.place.call_args.kwargs["caller_id"] == "+14155550102"


@pytest.mark.parametrize("origin", list(CallOrigin))
def test_identity_omits_caller_id_when_not_given(origin):
    identity, client = _identity_with_mailbox()
    identity.place_call(to_number="+15551234567", origination=origin)
    assert "caller_id" not in client._calls.place.call_args.kwargs
