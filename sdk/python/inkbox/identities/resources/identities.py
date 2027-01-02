"""
inkbox/identities/resources/identities.py

Identity CRUD. Mailbox and tunnel are provisioned atomically by
``create()``; ``create_tunnel()`` adds a tunnel to an identity that has none.
"""

from __future__ import annotations

from urllib.parse import quote
from inkbox.organization_domains.types import IdentityDomainAffiliation, parse_identity_domain_affiliation

from typing import TYPE_CHECKING, Any, Literal
from uuid import UUID

from inkbox.whatsapp import WhatsAppChannelStatus
from inkbox.exceptions import InkboxAPIError
from inkbox.execution import validate_ids
from inkbox.identities.hosting import (
    HostingConfiguration, HostingDelivery, HostingExecution, HostingExecutionPage,
    HostingPorts, HostingPortsUpdate, HostingUpdate, validate_hosting_model,
)
from inkbox.identities.exceptions import map_identity_conflict_error
from inkbox.tunnels.types import Tunnel
from inkbox.identities.types import (
    _UNSET,
    AgentIdentitySummary,
    IdentityMailboxCreateOptions,
    IdentityPhoneNumberCreateOptions,
    IdentityTunnelCreateOptions,
    UrlManagement,
    _AgentIdentityData,
    vault_secret_ids_to_wire,
)
from inkbox.imessage.types import _validate_idempotency_key
from inkbox.mail.types import FilterMode

if TYPE_CHECKING:
    from inkbox._http import HttpTransport


class IdentitiesResource:
    def workspace(self, agent_handle: str):
        """Access retained conversations and hosted workspace controls."""
        from inkbox.hosted_workspace import HostedWorkspace
        return HostedWorkspace(self._http, agent_handle)

    def refresh_hosted_conversation(
        self, agent_handle: str, *, activation_id: str, event_id: str | None = None,
        task_id: str | None = None, message_id: str | None = None,
    ) -> dict[str, Any]:
        """Rebuild a queued delivery for an event or a task message using current access."""
        if event_id is not None and task_id is None and message_id is None:
            body = {"activation_id": activation_id, "event_id": event_id}
        elif event_id is None and task_id is not None and message_id is not None:
            body = {"activation_id": activation_id, "task_id": task_id, "message_id": message_id}
        else:
            raise ValueError("Expected either an event or a task message")
        if not all(isinstance(value, str) and value.strip() for value in body.values()):
            raise ValueError("Expected nonblank activation and delivery IDs")
        return self._http.post(f"/{quote(agent_handle, safe='')}/hosting/conversation-context", json=body)

    def get_hosting(self, agent_handle: str) -> HostingConfiguration:
        """Read hosting status, applied configuration and selected triggers."""
        return HostingConfiguration.from_dict(self._http.get(f"/{quote(agent_handle, safe='')}/hosting"))

    def update_hosting(self, agent_handle: str, options: HostingUpdate) -> HostingConfiguration:
        """Enable, edit or remove hosting using the last read generation."""
        if "default_model" in options:
            validate_hosting_model(options["default_model"])
        generation = options.get("expected_generation")
        if type(generation) is not int or generation < 0:
            raise ValueError("Expected a nonnegative generation")
        if "execution_mode" in options and options["execution_mode"] not in ("persistent", "ephemeral"):
            raise ValueError("Invalid execution mode")
        ids = options.get("ephemeral_mcp_server_ids", [])
        validate_ids(ids)
        if len(ids) > 3:
            raise ValueError("Select at most three MCP connections")
        if "reviewed_mcp_versions" in options:
            versions = options["reviewed_mcp_versions"]
            if (not isinstance(versions, dict) or versions.keys() != set(ids)
                    or any(type(v) is not int or v < 1 for v in versions.values())):
                raise ValueError("Review every selected MCP connection")
        if "idle_timeout_seconds" in options and (
            type(options["idle_timeout_seconds"]) is not int
            or options["idle_timeout_seconds"] not in (60, 180, 300, 900, 1800, 3600)
        ):
            raise ValueError("Unsupported idle timeout")
        return HostingConfiguration.from_dict(self._http.put(f"/{quote(agent_handle, safe='')}/hosting", json=dict(options)))

    def get_hosting_ports(self, agent_handle: str) -> HostingPorts:
        """Read the agent URL, default port and per-port access."""
        return HostingPorts.from_dict(self._http.get(f"/{quote(agent_handle, safe='')}/hosting/ports"))

    def update_hosting_ports(self, agent_handle: str, options: HostingPortsUpdate) -> HostingPorts:
        """Set the default port and/or which ports are public; omitted fields are unchanged."""
        return HostingPorts.from_dict(self._http.patch(f"/{quote(agent_handle, safe='')}/hosting/ports", json=dict(options)))

    def create_tunnel(self, agent_handle: str) -> Tunnel:
        """Create a tunnel for an identity that has none, such as one created hosted.

        409 ``tunnel_exists`` if it already has one.
        """
        return Tunnel._from_dict(self._http.post(f"/{quote(agent_handle, safe='')}/tunnel", json={}))

    def rotate_hosting_port_token(self, agent_handle: str, port: int) -> HostingPorts:
        """Issue a new access token for a port; the previous token stops working."""
        return HostingPorts.from_dict(self._http.post(f"/{quote(agent_handle, safe='')}/hosting/ports/{int(port)}/token", json={}))

    def list_hosting_executions(
        self, agent_handle: str, *, limit: int = 20, before: str | None = None
    ) -> HostingExecutionPage:
        """Read recent executions, newest first. Pass next_before to continue."""
        if type(limit) is not int or limit < 1:
            raise ValueError("Expected a positive limit")
        if before is not None:
            try:
                if not isinstance(before, str) or str(UUID(before)) != before.lower():
                    raise ValueError
            except ValueError:
                raise ValueError("Expected an execution UUID") from None
        data = self._http.get(f"/{quote(agent_handle, safe='')}/hosting/executions",
                              params={"limit": limit, "before": before})
        return HostingExecutionPage(
            items=[HostingExecution.from_dict(item) for item in data["items"]],
            next_before=data.get("next_before"),
            temporary_vcpu_seconds_24h=data.get("temporary_vcpu_seconds_24h"),
        )

    def list_hosting_deliveries(self, agent_handle: str, *, before: str | None = None) -> list[HostingDelivery]:
        """Read up to 100 handoffs; accepted does not mean the agent has replied."""
        data = self._http.get(f"/{quote(agent_handle, safe='')}/hosting/deliveries", params={"before": before})
        return [HostingDelivery.from_dict(item) for item in data["items"]]

    def retry_hosting_delivery(self, agent_handle: str, delivery_id: str) -> bool:
        """Retry an eligible handoff while preserving its original event identity."""
        data = self._http.post(f"/{quote(agent_handle, safe='')}/hosting/deliveries/{quote(delivery_id, safe='')}/retry", json={})
        return bool(data["queued"])

    def get_whatsapp_status(self, agent_handle: str) -> WhatsAppChannelStatus | None:
        """Read fresh WhatsApp availability; None means the API omitted the channel."""
        data = self._http.get(f"/{quote(agent_handle, safe='')}/channel-status")
        value = data.get("whatsapp")
        return WhatsAppChannelStatus._from_dict(value) if value is not None else None

    def __init__(self, http: HttpTransport) -> None:
        self._http = http

    def get_domain_affiliation(self, agent_handle: str) -> IdentityDomainAffiliation:
        return parse_identity_domain_affiliation(self._http.get(f"/{quote(agent_handle, safe='')}/domain-affiliation"))

    def set_domain_affiliation(self, agent_handle: str, domain_claim_id: str) -> IdentityDomainAffiliation:
        return parse_identity_domain_affiliation(self._http.put(f"/{quote(agent_handle, safe='')}/domain-affiliation", json={
            "domain_claim_id": domain_claim_id,
        }))

    def remove_domain_affiliation(self, agent_handle: str) -> None:
        self._http.delete(f"/{quote(agent_handle, safe='')}/domain-affiliation")

    def create(
        self,
        *,
        agent_handle: str,
        display_name: str | None = None,
        description: Any = _UNSET,
        imessage_enabled: bool | None = None,
        whatsapp_enabled: bool | None = None,
        contact_sharing_enabled: bool | None = None,
        claim_imessage_number: Literal[True] | None = None,
        mailbox: IdentityMailboxCreateOptions | None = None,
        tunnel: IdentityTunnelCreateOptions | None = None,
        hosted: bool | None = None,
        phone_number: IdentityPhoneNumberCreateOptions | None = None,
        vault_secret_ids: UUID | str | list[UUID | str] | None = None,
    ) -> _AgentIdentityData:
        """Create a new agent identity. Atomically provisions the
        identity's mailbox and tunnel; both are returned nested on the
        response.

        Args:
            agent_handle: Unique handle, globally unique across all orgs
                (the handle shares its namespace with tunnel names). May
                be passed with or without a leading ``@``.
            display_name: Human-readable identity name. Defaults
                server-side to ``agent_handle``.
            description: Free-form org-internal description. Pass
                ``None`` to leave the column null; omit entirely to defer
                to the server default.
            imessage_enabled: Whether the identity can use iMessage. Omit to
                defer to the server default (``False``).
            contact_sharing_enabled: Whether an attached dedicated iMessage
                line automatically shares this identity's name and optional
                avatar. Omit to defer to the server default (``True``).
            claim_imessage_number: Claim and attach a new dedicated iMessage
                line atomically. Requires
                ``imessage_enabled=True``.
            mailbox: Optional nested mailbox spec.
            tunnel: Optional nested tunnel spec (tls_mode only).
            hosted: Create a hosted identity; no tunnel is created.
            phone_number: Optional phone-number provisioning payload.
            vault_secret_ids: Optional vault secret selection to attach.

        Returns:
            The created identity with ``mailbox`` and ``tunnel``
            populated from the atomic create response.
        """
        if claim_imessage_number is not None and claim_imessage_number is not True:
            raise ValueError("claim_imessage_number must be True when supplied")
        body: dict[str, Any] = {"agent_handle": agent_handle}
        if display_name is not None:
            body["display_name"] = display_name
        if description is not _UNSET:
            body["description"] = description
        if imessage_enabled is not None:
            body["imessage_enabled"] = imessage_enabled
        if whatsapp_enabled is not None:
            body["whatsapp_enabled"] = whatsapp_enabled
        if contact_sharing_enabled is not None:
            body["contact_sharing_enabled"] = contact_sharing_enabled
        if claim_imessage_number is True:
            if imessage_enabled is not True:
                raise ValueError(
                    "claim_imessage_number requires imessage_enabled=True"
                )
        if claim_imessage_number is True:
            body["claim_imessage_number"] = True
        if mailbox is not None:
            body["mailbox"] = mailbox.to_wire()
        if tunnel is not None:
            body["tunnel"] = tunnel.to_wire()
        if hosted is not None:
            body["hosted"] = hosted
        if phone_number is not None:
            body["phone_number"] = phone_number.to_wire()
        if vault_secret_ids is not None:
            body["vault_secret_ids"] = vault_secret_ids_to_wire(vault_secret_ids)
        try:
            data = self._http.post("/", json=body)
        except InkboxAPIError as err:
            raise map_identity_conflict_error(err) from err
        return _AgentIdentityData._from_dict(data)

    def list(self) -> list[AgentIdentitySummary]:
        """List identities, including hydrated fields when provided."""
        data = self._http.get("/")
        return [AgentIdentitySummary._from_dict(i) for i in data]

    def get(self, agent_handle: str) -> _AgentIdentityData:
        """Get an identity with its linked channels (mailbox, phone
        number, tunnel)."""
        data = self._http.get(f"/{agent_handle}")
        return _AgentIdentityData._from_dict(data)

    def update(
        self,
        agent_handle: str,
        *,
        display_name: Any = _UNSET,
        description: Any = _UNSET,
        imessage_enabled: bool | None = None,
        whatsapp_enabled: bool | None = None,
        contact_sharing_enabled: bool | None = None,
        imessage_number_id: UUID | str | None = _UNSET,  # type: ignore[assignment]
        claim_imessage_number: Literal[True] | None = None,
        idempotency_key: str | None = None,
        imessage_filter_mode: str | None = None,
        mail_filter_mode: str | None = None,
        phone_filter_mode: str | None = None,
        mail_inbound_filter_mode: FilterMode | str = _UNSET,  # type: ignore[assignment]
        mail_outbound_filter_mode: FilterMode | str = _UNSET,  # type: ignore[assignment]
        slack_filter_mode: FilterMode | str | None = None,
        slack_inbound_filter_mode: FilterMode | str = _UNSET,  # type: ignore[assignment]
        slack_outbound_filter_mode: FilterMode | str = _UNSET,  # type: ignore[assignment]
        phone_inbound_filter_mode: FilterMode | str = _UNSET,  # type: ignore[assignment]
        phone_outbound_filter_mode: FilterMode | str = _UNSET,  # type: ignore[assignment]
        url_management: UrlManagement | None = None,
    ) -> _AgentIdentityData:
        """Update an identity's display name, description,
        iMessage reachability, and contact-rule filter modes.

        Only provided fields are applied; omitted fields are left
        unchanged. For ``display_name`` and ``description``, explicit
        ``None`` clears the column; omitting the keyword argument leaves
        it untouched (distinguished via an internal ``_UNSET`` sentinel).

        Args:
            agent_handle: Current handle of the identity to update.
            display_name: New display name, or ``None`` to clear.
            description: New description, or ``None`` to clear.
            imessage_enabled: Toggle iMessage reachability.
            contact_sharing_enabled: Toggle automatic name and optional photo
                sharing for an attached dedicated iMessage line.
            imessage_number_id: Attach an already-owned dedicated line by
                UUID, pass ``None`` to leave the number unused and use
                shared numbers (Inkbox shared numbers if none), or
                omit to leave the current attachment unchanged.
            claim_imessage_number: Claim and attach a new dedicated iMessage
                line. Cannot be combined with
                ``imessage_number_id`` and requires ``idempotency_key``.
            idempotency_key: Stable caller-generated key for a dedicated-line
                claim. Reuse the same value when retrying the same update.
            imessage_filter_mode: ``"whitelist"`` or ``"blacklist"`` for
                iMessage contact rules (admin-only).
            mail_filter_mode: ``"whitelist"`` or ``"blacklist"`` for this
                identity's mail contact rules (admin-only).
            phone_filter_mode: ``"whitelist"`` or ``"blacklist"`` for this
                identity's phone contact rules (admin-only).
            slack_filter_mode: Set both Slack directions (organization admin only).
            slack_inbound_filter_mode: Effective receive mode for Slack.
            slack_outbound_filter_mode: Effective send mode for Slack.
            mail_inbound_filter_mode: Effective receive mode for email.
            mail_outbound_filter_mode: Effective send mode for email.
            phone_inbound_filter_mode: Effective receive mode for phone/iMessage.
            phone_outbound_filter_mode: Effective send mode for phone/iMessage.
            url_management: ``"owner_only"`` lets only an admin API key or a
                console user change the agent's public and inbound URLs;
                ``"agent"`` lets the agent change them too. Agent keys cannot
                change this setting.
        """
        if claim_imessage_number is not None and claim_imessage_number is not True:
            raise ValueError("claim_imessage_number must be True when supplied")
        body: dict[str, Any] = {}
        if display_name is not _UNSET:
            body["display_name"] = display_name
        if description is not _UNSET:
            body["description"] = description
        if imessage_enabled is not None:
            body["imessage_enabled"] = imessage_enabled
        if whatsapp_enabled is not None:
            body["whatsapp_enabled"] = whatsapp_enabled
        if contact_sharing_enabled is not None:
            body["contact_sharing_enabled"] = contact_sharing_enabled
        if claim_imessage_number is True and imessage_number_id is not _UNSET:
            raise ValueError(
                "claim_imessage_number and imessage_number_id cannot be set together"
            )
        if claim_imessage_number is True:
            if imessage_enabled is False:
                raise ValueError(
                    "claim_imessage_number cannot be set while disabling iMessage"
                )
            if idempotency_key is None:
                raise ValueError(
                    "idempotency_key is required with claim_imessage_number"
                )
        if claim_imessage_number is True:
            body["claim_imessage_number"] = True
        if imessage_number_id is not _UNSET:
            if imessage_number_id is not None and imessage_enabled is False:
                raise ValueError(
                    "imessage_number_id cannot be set while disabling iMessage"
                )
            body["imessage_number_id"] = (
                str(imessage_number_id)
                if imessage_number_id is not None
                else None
            )
        if imessage_filter_mode is not None:
            body["imessage_filter_mode"] = imessage_filter_mode
        if mail_filter_mode is not None:
            body["mail_filter_mode"] = mail_filter_mode
        if phone_filter_mode is not None:
            body["phone_filter_mode"] = phone_filter_mode
        if slack_filter_mode is not None:
            body["slack_filter_mode"] = FilterMode(slack_filter_mode).value
        if url_management is not None:
            if url_management not in ("agent", "owner_only"):
                raise ValueError("url_management must be 'agent' or 'owner_only'")
            body["url_management"] = url_management
        for channel, inbound, outbound, shared in (
            ("slack", slack_inbound_filter_mode, slack_outbound_filter_mode, slack_filter_mode),
            ("mail", mail_inbound_filter_mode, mail_outbound_filter_mode, mail_filter_mode),
            ("phone", phone_inbound_filter_mode, phone_outbound_filter_mode,
             phone_filter_mode if phone_filter_mode is not None else imessage_filter_mode),
        ):
            if shared is not None and (inbound is not _UNSET or outbound is not _UNSET):
                raise ValueError(f"Cannot combine shared and directional {channel} filter modes")
            for side, value in (("inbound", inbound), ("outbound", outbound)):
                if value is not _UNSET:
                    body[f"{channel}_{side}_filter_mode"] = FilterMode(value).value
        if (phone_filter_mode is not None and imessage_filter_mode is not None
                and phone_filter_mode != imessage_filter_mode):
            raise ValueError("phone_filter_mode and imessage_filter_mode must agree")
        headers = None
        if idempotency_key is not None:
            headers = {
                "Idempotency-Key": _validate_idempotency_key(idempotency_key),
            }
        try:
            if headers is None:
                data = self._http.patch(f"/{agent_handle}", json=body)
            else:
                data = self._http.patch(
                    f"/{agent_handle}", json=body, headers=headers,
                )
        except InkboxAPIError as err:
            raise map_identity_conflict_error(err) from err
        expected = {key: value for key, value in body.items() if key.startswith("slack_")}
        if "slack_filter_mode" in expected:
            expected.update(slack_inbound_filter_mode=expected["slack_filter_mode"],
                            slack_outbound_filter_mode=expected["slack_filter_mode"])
        if any(data.get(key) != value for key, value in expected.items()):
            raise ValueError("Slack filter mode update was not confirmed by the API; ensure Slack contact rules are available before retrying")
        return _AgentIdentityData._from_dict(data)

    def delete(self, agent_handle: str) -> None:
        """Delete an identity.

        Cascades: flips the linked mailbox to ``deleted``, force-finalizes
        the linked tunnel to ``deleted``, revokes any identity-scoped
        API keys, and releases any linked phone number (vendor + local).
        """
        self._http.delete(f"/{agent_handle}")

    def release_phone_number(self, agent_handle: str) -> None:
        """Release the identity's phone number (vendor + local).

        Released at the carrier; the number is not available for
        reassignment afterwards.
        """
        self._http.delete(f"/{agent_handle}/phone_number")
