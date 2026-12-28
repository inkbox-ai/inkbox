"""
sdk/python/tests/test_hosted_agent.py

Tests for HostedAgentConfigResource and the hosted-agent identity delegators.
"""

from unittest.mock import MagicMock
from uuid import UUID

from inkbox.agent_identity import AgentIdentity
from inkbox.identities.types import _AgentIdentityData
import pytest

from inkbox.phone.types import (
    CallMode,
    CallOrigin,
    HostedAgentAuthorityMode,
    HostedAgentConfig,
)
from sample_data import HOSTED_AGENT_CONFIG_DICT
from sample_data_identities import IDENTITY_DETAIL_DICT


IDENTITY_ID = "eeee5555-0000-0000-0000-000000000001"


def test_oauth_authorization_contract(client, transport):
    resource = client._hosted_agent
    result = {"id": IDENTITY_ID, "status": "pending", "connect_url": "https://inkbox.ai/console/mcp-connections/oauth/connect"}
    transport.post.return_value = result
    assert resource.start_mcp_authorization(IDENTITY_ID, expected_version=3, idempotency_key="connect") == result
    transport.post.assert_called_with(f"/hosted-agent-config/mcp-servers/{IDENTITY_ID}/oauth/authorizations",
        json={"expected_version": 3}, headers={"Idempotency-Key": "connect"})
    transport.get.return_value = result
    assert resource.get_mcp_authorization(IDENTITY_ID, IDENTITY_ID) == result
    transport.get.assert_called_with(f"/hosted-agent-config/mcp-servers/{IDENTITY_ID}/oauth/authorizations/{IDENTITY_ID}")
    resource.cancel_mcp_authorization(IDENTITY_ID, IDENTITY_ID)
    transport.delete.assert_called_with(f"/hosted-agent-config/mcp-servers/{IDENTITY_ID}/oauth/authorizations/{IDENTITY_ID}")
    resource.disconnect_mcp_server(IDENTITY_ID, expected_version=3, idempotency_key="disconnect")
    transport.post.assert_called_with(f"/hosted-agent-config/mcp-servers/{IDENTITY_ID}/oauth/disconnect",
        json={"expected_version": 3}, headers={"Idempotency-Key": "disconnect"})


def test_mcp_patch_preserves_omission_and_explicit_grant_removal(client, transport):
    response = {"id": IDENTITY_ID, "agent_identity_id": IDENTITY_ID, "label": "Calendar",
                "url": "https://tools.example/mcp", "transport": "streamable_http", "auth": {"type": "bearer", "configured": True},
                "enabled": True, "allowed_tools": None, "context": {}, "config_version": 2, "preparation_status": "pending"}
    transport.patch.return_value = response
    client._hosted_agent.update_mcp_server(IDENTITY_ID, {"expected_version": 1, "label": "Calendar"})
    assert "auth" not in transport.patch.call_args.kwargs["json"]
    assert "allowed_tools" not in transport.patch.call_args.kwargs["json"]
    client._hosted_agent.update_mcp_server(IDENTITY_ID, {"expected_version": 2, "auth": {"type": "none"}, "allowed_tools": None})
    assert transport.patch.call_args.kwargs["json"] == {"expected_version": 2, "auth": {"type": "none"}, "allowed_tools": None}
    transport.post.return_value = {**response, "context": {"mode": "all"}}
    created = client._hosted_agent.create_mcp_server({"label": "Calendar", "url": "https://tools.example/mcp",
        "auth": {"type": "header", "header_name": "X-Example-Key", "value_prefix": "Token ", "token": "synthetic"},
        "context": {"mode": "all"}}, idempotency_key="stable-create")
    assert created.context == {"mode": "all"}
    assert transport.post.call_args.kwargs["json"]["context"] == {"mode": "all"}
    assert transport.post.call_args.kwargs["headers"] == {"Idempotency-Key": "stable-create"}
    assert transport.post.call_args.kwargs["json"]["auth"]["token"] == "synthetic"
    assert "synthetic" not in repr(created)


class TestHostedAgentGetConfig:
    def test_get_no_identity(self, client, transport):
        transport.get.return_value = HOSTED_AGENT_CONFIG_DICT

        cfg = client._hosted_agent.get_config()

        transport.get.assert_called_once_with("/hosted-agent-config", params={})
        assert isinstance(cfg, HostedAgentConfig)
        assert cfg.agent_identity_id == UUID(IDENTITY_ID)
        assert cfg.voice == "warm-voice"
        assert cfg.model == "fast-model"
        assert cfg.effective_voice == "warm-voice"
        assert cfg.effective_model == "fast-model"
        assert cfg.instructions == "Always offer to text a summary after the call."
        assert cfg.authority_mode is HostedAgentAuthorityMode.CONTACT_SCOPED

    def test_get_with_identity(self, client, transport):
        transport.get.return_value = HOSTED_AGENT_CONFIG_DICT

        client._hosted_agent.get_config(agent_identity_id=IDENTITY_ID)

        transport.get.assert_called_once_with(
            "/hosted-agent-config",
            params={"agent_identity_id": IDENTITY_ID},
        )

    def test_get_accepts_uuid_identity(self, client, transport):
        """UUID objects are stringified in the query params."""
        transport.get.return_value = HOSTED_AGENT_CONFIG_DICT

        client._hosted_agent.get_config(agent_identity_id=UUID(IDENTITY_ID))

        transport.get.assert_called_once_with(
            "/hosted-agent-config",
            params={"agent_identity_id": IDENTITY_ID},
        )

    def test_all_null_config_parses(self, client, transport):
        """A never-configured identity comes back with all fields null."""
        transport.get.return_value = {
            "agent_identity_id": IDENTITY_ID,
            "voice": None,
            "model": None,
            "effective_voice": "voice-default",
            "effective_model": "model-default",
            "instructions": None,
        }

        cfg = client._hosted_agent.get_config()

        assert cfg.voice is None
        assert cfg.model is None
        assert cfg.instructions is None

    def test_get_parses_answer_delay(self, client, transport):
        transport.get.return_value = {
            **HOSTED_AGENT_CONFIG_DICT,
            "answer_delay_seconds": 15,
        }

        assert client._hosted_agent.get_config().answer_delay_seconds == 15

    def test_missing_answer_delay_parses_as_none(self):
        """A response without the key reads as answering immediately."""
        legacy = {
            k: v
            for k, v in HOSTED_AGENT_CONFIG_DICT.items()
            if k != "answer_delay_seconds"
        }

        assert HostedAgentConfig._from_dict(legacy).answer_delay_seconds is None

    @pytest.mark.parametrize("minutes", [1, 45, None])
    def test_get_parses_silence_timeout(self, client, transport, minutes):
        transport.get.return_value = {
            **HOSTED_AGENT_CONFIG_DICT,
            "silence_timeout_minutes": minutes,
        }

        assert client._hosted_agent.get_config().silence_timeout_minutes == minutes

    def test_missing_silence_timeout_parses_as_the_default(self):
        """None means turned off, so a missing key must not read as None."""
        legacy = {
            k: v
            for k, v in HOSTED_AGENT_CONFIG_DICT.items()
            if k != "silence_timeout_minutes"
        }

        assert HostedAgentConfig._from_dict(legacy).silence_timeout_minutes == 10

    def test_get_parses_default_caller_id(self, client, transport):
        transport.get.return_value = {
            **HOSTED_AGENT_CONFIG_DICT,
            "default_caller_id": "+14155550102",
        }

        assert client._hosted_agent.get_config().default_caller_id == "+14155550102"

    def test_missing_default_caller_id_parses_as_none(self):
        """A response without the key reads as presenting the line's number."""
        legacy = {
            k: v
            for k, v in HOSTED_AGENT_CONFIG_DICT.items()
            if k != "default_caller_id"
        }

        assert HostedAgentConfig._from_dict(legacy).default_caller_id is None


class TestHostedAgentSetConfig:
    def test_set_accepts_but_omits_deprecated_model(self, client, transport):
        transport.put.return_value = HOSTED_AGENT_CONFIG_DICT

        cfg = client._hosted_agent.set_config(
            voice="warm-voice",
            model="fast-model",
            instructions="Always offer to text a summary after the call.",
            agent_identity_id=IDENTITY_ID,
        )

        transport.put.assert_called_once_with(
            "/hosted-agent-config",
            json={
                "agent_identity_id": IDENTITY_ID,
                "voice": "warm-voice",
                "instructions": "Always offer to text a summary after the call.",
            },
        )
        assert cfg.voice == "warm-voice"

    def test_set_minimal_body_resets_to_server_defaults(self, client, transport):
        """None voice and instructions are omitted — the PUT replaces them, so the server resets both."""
        transport.put.return_value = {
            "agent_identity_id": IDENTITY_ID,
            "voice": None,
            "model": None,
            "effective_voice": "voice-default",
            "effective_model": "model-default",
            "instructions": None,
        }

        cfg = client._hosted_agent.set_config()

        transport.put.assert_called_once_with("/hosted-agent-config", json={})
        assert cfg.voice is None

    def test_set_partial_sends_only_set_fields(self, client, transport):
        transport.put.return_value = {
            **HOSTED_AGENT_CONFIG_DICT,
            "model": None,
            "instructions": None,
        }

        client._hosted_agent.set_config(voice="warm-voice")

        transport.put.assert_called_once_with(
            "/hosted-agent-config",
            json={"voice": "warm-voice"},
        )

    def test_set_accepts_uuid_identity(self, client, transport):
        """UUID objects are stringified in the PUT body."""
        transport.put.return_value = HOSTED_AGENT_CONFIG_DICT

        client._hosted_agent.set_config(agent_identity_id=UUID(IDENTITY_ID))

        transport.put.assert_called_once_with(
            "/hosted-agent-config",
            json={"agent_identity_id": IDENTITY_ID},
        )

    def test_roundtrip_get_after_set(self, client, transport):
        """set_config and get_config parse the same response shape."""
        transport.put.return_value = HOSTED_AGENT_CONFIG_DICT
        transport.get.return_value = HOSTED_AGENT_CONFIG_DICT

        set_cfg = client._hosted_agent.set_config(
            voice="warm-voice",
            model="fast-model",
            instructions="Always offer to text a summary after the call.",
        )
        got_cfg = client._hosted_agent.get_config()

        assert set_cfg == got_cfg

    @pytest.mark.parametrize("seconds", [1, 15, 20])
    def test_set_answer_delay_sends_exact_body(self, client, transport, seconds):
        transport.put.return_value = {
            **HOSTED_AGENT_CONFIG_DICT,
            "answer_delay_seconds": seconds,
        }

        cfg = client._hosted_agent.set_config(
            voice="warm-voice",
            agent_identity_id=IDENTITY_ID,
            answer_delay_seconds=seconds,
        )

        transport.put.assert_called_once_with(
            "/hosted-agent-config",
            json={
                "agent_identity_id": IDENTITY_ID,
                "voice": "warm-voice",
                "answer_delay_seconds": seconds,
            },
        )
        assert cfg.answer_delay_seconds == seconds

    def test_set_omitted_answer_delay_keeps_saved_value(self, client, transport):
        """An omitted delay stays off the wire, so the server keeps it."""
        transport.put.return_value = {
            **HOSTED_AGENT_CONFIG_DICT,
            "answer_delay_seconds": 15,
        }

        cfg = client._hosted_agent.set_config(voice="warm-voice")

        transport.put.assert_called_once_with(
            "/hosted-agent-config",
            json={"voice": "warm-voice"},
        )
        assert cfg.answer_delay_seconds == 15

    def test_set_none_answer_delay_sends_explicit_null(self, client, transport):
        transport.put.return_value = HOSTED_AGENT_CONFIG_DICT

        cfg = client._hosted_agent.set_config(
            voice="warm-voice",
            answer_delay_seconds=None,
        )

        transport.put.assert_called_once_with(
            "/hosted-agent-config",
            json={"voice": "warm-voice", "answer_delay_seconds": None},
        )
        assert cfg.answer_delay_seconds is None

    @pytest.mark.parametrize(
        "given",
        [{"silence_timeout_minutes": 30}, {"silence_timeout_minutes": None}, {}],
    )
    def test_set_sends_the_silence_timeout_only_when_given(self, client, transport, given):
        """Omitted keeps the saved value; an explicit None turns it off."""
        transport.put.return_value = {**HOSTED_AGENT_CONFIG_DICT, **given}

        cfg = client._hosted_agent.set_config(voice="warm-voice", **given)

        transport.put.assert_called_once_with(
            "/hosted-agent-config",
            json={"voice": "warm-voice", **given},
        )
        assert cfg.silence_timeout_minutes == given.get("silence_timeout_minutes", 10)

    def test_set_default_caller_id_sends_exact_body(self, client, transport):
        transport.put.return_value = {
            **HOSTED_AGENT_CONFIG_DICT,
            "default_caller_id": "+14155550102",
        }

        cfg = client._hosted_agent.set_config(
            voice="warm-voice",
            agent_identity_id=IDENTITY_ID,
            default_caller_id="+14155550102",
        )

        transport.put.assert_called_once_with(
            "/hosted-agent-config",
            json={
                "agent_identity_id": IDENTITY_ID,
                "voice": "warm-voice",
                "default_caller_id": "+14155550102",
            },
        )
        assert cfg.default_caller_id == "+14155550102"

    def test_set_omitted_default_caller_id_keeps_saved_value(self, client, transport):
        """An omitted default caller ID stays off the wire, so the server keeps it."""
        transport.put.return_value = {
            **HOSTED_AGENT_CONFIG_DICT,
            "default_caller_id": "+14155550102",
        }

        cfg = client._hosted_agent.set_config(voice="warm-voice")

        transport.put.assert_called_once_with(
            "/hosted-agent-config",
            json={"voice": "warm-voice"},
        )
        assert cfg.default_caller_id == "+14155550102"

    def test_set_none_default_caller_id_sends_explicit_null(self, client, transport):
        transport.put.return_value = HOSTED_AGENT_CONFIG_DICT

        cfg = client._hosted_agent.set_config(
            voice="warm-voice",
            default_caller_id=None,
        )

        transport.put.assert_called_once_with(
            "/hosted-agent-config",
            json={"voice": "warm-voice", "default_caller_id": None},
        )
        assert cfg.default_caller_id is None


class TestCallModeEnum:
    def test_wire_values(self):
        assert CallMode.CLIENT_WEBSOCKET.value == "client_websocket"
        assert CallMode.HOSTED_AGENT.value == "hosted_agent"

    def test_accepts_wire_strings(self):
        assert CallMode("hosted_agent") is CallMode.HOSTED_AGENT
        assert CallMode("client_websocket") is CallMode.CLIENT_WEBSOCKET


class TestHostedAgentAuthorityMode:
    def test_wire_values(self):
        assert HostedAgentAuthorityMode.CONTACT_SCOPED.value == "contact_scoped"
        assert HostedAgentAuthorityMode.YOLO.value == "yolo"

    def test_set_authority_mode_sends_exact_body(self, client, transport):
        transport.put.return_value = {
            **HOSTED_AGENT_CONFIG_DICT,
            "authority_mode": "yolo",
        }

        cfg = client._hosted_agent.set_authority_mode(
            agent_identity_id=IDENTITY_ID,
            authority_mode=HostedAgentAuthorityMode.YOLO,
        )

        transport.put.assert_called_once_with(
            "/hosted-agent-config/authority-mode",
            json={
                "agent_identity_id": IDENTITY_ID,
                "authority_mode": "yolo",
            },
        )
        assert cfg.authority_mode is HostedAgentAuthorityMode.YOLO

def _identity():
    data = _AgentIdentityData._from_dict(IDENTITY_DETAIL_DICT)
    inkbox = MagicMock()
    return AgentIdentity(data, inkbox), inkbox


class TestAgentIdentityHostedAgentDelegation:
    def test_get_hosted_agent_config_delegates(self):
        identity, inkbox = _identity()
        inkbox._hosted_agent.get_config.return_value = HostedAgentConfig._from_dict(
            HOSTED_AGENT_CONFIG_DICT
        )

        cfg = identity.get_hosted_agent_config()

        inkbox._hosted_agent.get_config.assert_called_once_with(
            agent_identity_id=identity.id
        )
        assert cfg.voice == "warm-voice"

    def test_set_hosted_agent_config_delegates_with_own_id(self):
        identity, inkbox = _identity()

        identity.set_hosted_agent_config(voice="warm-voice", instructions="Be brief.")

        inkbox._hosted_agent.set_config.assert_called_once_with(
            voice="warm-voice",
            model=None,
            instructions="Be brief.",
            agent_identity_id=identity.id,
        )

    @pytest.mark.parametrize("seconds", [15, None])
    def test_set_hosted_agent_config_forwards_answer_delay(self, seconds):
        identity, inkbox = _identity()

        identity.set_hosted_agent_config(
            voice="warm-voice",
            answer_delay_seconds=seconds,
        )

        inkbox._hosted_agent.set_config.assert_called_once_with(
            voice="warm-voice",
            model=None,
            instructions=None,
            agent_identity_id=identity.id,
            answer_delay_seconds=seconds,
        )

    @pytest.mark.parametrize("minutes", [30, None])
    def test_set_hosted_agent_config_forwards_silence_timeout(self, minutes):
        identity, inkbox = _identity()

        identity.set_hosted_agent_config(
            voice="warm-voice",
            silence_timeout_minutes=minutes,
        )

        inkbox._hosted_agent.set_config.assert_called_once_with(
            voice="warm-voice",
            model=None,
            instructions=None,
            agent_identity_id=identity.id,
            silence_timeout_minutes=minutes,
        )

    @pytest.mark.parametrize("number", ["+14155550102", None])
    def test_set_hosted_agent_config_forwards_default_caller_id(self, number):
        identity, inkbox = _identity()

        identity.set_hosted_agent_config(
            voice="warm-voice",
            default_caller_id=number,
        )

        inkbox._hosted_agent.set_config.assert_called_once_with(
            voice="warm-voice",
            model=None,
            instructions=None,
            agent_identity_id=identity.id,
            default_caller_id=number,
        )

    def test_set_authority_mode_delegates_with_own_id(self):
        identity, inkbox = _identity()

        identity.set_hosted_agent_authority_mode(HostedAgentAuthorityMode.YOLO)

        inkbox._hosted_agent.set_authority_mode.assert_called_once_with(
            agent_identity_id=identity.id,
            authority_mode=HostedAgentAuthorityMode.YOLO,
        )

    def test_place_call_forwards_mode_and_reason(self):
        identity, inkbox = _identity()

        identity.place_call(
            to_number="+15551234567",
            mode=CallMode.HOSTED_AGENT,
            reason="Book a table for two",
        )

        _, kwargs = inkbox._calls.place.call_args
        assert kwargs["mode"] is CallMode.HOSTED_AGENT
        assert "hosted_agent_authority_mode" not in kwargs
        assert kwargs["reason"] == "Book a table for two"

    @pytest.mark.parametrize(
        "origination",
        [CallOrigin.DEDICATED_NUMBER, CallOrigin.SHARED_IMESSAGE_NUMBER],
    )
    def test_place_call_forwards_explicit_authority(self, origination):
        identity, inkbox = _identity()

        identity.place_call(
            to_number="+15551234567",
            origination=origination,
            mode=CallMode.HOSTED_AGENT,
            hosted_agent_authority_mode=HostedAgentAuthorityMode.YOLO,
            reason="Coordinate the appointment",
        )

        _, kwargs = inkbox._calls.place.call_args
        assert (
            kwargs["hosted_agent_authority_mode"]
            is HostedAgentAuthorityMode.YOLO
        )

    def test_place_call_defaults_stay_client_websocket(self):
        identity, inkbox = _identity()

        identity.place_call(to_number="+15551234567")

        _, kwargs = inkbox._calls.place.call_args
        assert kwargs["mode"] is CallMode.CLIENT_WEBSOCKET
        assert kwargs["reason"] is None
