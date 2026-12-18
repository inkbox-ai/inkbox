"""
inkbox/phone/resources/numbers.py

Phone number CRUD, provisioning, release, and transcript search.
"""

from __future__ import annotations

from typing import TYPE_CHECKING, Any
from urllib.parse import quote
from uuid import UUID

from inkbox.mail.types import FilterMode
from inkbox.phone.types import AreaCodeAvailability, ForwardingTargetType, PhoneNumber, PhoneTranscript

if TYPE_CHECKING:
    from inkbox._http import HttpTransport

_BASE = "/numbers"
_UNSET = object()


class PhoneNumbersResource:
    def __init__(self, http: HttpTransport) -> None:
        self._http = http

    def list(self, *, sender_id: str | None = None) -> list[PhoneNumber]:
        """List all phone numbers for your organisation.

        Args:
            sender_id: Only numbers on this SMS sender (``"inkbox"`` for the
                shared sender).
        """
        if sender_id is None:
            data = self._http.get(_BASE)
        else:
            data = self._http.get(_BASE, params={"sender_id": sender_id})
        return [PhoneNumber._from_dict(n) for n in data]

    def get(self, phone_number_id: UUID | str) -> PhoneNumber:
        """Get a phone number by ID."""
        data = self._http.get(f"{_BASE}/{phone_number_id}")
        return PhoneNumber._from_dict(data)

    def update(
        self,
        phone_number_id: UUID | str,
        *,
        incoming_call_action: str | None = _UNSET,  # type: ignore[assignment]
        client_websocket_url: str | None = _UNSET,  # type: ignore[assignment]
        incoming_call_webhook_url: str | None = _UNSET,  # type: ignore[assignment]
        forwarding_target_type: ForwardingTargetType | str | None = _UNSET,  # type: ignore[assignment]
        forwarding_phone_number: str | None = _UNSET,  # type: ignore[assignment]
        forwarding_sip_uri: str | None = _UNSET,  # type: ignore[assignment]
        filter_mode: FilterMode | str = _UNSET,  # type: ignore[assignment]
    ) -> PhoneNumber:
        """Update phone number settings.

        Pass only the fields you want to change; omitted fields are
        left as-is. Pass a field as ``None`` to clear it. Clearing a
        forwarding target requires switching ``incoming_call_action``
        away from ``"forward"`` in the same update. To attach a
        text-webhook receiver, use
        ``inkbox.webhooks.subscriptions.create(phone_number_id=...,
        url=..., event_types=[...])``.

        Args:
            phone_number_id: UUID of the phone number.
            incoming_call_action: ``"auto_accept"``, ``"auto_reject"``,
                ``"webhook"``, ``"hosted_agent"``, or ``"forward"``.
            client_websocket_url: WebSocket URL (wss://) for audio bridging.
            incoming_call_webhook_url: Webhook URL called for incoming calls when action is ``"webhook"``.
            forwarding_target_type: ``"phone"`` or ``"sip"``. Pass
                ``None`` to clear while switching away from ``"forward"``.
            forwarding_phone_number: Complete E.164 destination.
            forwarding_sip_uri: Complete SIP URI using a public DNS hostname.
            filter_mode: ``"whitelist"`` or ``"blacklist"``. Admin-only on
                the server; agent-scoped keys receive 403. A single value
                governs both inbound voice and SMS.

        Returns:
            The updated phone number. When ``filter_mode`` was supplied and
            the value actually changed, ``number.filter_mode_change_notice``
            is populated with counts of now-redundant rules.
        """
        body: dict[str, Any] = {}
        if incoming_call_action is not _UNSET:
            body["incoming_call_action"] = incoming_call_action
        if client_websocket_url is not _UNSET:
            body["client_websocket_url"] = client_websocket_url
        if incoming_call_webhook_url is not _UNSET:
            body["incoming_call_webhook_url"] = incoming_call_webhook_url
        if forwarding_target_type is not _UNSET:
            body["forwarding_target_type"] = (
                forwarding_target_type.value
                if isinstance(forwarding_target_type, ForwardingTargetType)
                else forwarding_target_type
            )
        if forwarding_phone_number is not _UNSET:
            body["forwarding_phone_number"] = forwarding_phone_number
        if forwarding_sip_uri is not _UNSET:
            body["forwarding_sip_uri"] = forwarding_sip_uri
        if filter_mode is not _UNSET:
            body["filter_mode"] = (
                filter_mode.value
                if isinstance(filter_mode, FilterMode)
                else filter_mode
            )
        data = self._http.patch(f"{_BASE}/{phone_number_id}", json=body)
        return PhoneNumber._from_dict(data)

    def check_availability(
        self,
        *,
        area_code: str,
        country: str = "US",
        sender_id: str | None = None,
    ) -> AreaCodeAvailability:
        """Check whether numbers are available in a specific 3-digit area code or mobile prefix.

        Args:
            area_code: 3-digit area code for ``US``/``CA`` (e.g. ``"415"``, ``"416"``)
                or 3-digit mobile prefix for ``GB`` (``7xx``) / ``AU`` (``4xx``).
            country: ``"US"`` (default), ``"CA"``, ``"GB"``, or ``"AU"``.
            sender_id: SMS sender the number would join; pass the same value you
                will give ``provision``. Omit for the organization's default sender.

        Returns:
            Availability status for the requested area code or mobile prefix.
        """
        params: dict[str, str] = {"area_code": area_code, "country": country}
        if sender_id is not None:
            params["sender_id"] = sender_id
        data = self._http.get(f"{_BASE}/availability", params=params)
        return AreaCodeAvailability._from_dict(data)

    def provision(
        self,
        *,
        agent_handle: str,
        type: str | None = None,
        state: str | None = None,
        country: str | None = None,
        area_code: str | None = None,
        sender_id: str | None = None,
    ) -> PhoneNumber:
        """Provision a new phone number and link it to an agent identity.

        Args:
            agent_handle: Handle of the agent identity to assign this number to.
            type: Number type to provision: ``"local"`` (US/CA default) or
                ``"mobile"`` (GB/AU default).
            state: State or province code to request a number in. A US state
                (e.g. ``"NY"``) by default, or a Canadian province or territory
                (e.g. ``"ON"``) when ``country`` is ``"CA"``. Not used for
                ``GB``/``AU`` and cannot be combined with ``area_code``.
            country: ``"US"`` (default), ``"CA"``, ``"GB"``, or ``"AU"``.
                UK and Australia numbers require submitted country compliance
                verification in the console first and may activate asynchronously
                (returning ``status="pending"`` with ``activation`` details).
            area_code: Optional 3-digit area code (US/CA) or 3-digit mobile
                prefix (``7xx`` for GB, ``4xx`` for AU). Cannot be combined
                with ``state``.
            sender_id: SMS sender for a US local number. Omit to use the
                organization's default sender. A number on a sender that is
                not approved yet waits (``sms_error_code="sender_not_approved"``)
                and starts texting once it is. Ignored for numbers other than
                US local. Refused with 404 ``sms_sender_not_found``, or 409
                ``sms_sender_incomplete`` or ``sms_sender_full``.

        Returns:
            The provisioned phone number (``status="active"`` or ``"pending"``).
        """
        normalized_country = country.upper() if country else None
        resolved_type = (
            type
            if type is not None
            else ("mobile" if normalized_country in ("GB", "AU") else "local")
        )
        body: dict[str, Any] = {"agent_handle": agent_handle, "type": resolved_type}
        if state is not None:
            body["state"] = state
        if country is not None:
            body["country"] = country
        if area_code is not None:
            body["area_code"] = area_code
        if sender_id is not None:
            body["sender_id"] = sender_id
        data = self._http.post(_BASE, json=body)
        return PhoneNumber._from_dict(data)

    def move_to_sender(
        self,
        phone_number_id: UUID | str,
        sender_id: str,
        *,
        acknowledge_sms_pause: bool = False,
    ) -> PhoneNumber:
        """Move a US local number to another SMS sender. Requires an admin API key.

        A number that has been texting pauses for about 24 hours while
        carriers switch it over; ``sms_resumes_at`` on the result says when
        texting resumes. On a target sender that is not approved yet, it
        resumes only after the sender is approved and that 24-hour switch-over
        is complete; a number that has never been able to text starts once the
        sender is approved. Calls are unaffected. Opt-ins and opt-outs stay with
        the old sender; nothing is copied to the new one. Other refusals are 409
        ``sms_sender_move_in_progress``, ``sms_sender_full``,
        ``sms_sender_incomplete`` and ``sms_sender_not_editable`` (numbers
        other than US local always use the shared sender). A number that is
        not yours, or is released, is refused with 404
        ``phone_number_not_found``; an unknown sender with 404
        ``sms_sender_not_found``.

        Args:
            phone_number_id: UUID of the phone number.
            sender_id: The target sender's ID, or ``"inkbox"`` for the shared
                sender.
            acknowledge_sms_pause: Accept that a number that can text now
                pauses: about 24 hours while carriers switch it over, or, on a
                target sender that is not approved yet, until it is approved
                and that 24-hour switch-over is complete. Without it that move
                is refused with 409 ``sms_pause_not_acknowledged``.

        Returns:
            The number, with its new ``sender_id``.
        """
        data = self._http.put(
            f"{_BASE}/{quote(str(phone_number_id), safe='')}/sender",
            json={"sender_id": sender_id, "acknowledge_sms_pause": acknowledge_sms_pause},
        )
        return PhoneNumber._from_dict(data)

    def release(
        self,
        phone_number_id: UUID | str,
        *,
        expected_status: str | None = None,
    ) -> None:
        """Release a phone number or cancel a pending international number order.

        Args:
            phone_number_id: UUID of the phone number to release.
            expected_status: Optional status guard (``"pending"`` or ``"active"``).
                Returns HTTP 409 if the number's current status differs.
        """
        path = f"{_BASE}/{phone_number_id}"
        if expected_status is None:
            self._http.delete(path)
        else:
            self._http.delete(path, params={"expected_status": expected_status})

    def search_transcripts(
        self,
        phone_number_id: UUID | str,
        *,
        q: str,
        party: str | None = None,
        limit: int = 50,
    ) -> list[PhoneTranscript]:
        """Full-text search across transcripts for a phone number.

        Args:
            phone_number_id: UUID of the phone number.
            q: Search query string.
            party: Filter by speaker: ``"local"`` or ``"remote"``.
            limit: Maximum number of results (1–200).
        """
        data = self._http.get(
            f"{_BASE}/{phone_number_id}/search",
            params={"q": q, "party": party, "limit": limit},
        )
        return [PhoneTranscript._from_dict(t) for t in data]
