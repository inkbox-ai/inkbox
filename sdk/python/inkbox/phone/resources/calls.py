"""
inkbox/phone/resources/calls.py

Identity-centered call operations: list, get, hang up, transfer, transcripts, place.
"""

from __future__ import annotations

import math
from typing import TYPE_CHECKING, Any
from uuid import UUID

from inkbox.phone.types import (
    CallMode,
    CallOrigin,
    HostedAgentAuthorityMode,
    HostedAgentToolInvocationPage,
    PhoneCall,
    PhoneCallConnection,
    PhoneCallWithRateLimit,
    PhoneTranscript,
    OnScreener,
    OnVoicemail,
    VoicemailDetection,
)

if TYPE_CHECKING:
    from inkbox._http import HttpTransport


class CallsResource:

    def __init__(self, http: HttpTransport) -> None:
        self._http = http

    def list(
        self,
        *,
        agent_identity_id: UUID | str | None = None,
        limit: int = 50,
        offset: int = 0,
        is_blocked: bool | None = None,
        start_datetime: str | None = None,
        end_datetime: str | None = None,
        tz: str | None = None,
    ) -> list[PhoneCall]:
        """List calls, newest first.

        Identity-scoped API keys resolve their own identity, so
        ``agent_identity_id`` is optional — pass it only under an
        admin/JWT caller (the server returns a 422 if it's required and
        omitted, surfaced verbatim).

        Identity-scoped API keys never see contact-rule-blocked rows
        regardless of ``is_blocked`` — the server filters them at the
        access-policy layer. Admin-scoped keys and JWT humans see
        everything by default; pass ``is_blocked=True`` to surface the
        blocked-only listing or ``is_blocked=False`` to exclude blocked
        rows.

        Args:
            agent_identity_id: UUID of the agent identity to scope to, or
                ``None`` to let an agent-scoped key resolve its own.
            limit: Max results to return (1–200).
            offset: Pagination offset.
            is_blocked: Tri-state filter — ``True`` for only blocked,
                ``False`` for only non-blocked, ``None`` for all.
            start_datetime: Inclusive lower bound on ``created_at`` (str). Bare
                dates resolve to the start of that day; naive datetimes are
                interpreted in ``tz``; zoned datetimes are exact instants.
                ``None`` leaves the range open on this side.
            end_datetime: Upper bound on ``created_at`` (str). A bare date is
                whole-day inclusive. ``None`` leaves the range open.
            tz: IANA timezone name (str) governing zone-less values;
                ``None`` means UTC.
        """
        params: dict[str, Any] = {"limit": limit, "offset": offset}
        if agent_identity_id is not None:
            params["agent_identity_id"] = str(agent_identity_id)
        if is_blocked is not None:
            params["is_blocked"] = is_blocked
        if start_datetime is not None:
            params["start_datetime"] = start_datetime
        if end_datetime is not None:
            params["end_datetime"] = end_datetime
        if tz is not None:
            params["tz"] = tz
        data = self._http.get("/calls", params=params)
        return [PhoneCall._from_dict(c) for c in data]

    def get(self, call_id: UUID | str) -> PhoneCall:
        """Get a single call by ID.

        Args:
            call_id: UUID of the call.
        """
        data = self._http.get(f"/calls/{call_id}")
        return PhoneCall._from_dict(data)

    def hangup(self, call_id: UUID | str) -> PhoneCall:
        """Hang up a live call by ID, from outside the call.

        The lever for anything not on the call itself (tests, operators,
        another process); the agent on the call keeps ending it in-band.
        The carrier confirms the teardown asynchronously, so the returned
        call can still show its live status for a moment. A call that has
        already ended (or has no active carrier leg yet) surfaces the
        server's 409 verbatim.

        Args:
            call_id: UUID of the call.
        """
        data = self._http.post(f"/calls/{call_id}/hangup")
        return PhoneCall._from_dict(data)

    def transfer(
        self,
        call_id: UUID | str,
        *,
        to_number: str | None = None,
        contact_id: UUID | str | None = None,
        idempotency_key: str | None = None,
    ) -> PhoneCallConnection:
        """Transfer a live call from your own WebSocket agent to another number.

        The caller stays with the agent while the destination rings. Once the
        two are connected the agent leaves and the call continues without it;
        if the transfer fails, the caller stays with the agent. This returns
        before dialing starts: read ``connections`` on the call for the outcome.

        Voice AI calls are refused with a 409, as Voice AI transfers its own calls.

        Args:
            call_id: UUID of the call.
            to_number: E.164 number to transfer to.
            contact_id: UUID of the contact to transfer to, instead of ``to_number``.
            idempotency_key: Makes retries return the same transfer instead of
                starting another. 1–128 printable ASCII characters.

        Raises:
            ValueError: Unless exactly one of ``to_number`` and ``contact_id`` is given.
        """
        if (to_number is None) == (contact_id is None):
            raise ValueError("Provide exactly one of to_number or contact_id")
        body = {"to_number": to_number} if to_number is not None else {"contact_id": str(contact_id)}
        headers = {"Idempotency-Key": idempotency_key} if idempotency_key is not None else None
        data = self._http.post(f"/calls/{call_id}/transfer", json=body, headers=headers)
        return PhoneCallConnection._from_dict(data)

    def transcripts(self, call_id: UUID | str) -> list[PhoneTranscript]:
        """List all transcript segments for a call, ordered by sequence number.

        Args:
            call_id: UUID of the call.
        """
        data = self._http.get(f"/calls/{call_id}/transcripts")
        return [PhoneTranscript._from_dict(t) for t in data]

    def tool_invocations(
        self,
        call_id: UUID | str,
        *,
        limit: int = 50,
        offset: int = 0,
    ) -> HostedAgentToolInvocationPage:
        """List a page of Voice AI tool activity for a call.

        Each item includes the arguments the agent submitted to the tool. Arguments
        can contain message text and keypad digits; full tool results are excluded.

        Args:
            call_id: UUID of the call.
            limit: Max results to return (1–200).
            offset: Pagination offset.
        """
        data = self._http.get(
            f"/calls/{call_id}/tool-invocations",
            params={"limit": limit, "offset": offset},
        )
        return HostedAgentToolInvocationPage._from_dict(data)

    def place(
        self,
        *,
        to_number: str,
        origination: CallOrigin | str = CallOrigin.DEDICATED_NUMBER,
        from_number: str | None = None,
        agent_identity_id: UUID | str | None = None,
        client_websocket_url: str | None = None,
        mode: CallMode | str = CallMode.CLIENT_WEBSOCKET,
        hosted_agent_authority_mode: HostedAgentAuthorityMode | str | None = None,
        voicemail_detection: VoicemailDetection | str | None = None,
        on_voicemail: OnVoicemail | str | None = None,
        voicemail_message: str | None = None,
        on_screener: OnScreener | str | None = None,
        outbound_greeting_wait_seconds: float | None = None,
        reason: str | None = None,
        caller_id: str | None = None,
    ) -> PhoneCallWithRateLimit:
        """Place an outbound call.

        The server enforces the conditional shape: ``from_number`` is
        required for ``dedicated_number`` origination, ``agent_identity_id``
        for either iMessage origination; ``hosted_agent`` mode requires
        ``reason`` and excludes ``client_websocket_url``. This method never
        client-gates API policy — it forwards whatever is provided and surfaces
        the server's 422. Non-finite numbers are rejected before JSON encoding.

        Args:
            to_number: E.164 number to call.
            origination: How to place the call. Defaults to
                ``dedicated_number``. See :class:`CallOrigin`.
            from_number: E.164 number to call from (dedicated origination).
                Must belong to your org and be active.
            agent_identity_id: UUID of the placing identity (iMessage
                origination), or ``None`` for an agent-scoped key.
            client_websocket_url: WebSocket URL (wss://) for audio bridging.
            mode: Who drives the call. Defaults to ``client_websocket``.
                See :class:`CallMode`.
            hosted_agent_authority_mode: Voice AI authority override.
                Omit to inherit the identity's saved Voice AI authority.
                Explicit ``contact_scoped`` downscopes the call. Explicit
                ``yolo`` requires an admin credential unless the saved
                authority is already ``yolo``. ``yolo`` is valid only with
                ``mode=hosted_agent``; invalid combinations surface the
                server's 422 response.
            voicemail_detection: Deprecated alias for ``on_voicemail``:
                ``enabled`` means ``hang_up`` and ``disabled`` means
                ``ignore``. Sending both with conflicting values surfaces
                the server's 422 response.
            on_voicemail: What to do when voicemail answers. See
                :class:`OnVoicemail`. Omit for the server default:
                ``leave_message`` with ``mode=hosted_agent``, ``hang_up``
                otherwise.
            voicemail_message: What Voice AI says on the voicemail (max
                1000 characters). Valid only with
                ``on_voicemail=leave_message`` (server 422 otherwise). When
                omitted the agent composes a short message from ``reason``.
            on_screener: What to do when a call screener answers (an
                automated service that asks who is calling, or asks the
                caller to press a key, before connecting). See
                :class:`OnScreener`. Omit for ``answer``. ``hang_up`` ends
                the call at the screener's next pause with
                ``hangup_reason=voicemail`` and requires
                ``on_voicemail=hang_up``; any value requires
                ``mode=hosted_agent`` (server 422 otherwise).
            outbound_greeting_wait_seconds: Seconds to wait for an outbound
                recipient before opening (0–60). Omit for 1.5 seconds; zero
                requests an immediate opening. Only valid with hosted-agent mode.
            reason: Voice AI's task brief for the call — what to
                accomplish. Required with ``mode=hosted_agent``, invalid
                otherwise.
            caller_id: E.164 number the recipient sees instead of the line's
                own. Must be a verified caller ID of your organization (see
                ``inkbox.caller_ids``); the server answers 422 otherwise.
                Omit to present the line's own number, or, on a hosted-agent
                call, the identity's saved default caller ID. To present
                the line's own number on a hosted-agent call when a default
                is saved, pass the line's own number here. A saved default
                is not used on a call to that same number; that call
                presents the line's own number. Callbacks and texts to a
                caller ID reach that number's owner, not the agent.

        Returns:
            The created call record with current rate limit info.
        """
        origination_value = (
            origination.value if isinstance(origination, CallOrigin) else origination
        )
        mode_value = mode.value if isinstance(mode, CallMode) else mode
        body: dict[str, Any] = {
            "to_number": to_number,
            "origination": origination_value,
            "mode": mode_value,
        }
        if hosted_agent_authority_mode is not None:
            body["hosted_agent_authority_mode"] = (
                hosted_agent_authority_mode.value
                if isinstance(hosted_agent_authority_mode, HostedAgentAuthorityMode)
                else hosted_agent_authority_mode
            )
        if voicemail_detection is not None:
            body["voicemail_detection"] = (
                voicemail_detection.value
                if isinstance(voicemail_detection, VoicemailDetection)
                else voicemail_detection
            )
        if on_voicemail is not None:
            body["on_voicemail"] = (
                on_voicemail.value
                if isinstance(on_voicemail, OnVoicemail)
                else on_voicemail
            )
        if voicemail_message is not None:
            body["voicemail_message"] = voicemail_message
        if on_screener is not None:
            body["on_screener"] = (
                on_screener.value
                if isinstance(on_screener, OnScreener)
                else on_screener
            )
        if from_number is not None:
            body["from_number"] = from_number
        if agent_identity_id is not None:
            body["agent_identity_id"] = str(agent_identity_id)
        if client_websocket_url is not None:
            body["client_websocket_url"] = client_websocket_url
        if outbound_greeting_wait_seconds is not None:
            if not math.isfinite(outbound_greeting_wait_seconds):
                raise ValueError("outbound_greeting_wait_seconds must be finite")
            body["outbound_greeting_wait_seconds"] = outbound_greeting_wait_seconds
        if reason is not None:
            body["reason"] = reason
        if caller_id is not None:
            body["caller_id"] = caller_id
        data = self._http.post("/place-call", json=body)
        return PhoneCallWithRateLimit._from_dict(data)
