"""
inkbox/imessage/types.py

Dataclasses mirroring the Inkbox iMessage API response models.

iMessage records are keyed by ``conversation_id``. One-to-one rows also expose
assignment and remote-number state; group conversations instead expose
participant snapshots. Dedicated-line ownership and attachment are represented
separately by ``IMessageNumber``.
"""

from __future__ import annotations

from inkbox.media import MediaTranscription
from inkbox.contact_rules import ContactRuleDirection

from dataclasses import dataclass
from datetime import datetime
from enum import StrEnum
from typing import Any, Literal
from uuid import UUID
from inkbox.contacts.types import Contact

from inkbox.mail.types import ContactRuleStatus


class IMessageService(StrEnum):
    """Transport a message actually went over (iMessage may downgrade)."""

    IMESSAGE = "imessage"
    SMS = "sms"
    RCS = "rcs"


class IMessageDeliveryStatus(StrEnum):
    """Provider-facing delivery lifecycle for an iMessage."""

    REGISTERED = "registered"
    PENDING = "pending"
    QUEUED = "queued"
    ACCEPTED = "accepted"
    SENT = "sent"
    DELIVERED = "delivered"
    DECLINED = "declined"
    ERROR = "error"
    RECEIVED = "received"


class IMessageReactionType(StrEnum):
    """Tapback reaction kinds.

    ``CUSTOM`` is inbound-only: recipients can react with any emoji
    (carried in ``custom_emoji``). Sends accept the seven named reactions.
    """

    LOVE = "love"
    LIKE = "like"
    DISLIKE = "dislike"
    LAUGH = "laugh"
    EMPHASIZE = "emphasize"
    QUESTION = "question"
    EYES = "eyes"
    CUSTOM = "custom"


class IMessageSendStyle(StrEnum):
    """Expressive send style applied to an outbound iMessage."""

    CELEBRATION = "celebration"
    SHOOTING_STAR = "shooting_star"
    FIREWORKS = "fireworks"
    LASERS = "lasers"
    LOVE = "love"
    CONFETTI = "confetti"
    BALLOONS = "balloons"
    SPOTLIGHT = "spotlight"
    ECHO = "echo"
    INVISIBLE = "invisible"
    GENTLE = "gentle"
    LOUD = "loud"
    SLAM = "slam"


class IMessageAssignmentStatus(StrEnum):
    """Lifecycle of a recipient's triage-created connection to an agent."""

    ACTIVE = "active"
    RELEASED = "released"


class IMessageGroupCreationStatus(StrEnum):
    """Lifecycle of a local group conversation's initial creation."""

    CREATING = "creating"
    NOT_CREATED = "not_created"
    READY = "ready"


class IMessageNumberStatus(StrEnum):
    """Lifecycle status of an iMessage service number."""

    ACTIVE = "active"
    PAUSED = "paused"


def _compatibility_number_type(value: str) -> Literal["dedicated_outbound"]:
    """Validate the fixed compatibility value returned by the API."""
    if value != "dedicated_outbound":
        raise ValueError("iMessage number type must be 'dedicated_outbound'")
    return "dedicated_outbound"


def _validate_idempotency_key(value: str) -> str:
    """Validate a caller-generated idempotency key before sending it."""
    if not 1 <= len(value) <= 255:
        raise ValueError("idempotency_key must be between 1 and 255 characters")
    return value


class IMessageRuleAction(StrEnum):
    """Whether a matching remote number is allowed through or blocked."""

    ALLOW = "allow"
    BLOCK = "block"


class IMessageRuleMatchType(StrEnum):
    """What an iMessage contact rule matches on."""

    EXACT_NUMBER = "exact_number"


def _dt(value: str | None) -> datetime | None:
    return datetime.fromisoformat(value) if value else None


@dataclass
class IMessageNumber:
    """An organization-owned personal iMessage line.

    ``agent_identity_id`` and ``agent_handle`` are both ``None`` while the
    number is unattached. ``type`` is a fixed legacy wire field; it is not a
    capability selector.
    """

    id: UUID
    number: str
    type: Literal["dedicated_outbound"]
    status: IMessageNumberStatus
    agent_identity_id: UUID | None
    agent_handle: str | None

    @property
    def line_role(self) -> Literal["personal"]:
        """Always ``"personal"``; this model represents only personal lines."""
        return "personal"

    @classmethod
    def _from_dict(cls, d: dict[str, Any]) -> IMessageNumber:
        raw_identity_id = d["agent_identity_id"]
        return cls(
            id=UUID(d["id"]),
            number=d["number"],
            type=_compatibility_number_type(d["type"]),
            status=IMessageNumberStatus(d["status"]),
            agent_identity_id=(
                UUID(raw_identity_id) if raw_identity_id is not None else None
            ),
            agent_handle=d["agent_handle"],
        )


@dataclass
class IMessageLine:
    """A number your organization owns. A dedicated number without an agent is not in use yet."""

    id: UUID
    number: str | None
    line_type: str | None
    status: str | None
    agent_identity_id: UUID | None
    agent_handle: str | None
    agent_count: int
    person_count: int
    group_count: int
    created_at: datetime

    @classmethod
    def _from_dict(cls, d: dict[str, Any]) -> IMessageLine:
        return cls(
            id=UUID(d["id"]),
            number=d.get("number"),
            line_type=d.get("line_type"),
            status=d.get("status"),
            agent_identity_id=UUID(d["agent_identity_id"])
            if d.get("agent_identity_id")
            else None,
            agent_handle=d.get("agent_handle"),
            agent_count=d["agent_count"],
            person_count=d["person_count"],
            group_count=d["group_count"],
            created_at=datetime.fromisoformat(d["created_at"]),
        )


@dataclass
class IMessageInkboxShared:
    agent_count: int
    person_count: int

    @classmethod
    def _from_dict(cls, d: dict[str, Any]) -> IMessageInkboxShared:
        return cls(
            agent_count=d["agent_count"],
            person_count=d["person_count"],
        )


@dataclass
class IMessageLineList:
    lines: list[IMessageLine]
    inkbox_shared: IMessageInkboxShared

    @classmethod
    def _from_dict(cls, d: dict[str, Any]) -> IMessageLineList:
        return cls(
            lines=[IMessageLine._from_dict(row) for row in d["lines"]],
            inkbox_shared=IMessageInkboxShared._from_dict(d["inkbox_shared"]),
        )


@dataclass
class IMessageAddedLines:
    lines: list[IMessageLine]

    @classmethod
    def _from_dict(cls, d: dict[str, Any]) -> IMessageAddedLines:
        return cls(
            lines=[IMessageLine._from_dict(row) for row in d["lines"]],
        )


@dataclass
class IMessageConnection:
    """One person or group. Only disconnect a row when can_disconnect is true."""

    id: UUID
    kind: str
    status: str | None
    can_disconnect: bool
    agent_identity_id: UUID
    agent_handle: str | None
    participants: list[str]
    conversation_id: UUID | None
    line_id: UUID | None
    local_number: str | None
    line_type: str | None
    connected_at: datetime | None
    last_message_at: datetime | None
    code_expires_at: datetime | None
    ended_at: datetime | None
    end_reason: str | None

    @classmethod
    def _from_dict(cls, d: dict[str, Any]) -> IMessageConnection:
        return cls(
            id=UUID(d["id"]),
            kind=d["kind"],
            status=d.get("status"),
            can_disconnect=d["can_disconnect"],
            agent_identity_id=UUID(d["agent_identity_id"]),
            agent_handle=d.get("agent_handle"),
            participants=d["participants"],
            conversation_id=UUID(d["conversation_id"])
            if d.get("conversation_id")
            else None,
            line_id=UUID(d["line_id"]) if d.get("line_id") else None,
            local_number=d.get("local_number"),
            line_type=d.get("line_type"),
            connected_at=_dt(d.get("connected_at")),
            last_message_at=_dt(d.get("last_message_at")),
            code_expires_at=_dt(d.get("code_expires_at")),
            ended_at=_dt(d.get("ended_at")),
            end_reason=d.get("end_reason"),
        )


@dataclass
class IMessageConnectionPage:
    items: list[IMessageConnection]
    next_cursor: str | None
    connected_count: int | None
    no_messages_count: int | None
    has_groups: bool

    @classmethod
    def _from_dict(cls, d: dict[str, Any]) -> IMessageConnectionPage:
        return cls(
            items=[IMessageConnection._from_dict(row) for row in d["items"]],
            next_cursor=d.get("next_cursor"),
            connected_count=d.get("connected_count"),
            no_messages_count=d.get("no_messages_count"),
            has_groups=d["has_groups"],
        )


@dataclass
class IMessageAgentConnectionCount:
    agent_identity_id: UUID
    person_count: int
    group_count: int

    @classmethod
    def _from_dict(cls, d: dict[str, Any]) -> IMessageAgentConnectionCount:
        return cls(
            agent_identity_id=UUID(d["agent_identity_id"]),
            person_count=d["person_count"],
            group_count=d["group_count"],
        )


@dataclass
class IMessageConnectionCounts:
    agents: list[IMessageAgentConnectionCount]

    @classmethod
    def _from_dict(cls, d: dict[str, Any]) -> IMessageConnectionCounts:
        return cls(
            agents=[
                IMessageAgentConnectionCount._from_dict(row) for row in d["agents"]
            ],
        )


@dataclass
class IMessageMediaItem:
    """Media attachment on an iMessage."""

    url: str
    content_type: str | None = None
    size: int | None = None

    id: UUID | None = None
    transcription: MediaTranscription | None = None

    @classmethod
    def _from_dict(cls, d: dict[str, Any]) -> IMessageMediaItem:
        return cls(
            url=d["url"],
            content_type=d.get("content_type"),
            size=d.get("size"),
            id=UUID(d["id"]) if d.get("id") else None,
            transcription=MediaTranscription._from_dict(d["transcription"])
            if d.get("transcription")
            else None,
        )


@dataclass
class IMessageRecipient:
    """Per-recipient outbound delivery state for an iMessage."""

    remote_number: str
    delivery_status: IMessageDeliveryStatus | None = None
    service: IMessageService | None = None
    error_code: str | None = None
    error_message: str | None = None
    error_reason: str | None = None
    error_detail: str | None = None
    sent_at: datetime | None = None
    delivered_at: datetime | None = None
    failed_at: datetime | None = None

    @classmethod
    def _from_dict(cls, d: dict[str, Any]) -> IMessageRecipient:
        raw_status = d.get("delivery_status")
        raw_service = d.get("service")
        return cls(
            remote_number=d["remote_number"],
            delivery_status=IMessageDeliveryStatus(raw_status) if raw_status else None,
            service=IMessageService(raw_service) if raw_service else None,
            error_code=d.get("error_code"),
            error_message=d.get("error_message"),
            error_reason=d.get("error_reason"),
            error_detail=d.get("error_detail"),
            sent_at=_dt(d.get("sent_at")),
            delivered_at=_dt(d.get("delivered_at")),
            failed_at=_dt(d.get("failed_at")),
        )


@dataclass
class IMessageMessageReaction:
    """A live tapback attached to a message in read responses."""

    id: UUID
    direction: str  # "inbound" | "outbound"
    reaction: IMessageReactionType
    remote_number: str
    created_at: datetime
    custom_emoji: str | None = None
    part_index: int = 0

    @classmethod
    def _from_dict(cls, d: dict[str, Any]) -> IMessageMessageReaction:
        return cls(
            id=UUID(d["id"]),
            direction=d["direction"],
            reaction=IMessageReactionType(d["reaction"]),
            remote_number=d["remote_number"],
            created_at=datetime.fromisoformat(d["created_at"]),
            custom_emoji=d.get("custom_emoji"),
            part_index=d.get("part_index", 0),
        )


@dataclass
class IMessage:
    """An iMessage in a one-to-one or group conversation.

    On dedicated lines, ``remote_number`` can be a non-phone sender address;
    those one-to-one conversations are receive-only.

    Group rows have ``is_group=True``, no assignment, a best-known participant
    snapshot, and per-recipient outbound delivery state.
    """

    id: UUID
    conversation_id: UUID
    assignment_id: UUID | None
    direction: str  # "inbound" | "outbound"
    remote_number: str | None
    content: str | None
    message_type: str  # "message" | "carousel"
    service: IMessageService
    is_read: bool
    created_at: datetime
    updated_at: datetime
    send_style: IMessageSendStyle | None = None
    media: list[IMessageMediaItem] | None = None
    was_downgraded: bool | None = None
    status: IMessageDeliveryStatus | None = None
    error_code: str | None = None
    error_message: str | None = None
    error_reason: str | None = None
    error_detail: str | None = None
    is_blocked: bool = False
    recipients: list[IMessageRecipient] | None = None
    # Live (non-removed) tapbacks targeting this message, oldest first.
    reactions: list[IMessageMessageReaction] | None = None
    # Additive group fields stay at the end to preserve positional dataclass
    # construction for callers using the pre-group field order.
    sender_number: str | None = None
    participants: list[str] | None = None
    is_group: bool = False
    reply_to_message_id: UUID | None = None
    thread_id: UUID | None = None
    thread_root_message_id: UUID | None = None
    local_number: str | None = None
    line_type: str | None = None

    @classmethod
    def _from_dict(cls, d: dict[str, Any]) -> IMessage:
        raw_media = d.get("media")
        raw_recipients = d.get("recipients")
        raw_reactions = d.get("reactions")
        raw_send_style = d.get("send_style")
        raw_status = d.get("status")
        return cls(
            local_number=d.get("local_number"),
            line_type=d.get("line_type"),
            id=UUID(d["id"]),
            conversation_id=UUID(d["conversation_id"]),
            assignment_id=(UUID(d["assignment_id"]) if d.get("assignment_id") else None),
            direction=d["direction"],
            remote_number=d.get("remote_number"),
            sender_number=d.get("sender_number"),
            participants=d.get("participants"),
            is_group=d.get("is_group", False),
            reply_to_message_id=UUID(d["reply_to_message_id"]) if d.get("reply_to_message_id") else None,
            thread_id=UUID(d["thread_id"]) if d.get("thread_id") else None,
            thread_root_message_id=UUID(d["thread_root_message_id"]) if d.get("thread_root_message_id") else None,
            content=d.get("content"),
            message_type=d["message_type"],
            service=IMessageService(d["service"]),
            is_read=d["is_read"],
            created_at=datetime.fromisoformat(d["created_at"]),
            updated_at=datetime.fromisoformat(d["updated_at"]),
            send_style=IMessageSendStyle(raw_send_style) if raw_send_style else None,
            media=(
                [IMessageMediaItem._from_dict(m) for m in raw_media]
                if raw_media else None
            ),
            was_downgraded=d.get("was_downgraded"),
            status=IMessageDeliveryStatus(raw_status) if raw_status else None,
            error_code=d.get("error_code"),
            error_message=d.get("error_message"),
            error_reason=d.get("error_reason"),
            error_detail=d.get("error_detail"),
            is_blocked=d.get("is_blocked", False),
            recipients=(
                [IMessageRecipient._from_dict(r) for r in raw_recipients]
                if raw_recipients else None
            ),
            reactions=(
                [IMessageMessageReaction._from_dict(r) for r in raw_reactions]
                if raw_reactions else None
            ),
        )


@dataclass
class IMessageThread:
    """A chronological page of a message thread. Pass next_cursor for more."""

    thread_id: UUID | None
    conversation_id: UUID
    thread_root_message_id: UUID | None
    messages: list[IMessage]
    next_cursor: str | None

    @classmethod
    def _from_dict(cls, d: dict[str, Any]) -> IMessageThread:
        return cls(
            thread_id=UUID(d["thread_id"]) if d.get("thread_id") else None,
            conversation_id=UUID(d["conversation_id"]),
            thread_root_message_id=UUID(d["thread_root_message_id"]) if d.get("thread_root_message_id") else None,
            messages=[IMessage._from_dict(m) for m in d["messages"]],
            next_cursor=d.get("next_cursor"),
        )


@dataclass
class IMessageConversation:
    """One iMessage conversation.

    ``remote_number`` and ``participants`` preserve sender addresses, not only
    phone numbers. Non-phone one-to-one conversations are receive-only.

    One-to-one rows expose assignment state. Group rows have no assignment and
    expose a best-known participant snapshot and creation lifecycle instead.
    """

    id: UUID
    assignment_id: UUID | None
    remote_number: str | None
    created_at: datetime
    updated_at: datetime
    assignment_status: IMessageAssignmentStatus | None = IMessageAssignmentStatus.ACTIVE
    participants: list[str] | None = None
    is_group: bool = False
    # None for one-to-one conversations and responses from older deployments.
    group_creation_status: IMessageGroupCreationStatus | None = None
    local_number: str | None = None
    line_type: str | None = None

    @classmethod
    def _from_dict(cls, d: dict[str, Any]) -> IMessageConversation:
        return cls(
            local_number=d.get("local_number"),
            line_type=d.get("line_type"),
            id=UUID(d["id"]),
            assignment_id=(UUID(d["assignment_id"]) if d.get("assignment_id") else None),
            remote_number=d.get("remote_number"),
            created_at=datetime.fromisoformat(d["created_at"]),
            updated_at=datetime.fromisoformat(d["updated_at"]),
            assignment_status=(
                IMessageAssignmentStatus(d["assignment_status"])
                if d.get("assignment_status")
                else (IMessageAssignmentStatus.ACTIVE if d.get("assignment_id") else None)
            ),
            participants=d.get("participants"),
            is_group=d.get("is_group", False),
            group_creation_status=(
                IMessageGroupCreationStatus(d["group_creation_status"])
                if d.get("group_creation_status")
                else None
            ),
        )


@dataclass
class IMessageConversationSummary:
    """Conversation list row with latest-message preview and group lifecycle."""

    id: UUID
    assignment_id: UUID | None
    remote_number: str | None
    latest_text: str | None = None
    latest_message_at: datetime | None = None
    latest_direction: str | None = None
    latest_has_media: bool = False
    unread_count: int = 0
    total_count: int = 0
    assignment_status: IMessageAssignmentStatus | None = IMessageAssignmentStatus.ACTIVE
    participants: list[str] | None = None
    is_group: bool = False
    # None for one-to-one conversations and responses from older deployments.
    group_creation_status: IMessageGroupCreationStatus | None = None
    local_number: str | None = None
    line_type: str | None = None

    @classmethod
    def _from_dict(cls, d: dict[str, Any]) -> IMessageConversationSummary:
        return cls(
            local_number=d.get("local_number"),
            line_type=d.get("line_type"),
            id=UUID(d["id"]),
            assignment_id=(UUID(d["assignment_id"]) if d.get("assignment_id") else None),
            remote_number=d.get("remote_number"),
            latest_text=d.get("latest_text"),
            latest_message_at=_dt(d.get("latest_message_at")),
            latest_direction=d.get("latest_direction"),
            latest_has_media=d.get("latest_has_media", False),
            unread_count=d.get("unread_count", 0),
            total_count=d.get("total_count", 0),
            assignment_status=(
                IMessageAssignmentStatus(d["assignment_status"])
                if d.get("assignment_status")
                else (IMessageAssignmentStatus.ACTIVE if d.get("assignment_id") else None)
            ),
            participants=d.get("participants"),
            is_group=d.get("is_group", False),
            group_creation_status=(
                IMessageGroupCreationStatus(d["group_creation_status"])
                if d.get("group_creation_status")
                else None
            ),
        )


@dataclass
class IMessageReaction:
    """A tapback with its resolved target_message_id and part_index.

    The resolved target and part can differ from the send request. Read the
    returned target message to inspect its live reactions.
    """

    id: UUID
    conversation_id: UUID
    assignment_id: UUID | None
    target_message_id: UUID
    direction: str  # "inbound" | "outbound"
    reaction: IMessageReactionType
    remote_number: str
    created_at: datetime
    updated_at: datetime
    # Literal emoji when reaction is "custom"; None for named reactions.
    custom_emoji: str | None = None
    part_index: int = 0
    local_number: str | None = None
    line_type: str | None = None

    @classmethod
    def _from_dict(cls, d: dict[str, Any]) -> IMessageReaction:
        return cls(
            local_number=d.get("local_number"),
            line_type=d.get("line_type"),
            id=UUID(d["id"]),
            conversation_id=UUID(d["conversation_id"]),
            assignment_id=(UUID(d["assignment_id"]) if d.get("assignment_id") else None),
            target_message_id=UUID(d["target_message_id"]),
            direction=d["direction"],
            reaction=IMessageReactionType(d["reaction"]),
            remote_number=d["remote_number"],
            created_at=datetime.fromisoformat(d["created_at"]),
            updated_at=datetime.fromisoformat(d["updated_at"]),
            custom_emoji=d.get("custom_emoji"),
            part_index=d.get("part_index", 0),
        )


@dataclass
class IMessageMarkReadResult:
    """Result of marking a conversation's inbound messages read."""

    conversation_id: UUID
    updated_count: int

    @classmethod
    def _from_dict(cls, d: dict[str, Any]) -> IMessageMarkReadResult:
        return cls(
            conversation_id=UUID(d["conversation_id"]),
            updated_count=d["updated_count"],
        )


@dataclass
class IMessageMediaUpload:
    """A reusable media URL returned by the iMessage media upload."""

    media_url: str
    content_type: str | None = None
    size: int | None = None

    @classmethod
    def _from_dict(cls, d: dict[str, Any]) -> IMessageMediaUpload:
        return cls(
            media_url=d["media_url"],
            content_type=d.get("content_type"),
            size=d.get("size"),
        )


@dataclass
class IMessageAssignment:
    """An active connection between one recipient and one agent identity."""

    id: UUID
    remote_number: str
    agent_identity_id: UUID
    organization_id: str
    status: IMessageAssignmentStatus
    created_at: datetime
    updated_at: datetime
    released_at: datetime | None = None
    local_number: str | None = None
    line_type: str | None = None

    @classmethod
    def _from_dict(cls, d: dict[str, Any]) -> IMessageAssignment:
        return cls(
            local_number=d.get("local_number"),
            line_type=d.get("line_type"),
            id=UUID(d["id"]),
            remote_number=d["remote_number"],
            agent_identity_id=UUID(d["agent_identity_id"]),
            organization_id=d["organization_id"],
            status=IMessageAssignmentStatus(d["status"]),
            created_at=datetime.fromisoformat(d["created_at"]),
            updated_at=datetime.fromisoformat(d["updated_at"]),
            released_at=_dt(d.get("released_at")),
        )


@dataclass
class IMessageGroupConnection:
    """An iMessage group connection on one of the organization's shared lines.

    A pending ``code`` connection exposes a one-time code until linked or
    released. A ``direct`` connection starts active with no code or expiry.
    Use the conversation's ``group_creation_status`` to check readiness.
    """

    id: UUID
    agent_identity_id: UUID
    organization_id: str
    number: str
    origin: str
    code: str | None
    status: str
    release_reason: str | None
    expires_at: datetime | None
    conversation_id: UUID | None
    group_name: str | None
    linked_at: datetime | None
    released_at: datetime | None
    created_at: datetime
    updated_at: datetime

    @classmethod
    def _from_dict(cls, d: dict[str, Any]) -> IMessageGroupConnection:
        return cls(
            id=UUID(d["id"]),
            agent_identity_id=UUID(d["agent_identity_id"]),
            organization_id=d["organization_id"],
            number=d["number"],
            origin=d["origin"],
            code=d.get("code"),
            status=d["status"],
            release_reason=d.get("release_reason"),
            expires_at=_dt(d.get("expires_at")),
            conversation_id=UUID(d["conversation_id"])
            if d.get("conversation_id")
            else None,
            group_name=d.get("group_name"),
            linked_at=_dt(d.get("linked_at")),
            released_at=_dt(d.get("released_at")),
            created_at=datetime.fromisoformat(d["created_at"]),
            updated_at=datetime.fromisoformat(d["updated_at"]),
        )


@dataclass
class IMessageTriageNumber:
    """The active triage number and how recipients start a connection."""

    number: str
    connect_command: str

    @classmethod
    def _from_dict(cls, d: dict[str, Any]) -> IMessageTriageNumber:
        return cls(
            number=d["number"],
            connect_command=d["connect_command"],
        )


@dataclass
class IMessageContactRule:
    """An allow/block rule scoped to an agent identity for iMessage."""

    id: UUID
    agent_identity_id: UUID
    action: IMessageRuleAction
    match_type: IMessageRuleMatchType
    match_target: str
    status: ContactRuleStatus
    created_at: datetime
    updated_at: datetime
    contact: Contact | None = None
    direction: ContactRuleDirection = ContactRuleDirection.BOTH

    @classmethod
    def _from_dict(cls, d: dict[str, Any]) -> IMessageContactRule:
        return cls(
            direction=ContactRuleDirection(d.get("direction", "both")),
            contact=Contact._from_dict(d["contact"]) if d.get("contact") is not None else None,
            id=UUID(d["id"]),
            agent_identity_id=UUID(d["agent_identity_id"]),
            action=IMessageRuleAction(d["action"]),
            match_type=IMessageRuleMatchType(d["match_type"]),
            match_target=d["match_target"],
            status=ContactRuleStatus(d["status"]),
            created_at=datetime.fromisoformat(d["created_at"]),
            updated_at=datetime.fromisoformat(d["updated_at"]),
        )
