"""WhatsApp messaging, shared-number connections, and owned attachments."""

from __future__ import annotations

from inkbox.media import MediaTranscription

from dataclasses import dataclass, field
from datetime import datetime
from enum import StrEnum
import re
import unicodedata
from typing import Any, TYPE_CHECKING
from uuid import UUID

from ._conversation_filters import conversation_filter_params

from inkbox._message_requests import post_message, send_key
from inkbox.sender_access import SenderAccess

if TYPE_CHECKING:
    from inkbox._http import HttpTransport


class WhatsAppDirection(StrEnum):
    INBOUND = "inbound"
    OUTBOUND = "outbound"


class WhatsAppMessageStatus(StrEnum):
    RECEIVED = "received"
    QUEUED = "queued"
    SENDING = "sending"
    SENT = "sent"
    DELIVERED = "delivered"
    FAILED = "failed"
    UNCERTAIN = "uncertain"
    CANCELLED = "cancelled"


class WhatsAppDeliveryState(StrEnum):
    PENDING = "pending"
    DELIVERED = "delivered"
    UNKNOWN = "unknown"


class WhatsAppReactionType(StrEnum):
    LOVE = "love"
    LIKE = "like"
    DISLIKE = "dislike"
    LAUGH = "laugh"
    EMPHASIZE = "emphasize"
    QUESTION = "question"
    EYES = "eyes"
    CUSTOM = "custom"


class WhatsAppReactionStatus(StrEnum):
    QUEUED = "queued"
    SENDING = "sending"
    APPLIED = "applied"
    REMOVED = "removed"
    FAILED = "failed"
    UNCERTAIN = "uncertain"
    SUPERSEDED = "superseded"


class WhatsAppMediaStatus(StrEnum):
    PENDING = "pending"
    READY = "ready"
    UNAVAILABLE = "unavailable"


def _dt(value: str | None) -> datetime | None:
    return datetime.fromisoformat(value) if value else None


@dataclass
class WhatsAppMedia:
    id: UUID
    filename: str
    content_type: str
    size: int | None
    status: WhatsAppMediaStatus
    url: str | None

    transcription: MediaTranscription | None = None

    @classmethod
    def _from_dict(cls, d: dict[str, Any]) -> WhatsAppMedia:
        return cls(
            UUID(d["id"]),
            d["filename"],
            d["content_type"],
            d.get("size"),
            WhatsAppMediaStatus(d["status"]),
            d.get("url"),
            transcription=MediaTranscription._from_dict(d["transcription"])
            if d.get("transcription")
            else None,
        )


@dataclass
class WhatsAppRecipient:
    remote_number: str
    delivery_status: WhatsAppMessageStatus
    delivery_state: WhatsAppDeliveryState
    error_code: str | None
    error_detail: str | None
    sent_at: datetime | None
    delivered_at: datetime | None
    failed_at: datetime | None

    @classmethod
    def _from_dict(cls, d: dict[str, Any]) -> WhatsAppRecipient:
        return cls(
            d["remote_number"],
            WhatsAppMessageStatus(d["delivery_status"]),
            WhatsAppDeliveryState(d["delivery_state"]),
            d.get("error_code"),
            d.get("error_detail"),
            _dt(d.get("sent_at")),
            _dt(d.get("delivered_at")),
            _dt(d.get("failed_at")),
        )


@dataclass
class WhatsAppReaction:
    """A versioned reaction receipt; queued and uncertain are not applied reactions."""

    id: UUID
    target_message_id: UUID
    conversation_id: UUID
    agent_identity_id: UUID
    direction: WhatsAppDirection
    remote_number: str | None
    reaction: WhatsAppReactionType
    custom_emoji: str | None
    emoji: str
    status: WhatsAppReactionStatus
    revision: int
    created_at: datetime
    updated_at: datetime
    removed_at: datetime | None
    local_number: str | None = None
    line_type: str | None = None
    remote_username: str | None = None
    """WhatsApp username of the person who reacted, without the ``@``, when known."""

    @classmethod
    def _from_dict(cls, d: dict[str, Any]) -> WhatsAppReaction:
        return cls(
            local_number=d.get("local_number"), line_type=d.get("line_type"),
            id=UUID(d["id"]), target_message_id=UUID(d["target_message_id"]),
            conversation_id=UUID(d["conversation_id"]), agent_identity_id=UUID(d["agent_identity_id"]),
            direction=WhatsAppDirection(d["direction"]), remote_number=d.get("remote_number"),
            reaction=WhatsAppReactionType(d["reaction"]), custom_emoji=d.get("custom_emoji"), emoji=d["emoji"],
            status=WhatsAppReactionStatus(d["status"]), revision=d["revision"],
            created_at=datetime.fromisoformat(d["created_at"]), updated_at=datetime.fromisoformat(d["updated_at"]),
            removed_at=_dt(d.get("removed_at")), remote_username=d.get("remote_username"))


@dataclass
class WhatsAppMention:
    text: str | None
    phone_number: str | None
    is_agent: bool
    username: str | None = None
    """WhatsApp username of the mentioned person, without the ``@``, when known."""

    @classmethod
    def _from_dict(cls, d: dict[str, Any]) -> WhatsAppMention:
        return cls(
            text=d.get("text"),
            phone_number=d.get("phone_number"),
            is_agent=d.get("is_agent") is True,
            username=d.get("username"),
        )


@dataclass
class WhatsAppMember:
    """One other member of a WhatsApp group.

    A member can have a phone number, a WhatsApp username, both, or neither.
    ``username`` has no leading ``@``.
    """

    phone_number: str | None
    username: str | None

    @classmethod
    def _from_dict(cls, d: dict[str, Any]) -> WhatsAppMember:
        return cls(phone_number=d.get("phone_number"), username=d.get("username"))


@dataclass
class WhatsAppMessage:
    id: UUID
    agent_identity_id: UUID
    conversation_id: UUID
    direction: WhatsAppDirection
    local_number: str | None
    remote_number: str | None
    sender_number: str | None
    participants: list[str]
    content: str | None
    media: list[WhatsAppMedia]
    status: WhatsAppMessageStatus
    delivery_state: WhatsAppDeliveryState | None
    recipients: list[WhatsAppRecipient]
    is_read: bool
    is_blocked: bool
    error_code: str | None
    error_detail: str | None
    source_at: datetime | None
    created_at: datetime
    updated_at: datetime
    sent_at: datetime | None
    delivered_at: datetime | None
    failed_at: datetime | None
    status_observed_at: datetime | None
    status_refresh_pending: bool
    reply_to_message_id: UUID | None = None
    thread_id: UUID | None = None
    thread_root_message_id: UUID | None = None
    reactions: list[WhatsAppReaction] = field(default_factory=list)

    logical_conversation_id: UUID | None = field(default=None, kw_only=True)
    sender_access: SenderAccess | None = field(default=None, kw_only=True)
    mentions: list[WhatsAppMention] = field(default_factory=list, kw_only=True)
    agent_mentioned: bool = field(default=False, kw_only=True)
    is_group: bool = field(default=False, kw_only=True)
    group_name: str | None = field(default=None, kw_only=True)
    unresolved_participant_count: int = field(default=0, kw_only=True)
    line_type: str | None = field(default=None, kw_only=True)
    sender_username: str | None = field(default=None, kw_only=True)
    """WhatsApp username of the author when the message was sent, without the ``@``."""

    @classmethod
    def _from_dict(cls, d: dict[str, Any]) -> WhatsAppMessage:
        return cls(
            line_type=d.get("line_type"),
            sender_username=d.get("sender_username"),
            mentions=[WhatsAppMention._from_dict(item) for item in d.get("mentions", [])],
            sender_access=d.get("sender_access"),
            agent_mentioned=d.get("agent_mentioned") is True,
            is_group=d.get("is_group", False),
            group_name=d.get("group_name"),
            unresolved_participant_count=d.get("unresolved_participant_count", 0),
            id=UUID(d["id"]),
            agent_identity_id=UUID(d["agent_identity_id"]),
            conversation_id=UUID(d["conversation_id"]),
            logical_conversation_id=UUID(d["logical_conversation_id"]) if d.get("logical_conversation_id") else None,
            direction=WhatsAppDirection(d["direction"]),
            local_number=d.get("local_number"),
            remote_number=d["remote_number"],
            sender_number=d["sender_number"],
            participants=d["participants"],
            content=d.get("content"),
            media=[WhatsAppMedia._from_dict(x) for x in d["media"]],
            status=WhatsAppMessageStatus(d["status"]),
            delivery_state=WhatsAppDeliveryState(d["delivery_state"])
            if d.get("delivery_state")
            else None,
            recipients=[WhatsAppRecipient._from_dict(x) for x in d["recipients"]],
            is_read=d["is_read"],
            is_blocked=d.get("is_blocked", False),
            error_code=d.get("error_code"),
            error_detail=d.get("error_detail"),
            source_at=_dt(d.get("source_at")),
            created_at=datetime.fromisoformat(d["created_at"]),
            updated_at=datetime.fromisoformat(d["updated_at"]),
            sent_at=_dt(d.get("sent_at")),
            delivered_at=_dt(d.get("delivered_at")),
            failed_at=_dt(d.get("failed_at")),
            status_observed_at=_dt(d.get("status_observed_at")),
            status_refresh_pending=d.get("status_refresh_pending", False),
            reply_to_message_id=UUID(d["reply_to_message_id"]) if d.get("reply_to_message_id") else None,
            thread_id=UUID(d["thread_id"]) if d.get("thread_id") else None,
            thread_root_message_id=UUID(d["thread_root_message_id"]) if d.get("thread_root_message_id") else None,
            reactions=[WhatsAppReaction._from_dict(row) for row in d.get("reactions", [])],
        )


@dataclass
class WhatsAppConversation:
    id: UUID
    agent_identity_id: UUID
    local_number: str | None
    remote_number: str | None
    participants: list[str]
    created_at: datetime
    updated_at: datetime

    active_conversation_id: UUID | None = field(default=None, kw_only=True)
    is_group: bool = field(default=False, kw_only=True)
    group_name: str | None = field(default=None, kw_only=True)
    unresolved_participant_count: int = field(default=0, kw_only=True)
    line_type: str | None = field(default=None, kw_only=True)
    members: list[WhatsAppMember] | None = field(default=None, kw_only=True)
    """Other group members, including those without a visible phone number.

    ``None`` for one-to-one conversations and for groups whose member details
    are not available. ``participants`` still lists known phone numbers only.
    """

    @classmethod
    def _from_dict(cls, d: dict[str, Any]) -> WhatsAppConversation:
        return cls(
            UUID(d["id"]),
            UUID(d["agent_identity_id"]),
            d.get("local_number"),
            d["remote_number"],
            d["participants"],
            datetime.fromisoformat(d["created_at"]),
            datetime.fromisoformat(d["updated_at"]),
            line_type=d.get("line_type"),
            active_conversation_id=UUID(d["active_conversation_id"]) if d.get("active_conversation_id") else None,
            is_group=d.get("is_group", False),
            group_name=d.get("group_name"),
            unresolved_participant_count=d.get("unresolved_participant_count", 0),
            members=[WhatsAppMember._from_dict(item) for item in d["members"]]
            if d.get("members") is not None
            else None,
        )


@dataclass
class WhatsAppConversationSummary(WhatsAppConversation):
    latest_text: str | None
    latest_message_at: datetime | None
    latest_direction: WhatsAppDirection | None
    latest_has_media: bool
    unread_count: int
    total_count: int

    @classmethod
    def _from_dict(cls, d: dict[str, Any]) -> WhatsAppConversationSummary:
        return cls(
            **vars(WhatsAppConversation._from_dict(d)),
            latest_text=d.get("latest_text"),
            latest_message_at=_dt(d.get("latest_message_at")),
            latest_direction=WhatsAppDirection(d["latest_direction"])
            if d.get("latest_direction")
            else None,
            latest_has_media=d["latest_has_media"],
            unread_count=d["unread_count"],
            total_count=d["total_count"],
        )


@dataclass
class WhatsAppMarkReadResult:
    conversation_id: UUID
    updated_count: int
    read_receipts_sent: bool = False


@dataclass
class WhatsAppChannelStatus:
    enabled: bool
    number: str | None
    status: str

    @classmethod
    def _from_dict(cls, d: dict[str, Any]) -> WhatsAppChannelStatus:
        return cls(d["enabled"], d.get("number"), d["status"])


def _owner(value: UUID | str | None) -> dict[str, str]:
    return {"agent_identity_id": str(value)} if value is not None else {}


@dataclass
class WhatsAppOnboarding:
    """A message draft. Router fields are absent for legacy direct-link responses."""

    agent_identity_id: UUID
    number: str | None
    message_text: str
    message_link: str | None
    message_qr_png_data_url: str | None
    ready: bool
    triage_number: str | None = None
    connect_command: str | None = None
    connect_link: str | None = None
    connect_qr_png_data_url: str | None = None

    @classmethod
    def _from_dict(cls, d: dict[str, Any]) -> WhatsAppOnboarding:
        return cls(
            agent_identity_id=UUID(d["agent_identity_id"]),
            number=d.get("triage_number", d.get("number")),
            message_text=d.get("connect_command", d.get("message_text", "")),
            message_link=d.get("connect_link", d.get("message_link")),
            message_qr_png_data_url=d.get("connect_qr_png_data_url", d.get("message_qr_png_data_url")),
            ready=d["ready"], triage_number=d.get("triage_number"),
            connect_command=d.get("connect_command"), connect_link=d.get("connect_link"),
            connect_qr_png_data_url=d.get("connect_qr_png_data_url"),
        )


@dataclass
class WhatsAppLimits:
    agent_identity_id: UUID
    limits: dict[str, int]
    usage: dict[str, int]

    @classmethod
    def _from_dict(cls, d: dict[str, Any]) -> WhatsAppLimits:
        return cls(UUID(d["agent_identity_id"]), dict(d["limits"]), dict(d["usage"]))


@dataclass
class WhatsAppAssignment:
    """An agent's shared-number assignment."""

    id: UUID
    remote_number: str
    agent_identity_id: UUID
    organization_id: str
    status: str
    released_at: datetime | None
    created_at: datetime
    updated_at: datetime
    local_number: str | None = None
    line_type: str | None = None

    @classmethod
    def _from_dict(cls, d: dict[str, Any]) -> WhatsAppAssignment:
        return cls(UUID(d["id"]), d["remote_number"], UUID(d["agent_identity_id"]),
                   d["organization_id"], d["status"], _dt(d.get("released_at")),
                   datetime.fromisoformat(d["created_at"]), datetime.fromisoformat(d["updated_at"]),
                   local_number=d.get("local_number"), line_type=d.get("line_type"))


@dataclass
class WhatsAppConnectResult:
    """An assignment and conversation; connecting sends no message.

    assigned_number is absent for global shared numbers. The recipient connects
    through the triage number and must write first before the agent can reply.
    """

    assignment: WhatsAppAssignment
    conversation_id: UUID
    assigned_number: str | None
    already_connected: bool
    awaiting_inbound: bool

    @classmethod
    def _from_dict(cls, d: dict[str, Any]) -> WhatsAppConnectResult:
        return cls(WhatsAppAssignment._from_dict(d["assignment"]), UUID(d["conversation_id"]),
                   d.get("assigned_number"), d["already_connected"], d["awaiting_inbound"])


@dataclass
class WhatsAppDisconnectResult:
    """The released assignment ID, or None when already disconnected."""

    assignment_id: UUID | None
    disconnected: bool

    @classmethod
    def _from_dict(cls, d: dict[str, Any]) -> WhatsAppDisconnectResult:
        value = d.get("assignment_id")
        return cls(UUID(value) if value else None, d.get("disconnected", True))


@dataclass
class WhatsAppGroupConnection:
    """A request to bring an agent into a WhatsApp group through a shared number.

    Add ``number`` to the group and send ``code`` (6 digits) there before ``expires_at``.
    Anyone in the group can send it, so treat it like a one-time secret.
    ``status`` is ``pending`` until the code arrives, then ``active``;
    ``released`` carries a ``release_reason`` of ``expired``, ``disconnected``,
    ``agent_disabled`` or ``account_unavailable``. ``code`` is set only while
    pending. ``conversation_id`` and ``group_name`` are set once active.
    """

    id: UUID
    agent_identity_id: UUID
    organization_id: str
    number: str
    code: str | None
    status: str
    release_reason: str | None
    expires_at: datetime
    conversation_id: UUID | None
    group_name: str | None
    linked_at: datetime | None
    released_at: datetime | None
    created_at: datetime
    updated_at: datetime

    @classmethod
    def _from_dict(cls, d: dict[str, Any]) -> WhatsAppGroupConnection:
        return cls(UUID(d["id"]), UUID(d["agent_identity_id"]), d["organization_id"],
                   d["number"], d.get("code"), d["status"], d.get("release_reason"),
                   datetime.fromisoformat(d["expires_at"]),
                   UUID(d["conversation_id"]) if d.get("conversation_id") else None,
                   d.get("group_name"), _dt(d.get("linked_at")), _dt(d.get("released_at")),
                   datetime.fromisoformat(d["created_at"]), datetime.fromisoformat(d["updated_at"]))


@dataclass
class WhatsAppTriageNumber:
    """The number, connect draft and QR code used to reach agents."""

    number: str
    connect_command: str
    whatsapp_link: str
    connect_qr_png_data_url: str

    @classmethod
    def _from_dict(cls, d: dict[str, Any]) -> WhatsAppTriageNumber:
        return cls(d["number"], d["connect_command"], d["whatsapp_link"], d["connect_qr_png_data_url"])


def _recipient(value: str) -> str:
    if not isinstance(value, str) or not re.fullmatch(r"\+[1-9][0-9]{6,14}", value):
        raise ValueError("Provide one E.164 recipient_number")
    return value


@dataclass
class WhatsAppNumber:
    """An already-owned dedicated number and its assignment readiness."""
    id: UUID
    number: str
    agent_identity_id: UUID | None
    revision: int
    state: str
    binding_state: str | None
    assignable: bool
    unavailable_reason: str | None

    @classmethod
    def _from_dict(cls, d: dict[str, Any]) -> WhatsAppNumber:
        return cls(UUID(d["id"]), d["number"], UUID(d["agent_identity_id"]) if d.get("agent_identity_id") else None,
                   d["revision"], d["state"], d.get("binding_state"), d["assignable"], d.get("unavailable_reason"))


@dataclass
class WhatsAppNumberList:
    numbers: list[WhatsAppNumber]
    has_more: bool


@dataclass
class WhatsAppRouter:
    id: UUID
    number: str
    revision: int
    state: str
    profile_display_name: str | None
    accepting_new_connections: bool

    @classmethod
    def _from_dict(cls, d: dict[str, Any]) -> WhatsAppRouter:
        return cls(UUID(d["id"]), d["number"], d["revision"], d["state"],
                   d.get("profile_display_name"), d["accepting_new_connections"])


@dataclass
class WhatsAppRouterThread:
    remote_number: str
    last_message_at: datetime
    latest_text: str
    message_count: int


@dataclass
class WhatsAppRouterThreads:
    items: list[WhatsAppRouterThread]
    has_more: bool


@dataclass
class WhatsAppRouterMessage:
    id: UUID
    direction: str
    content: str
    status: str
    created_at: datetime


@dataclass
class WhatsAppRouterMessages:
    items: list[WhatsAppRouterMessage]
    has_more: bool


_UNSET = object()


class WhatsAppResource:
    """Direct and existing-group WhatsApp on dedicated and shared numbers.

    WhatsApp never starts a conversation by default: an agent replies after the
    recipient messages first. Shared numbers never start conversations; dedicated
    numbers can only with approval for your organization. Otherwise sends fail with
    ``409 whatsapp_awaiting_inbound``.

    Send acceptance is not delivery confirmation. Reuse a logical send's key
    and owned media IDs after an uncertain outcome; never re-upload to retry it.
    """

    def __init__(self, http: HttpTransport) -> None:
        self._http = http

    def send(
        self,
        *,
        to: str | None = None,
        conversation_id: UUID | str | None = None,
        reply_to_message_id: UUID | str | None = None,
        plain_reply_fallback: bool = True,
        gif_playback: bool = False,
        text: str | None = None,
        media_ids: list[UUID | str] | None = None,
        agent_identity_id: UUID | str | None = None,
        idempotency_key: str | None = None,
        send_as_voice_note: bool = False,
        fallback_to_text: bool = True,
    ) -> WhatsAppMessage:
        """Queue a direct or eligible group message or native quoted reply, without assuming delivery.

        Preserve the logical key after uncertainty rather than starting another operation.
        plain_reply_fallback defaults to True; False explicitly requires a native
        quote. Current supported targets use native quotes; missing evidence or
        rejected/uncertain sends never trigger a plain replacement.

        send_as_voice_note speaks ``text`` (at most 600 characters, no media) in
        the agent's voice and sends it as a native voice note. With
        fallback_to_text (default True) the text is sent instead when a voice
        note can't be produced; False makes the send fail.

        Raises:
            WhatsAppAwaitingInboundError: The recipient has not messaged this
                number yet; reply after they do.
            InkboxAPIError: 403 ``whatsapp_access_required`` when replying through
                a shared number to a recipient the agent is not connected to.
        """
        if not isinstance(gif_playback, bool):
            raise ValueError("gif_playback must be a boolean")
        if gif_playback and not media_ids:
            raise ValueError("gif_playback requires one MP4 media attachment")
        if not isinstance(plain_reply_fallback, bool):
            raise ValueError("plain_reply_fallback must be a boolean")
        if (to is None) == (conversation_id is None):
            raise ValueError("Specify exactly one of to or conversation_id")
        if to is not None and (not isinstance(to, str) or not re.fullmatch(r"\+[1-9][0-9]{6,14}", to)):
            raise ValueError("Provide one E.164 recipient")
        if reply_to_message_id is not None:
            if conversation_id is None:
                raise ValueError("reply_to_message_id requires conversation_id")
            UUID(str(reply_to_message_id))
        if media_ids is not None and len(media_ids) > 1:
            raise ValueError("WhatsApp supports at most one attachment")
        if not (text and text.strip()) and not media_ids:
            raise ValueError("Provide text or one media ID")
        if text is not None and len(text) > 4000:
            raise ValueError("WhatsApp text must be at most 4000 characters")
        body: dict[str, Any] = {}
        if to is not None:
            body["to"] = to
        if conversation_id is not None:
            body["conversation_id"] = str(conversation_id)
        if reply_to_message_id is not None:
            body["reply_to_message_id"] = str(reply_to_message_id)
            if not plain_reply_fallback:
                body["plain_reply_fallback"] = False
        if text is not None:
            body["text"] = text
        if media_ids is not None:
            body["media_ids"] = [str(value) for value in media_ids]
        if gif_playback:
            body["gif_playback"] = True
        if send_as_voice_note:
            body["send_as_voice_note"] = True
        if not fallback_to_text:
            body["fallback_to_text"] = False
        key = send_key(idempotency_key)
        data = post_message(
            self._http,
            "/messages",
            json=body,
            params=_owner(agent_identity_id),
            idempotency_key=key,
        )
        try:
            return WhatsAppMessage._from_dict(data["message"])
        except Exception as error:
            # A successful HTTP response may still be unreadable; keep its recovery key.
            error.idempotency_key = key
            raise

    def get(
        self, message_id: UUID | str, *, agent_identity_id: UUID | str | None = None
    ) -> WhatsAppMessage:
        """Read current status; unknown delivery never means a safe resend."""
        return WhatsAppMessage._from_dict(
            self._http.get(f"/messages/{message_id}", params=_owner(agent_identity_id))
        )

    def list(
        self,
        *,
        agent_identity_id: UUID | str | None = None,
        conversation_id: UUID | str | None = None,
        thread_id: UUID | str | None = None,
        limit: int = 50,
        offset: int = 0,
        is_read: bool | None = None,
        is_blocked: bool | None = None,
        start_datetime: str | None = None,
        end_datetime: str | None = None,
        tz: str | None = None,
    ) -> list[WhatsAppMessage]:
        params: dict[str, Any] = {
            **_owner(agent_identity_id),
            "limit": limit,
            "offset": offset,
        }
        if conversation_id is not None:
            params["conversation_id"] = str(conversation_id)
        if thread_id is not None:
            if conversation_id is None:
                raise ValueError("thread_id requires conversation_id")
            params["thread_id"] = str(thread_id)
        for name, value in (("start_datetime", start_datetime), ("end_datetime", end_datetime), ("tz", tz)):
            if value is not None:
                params[name] = value
        if is_read is not None:
            params["is_read"] = is_read
        if is_blocked is not None:
            params["is_blocked"] = is_blocked
        return [
            WhatsAppMessage._from_dict(d)
            for d in self._http.get("/messages", params=params)
        ]

    def list_conversations(
        self,
        *,
        agent_identity_id: UUID | str | None = None,
        limit: int = 50,
        offset: int = 0,
        is_blocked: bool | None = None,
        start_datetime: str | None = None,
        end_datetime: str | None = None,
        tz: str | None = None,
        participants: list[str] | None = None,
        contact_id: UUID | str | None = None,
    ) -> list[WhatsAppConversationSummary]:
        params: dict[str, Any] = {
            **_owner(agent_identity_id),
            **conversation_filter_params(participants, contact_id),
            "limit": limit,
            "offset": offset,
        }
        for name, value in (("start_datetime", start_datetime), ("end_datetime", end_datetime), ("tz", tz)):
            if value is not None:
                params[name] = value
        if is_blocked is not None:
            params["is_blocked"] = is_blocked
        return [
            WhatsAppConversationSummary._from_dict(d)
            for d in self._http.get("/conversations", params=params)
        ]

    def get_conversation(
        self,
        conversation_id: UUID | str,
        *,
        agent_identity_id: UUID | str | None = None,
    ) -> WhatsAppConversation:
        return WhatsAppConversation._from_dict(
            self._http.get(
                f"/conversations/{conversation_id}", params=_owner(agent_identity_id)
            )
        )

    def get_thread(self, message_id: UUID | str, *, limit: int = 50, cursor: str | None = None,
                   agent_identity_id: UUID | str | None = None) -> WhatsAppThread:
        """Read a chronological page of visible messages sharing a quote-chain root."""
        return self._thread_page(f"/messages/{message_id}/thread", limit, cursor, agent_identity_id)

    def get_conversation_thread(self, conversation_id: UUID | str, thread_id: UUID | str, *,
                                limit: int = 50, cursor: str | None = None,
                                agent_identity_id: UUID | str | None = None) -> WhatsAppThread:
        """Read the same bounded thread through its conversation and stable thread ID."""
        return self._thread_page(f"/conversations/{conversation_id}/threads/{thread_id}", limit, cursor, agent_identity_id)

    def _thread_page(self, path: str, limit: int, cursor: str | None, identity: UUID | str | None) -> WhatsAppThread:
        if type(limit) is not int or not 1 <= limit <= 200:
            raise ValueError("Thread limit must be 1–200")
        params = {**_owner(identity), "limit": limit}
        if cursor is not None:
            params["cursor"] = cursor
        return WhatsAppThread._from_dict(self._http.get(path, params=params))

    def send_reaction(self, *, message_id: UUID | str, reaction: WhatsAppReactionType | str | None = None,
                      custom_emoji: str | None = None, idempotency_key: str,
                      agent_identity_id: UUID | str | None = None) -> WhatsAppReaction:
        """Submit one versioned reaction, retaining its key after an uncertain response."""
        UUID(str(message_id))
        if (reaction is None) == (custom_emoji is None):
            raise ValueError("Provide exactly one of reaction or custom_emoji")
        if reaction is not None and (str(reaction) not in {item.value for item in WhatsAppReactionType} or str(reaction) == "custom"):
            raise ValueError("Unsupported named WhatsApp reaction")
        if custom_emoji is not None and (not isinstance(custom_emoji, str) or not 1 <= len(custom_emoji) <= 32
                or any(char.isspace() or unicodedata.category(char) in {"Cc", "Cs"} for char in custom_emoji)):
            raise ValueError("custom_emoji must contain 1–32 non-whitespace characters")
        body = {"message_id": str(message_id), **({"reaction": str(reaction)} if reaction is not None else {"custom_emoji": custom_emoji})}
        result = self._http.post("/reactions", json=body, params=_owner(agent_identity_id), headers=_key_headers(idempotency_key))
        return WhatsAppReaction._from_dict(result["reaction"] if isinstance(result.get("reaction"), dict) else result)

    def get_reaction(self, reaction_id: UUID | str, *, agent_identity_id: UUID | str | None = None) -> WhatsAppReaction:
        """Read queued, applied or uncertain state without repeating the operation."""
        result = self._http.get(f"/reactions/{reaction_id}", params=_owner(agent_identity_id))
        return WhatsAppReaction._from_dict(result["reaction"] if isinstance(result.get("reaction"), dict) else result)

    def remove_reaction(self, reaction_id: UUID | str, *, idempotency_key: str,
                        agent_identity_id: UUID | str | None = None) -> WhatsAppReaction:
        """Return the removal receipt; a stale receipt never removes a newer reaction."""
        result = self._http.delete_with_response(f"/reactions/{reaction_id}", params=_owner(agent_identity_id),
            headers=_key_headers(idempotency_key))
        if result is None:
            return self.get_reaction(reaction_id, agent_identity_id=agent_identity_id)
        return WhatsAppReaction._from_dict(result["reaction"] if isinstance(result.get("reaction"), dict) else result)

    def upload_media(
        self,
        *,
        content: bytes,
        filename: str,
        content_type: str | None = None,
        agent_identity_id: UUID | str | None = None,
        recipient_number: str | None = None,
        conversation_id: UUID | str | None = None,
    ) -> WhatsAppMedia:
        """Upload at most 20 MiB and retain the returned media ID for send.

        Pass ``recipient_number`` when the agent replies through a shared number,
        or ``conversation_id`` when it sends to a group through a shared number.
        Pass at most one of them.
        """
        if len(content) > 20 * 1024 * 1024:
            raise ValueError("WhatsApp media must be at most 20 MiB")
        if recipient_number is not None and conversation_id is not None:
            raise ValueError("Provide at most one of recipient_number or conversation_id")
        params = _owner(agent_identity_id)
        if recipient_number is not None:
            params["recipient_number"] = _recipient(recipient_number)
        if conversation_id is not None:
            params["conversation_id"] = str(UUID(str(conversation_id)))
        data = self._http.post_multipart(
            "/media",
            field_name="file",
            filename=filename,
            content=content,
            content_type=content_type or "application/octet-stream",
            params=params,
        )
        return WhatsAppMedia._from_dict(data)

    def get_media(
        self, media_id: UUID | str, *, agent_identity_id: UUID | str | None = None
    ) -> WhatsAppMedia:
        """Get authorized metadata and a fresh temporary download URL."""
        return WhatsAppMedia._from_dict(
            self._http.get(f"/media/{media_id}", params=_owner(agent_identity_id))
        )

    def mark_read(
        self,
        conversation_id: UUID | str,
        through_message_id: UUID | str | None = None,
        *,
        agent_identity_id: UUID | str | None = None,
    ) -> WhatsAppMarkReadResult:
        """Mark history read and send supported read receipts; omit the boundary for all unread messages."""
        data = self._http.post(
            "/mark-read",
            json={
                "conversation_id": str(conversation_id),
                **({"through_message_id": str(through_message_id)} if through_message_id is not None else {}),
            },
            params=_owner(agent_identity_id),
        )
        return WhatsAppMarkReadResult(
            UUID(data["conversation_id"]), data["updated_count"], data.get("read_receipts_sent", False)
        )

    def connect(
        self,
        *,
        agent_identity_id: UUID | str,
        recipient_number: str,
        idempotency_key: str,
    ) -> WhatsAppConnectResult:
        """Reserve one of the organization's shared numbers for a recipient.

        Nothing is sent. For organization-owned numbers, give the recipient ``assigned_number``; the agent can
        reply after they message it. Requires an admin-scoped API key.

        Use a new key (for example ``str(uuid4())``) for each new connect or
        disconnect; reuse a key only to retry that same request. A reused key
        replays the earlier result.

        Raises:
            IdempotencyKeyReusedError: The key was used for a different request.
            InkboxAPIError: 409 ``whatsapp_identity_has_dedicated_line``,
                ``whatsapp_pool_unavailable``, ``whatsapp_recipient_connections_full``,
                ``whatsapp_connection_busy`` or
                ``idempotency_in_progress`` (retry with the same key),
                ``result_unavailable`` (the stored result expired; check
                ``list_assignments`` first); 403 ``recipient_blocked``;
                422 ``invalid_idempotency_key``; 400 when WhatsApp is disabled.
        """
        body = {"agent_identity_id": str(UUID(str(agent_identity_id))), "recipient_number": _recipient(recipient_number)}
        data = self._http.post("/connect", json=body, headers=_key_headers(idempotency_key))
        return WhatsAppConnectResult._from_dict(data)

    def disconnect(
        self,
        *,
        agent_identity_id: UUID | str,
        recipient_number: str,
        idempotency_key: str,
    ) -> WhatsAppDisconnectResult:
        """Release an agent's recipient connection on a dedicated or shared number; history is kept.

        Use a new key for each new disconnect; reuse a key only to retry that
        same request. Key errors match :meth:`connect`.
        """
        body = {"agent_identity_id": str(UUID(str(agent_identity_id))), "recipient_number": _recipient(recipient_number)}
        data = self._http.post("/disconnect", json=body, headers=_key_headers(idempotency_key))
        return WhatsAppDisconnectResult._from_dict(data)

    def list_assignments(self, *, agent_identity_id: UUID | str | None = None, limit: int = 50, offset: int = 0) -> list[WhatsAppAssignment]:
        """List active dedicated or shared recipient connections for an agent."""
        data = self._http.get("/assignments", params={**_owner(agent_identity_id), "limit": limit, "offset": offset})
        return [WhatsAppAssignment._from_dict(row) for row in data]

    def delete_assignment(self, assignment_id: UUID | str) -> None:
        """Release an assignment without deleting its conversation history."""
        self._http.delete(f"/assignments/{UUID(str(assignment_id))}")

    def create_group_connection(self, *, agent_identity_id: UUID | str) -> WhatsAppGroupConnection:
        """Request a shared number and a one-time code that bring an agent into a WhatsApp group.

        Nothing is sent. Add the returned ``number`` to the group and send the
        returned 6-digit ``code`` there as a text message before ``expires_at``
        (10 minutes). Anyone in the group can send it. That links the group,
        which gets a one-time notice naming the agent by its display name, or
        by ``@handle`` if it has none (``My Agent is now in this group.``). On
        Inkbox's shared numbers a blank line and ``Powered by Inkbox.`` follow;
        on your organization's own shared numbers they do not. The notice is not in the
        agent's conversation or events. Poll :meth:`get_group_connection`
        until ``status`` is ``active``; the agent can send in the group as
        soon as it is linked. An agent
        has one open request at a time: asking again while it is pending
        returns the same connection, with the same number, code and deadline.
        Requires an admin-scoped API key.

        Raises:
            InkboxAPIError: 409 ``whatsapp_identity_has_dedicated_line``,
                ``whatsapp_group_quota_exceeded``, ``whatsapp_pool_unavailable``
                or ``whatsapp_connection_busy`` (retry); 404 for an unknown
                agent; 400 when WhatsApp is disabled for the agent; 429
                ``whatsapp_group_connection_rate_limited`` when the agent has
                used its group connection requests for the last 24 hours (10 by
                default; new connections and number changes count). Wait
                ``retry_after_seconds`` when it is set.
        """
        body = {"agent_identity_id": str(UUID(str(agent_identity_id)))}
        return WhatsAppGroupConnection._from_dict(self._http.post("/group-connections", json=body))

    def get_group_connection(self, connection_id: UUID | str) -> WhatsAppGroupConnection:
        """Read a group connection in any state; requires an admin-scoped API key."""
        return WhatsAppGroupConnection._from_dict(
            self._http.get(f"/group-connections/{UUID(str(connection_id))}")
        )

    def list_group_connections(self, *, agent_identity_id: UUID | str | None = None) -> list[WhatsAppGroupConnection]:
        """List pending and active group connections; requires an admin-scoped API key."""
        data = self._http.get("/group-connections", params=_owner(agent_identity_id))
        return [WhatsAppGroupConnection._from_dict(row) for row in data]

    def change_group_connection_number(self, connection_id: UUID | str) -> WhatsAppGroupConnection:
        """Offer a different shared number for a pending group connection.

        The connection keeps its ID and its ``code``, gets a number not offered
        for it before and a new 10-minute ``expires_at``. Use it when the first
        number is already in the group for another agent. Requires an
        admin-scoped API key.

        Raises:
            InkboxAPIError: 409 ``whatsapp_group_connection_not_pending``,
                ``whatsapp_pool_unavailable`` (no other number is available),
                ``whatsapp_connection_busy`` (retry after ``Retry-After``) or
                ``whatsapp_identity_has_dedicated_line``; 404 for an unknown
                connection or an agent that no longer exists; 400 when
                WhatsApp is disabled for the agent; 429
                ``whatsapp_group_connection_rate_limited`` when the agent has
                used its group connection requests for the last 24 hours (each
                successful change counts). Wait ``retry_after_seconds`` when it
                is set.
        """
        return WhatsAppGroupConnection._from_dict(
            self._http.post(f"/group-connections/{UUID(str(connection_id))}/change-number")
        )

    def delete_group_connection(self, connection_id: UUID | str) -> None:
        """Disconnect an agent from a group, or cancel a pending request.

        The agent stops receiving and sending in the group. The shared number
        stays a member of the WhatsApp group. Requires an admin-scoped API key.

        Raises:
            InkboxAPIError: 404 for an unknown connection or one that already
                ended.
        """
        self._http.delete(f"/group-connections/{UUID(str(connection_id))}")

    def get_triage_number(self, *, agent_identity_id: UUID | str | None = None) -> WhatsAppTriageNumber:
        """Get the triage number and connect link; optionally select an agent."""
        return WhatsAppTriageNumber._from_dict(self._http.get("/triage-number", params=_owner(agent_identity_id)))

    def send_typing(self, conversation_id: UUID | str, *, agent_identity_id: UUID | str | None = None) -> dict[str, str]:
        """Send a typing indicator in an existing direct or group conversation."""
        return self._http.post("/typing", json={"conversation_id": str(conversation_id)}, params=_owner(agent_identity_id))

    def list_numbers(self, *, offset: int = 0) -> WhatsAppNumberList:
        """List up to 100 already-owned dedicated numbers; requires an admin-scoped API key."""
        d = self._http.get("/numbers", params={"offset": offset})
        return WhatsAppNumberList([WhatsAppNumber._from_dict(item) for item in d["numbers"]], d["has_more"])

    def assign_number(self, account_id: UUID | str, *, agent_identity_id: UUID | str | None,
                      expected_revision: int, confirmed_imessage_number: str | None = None) -> WhatsAppNumber:
        """Attach an owned number, or detach with None. This never purchases a number."""
        body: dict[str, Any] = {"agent_identity_id": str(agent_identity_id) if agent_identity_id is not None else None,
                                "expected_revision": expected_revision}
        if confirmed_imessage_number is not None:
            body["confirmed_imessage_number"] = confirmed_imessage_number
        return WhatsAppNumber._from_dict(self._http.patch(f"/numbers/{account_id}", json=body))

    def get_router(self) -> WhatsAppRouter | None:
        """Read your organization's dedicated router; requires an admin-scoped API key."""
        d = self._http.get("/router")["router"]
        return WhatsAppRouter._from_dict(d) if d is not None else None

    def update_router(self, *, expected_router_id: UUID | str, expected_revision: int,
                      profile_display_name: str | None | object = _UNSET,
                      accepting_new_connections: bool | None = None) -> WhatsAppRouter:
        """Edit the router you read. Omit its name to preserve it, or pass None to clear it."""
        body: dict[str, Any] = {"expected_router_id": str(expected_router_id), "expected_revision": expected_revision}
        if profile_display_name is not _UNSET:
            body["profile_display_name"] = profile_display_name
        if accepting_new_connections is not None:
            body["accepting_new_connections"] = accepting_new_connections
        return WhatsAppRouter._from_dict(self._http.patch("/router", json=body)["router"])

    def list_router_threads(self, *, offset: int = 0, limit: int = 50) -> WhatsAppRouterThreads:
        """List recipient threads on your organization's dedicated router, newest first."""
        d = self._http.get("/router/conversations", params={"offset": offset, "limit": limit})
        return WhatsAppRouterThreads([WhatsAppRouterThread(item["remote_number"], datetime.fromisoformat(item["last_message_at"]),
            item["latest_text"], item["message_count"]) for item in d["items"]], d["has_more"])

    def list_router_messages(self, remote_number: str, *, offset: int = 0, limit: int = 50) -> WhatsAppRouterMessages:
        """Read one dedicated-router recipient thread; requires an admin-scoped API key."""
        remote_number = _recipient(remote_number)
        d = self._http.get(f"/router/conversations/{remote_number}/messages", params={"offset": offset, "limit": limit})
        return WhatsAppRouterMessages([WhatsAppRouterMessage(UUID(item["id"]), item["direction"], item["content"],
            item["status"], datetime.fromisoformat(item["created_at"])) for item in d["items"]], d["has_more"])

    def get_onboarding(self, *, agent_identity_id: UUID | str | None = None) -> WhatsAppOnboarding:
        """Read a link and QR for messaging the agent, without sending or enabling WhatsApp."""
        return WhatsAppOnboarding._from_dict(
            self._http.get("/onboarding", params=_owner(agent_identity_id))
        )

    def get_limits(self, *, agent_identity_id: UUID | str | None = None) -> WhatsAppLimits:
        """Read effective server limits and independent usage; transport maxima are not entitlements."""
        return WhatsAppLimits._from_dict(self._http.get("/limits", params=_owner(agent_identity_id)))


@dataclass
class WhatsAppThread:
    conversation_id: UUID
    thread_id: UUID | None
    thread_root_message_id: UUID | None
    messages: list[WhatsAppMessage]
    next_cursor: str | None

    @classmethod
    def _from_dict(cls, d: dict[str, Any]) -> WhatsAppThread:
        return cls(UUID(d["conversation_id"]), UUID(d["thread_id"]) if d.get("thread_id") else None,
            UUID(d["thread_root_message_id"]) if d.get("thread_root_message_id") else None,
            [WhatsAppMessage._from_dict(row) for row in d["messages"]], d["next_cursor"])


def _key_headers(key: str) -> dict[str, str]:
    if not isinstance(key, str) or not key.strip() or len(key) > 255:
        raise ValueError("A stable idempotency_key is required")
    return {"Idempotency-Key": key}
