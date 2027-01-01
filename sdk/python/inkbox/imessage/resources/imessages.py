"""
inkbox/imessage/resources/imessages.py

iMessage operations: send, list, conversations, reactions, read
receipts, typing indicators, media upload.

iMessage messaging operations are identity-scoped, so they key off
``conversation_id`` / ``agent_identity_id`` rather than a local number ID.
One-to-one conversations may carry assignment state; groups use an agent's own
line or a shared line belonging to its organization.
"""

from __future__ import annotations

from inkbox._conversation_filters import conversation_filter_params

from typing import TYPE_CHECKING, Any, Literal
from uuid import UUID

from inkbox._message_requests import post_message
from inkbox.imessage.types import (
    IMessage,
    IMessageThread,
    IMessageAssignment,
    IMessageLine,
    IMessageLineList,
    IMessageAddedLines,
    IMessageConnection,
    IMessageConnectionPage,
    IMessageConnectionCounts,
    IMessageConversation,
    IMessageConversationSummary,
    IMessageGroupConnection,
    IMessageNumber,
    IMessageMarkReadResult,
    IMessageMediaUpload,
    IMessageReaction,
    IMessageReactionType,
    IMessageSendStyle,
    IMessageTriageNumber,
    _validate_idempotency_key,
)

if TYPE_CHECKING:
    from inkbox._http import HttpTransport


_SENDABLE_REACTIONS = (
    "love",
    "like",
    "dislike",
    "laugh",
    "emphasize",
    "question",
    "eyes",
)


def _sendable_reaction_value(reaction: IMessageReactionType | str) -> str:
    value = reaction.value if isinstance(reaction, IMessageReactionType) else reaction
    if value not in _SENDABLE_REACTIONS:
        allowed = ", ".join(_SENDABLE_REACTIONS)
        raise ValueError(f"reaction must be one of: {allowed}")
    return value


class IMessagesResource:

    def __init__(self, http: HttpTransport) -> None:
        self._http = http

    def get_triage_number(self) -> IMessageTriageNumber:
        """Return the active triage number and the connect command.

        Recipients text the returned ``connect_command`` (e.g.
        ``connect @your-handle``) to the triage ``number`` to get
        connected to an agent identity. Resolve this at runtime instead
        of hardcoding the number — it can change.

        Raises:
            InkboxAPIError: 404 when no triage number is active.
        """
        data = self._http.get("/triage-number")
        return IMessageTriageNumber._from_dict(data)

    def list_lines(self) -> IMessageLineList:
        """List your iMessage numbers and Inkbox shared number usage (admin API key)."""
        return IMessageLineList._from_dict(self._http.get("/lines"))

    def add_lines(
        self, *, idempotency_key: str, quantity: int = 1
    ) -> IMessageAddedLines:
        """Add 1–10 shared numbers within quota, all or none (admin API key).

        Before the first shared number, someone must watch the short video in the
        Inkbox console. Generate a key once and reuse it with the same quantity
        when retrying the same request.
        """
        if (
            isinstance(quantity, bool)
            or not isinstance(quantity, int)
            or not 1 <= quantity <= 10
        ):
            raise ValueError("quantity must be an integer from 1 to 10")
        key = _validate_idempotency_key(idempotency_key)
        data = self._http.post(
            "/lines", json={"quantity": quantity}, headers={"Idempotency-Key": key}
        )
        return IMessageAddedLines._from_dict(data)

    def share_line(self, line_id: UUID | str) -> IMessageLine:
        """Share a number nobody uses yet (admin API key, same video requirement as add_lines)."""
        return self._set_line_type(line_id, "organization_shared")

    def stop_sharing_line(self, line_id: UUID | str) -> IMessageLine:
        """Disconnect everyone on this number and keep it, with nobody using it (admin API key).

        History, quota usage and billing are unchanged.
        """
        return self._set_line_type(line_id, "dedicated")

    def _set_line_type(self, line_id: UUID | str, line_type: str) -> IMessageLine:
        data = self._http.patch(
            f"/lines/{UUID(str(line_id))}", json={"line_type": line_type}
        )
        return IMessageLine._from_dict(data)

    def search_connections(
        self,
        *,
        q: str | None = None,
        kind: Literal["person", "group"] | None = None,
        status: Literal["connected", "no_messages"] | None = None,
        include_ended: bool | None = None,
        participants: list[str] | None = None,
        line_id: UUID | str | None = None,
        line_type: Literal["dedicated", "organization_shared", "inkbox_shared"]
        | None = None,
        agent_identity_id: UUID | str | None = None,
        sort: Literal["newest", "oldest"] | None = None,
        cursor: str | None = None,
        limit: int = 50,
    ) -> IMessageConnectionPage:
        """Search people and groups with an admin API key, one page at a time.

        Use a contact name, number or handle for q. participants matches exact
        E.164 numbers or email addresses (1–100, any match), including groups
        they are in. include_ended adds ended rows after connected ones and
        requires q or participants. Keep filters unchanged when passing
        next_cursor as cursor. Counts are first-page only.
        """
        if (
            isinstance(limit, bool)
            or not isinstance(limit, int)
            or not 1 <= limit <= 100
        ):
            raise ValueError("limit must be an integer from 1 to 100")
        if q is not None and len(q) > 255:
            raise ValueError("q cannot exceed 255 characters")
        if include_ended and participants is None and not (q and q.strip()):
            raise ValueError("q or participants is required to search ended connections")
        if include_ended and status not in (None, "connected"):
            raise ValueError("include_ended requires connected status")
        params: dict[str, Any] = {
            "limit": limit,
            **conversation_filter_params(participants, None),
        }
        for name, value in (
            ("q", q),
            ("kind", kind),
            ("status", status),
            ("include_ended", include_ended),
            ("line_id", line_id),
            ("line_type", line_type),
            ("agent_identity_id", agent_identity_id),
            ("sort", sort),
            ("cursor", cursor),
        ):
            if value is not None:
                params[name] = str(value) if isinstance(value, UUID) else value
        return IMessageConnectionPage._from_dict(
            self._http.get("/connections", params=params)
        )

    def get_connection(self, connection_id: UUID | str) -> IMessageConnection:
        """Read one connection, connected or ended. Requires an admin API key.

        Shows its number, status and end reason. Reading never connects anyone.

        Args:
            connection_id: A search result's id, or the assignment id returned
                when you connected a person.
        """
        return IMessageConnection._from_dict(
            self._http.get(f"/connections/{UUID(str(connection_id))}")
        )

    def get_connection_counts(self) -> IMessageConnectionCounts:
        """Return person and group counts per agent (admin API key)."""
        return IMessageConnectionCounts._from_dict(
            self._http.get("/connections/counts")
        )

    def list_numbers(self) -> list[IMessageNumber]:
        """List the organization's dedicated iMessage lines.

        Attached and unattached numbers are both returned. Released numbers are
        excluded by the server.
        """
        data = self._http.get("/numbers")
        return [IMessageNumber._from_dict(number) for number in data]

    def claim_number(
        self,
        *,
        idempotency_key: str,
    ) -> IMessageNumber:
        """Claim a new dedicated iMessage line for the organization.

        ``idempotency_key`` must be stable across retries of the same logical
        claim. Dedicated lines may start new conversations, subject to
        server-side consent, contact-rule, and rate-limit checks.

        Raises:
            DedicatedIMessageNumberQuotaExceededError: The organization has
                reached its plan limit.
            DedicatedIMessageNumberInventoryPendingError: No number is
                currently available; retry after the reported interval.
            IdempotencyKeyReusedError: The key was previously used for
                a different claim.
        """
        key = _validate_idempotency_key(idempotency_key)
        data = self._http.post(
            "/numbers",
            json={},
            headers={"Idempotency-Key": key},
        )
        return IMessageNumber._from_dict(data)

    def get(self, message_id: UUID | str, *, agent_identity_id: UUID | str | None = None) -> IMessage:
        """Read one visible message and its current delivery status."""
        params = {"agent_identity_id": str(agent_identity_id)} if agent_identity_id is not None else None
        data = self._http.get(f"/messages/{message_id}", params=params)
        return IMessage._from_dict(data)

    def get_thread(
        self, message_id: UUID | str, *, limit: int = 50,
        cursor: str | None = None, agent_identity_id: UUID | str | None = None,
    ) -> IMessageThread:
        """Get a chronological thread page using any visible message in it."""
        return self._get_thread_page(f"/messages/{message_id}/thread", limit, cursor, agent_identity_id)

    def get_conversation_thread(
        self, conversation_id: UUID | str, thread_id: UUID | str, *,
        limit: int = 50, cursor: str | None = None,
        agent_identity_id: UUID | str | None = None,
    ) -> IMessageThread:
        """Get a thread by its opaque ID within a conversation."""
        return self._get_thread_page(
            f"/conversations/{conversation_id}/threads/{thread_id}", limit, cursor, agent_identity_id,
        )

    def _get_thread_page(
        self, path: str, limit: int, cursor: str | None,
        agent_identity_id: UUID | str | None,
    ) -> IMessageThread:
        params: dict[str, Any] = {"limit": limit}
        if cursor is not None:
            params["cursor"] = cursor
        if agent_identity_id is not None:
            params["agent_identity_id"] = str(agent_identity_id)
        return IMessageThread._from_dict(self._http.get(path, params=params))

    def send(
        self,
        *,
        to: str | list[str] | None = None,
        conversation_id: UUID | str | None = None,
        text: str | None = None,
        media_urls: list[str] | None = None,
        send_style: IMessageSendStyle | str | None = None,
        agent_identity_id: UUID | str | None = None,
        idempotency_key: str | None = None,
        reply_to_message_id: UUID | str | None = None,
        plain_reply_fallback: bool = True,
        send_as_voice_note: bool = False,
        fallback_to_text: bool = True,
    ) -> IMessage:
        """Send an outbound iMessage.

        On Inkbox shared numbers, a recipient must connect first.
        An agent can start a group on its dedicated line or, without one,
        on a shared line belonging to its organization. A dedicated line
        can also start one-to-one conversations, subject to policy checks.

        Args:
            to: One E.164 recipient or 1–20 distinct recipients. Two or more
                recipients select or create a group.
                Mutually exclusive with ``conversation_id``.
            conversation_id: Existing conversation UUID to reply into.
            reply_to_message_id: Message to reply to in that conversation.
                Requires ``conversation_id`` and cannot be used with ``to``.
            plain_reply_fallback: Allow an ordinary message in the same conversation
                when native threading is unsupported (default True). False requires
                a native reply. Ignored without ``reply_to_message_id``.
            text: Message body.
            media_urls: Media URLs (at most one). Pass with ``text`` or
                by themselves. Use :meth:`upload_media` to turn raw
                bytes into a sendable URL first.
            send_style: Optional expressive send style (see
                ``IMessageSendStyle``). The same styles work for one-to-one
                sends, new groups, and replies by group ``conversation_id``;
                they may be combined with the single supported media URL.
            send_as_voice_note: Speak ``text`` (at most 600 characters) in the
                agent's voice and send it as a native voice note. Requires
                ``text``; no media or ``send_style``.
            fallback_to_text: When a voice note can't be produced, send ``text``
                as an ordinary message (default True). False makes the send fail.
            agent_identity_id: Identity to send as. Required for
                org-wide API keys when sending by ``to``; ignored for
                identity-scoped keys (the key's identity wins).
            idempotency_key: Optional key to reuse across calls with identical input.
                Omitted keys are generated per call and preserved during retries.

        Returns:
            The queued ``IMessage`` row. Inbound replies and reactions
            arrive via identity-owned webhook subscriptions
            (``inkbox.webhooks.subscriptions.create(agent_identity_id=...,
            url=..., event_types=["imessage.received", ...])``).

        Raises:
            InkboxAPIError: 400 when the identity is not iMessage-enabled;
                404 when no assignment exists (shared service includes the
                connect command and router number); 409 when an
                existing conversation is inactive or a recipient-first line
                has not received a message yet, with setup-appropriate next
                steps in the detail; 429 when the identity's rolling 24-hour
                send cap is reached, or when a new group would exceed the
                agent's (``imessage_new_group_quota_exceeded``) or every
                shared line's (``imessage_line_new_group_quota_exceeded``)
                rolling 24-hour group-start limit.
            RecipientBlockedError: 403 when the recipient is blocked by a
                contact rule.
        """
        if reply_to_message_id is not None and (conversation_id is None or to is not None):
            raise ValueError("reply_to_message_id requires conversation_id and cannot be used with to")
        body: dict[str, Any] = {}
        if reply_to_message_id is not None:
            body["reply_to_message_id"] = str(reply_to_message_id)
            body["plain_reply_fallback"] = plain_reply_fallback
        if to is not None:
            body["to"] = to
        if conversation_id is not None:
            body["conversation_id"] = str(conversation_id)
        if text is not None:
            body["text"] = text
        if media_urls is not None:
            body["media_urls"] = media_urls
        if send_style is not None:
            body["send_style"] = (
                send_style.value if isinstance(send_style, IMessageSendStyle) else send_style
            )
        if send_as_voice_note:
            body["send_as_voice_note"] = True
        if not fallback_to_text:
            body["fallback_to_text"] = False

        params: dict[str, Any] | None = None
        if agent_identity_id is not None:
            params = {"agent_identity_id": str(agent_identity_id)}
        data = post_message(self._http, "/messages", json=body, params=params, idempotency_key=idempotency_key)
        return IMessage._from_dict(data["message"])

    def list(
        self,
        *,
        agent_identity_id: UUID | str | None = None,
        conversation_id: UUID | str | None = None,
        limit: int = 50,
        offset: int = 0,
        is_read: bool | None = None,
        is_blocked: bool | None = None,
        include_groups: bool = False,
        start_datetime: str | None = None,
        end_datetime: str | None = None,
        tz: str | None = None,
        thread_id: UUID | str | None = None,
    ) -> list[IMessage]:
        """List iMessages visible to the caller, newest first.

        Identity-scoped API keys never see contact-rule-blocked rows
        regardless of ``is_blocked`` — the server filters them at the
        access-policy layer. Admin-scoped keys and JWT humans see
        everything by default.

        Args:
            agent_identity_id: Narrow to one agent identity. Ignored
                for identity-scoped keys (always their own identity).
            conversation_id: Narrow to one conversation.
            thread_id: Narrow to a thread; requires ``conversation_id``.
            limit: Max results to return (1–200).
            offset: Pagination offset.
            is_read: Filter by read state (``True``, ``False``, or ``None`` for all).
            is_blocked: Tri-state filter — ``True`` for only blocked,
                ``False`` for only non-blocked, ``None`` for all.
            include_groups: Include group messages. Defaults to ``False`` for
                backwards-compatible one-to-one listings. A specific
                ``conversation_id`` is returned even when this is ``False``.
            start_datetime: Inclusive lower bound on ``created_at`` (str). Bare
                dates resolve to the start of that day; naive datetimes are
                interpreted in ``tz``; zoned datetimes are exact instants.
                ``None`` leaves the range open on this side.
            end_datetime: Upper bound on ``created_at`` (str). A bare date is
                whole-day inclusive. ``None`` leaves the range open.
            tz: IANA timezone name (str) governing zone-less values;
                ``None`` means UTC.
        """
        if thread_id is not None and conversation_id is None:
            raise ValueError("thread_id requires conversation_id")
        params: dict[str, Any] = {"limit": limit, "offset": offset}
        if thread_id is not None:
            params["thread_id"] = str(thread_id)
        if agent_identity_id is not None:
            params["agent_identity_id"] = str(agent_identity_id)
        if conversation_id is not None:
            params["conversation_id"] = str(conversation_id)
        if is_read is not None:
            params["is_read"] = is_read
        if is_blocked is not None:
            params["is_blocked"] = is_blocked
        if include_groups:
            params["include_groups"] = True
        if start_datetime is not None:
            params["start_datetime"] = start_datetime
        if end_datetime is not None:
            params["end_datetime"] = end_datetime
        if tz is not None:
            params["tz"] = tz
        data = self._http.get("/messages", params=params)
        return [IMessage._from_dict(m) for m in data]

    def list_assignments(
        self,
        *,
        agent_identity_id: UUID | str | None = None,
        limit: int = 50,
        offset: int = 0,
    ) -> list[IMessageAssignment]:
        """List active iMessage connections, newest first.

        One row per recipient currently connected to an agent identity
        through triage. Released connections are not returned.

        Args:
            agent_identity_id: Narrow to one agent identity. Ignored
                for identity-scoped keys (always their own identity).
            limit: Max results to return (1–200).
            offset: Pagination offset.
        """
        params: dict[str, Any] = {"limit": limit, "offset": offset}
        if agent_identity_id is not None:
            params["agent_identity_id"] = str(agent_identity_id)
        data = self._http.get("/assignments", params=params)
        return [IMessageAssignment._from_dict(a) for a in data]

    def release_assignment(self, assignment_id: UUID | str) -> None:
        """Release an active iMessage connection.

        Requires an admin API key; identity-scoped keys are rejected. Inbound
        from the recipient stops routing to the agent and the shared line can
        be reassigned. The recipient is not notified and can reconnect by
        texting the triage number again. Raises ``NotFoundError`` if the
        connection does not exist or is already released.

        Args:
            assignment_id: UUID of the connection, from ``list_assignments``.
        """
        self._http.delete(f"/assignments/{assignment_id}")

    def create_group_connection(
        self, *, agent_identity_id: UUID | str
    ) -> IMessageGroupConnection:
        """Request a number and code to link an existing group. Requires an admin API key.

        Have a member add the number and post the code as plain text in the
        group before ``expires_at``. Poll :meth:`get_group_connection` until
        active or released.
        Inkbox must be able to verify when the code was sent.
        Repeating the request returns the same pending offer only if the
        agent still has iMessage enabled and no dedicated line.

        Args:
            agent_identity_id: iMessage-enabled agent without its own line.

        Returns:
            The pending connection on one of the organization's shared lines.

        Raises:
            InkboxAPIError: 400 if iMessage is disabled; 403 without admin access;
                404 for an unknown agent; 409 if the agent has a dedicated
                line (``imessage_identity_has_dedicated_line``) or if
                no line is available.
                For 409 ``imessage_connection_busy``, wait one second before retrying.
                For 429 (too many number offers), honor ``Retry-After`` if present.
        """
        body = {"agent_identity_id": str(UUID(str(agent_identity_id)))}
        return IMessageGroupConnection._from_dict(
            self._http.post("/group-connections", json=body)
        )

    def get_group_connection(
        self, connection_id: UUID | str
    ) -> IMessageGroupConnection:
        """Read a group connection. Requires an admin API key.

        Args:
            connection_id: Connection UUID, not the conversation UUID.

        Returns:
            The pending, active or released connection.
        """
        return IMessageGroupConnection._from_dict(
            self._http.get(f"/group-connections/{UUID(str(connection_id))}")
        )

    def list_group_connections(
        self, *, agent_identity_id: UUID | str | None = None
    ) -> list[IMessageGroupConnection]:
        """List group connections. Requires an admin API key.

        Args:
            agent_identity_id: Optionally narrow the list to one agent.

        Returns:
            Pending and active connections of both origins, newest first.
        """
        params = {}
        if agent_identity_id is not None:
            params["agent_identity_id"] = str(agent_identity_id)
        data = self._http.get("/group-connections", params=params)
        return [IMessageGroupConnection._from_dict(row) for row in data]

    def change_group_connection_number(
        self, connection_id: UUID | str
    ) -> IMessageGroupConnection:
        """Request another number for a pending connection. Requires an admin API key.

        The agent must still have iMessage enabled and no dedicated line.

        Args:
            connection_id: Pending connection UUID.

        Returns:
            The same connection and code with a different number and new deadline.

        Raises:
            InkboxAPIError: 400 if iMessage is disabled; 403 without admin access;
                404 for an unknown agent or connection; 409 if the agent has a dedicated
                line (``imessage_identity_has_dedicated_line``), or if
                no other line is available or the request is no longer pending.
                For 409 ``imessage_connection_busy``, wait one second before retrying.
                For 429 (too many number offers), honor ``Retry-After`` if present.
        """
        return IMessageGroupConnection._from_dict(
            self._http.post(
                f"/group-connections/{UUID(str(connection_id))}/change-number"
            )
        )

    def delete_group_connection(self, connection_id: UUID | str) -> None:
        """Cancel a request or disconnect an active group. Requires an admin API key.

        The number stays in the group and the agent keeps its conversation history.

        Args:
            connection_id: Connection UUID, not the conversation UUID.

        Raises:
            InkboxAPIError: 404 for an unknown or already released connection.
        """
        self._http.delete(f"/group-connections/{UUID(str(connection_id))}")

    def list_conversations(
        self,
        *,
        agent_identity_id: UUID | str | None = None,
        limit: int = 50,
        offset: int = 0,
        is_blocked: bool | None = None,
        include_groups: bool = False,
        start_datetime: str | None = None,
        end_datetime: str | None = None,
        tz: str | None = None,
        participants: list[str] | None = None,
        contact_id: UUID | str | None = None,
    ) -> list[IMessageConversationSummary]:
        """List iMessage conversations with latest-message preview.

        Args:
            participants: Match any email address or E.164 phone number (1–100).
            contact_id: Match all accessible active identifiers of this contact;
                mutually exclusive with participants.
            agent_identity_id: Narrow to one agent identity. Ignored
                for identity-scoped keys (always their own identity).
            limit: Max results to return (1–200).
            offset: Pagination offset.
            is_blocked: Tri-state filter applied to the underlying
                messages — ``True`` for only blocked, ``False`` for only
                non-blocked, ``None`` for all.
            include_groups: Include group conversations. Defaults to ``False``.
            start_datetime: Inclusive lower bound on ``created_at`` (str). Bare
                dates resolve to the start of that day; naive datetimes are
                interpreted in ``tz``; zoned datetimes are exact instants.
                ``None`` leaves the range open on this side.
            end_datetime: Upper bound on ``created_at`` (str). A bare date is
                whole-day inclusive. ``None`` leaves the range open.
            tz: IANA timezone name (str) governing zone-less values;
                ``None`` means UTC.
        """
        params: dict[str, Any] = {"limit": limit, "offset": offset, **conversation_filter_params(participants, contact_id)}
        if agent_identity_id is not None:
            params["agent_identity_id"] = str(agent_identity_id)
        if is_blocked is not None:
            params["is_blocked"] = is_blocked
        if include_groups:
            params["include_groups"] = True
        if start_datetime is not None:
            params["start_datetime"] = start_datetime
        if end_datetime is not None:
            params["end_datetime"] = end_datetime
        if tz is not None:
            params["tz"] = tz
        data = self._http.get("/conversations", params=params)
        return [IMessageConversationSummary._from_dict(c) for c in data]

    def get_conversation(
        self,
        conversation_id: UUID | str,
        *,
        agent_identity_id: UUID | str | None = None,
    ) -> IMessageConversation:
        """Get one iMessage conversation by ID.

        Args:
            conversation_id: UUID of the conversation.
            agent_identity_id: Optional identity assertion; 404s when
                the conversation belongs to a different identity.
        """
        params: dict[str, Any] = {}
        if agent_identity_id is not None:
            params["agent_identity_id"] = str(agent_identity_id)
        data = self._http.get(f"/conversations/{conversation_id}", params=params)
        return IMessageConversation._from_dict(data)

    def send_reaction(
        self,
        *,
        message_id: UUID | str,
        reaction: IMessageReactionType | str,
        part_index: int = 0,
    ) -> IMessageReaction:
        """Send a tapback reaction to an inbound one-to-one or group message.

        Args:
            message_id: UUID of the message being reacted to.
            reaction: Tapback kind. Sends accept ``love``, ``like``,
                ``dislike``, ``laugh``, ``emphasize``, ``question``, and
                ``eyes``. ``custom`` is inbound-only and rejected locally.
            part_index: Part of a multi-part message to react to.

        Raises:
            ValueError: If ``reaction`` is custom or not one of the seven
                provider-supported named tapbacks.
        """
        body: dict[str, Any] = {
            "message_id": str(message_id),
            "reaction": _sendable_reaction_value(reaction),
            "part_index": part_index,
        }
        data = self._http.post("/reactions", json=body)
        return IMessageReaction._from_dict(data)

    def remove_reaction(self, reaction_id: UUID | str) -> None:
        """Take back a tapback this agent sent.

        Only the sender can remove a tapback, so a reaction the other party
        sent is rejected. A tapback Inkbox already shows as gone -- taken back
        already, or replaced by a newer one -- succeeds without contacting the
        messaging network. A failed removal leaves the tapback in place rather
        than clearing it locally, so the call can be retried.

        Args:
            reaction_id: UUID of the reaction to take back.
        """
        self._http.delete(f"/reactions/{reaction_id}")

    def mark_conversation_read(
        self,
        conversation_id: UUID | str,
    ) -> IMessageMarkReadResult:
        """Send a one-to-one read receipt and mark inbound messages read locally.

        Group conversations are unsupported and return 409.
        Non-phone conversations are receive-only and return 422 recipient_not_e164.

        Args:
            conversation_id: UUID of the conversation.

        Returns:
            ``IMessageMarkReadResult`` with the count of rows updated.
        """
        data = self._http.post(
            "/mark-read",
            json={"conversation_id": str(conversation_id)},
        )
        return IMessageMarkReadResult._from_dict(data)

    def send_typing(self, conversation_id: UUID | str) -> None:
        """Show a typing indicator to a one-to-one recipient.

        Group conversations are unsupported and return 409.
        Non-phone conversations are receive-only and return 422 recipient_not_e164.

        Args:
            conversation_id: UUID of the conversation.
        """
        self._http.post(
            "/typing",
            json={"conversation_id": str(conversation_id)},
        )

    def upload_media(
        self,
        *,
        content: bytes,
        filename: str,
        content_type: str | None = None,
    ) -> IMessageMediaUpload:
        """Upload media and get back a URL usable in ``media_urls``.

        Args:
            content: Raw file bytes (max 10 MiB).
            filename: Original filename, used for type inference.
            content_type: Optional MIME type; defaults server-side to
                ``application/octet-stream``.

        Returns:
            ``IMessageMediaUpload`` with the reusable ``media_url``.
        """
        data = self._http.post_multipart(
            "/media",
            field_name="file",
            filename=filename,
            content=content,
            content_type=content_type or "application/octet-stream",
        )
        return IMessageMediaUpload._from_dict(data)
