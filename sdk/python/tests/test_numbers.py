"""
sdk/python/tests/test_numbers.py

Tests for PhoneNumbersResource.
"""

from datetime import UTC, datetime
from unittest.mock import MagicMock
from uuid import UUID

from conftest import FakeHttpTransport
from sample_data import PHONE_NUMBER_DICT, PHONE_TRANSCRIPT_DICT

from inkbox import Inkbox
from inkbox.mail.types import FilterMode
from inkbox.phone.resources.numbers import PhoneNumbersResource
from inkbox.phone.types import PhoneNumber, SenderStatus, SmsStatus


def test_phone_number_preserves_existing_direct_constructor():
    timestamp = datetime.now(UTC)

    number = PhoneNumber(
        id=UUID("aaaa1111-0000-0000-0000-000000000001"),
        number="+18335794607",
        type="local",
        status="active",
        sms_status=SmsStatus.READY,
        incoming_call_action="auto_reject",
        client_websocket_url=None,
        incoming_call_webhook_url=None,
        filter_mode=FilterMode.BLACKLIST,
        created_at=timestamp,
        updated_at=timestamp,
    )

    assert number.forwarding_target_type is None
    assert number.forwarding_phone_number is None
    assert number.forwarding_sip_uri is None


class TestNumbersList:
    def test_returns_list_of_phone_numbers(self, client, transport):
        transport.get.return_value = [PHONE_NUMBER_DICT]

        numbers = client._numbers.list()

        transport.get.assert_called_once_with("/numbers")
        assert len(numbers) == 1
        assert numbers[0].number == "+18335794607"
        assert numbers[0].type == "local"
        assert numbers[0].status == "active"
        assert numbers[0].client_websocket_url is None

    def test_empty_list(self, client, transport):
        transport.get.return_value = []

        numbers = client._numbers.list()

        assert numbers == []


class TestNumbersGet:
    def test_returns_phone_number(self, client, transport):
        transport.get.return_value = PHONE_NUMBER_DICT
        uid = "aaaa1111-0000-0000-0000-000000000001"

        number = client._numbers.get(uid)

        transport.get.assert_called_once_with(f"/numbers/{uid}")
        assert number.id == UUID(uid)
        assert number.number == "+18335794607"
        assert number.incoming_call_action == "auto_reject"

    def test_parses_state_for_local_numbers(self, client, transport):
        transport.get.return_value = {
            **PHONE_NUMBER_DICT,
            "type": "local",
            "state": "NY",
        }
        uid = "aaaa1111-0000-0000-0000-000000000001"

        number = client._numbers.get(uid)

        assert number.state == "NY"


class TestNumbersUpdate:
    def test_update_forwarding_fields_with_explicit_clear(self, client, transport):
        updated = {
            **PHONE_NUMBER_DICT,
            "incoming_call_action": "forward",
            "forwarding_target_type": "phone",
            "forwarding_phone_number": "+14155550100",
            "forwarding_sip_uri": None,
        }
        transport.patch.return_value = updated
        uid = "aaaa1111-0000-0000-0000-000000000001"

        result = client._numbers.update(
            uid,
            incoming_call_action="forward",
            forwarding_target_type="phone",
            forwarding_phone_number="+14155550100",
            forwarding_sip_uri=None,
        )

        transport.patch.assert_called_once_with(
            f"/numbers/{uid}",
            json={
                "incoming_call_action": "forward",
                "forwarding_target_type": "phone",
                "forwarding_phone_number": "+14155550100",
                "forwarding_sip_uri": None,
            },
        )
        assert result.forwarding_phone_number == "+14155550100"

    def test_update_incoming_call_action(self, client, transport):
        updated = {**PHONE_NUMBER_DICT, "incoming_call_action": "webhook"}
        transport.patch.return_value = updated
        uid = "aaaa1111-0000-0000-0000-000000000001"

        result = client._numbers.update(uid, incoming_call_action="webhook")

        transport.patch.assert_called_once_with(
            f"/numbers/{uid}",
            json={"incoming_call_action": "webhook"},
        )
        assert result.incoming_call_action == "webhook"

    def test_update_multiple_fields(self, client, transport):
        updated = {
            **PHONE_NUMBER_DICT,
            "incoming_call_action": "webhook",
            "client_websocket_url": "wss://agent.example.com/ws",
            "incoming_call_webhook_url": "https://example.com/hook",
        }
        transport.patch.return_value = updated
        uid = "aaaa1111-0000-0000-0000-000000000001"

        result = client._numbers.update(
            uid,
            incoming_call_action="webhook",
            client_websocket_url="wss://agent.example.com/ws",
            incoming_call_webhook_url="https://example.com/hook",
        )

        transport.patch.assert_called_once_with(
            f"/numbers/{uid}",
            json={
                "incoming_call_action": "webhook",
                "client_websocket_url": "wss://agent.example.com/ws",
                "incoming_call_webhook_url": "https://example.com/hook",
            },
        )
        assert result.client_websocket_url == "wss://agent.example.com/ws"
        assert result.incoming_call_webhook_url == "https://example.com/hook"

    def test_omitted_fields_not_sent(self, client, transport):
        transport.patch.return_value = PHONE_NUMBER_DICT
        uid = "aaaa1111-0000-0000-0000-000000000001"

        client._numbers.update(uid, incoming_call_action="auto_reject")

        _, kwargs = transport.patch.call_args
        assert "client_websocket_url" not in kwargs["json"]
        assert "incoming_call_webhook_url" not in kwargs["json"]


class TestNumbersProvision:
    def test_provision_explicit_local(self, client, transport):
        transport.post.return_value = PHONE_NUMBER_DICT

        number = client._numbers.provision(agent_handle="sales-bot", type="local")

        transport.post.assert_called_once_with(
            "/numbers",
            json={"agent_handle": "sales-bot", "type": "local"},
        )
        assert number.type == "local"

    def test_provision_local_with_state(self, client, transport):
        local = {**PHONE_NUMBER_DICT, "type": "local", "number": "+12125551234"}
        transport.post.return_value = local

        number = client._numbers.provision(
            agent_handle="sales-bot", type="local", state="NY"
        )

        transport.post.assert_called_once_with(
            "/numbers",
            json={"agent_handle": "sales-bot", "type": "local", "state": "NY"},
        )
        assert number.type == "local"

    def test_provision_defaults_to_local(self, client, transport):
        transport.post.return_value = PHONE_NUMBER_DICT

        client._numbers.provision(agent_handle="sales-bot")

        _, kwargs = transport.post.call_args
        assert kwargs["json"]["type"] == "local"
        assert kwargs["json"]["agent_handle"] == "sales-bot"
        assert "country" not in kwargs["json"]

    def test_provision_canadian_number_sends_country(self, client, transport):
        transport.post.return_value = {
            **PHONE_NUMBER_DICT,
            "number": "+14165550123",
            "country": "CA",
            "state": "ON",
        }

        number = client._numbers.provision(
            agent_handle="sales-bot", state="ON", country="CA"
        )

        transport.post.assert_called_once_with(
            "/numbers",
            json={
                "agent_handle": "sales-bot",
                "type": "local",
                "state": "ON",
                "country": "CA",
            },
        )
        assert number.country == "CA"
        assert number.state == "ON"

    def test_provision_with_area_code(
        self, client: Inkbox, transport: FakeHttpTransport
    ) -> None:
        transport.post.return_value = {
            **PHONE_NUMBER_DICT,
            "number": "+14155550123",
            "country": "US",
            "state": "CA",
        }

        number = client._numbers.provision(
            agent_handle="sales-bot", country="US", area_code="415"
        )

        transport.post.assert_called_once_with(
            "/numbers",
            json={
                "agent_handle": "sales-bot",
                "type": "local",
                "country": "US",
                "area_code": "415",
            },
        )
        assert number.number == "+14155550123"

    def test_check_availability(
        self, client: Inkbox, transport: FakeHttpTransport
    ) -> None:
        transport.get.return_value = {
            "country": "CA",
            "area_code": "416",
            "available": True,
        }

        result = client._numbers.check_availability(area_code="416", country="CA")

        transport.get.assert_called_once_with(
            "/numbers/availability",
            params={"area_code": "416", "country": "CA"},
        )
        assert result.available is True
        assert result.area_code == "416"
        assert result.country == "CA"

    def test_provision_uk_mobile_defaults_type_and_parses_activation(
        self, client: PhoneNumbersResource, transport: MagicMock
    ) -> None:
        transport.post.return_value = {
            **PHONE_NUMBER_DICT,
            "number": "+447412345678",
            "type": "mobile",
            "country": "GB",
            "state": None,
            "status": "pending",
            "activation": {
                "state": "under_review",
                "requirements_status": "pending",
                "action_url": None,
                "deadline_at": "2026-12-10T00:00:00Z",
                "review_comment": None,
                "review_updated_at": None,
                "activated_at": None,
                "can_cancel": True,
            },
        }

        number = client._numbers.provision(
            agent_handle="uk-agent", country="GB", area_code="741"
        )

        transport.post.assert_called_once_with(
            "/numbers",
            json={
                "agent_handle": "uk-agent",
                "type": "mobile",
                "country": "GB",
                "area_code": "741",
            },
        )
        assert number.type == "mobile"
        assert number.country == "GB"
        assert number.status == "pending"
        assert number.activation is not None
        assert number.activation.state == "under_review"
        assert number.activation.can_cancel is True


class TestNumbersSenders:
    def test_list_filters_by_sender(self, client, transport):
        transport.get.return_value = [PHONE_NUMBER_DICT]

        client._numbers.list(sender_id="inkbox")

        transport.get.assert_called_once_with("/numbers", params={"sender_id": "inkbox"})

    def test_parses_sender_fields(self, client, transport):
        transport.get.return_value = {
            **PHONE_NUMBER_DICT,
            "sms_status": "pending",
            "sms_error_code": "sender_move_hold",
            "sender_id": "3f6c1b2e-5a4d-4e8f-9b7a-2c1d0e9f8a71",
            "sender_status": "approved",
            "sms_resumes_at": "2026-03-10T00:00:00Z",
        }

        number = client._numbers.get("aaaa1111-0000-0000-0000-000000000001")

        assert number.sender_id == "3f6c1b2e-5a4d-4e8f-9b7a-2c1d0e9f8a71"
        assert number.sender_status is SenderStatus.APPROVED
        assert number.sms_resumes_at == datetime(2026, 3, 10, tzinfo=UTC)

    def test_older_responses_leave_sender_fields_empty(self, client, transport):
        transport.get.return_value = PHONE_NUMBER_DICT

        number = client._numbers.get("aaaa1111-0000-0000-0000-000000000001")

        assert number.sender_id is None
        assert number.sender_status is None
        assert number.sms_resumes_at is None

    def test_provision_sends_sender_id(self, client, transport):
        transport.post.return_value = {**PHONE_NUMBER_DICT, "sender_id": "3f6c1b2e-5a4d-4e8f-9b7a-2c1d0e9f8a71"}

        number = client._numbers.provision(agent_handle="sales-bot", sender_id="3f6c1b2e-5a4d-4e8f-9b7a-2c1d0e9f8a71")

        transport.post.assert_called_once_with(
            "/numbers",
            json={"agent_handle": "sales-bot", "type": "local", "sender_id": "3f6c1b2e-5a4d-4e8f-9b7a-2c1d0e9f8a71"},
        )
        assert number.sender_id == "3f6c1b2e-5a4d-4e8f-9b7a-2c1d0e9f8a71"

    def test_check_availability_sends_sender_id_only_when_given(self, client, transport):
        transport.get.return_value = {"country": "US", "area_code": "415", "available": False}

        result = client._numbers.check_availability(
            area_code="415", sender_id="3f6c1b2e-5a4d-4e8f-9b7a-2c1d0e9f8a71"
        )

        transport.get.assert_called_once_with(
            "/numbers/availability",
            params={
                "area_code": "415",
                "country": "US",
                "sender_id": "3f6c1b2e-5a4d-4e8f-9b7a-2c1d0e9f8a71",
            },
        )
        assert result.available is False

        client._numbers.check_availability(area_code="415")
        assert transport.get.call_args.kwargs["params"] == {"area_code": "415", "country": "US"}

    def test_move_to_sender(self, client, transport):
        uid = "aaaa1111-0000-0000-0000-000000000001"
        transport.put.return_value = {
            **PHONE_NUMBER_DICT,
            "sender_id": "inkbox",
            "sms_resumes_at": "2026-03-10T00:00:00Z",
        }

        number = client._numbers.move_to_sender(uid, "inkbox")

        transport.put.assert_called_once_with(
            f"/numbers/{uid}/sender",
            json={"sender_id": "inkbox", "acknowledge_sms_pause": False},
        )
        assert number.sender_id == "inkbox"
        assert number.sms_resumes_at is not None

        client._numbers.move_to_sender(uid, "8d2e4f60-1c3b-4a5e-b7d9-0f1e2a3b4c5d", acknowledge_sms_pause=True)
        assert transport.put.call_args.kwargs["json"] == {
            "sender_id": "8d2e4f60-1c3b-4a5e-b7d9-0f1e2a3b4c5d",
            "acknowledge_sms_pause": True,
        }


    def test_move_to_sender_encodes_the_number_id(self, client, transport):
        transport.put.return_value = {**PHONE_NUMBER_DICT, "sender_id": "inkbox"}

        client._numbers.move_to_sender("a/b?c", "inkbox")

        assert transport.put.call_args.args[0] == "/numbers/a%2Fb%3Fc/sender"


class TestNumbersRelease:
    def test_release_deletes_by_id(self, client, transport):
        uid = "aaaa1111-0000-0000-0000-000000000001"

        client._numbers.release(uid)

        transport.delete.assert_called_once_with(f"/numbers/{uid}")

    def test_release_sends_expected_status_guard(self, client, transport):
        uid = "aaaa1111-0000-0000-0000-000000000001"

        client._numbers.release(uid, expected_status="pending")

        transport.delete.assert_called_once_with(
            f"/numbers/{uid}", params={"expected_status": "pending"}
        )


class TestNumbersSearchTranscripts:
    def test_search_with_query(self, client, transport):
        transport.get.return_value = [PHONE_TRANSCRIPT_DICT]
        uid = "aaaa1111-0000-0000-0000-000000000001"

        results = client._numbers.search_transcripts(uid, q="hello")

        transport.get.assert_called_once_with(
            f"/numbers/{uid}/search",
            params={"q": "hello", "party": None, "limit": 50},
        )
        assert len(results) == 1
        assert results[0].text == "Hello, how can I help you?"

    def test_search_with_party_and_limit(self, client, transport):
        transport.get.return_value = []
        uid = "aaaa1111-0000-0000-0000-000000000001"

        results = client._numbers.search_transcripts(
            uid, q="test", party="remote", limit=10
        )

        transport.get.assert_called_once_with(
            f"/numbers/{uid}/search",
            params={"q": "test", "party": "remote", "limit": 10},
        )
        assert results == []
