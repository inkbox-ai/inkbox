"""
inkbox/phone/types.py

Dataclasses mirroring the Inkbox Phone API response models.
"""

from __future__ import annotations

from inkbox.media import MediaTranscription
from inkbox.contact_rules import ContactRuleDirection
from inkbox._call_connections import (
    CallConnectionKind as CallConnectionKind,
    CallConnectionStatus as CallConnectionStatus,
    CallConnectionTrigger as CallConnectionTrigger,
    ForwardingTargetType as ForwardingTargetType,
    PhoneCallConnection as PhoneCallConnection,
)

from dataclasses import dataclass, field
from datetime import datetime
from enum import StrEnum
from typing import Any
from uuid import UUID
from inkbox.contacts.types import Contact

from inkbox.mail.types import ContactRuleStatus, FilterMode, FilterModeChangeNotice


class PhoneRuleAction(StrEnum):
    """Whether a matching phone number is allowed through or blocked."""

    ALLOW = "allow"
    BLOCK = "block"


class PhoneRuleMatchType(StrEnum):
    """What a phone contact rule matches on.

    ``exact_number`` matches an E.164 phone number. ``whatsapp_username``
    matches a WhatsApp username and applies to WhatsApp only. Values this SDK
    version does not know are kept as strings.
    """

    EXACT_NUMBER = "exact_number"
    WHATSAPP_USERNAME = "whatsapp_username"

    @classmethod
    def _parse(cls, value: Any) -> PhoneRuleMatchType | str:
        try:
            return cls(value)
        except ValueError:
            return str(value)


class SmsStatus(StrEnum):
    """Outbound SMS provisioning readiness for a phone number.

    Drives whether ``send_text`` will be accepted by the server. ``pending``
    means the 10DLC campaign / TFV propagation is still running on the
    carrier side; ``ready`` means the number can send SMS;
    ``assignment_failed`` means provisioning retries were exhausted.
    """

    PENDING = "pending"
    READY = "ready"
    ASSIGNMENT_FAILED = "assignment_failed"


SHARED_SENDER_ID = "inkbox"
"""Sender ID of the shared sender every organization has."""


class SenderKind(StrEnum):
    """``shared`` for the built-in sender, ``registered`` for one you registered."""

    SHARED = "shared"
    REGISTERED = "registered"

    @classmethod
    def _parse(cls, value: Any) -> SenderKind | str:
        try:
            return cls(value)
        except ValueError:
            return str(value)


class SenderStatus(StrEnum):
    """Review state of an SMS sender.

    Only an ``approved`` sender's numbers can text. ``action_required``
    means you need to act in the Inkbox Console, for example to enter a
    verification code; only ``senders.get`` reports it. ``suspended`` means
    the sender was approved and no longer is. Values this SDK version does
    not know are kept as strings.
    """

    INCOMPLETE = "incomplete"
    IN_REVIEW = "in_review"
    ACTION_REQUIRED = "action_required"
    APPROVED = "approved"
    REJECTED = "rejected"
    SUSPENDED = "suspended"

    @classmethod
    def _parse(cls, value: Any) -> SenderStatus | str | None:
        if value is None:
            return None
        try:
            return cls(value)
        except ValueError:
            return str(value)


class SmsDeliveryStatus(StrEnum):
    """Carrier-facing outbound delivery lifecycle for a text message."""

    QUEUED = "queued"
    SENT = "sent"
    DELIVERED = "delivered"
    DELIVERY_FAILED = "delivery_failed"
    DELIVERY_UNCONFIRMED = "delivery_unconfirmed"
    SENDING_FAILED = "sending_failed"
    # Blocked pre-carrier by the Inkbox outbound spam filter; appears on
    # stored rows (list/get), never on delivery webhooks.
    BLOCKED_SPAM_FILTER = "blocked_spam_filter"


class TextMessageOrigin(StrEnum):
    """Whether a text was user-initiated or an internal auto-reply."""

    USER_INITIATED = "user_initiated"
    AUTO_REPLY = "auto_reply"


class CallOrigin(StrEnum):
    """How a call is placed / which line it rides.

    ``dedicated_number`` uses the identity's own provisioned phone number;
    ``shared_imessage_number`` uses either kind of shared iMessage number; ``dedicated_imessage_number``
    rides the identity's dedicated iMessage line.
    """

    DEDICATED_NUMBER = "dedicated_number"
    SHARED_IMESSAGE_NUMBER = "shared_imessage_number"
    DEDICATED_IMESSAGE_NUMBER = "dedicated_imessage_number"


class CallMode(StrEnum):
    """Who is the brain on a call.

    ``client_websocket`` (default) bridges audio to the caller's own
    WebSocket server; ``hosted_agent`` runs Inkbox Voice AI — no
    socket, no code, configured per identity via
    :class:`HostedAgentConfig`.
    """

    CLIENT_WEBSOCKET = "client_websocket"
    HOSTED_AGENT = "hosted_agent"


class VoicemailDetection(StrEnum):
    """Whether an outbound call hangs up when voicemail is detected.

    .. deprecated:: 0.7.2
        Use :class:`OnVoicemail` instead. ``enabled`` maps to
        ``OnVoicemail.HANG_UP`` and ``disabled`` to ``OnVoicemail.IGNORE``.
        Call responses keep reporting this field, with ``leave_message``
        calls reading as ``enabled``.
    """

    ENABLED = "enabled"
    DISABLED = "disabled"


class OnVoicemail(StrEnum):
    """What an outbound call does when voicemail answers.

    ``leave_message`` waits for the beep, lets Voice AI leave a message,
    then ends the call (``hangup_reason=voicemail``); hosted-agent calls
    default to it. ``hang_up`` ends the call as soon as a voicemail beep is
    detected; on a Voice AI call it also ends the call once a recognized
    voicemail greeting finishes. Client WebSocket calls default to it. See
    :class:`OnScreener` for call screeners. ``ignore`` skips detection and
    treats whatever answers as a person.
    """

    LEAVE_MESSAGE = "leave_message"
    HANG_UP = "hang_up"
    IGNORE = "ignore"

    @classmethod
    def _parse(cls, value: Any) -> OnVoicemail:
        """Coerce a wire value, falling back to ``hang_up``.

        Args:
            value: Raw ``on_voicemail`` wire value, possibly missing/null.

        Returns:
            The matching member, or ``HANG_UP`` for null/unknown values
            (matching the legacy ``voicemail_detection=enabled`` default).
        """
        try:
            return cls(value) if value else cls.HANG_UP
        except ValueError:
            return cls.HANG_UP


class OnScreener(StrEnum):
    """What an outbound Voice AI call does when a call screener answers.

    A call screener is an automated service that answers for the person and
    asks who is calling, or asks the caller to press a key, before
    connecting. A business phone menu is not a screener. ``answer`` (the
    default) has the agent try to get through: it gives its name and reason,
    or presses the requested key when keypad input is available, and waits
    to be connected. ``hang_up`` has the agent stop speaking once it
    recognizes a screener; the call ends at the screener's next pause with
    ``hangup_reason=voicemail``, the same reason a voicemail hang-up
    reports. ``hang_up`` requires ``on_voicemail=hang_up``. The setting
    takes effect only on an outbound Voice AI call between the agent and one
    other party, when the call's ``on_voicemail`` is ``hang_up``; otherwise
    it has no effect.
    """

    ANSWER = "answer"
    HANG_UP = "hang_up"

    @classmethod
    def _parse(cls, value: Any) -> OnScreener:
        """Coerce a wire value, falling back to ``answer``.

        Args:
            value: Raw ``on_screener`` wire value, possibly missing/null.

        Returns:
            The matching member, or ``ANSWER`` for null/unknown values.
        """
        try:
            return cls(value) if value else cls.ANSWER
        except ValueError:
            return cls.ANSWER


class HostedAgentAuthorityMode(StrEnum):
    """How broadly a hosted voice agent may act.

    ``contact_scoped`` confines activity to the current caller. ``yolo``
    allows the hosted agent to work across the identity's available channels.
    """

    CONTACT_SCOPED = "contact_scoped"
    YOLO = "yolo"


class IncomingCallAction(StrEnum):
    """What to do when an inbound call arrives for an identity.

    ``auto_accept`` requires a client WebSocket, ``webhook`` requires a
    webhook URL, and ``forward`` requires one phone or SIP destination.
    ``auto_reject`` and ``hosted_agent`` require neither URL.
    """

    AUTO_ACCEPT = "auto_accept"
    AUTO_REJECT = "auto_reject"
    WEBHOOK = "webhook"
    HOSTED_AGENT = "hosted_agent"
    FORWARD = "forward"


class CallForwardingTrigger(StrEnum):
    """What initiated a call-forwarding attempt."""

    INCOMING_ACTION = "incoming_action"


class CallForwardingStatus(StrEnum):
    """Lifecycle state of a call-forwarding attempt."""

    REQUESTED = "requested"
    DIALING = "dialing"
    FORWARDED = "forwarded"
    FAILED = "failed"


def _dt(value: str | None) -> datetime | None:
    return datetime.fromisoformat(value) if value else None


@dataclass
class AreaCodeAvailability:
    """Availability status for a specific 3-digit area code."""

    country: str
    area_code: str
    available: bool

    @classmethod
    def _from_dict(cls, d: dict[str, Any]) -> AreaCodeAvailability:
        return cls(
            country=str(d["country"]),
            area_code=str(d["area_code"]),
            available=bool(d["available"]),
        )


@dataclass
class PhoneNumberActivation:
    """Async carrier activation status for international (UK/AU) mobile numbers.

    Attributes:
        state: ``under_review``, ``id_verification_required``, ``action_required``,
            ``active``, ``expired`` or ``canceled``.
        action_url: Always ``None`` for API-key requests. The applicant completes
            ID verification from the pending number in the Inkbox Console
            (Phone → Numbers, or the number's Calls or SMS screen).
        review_comment: Always ``None`` for API-key requests. Review notes are
            shown on the pending number in the Inkbox Console; use ``state``
            to track progress.
    """

    state: str
    requirements_status: str | None = None
    action_url: str | None = None
    deadline_at: datetime | None = None
    review_comment: str | None = None
    review_updated_at: datetime | None = None
    activated_at: datetime | None = None
    can_cancel: bool = False

    @classmethod
    def _from_dict(cls, d: dict[str, Any]) -> PhoneNumberActivation:
        return cls(
            state=str(d["state"]),
            requirements_status=d.get("requirements_status"),
            action_url=d.get("action_url"),
            deadline_at=_dt(d.get("deadline_at")),
            review_comment=d.get("review_comment"),
            review_updated_at=_dt(d.get("review_updated_at")),
            activated_at=_dt(d.get("activated_at")),
            can_cancel=bool(d.get("can_cancel", False)),
        )


@dataclass
class PhoneNumber:
    """A phone number owned by your organisation.

    ``agent_identity_id`` is the UUID of the owning agent identity, or
    ``None`` only for the pool / released states. Active org-owned
    numbers are always bound to an identity. Always populated on
    every phone-number response.

    **Webhooks** split across two surfaces:

    - **Text events** (``text.received``, ``text.sent``,
      ``text.delivered``, ``text.delivery_failed``,
      ``text.delivery_unconfirmed``) are managed via
      ``inkbox.webhooks.subscriptions.create(phone_number_id=..., url=..., event_types=[...])``.
      Up to 20 active subscriptions per number.
    - **Incoming-call event** (``phone.incoming_call``) is managed via
      the ``incoming_call_webhook_url`` field on this resource
      (synchronous control plane: the response body decides
      answer/reject/ignore, so it can't fan out).

    See Also:
        :class:`inkbox.WebhookSubscriptionsResource` on
        ``inkbox.webhooks.subscriptions`` for text events.

    SMS-readiness fields (``sms_status``, ``sms_error_code``,
    ``sms_error_detail``, ``sms_ready_at``) reflect 10DLC / TFV
    provisioning progress. A new local number starts at
    ``sms_status=PENDING`` and flips to ``READY`` once the carrier
    campaign assignment succeeds.

    ``sender_id`` is the SMS sender the number texts through (``"inkbox"``
    for the shared sender) and ``sender_status`` is that sender's status.
    A number waiting for its sender's approval reports
    ``sms_error_code="sender_not_approved"``; one inside the 24-hour pause
    after a sender move or a sender resubmission reports
    ``"sender_move_hold"`` with ``sms_resumes_at``.
    """

    id: UUID
    number: str
    type: str
    status: str
    sms_status: SmsStatus
    incoming_call_action: str
    client_websocket_url: str | None
    incoming_call_webhook_url: str | None
    filter_mode: FilterMode
    created_at: datetime
    updated_at: datetime
    sms_error_code: str | None = None
    sms_error_detail: str | None = None
    sms_ready_at: datetime | None = None
    # US state abbreviation when known; null when not applicable.
    state: str | None = None
    agent_identity_id: UUID | None = None
    filter_mode_change_notice: FilterModeChangeNotice | None = None
    forwarding_target_type: ForwardingTargetType | None = None
    forwarding_phone_number: str | None = None
    forwarding_sip_uri: str | None = None
    inbound_filter_mode: FilterMode = None  # type: ignore[assignment]
    outbound_filter_mode: FilterMode = None  # type: ignore[assignment]

    def __post_init__(self) -> None:
        self.inbound_filter_mode = FilterMode(self.inbound_filter_mode or self.filter_mode)
        self.outbound_filter_mode = FilterMode(self.outbound_filter_mode or self.filter_mode)
        if self.inbound_filter_mode == self.outbound_filter_mode:
            self.filter_mode = self.inbound_filter_mode
    # ISO 3166-1 alpha-2 country code; older responses default to US.
    country: str = "US"
    # Present when a number requires async carrier activation (UK/AU).
    activation: PhoneNumberActivation | None = None
    # None only on responses from API versions without SMS senders.
    sender_id: str | None = None
    sender_status: SenderStatus | str | None = None
    sms_resumes_at: datetime | None = None

    @classmethod
    def _from_dict(cls, d: dict[str, Any]) -> PhoneNumber:
        notice = d.get("filter_mode_change_notice")
        activation = d.get("activation")
        agent_identity_id = d.get("agent_identity_id")
        # Default to READY for backwards compatibility with older server
        # responses that predate the sms_status field.
        raw_sms_status = d.get("sms_status")
        return cls(
            inbound_filter_mode=d.get("inbound_filter_mode"),
            outbound_filter_mode=d.get("outbound_filter_mode"),
            id=UUID(d["id"]),
            number=d["number"],
            type=d["type"],
            status=d["status"],
            sms_status=SmsStatus(raw_sms_status) if raw_sms_status else SmsStatus.READY,
            incoming_call_action=d["incoming_call_action"],
            client_websocket_url=d.get("client_websocket_url"),
            incoming_call_webhook_url=d.get("incoming_call_webhook_url"),
            forwarding_target_type=(
                ForwardingTargetType(d["forwarding_target_type"])
                if d.get("forwarding_target_type")
                else None
            ),
            forwarding_phone_number=d.get("forwarding_phone_number"),
            forwarding_sip_uri=d.get("forwarding_sip_uri"),
            filter_mode=FilterMode(d.get("filter_mode", "blacklist")),
            created_at=datetime.fromisoformat(d["created_at"]),
            updated_at=datetime.fromisoformat(d["updated_at"]),
            sms_error_code=d.get("sms_error_code"),
            sms_error_detail=d.get("sms_error_detail"),
            sms_ready_at=_dt(d.get("sms_ready_at")),
            state=d.get("state"),
            country=d.get("country", "US"),
            activation=(
                PhoneNumberActivation._from_dict(activation)
                if isinstance(activation, dict)
                else None
            ),
            sender_id=d.get("sender_id"),
            sender_status=SenderStatus._parse(d.get("sender_status")),
            sms_resumes_at=_dt(d.get("sms_resumes_at")),
            agent_identity_id=UUID(agent_identity_id) if agent_identity_id else None,
            filter_mode_change_notice=(
                FilterModeChangeNotice._from_dict(notice) if notice else None
            ),
        )


@dataclass
class PhoneCall:
    """A phone call record.

    ``is_blocked`` is ``True`` when this call was rejected by a contact rule
    or default-block before connect. Identity-scoped (agent) API keys never
    observe ``is_blocked=True`` rows — the server filters them at the
    access-policy layer. Admin-scoped API keys and JWT humans see both
    values mixed by default and can narrow with ``is_blocked`` on
    ``CallsResource.list``.
    """

    id: UUID
    # Older calls may omit the number, even when the line type is known.
    local_phone_number: str | None
    remote_phone_number: str
    direction: str
    status: str
    client_websocket_url: str | None
    use_inkbox_tts: bool | None
    use_inkbox_stt: bool | None
    hangup_reason: str | None
    started_at: datetime | None
    ended_at: datetime | None
    created_at: datetime
    updated_at: datetime
    # Default False — older server responses without this field were always
    # non-blocked (predicate hid blocked rows from every caller).
    is_blocked: bool = False
    # Which line the call rode. Older responses without this field predate
    # shared-iMessage calls and are always dedicated.
    origin: CallOrigin = CallOrigin.DEDICATED_NUMBER
    # Who drove the call. Older responses without this field predate hosted
    # calls and are always client-driven.
    mode: str = "client_websocket"
    # Outbound Voice AI task brief; None on inbound and client_websocket calls.
    reason: str | None = None
    # Hosted-agent authority. Missing/null values from older responses retain
    # the safe contact-scoped behavior.
    hosted_agent_authority_mode: HostedAgentAuthorityMode = (
        HostedAgentAuthorityMode.CONTACT_SCOPED
    )
    # Whether voicemail detection ran. Missing/null legacy values preserve the
    # server default.
    voicemail_detection: VoicemailDetection = VoicemailDetection.ENABLED
    # What the call does when voicemail answers. Missing/null/unknown values
    # fall back to hang_up, which matches the legacy ``enabled`` behavior.
    on_voicemail: OnVoicemail = OnVoicemail.HANG_UP
    # Voice AI's recorded action items, surfaced inline (open items only,
    # seq-ascending); empty for client_websocket calls and Voice AI calls with
    # no open items.
    post_call_action_items: list[PostCallActionItem] = field(default_factory=list)
    # Forwarding attempts in chronological order. Older responses omit this.
    forwardings: list[PhoneCallForwarding] = field(default_factory=list)
    # Prefer this history when present; None means an older response.
    connections: list[PhoneCallConnection] | None = None
    # Verified caller ID the outbound call presented instead of the line's own
    # number; None when it presented the line's number. Keyword-only, so
    # positional construction of this class and its subclasses is unchanged.
    caller_id: str | None = field(default=None, kw_only=True)
    line_type: str | None = field(default=None, kw_only=True)
    # What the call does when a call screener answers. Missing/null/unknown
    # values fall back to answer. Keyword-only, like ``caller_id``.
    on_screener: OnScreener = field(default=OnScreener.ANSWER, kw_only=True)

    @classmethod
    def _from_dict(cls, d: dict[str, Any]) -> PhoneCall:
        return cls(
            line_type=d.get("line_type"),
            id=UUID(d["id"]),
            local_phone_number=d.get("local_phone_number"),
            remote_phone_number=d["remote_phone_number"],
            direction=d["direction"],
            status=d["status"],
            client_websocket_url=d.get("client_websocket_url"),
            use_inkbox_tts=d.get("use_inkbox_tts"),
            use_inkbox_stt=d.get("use_inkbox_stt"),
            hangup_reason=d.get("hangup_reason"),
            started_at=_dt(d.get("started_at")),
            ended_at=_dt(d.get("ended_at")),
            created_at=datetime.fromisoformat(d["created_at"]),
            updated_at=datetime.fromisoformat(d["updated_at"]),
            is_blocked=bool(d.get("is_blocked", False)),
            # Coerce a null/missing origin to dedicated for back-compat.
            origin=CallOrigin(d["origin"])
            if d.get("origin")
            else CallOrigin.DEDICATED_NUMBER,
            # Coerce a null/missing mode to client_websocket for back-compat.
            mode=d.get("mode") or "client_websocket",
            reason=d.get("reason"),
            hosted_agent_authority_mode=HostedAgentAuthorityMode(
                d.get("hosted_agent_authority_mode") or "contact_scoped"
            ),
            voicemail_detection=VoicemailDetection(
                d.get("voicemail_detection") or "enabled"
            ),
            on_voicemail=OnVoicemail._parse(d.get("on_voicemail")),
            # Open items only, seq-ascending; empty for client_websocket calls.
            post_call_action_items=[
                PostCallActionItem._from_dict(a)
                for a in d.get("post_call_action_items", [])
            ],
            forwardings=[
                PhoneCallForwarding._from_dict(f) for f in d.get("forwardings", [])
            ],
            connections=[PhoneCallConnection._from_dict(c) for c in d["connections"]]
            if d.get("connections") is not None
            else None,
            caller_id=d.get("caller_id"),
            on_screener=OnScreener._parse(d.get("on_screener")),
        )


@dataclass
class RateLimitInfo:
    """Rate limit snapshot for an organisation."""

    calls_used: int
    calls_remaining: int
    calls_limit: int
    minutes_used: float
    minutes_remaining: float
    minutes_limit: int

    @classmethod
    def _from_dict(cls, d: dict[str, Any]) -> RateLimitInfo:
        return cls(
            calls_used=d["calls_used"],
            calls_remaining=d["calls_remaining"],
            calls_limit=d["calls_limit"],
            minutes_used=d["minutes_used"],
            minutes_remaining=d["minutes_remaining"],
            minutes_limit=d["minutes_limit"],
        )


@dataclass
class PhoneCallWithRateLimit(PhoneCall):
    """PhoneCall extended with the caller's current rate limit snapshot.

    Returned by the place-call endpoint.
    """

    rate_limit: RateLimitInfo = None  # type: ignore[assignment]

    @classmethod
    def _from_dict(cls, d: dict[str, Any]) -> PhoneCallWithRateLimit:  # type: ignore[override]
        base = PhoneCall._from_dict(d)
        return cls(
            **base.__dict__,
            rate_limit=RateLimitInfo._from_dict(d["rate_limit"])
            if d.get("rate_limit")
            else None,
        )


@dataclass
class TextMediaItem:
    """A single media attachment in an MMS message."""

    content_type: str
    size: int
    url: str

    id: UUID | None = None
    transcription: MediaTranscription | None = None

    @classmethod
    def _from_dict(cls, d: dict[str, Any]) -> TextMediaItem:
        return cls(
            content_type=d["content_type"],
            size=d["size"],
            url=d["url"],
            id=UUID(d["id"]) if d.get("id") else None,
            transcription=MediaTranscription._from_dict(d["transcription"])
            if d.get("transcription")
            else None,
        )


@dataclass
class TextMessageRecipient:
    """Per-recipient delivery state for an outbound text message."""

    recipient_phone_number: str
    delivery_status: SmsDeliveryStatus | None
    carrier: str | None = None
    line_type: str | None = None
    error_code: str | None = None
    error_detail: str | None = None
    sent_at: datetime | None = None
    delivered_at: datetime | None = None
    failed_at: datetime | None = None

    @classmethod
    def _from_dict(cls, d: dict[str, Any]) -> TextMessageRecipient:
        raw_delivery = d.get("delivery_status")
        return cls(
            recipient_phone_number=d["recipient_phone_number"],
            delivery_status=SmsDeliveryStatus(raw_delivery) if raw_delivery else None,
            carrier=d.get("carrier"),
            line_type=d.get("line_type"),
            error_code=d.get("error_code"),
            error_detail=d.get("error_detail"),
            sent_at=_dt(d.get("sent_at")),
            delivered_at=_dt(d.get("delivered_at")),
            failed_at=_dt(d.get("failed_at")),
        )


@dataclass
class TextMessage:
    """A text message (SMS or MMS).

    Outbound-only lifecycle fields (``delivery_status``, ``error_code``,
    ``error_detail``, ``sent_at``, ``delivered_at``, ``failed_at``) are
    ``None`` on inbound rows.

    ``is_blocked`` is ``True`` when this text was rejected by a contact rule
    or default-block. Identity-scoped (agent) API keys never observe
    ``is_blocked=True`` rows — the server filters them at the
    access-policy layer. Admin-scoped API keys and JWT humans see both
    values mixed by default and can narrow with ``is_blocked`` on
    ``TextsResource.list`` / ``search`` / ``list_conversations``.
    """

    id: UUID
    direction: str
    local_phone_number: str
    remote_phone_number: str | None
    text: str | None
    type: str
    media: list[TextMediaItem] | None
    is_read: bool
    created_at: datetime
    updated_at: datetime
    delivery_status: SmsDeliveryStatus | None = None
    origin: TextMessageOrigin = TextMessageOrigin.USER_INITIATED
    error_code: str | None = None
    error_detail: str | None = None
    sent_at: datetime | None = None
    delivered_at: datetime | None = None
    failed_at: datetime | None = None
    # Default False for older server responses that predate the field.
    is_blocked: bool = False
    conversation_id: UUID | None = None
    sender_phone_number: str | None = None
    recipients: list[TextMessageRecipient] | None = None

    @classmethod
    def _from_dict(cls, d: dict[str, Any]) -> TextMessage:
        raw_media = d.get("media")
        media = [TextMediaItem._from_dict(m) for m in raw_media] if raw_media else None
        raw_recipients = d.get("recipients")
        recipients = (
            [TextMessageRecipient._from_dict(r) for r in raw_recipients]
            if raw_recipients
            else None
        )
        # Server-shape fields are optional on inbound rows, so fall back gracefully.
        raw_delivery = d.get("delivery_status")
        raw_origin = d.get("origin")
        raw_conversation_id = d.get("conversation_id")
        return cls(
            id=UUID(d["id"]),
            direction=d["direction"],
            local_phone_number=d["local_phone_number"],
            remote_phone_number=d.get("remote_phone_number"),
            text=d.get("text"),
            type=d["type"],
            media=media,
            is_read=d["is_read"],
            created_at=datetime.fromisoformat(d["created_at"]),
            updated_at=datetime.fromisoformat(d["updated_at"]),
            conversation_id=UUID(raw_conversation_id) if raw_conversation_id else None,
            sender_phone_number=d.get("sender_phone_number"),
            recipients=recipients,
            delivery_status=SmsDeliveryStatus(raw_delivery) if raw_delivery else None,
            origin=(
                TextMessageOrigin(raw_origin)
                if raw_origin
                else TextMessageOrigin.USER_INITIATED
            ),
            error_code=d.get("error_code"),
            error_detail=d.get("error_detail"),
            sent_at=_dt(d.get("sent_at")),
            delivered_at=_dt(d.get("delivered_at")),
            failed_at=_dt(d.get("failed_at")),
            is_blocked=bool(d.get("is_blocked", False)),
        )


@dataclass
class TextConversationSummary:
    """One row per text conversation."""

    remote_phone_number: str | None
    latest_text: str | None
    latest_direction: str
    latest_type: str
    latest_message_at: datetime
    unread_count: int
    total_count: int
    id: UUID | None = None
    participants: list[str] | None = None
    is_group: bool = False
    latest_has_media: bool = False

    @classmethod
    def _from_dict(cls, d: dict[str, Any]) -> TextConversationSummary:
        raw_id = d.get("id")
        return cls(
            remote_phone_number=d.get("remote_phone_number"),
            latest_text=d.get("latest_text"),
            latest_direction=d["latest_direction"],
            latest_type=d["latest_type"],
            latest_message_at=datetime.fromisoformat(d["latest_message_at"]),
            unread_count=d["unread_count"],
            total_count=d["total_count"],
            id=UUID(raw_id) if raw_id else None,
            participants=d.get("participants"),
            is_group=bool(d.get("is_group", False)),
            latest_has_media=bool(d.get("latest_has_media", False)),
        )


@dataclass
class TextConversationUpdateResult:
    """Result from updating a text conversation."""

    remote_phone_number: str | None
    conversation_id: UUID | None
    is_read: bool
    updated_count: int

    @classmethod
    def _from_dict(cls, d: dict[str, Any]) -> TextConversationUpdateResult:
        raw_conversation_id = d.get("conversation_id")
        return cls(
            remote_phone_number=d.get("remote_phone_number"),
            conversation_id=UUID(raw_conversation_id) if raw_conversation_id else None,
            is_read=d["is_read"],
            updated_count=d["updated_count"],
        )


@dataclass
class PhoneTranscript:
    """A transcript segment with its line number when available."""

    id: UUID
    call_id: UUID
    seq: int
    ts_ms: int
    party: str
    text: str
    created_at: datetime
    phone_number: str | None = None

    @classmethod
    def _from_dict(cls, d: dict[str, Any]) -> PhoneTranscript:
        return cls(
            id=UUID(d["id"]),
            call_id=UUID(d["call_id"]),
            seq=d["seq"],
            ts_ms=d["ts_ms"],
            party=d["party"],
            text=d["text"],
            phone_number=d.get("phone_number"),
            created_at=datetime.fromisoformat(d["created_at"]),
        )


class HostedAgentToolInvocationStatus(StrEnum):
    """Execution state for a Voice AI tool invocation."""

    STARTED = "started"
    SUCCEEDED = "succeeded"
    FAILED = "failed"
    UNKNOWN = "unknown"


@dataclass
class HostedAgentToolInvocation:
    """Activity record for one Voice AI tool invocation.

    ``arguments`` holds the input the agent submitted to the tool, exactly as
    recorded. It is usually an object but can be any JSON value, and is
    ``None`` when no input was recorded or the input was too large or too
    deeply nested to return.
    """

    id: UUID
    call_id: UUID
    tool_name: str
    status: HostedAgentToolInvocationStatus
    result: dict[str, str | int | bool | None] | None
    started_at: datetime | None
    completed_at: datetime | None
    source: str = "builtin"
    connection_id: UUID | None = None
    config_version: int | None = None
    connection_label: str | None = None
    server_url: str | None = None
    error_code: str | None = None
    observation_coverage: str | None = None
    arguments_available: bool | None = None
    result_available: bool | None = None
    observed_at: datetime | None = None
    arguments: Any = None

    @classmethod
    def _from_dict(cls, d: dict[str, Any]) -> HostedAgentToolInvocation:
        return cls(
            id=UUID(d["id"]),
            call_id=UUID(d["call_id"]),
            tool_name=d["tool_name"],
            status=HostedAgentToolInvocationStatus(d["status"]),
            result=d.get("result"),
            started_at=_dt(d.get("started_at")),
            completed_at=_dt(d.get("completed_at")),
            source=d.get("source", "builtin"),
            connection_id=UUID(d["connection_id"]) if d.get("connection_id") else None,
            config_version=d.get("config_version"),
            connection_label=d.get("connection_label"),
            server_url=d.get("server_url"),
            error_code=d.get("error_code"),
            observation_coverage=d.get("observation_coverage"),
            arguments_available=d.get("arguments_available"),
            result_available=d.get("result_available"),
            observed_at=_dt(d.get("observed_at")),
            arguments=d.get("arguments"),
        )


@dataclass
class HostedAgentToolInvocationPage:
    """A page of Voice AI tool activity for one call."""

    items: list[HostedAgentToolInvocation]
    limit: int
    offset: int
    has_more: bool
    incomplete: bool = False

    @classmethod
    def _from_dict(cls, d: dict[str, Any]) -> HostedAgentToolInvocationPage:
        return cls(
            items=[
                HostedAgentToolInvocation._from_dict(item)
                for item in d.get("items", [])
            ],
            limit=d["limit"],
            offset=d["offset"],
            has_more=d["has_more"],
            incomplete=d.get("incomplete", False),
        )


@dataclass
class IncomingCallActionConfig:
    """Per-identity inbound-call handling configuration.

    ``incoming_call_action`` selects the behaviour; ``client_websocket_url``
    is populated for the client-bridge case and ``incoming_call_webhook_url``
    for the ``webhook`` action.
    """

    agent_identity_id: UUID
    incoming_call_action: IncomingCallAction
    client_websocket_url: str | None
    incoming_call_webhook_url: str | None
    forwarding_target_type: ForwardingTargetType | None = None
    forwarding_phone_number: str | None = None
    forwarding_sip_uri: str | None = None

    @classmethod
    def _from_dict(cls, d: dict[str, Any]) -> IncomingCallActionConfig:
        return cls(
            agent_identity_id=UUID(d["agent_identity_id"]),
            incoming_call_action=IncomingCallAction(d["incoming_call_action"]),
            client_websocket_url=d.get("client_websocket_url"),
            incoming_call_webhook_url=d.get("incoming_call_webhook_url"),
            forwarding_target_type=(
                ForwardingTargetType(d["forwarding_target_type"])
                if d.get("forwarding_target_type")
                else None
            ),
            forwarding_phone_number=d.get("forwarding_phone_number"),
            forwarding_sip_uri=d.get("forwarding_sip_uri"),
        )


@dataclass
class HostedAgentVoiceOption:
    """A Voice AI voice and whether your organization can select it.

    Voice IDs are open-ended strings. ``preview_url`` is ``None`` when no
    prerecorded sample is available.
    """

    id: str
    name: str
    description: str
    available: bool
    preview_url: str | None = None
    mcp_supported: bool = False

    @classmethod
    def _from_dict(cls, d: dict[str, Any]) -> HostedAgentVoiceOption:
        return cls(
            id=d["id"],
            name=d["name"],
            description=d["description"],
            available=d["available"],
            preview_url=d.get("preview_url"),
            mcp_supported=d.get("mcp_supported", False),
        )


@dataclass
class HostedAgentVoiceCatalog:
    """Voice AI options, their availability, and the server's default voice."""

    voices: list[HostedAgentVoiceOption]
    default_voice: str

    @classmethod
    def _from_dict(cls, d: dict[str, Any]) -> HostedAgentVoiceCatalog:
        return cls(
            voices=[HostedAgentVoiceOption._from_dict(v) for v in d["voices"]],
            default_voice=d["default_voice"],
        )


@dataclass
class HostedAgentConfig:
    """Per-identity Inkbox Voice AI configuration.

    ``voice`` and ``instructions`` are nullable overrides. ``model`` is a
    deprecated compatibility field; ``effective_model`` is server-selected.
    ``answer_delay_seconds`` is how long an incoming call rings before Voice
    AI answers; ``None`` answers immediately. ``silence_timeout_minutes`` is
    how long a call may go without speech from either side before it ends; it
    is 10 unless changed, and ``None`` means it is turned off.
    ``default_caller_id`` is the verified caller ID outbound Voice AI calls
    present unless the call names its own; ``None`` presents the line's own
    number.
    """

    agent_identity_id: UUID
    voice: str | None
    model: str | None
    effective_voice: str
    effective_model: str
    instructions: str | None
    authority_mode: HostedAgentAuthorityMode = HostedAgentAuthorityMode.CONTACT_SCOPED
    answer_delay_seconds: int | None = None
    default_caller_id: str | None = None
    silence_timeout_minutes: int | None = 10

    @classmethod
    def _from_dict(cls, d: dict[str, Any]) -> HostedAgentConfig:
        return cls(
            agent_identity_id=UUID(d["agent_identity_id"]),
            voice=d.get("voice"),
            model=d.get("model"),
            effective_voice=d["effective_voice"],
            effective_model=d["effective_model"],
            instructions=d.get("instructions"),
            authority_mode=HostedAgentAuthorityMode(
                d.get("authority_mode") or "contact_scoped"
            ),
            answer_delay_seconds=d.get("answer_delay_seconds"),
            default_caller_id=d.get("default_caller_id"),
            # Null means turned off, so a missing key must read as the default.
            silence_timeout_minutes=d.get("silence_timeout_minutes", 10),
        )


@dataclass
class PostCallActionItem:
    """An action item Inkbox Voice AI recorded during a call.

    Surfaced inline on the call resource (``PhoneCall.post_call_action_items``).
    Only open items reach the wire — canceled items are withdrawn — so
    ``status`` is always ``"open"``. Mirrors the ``call.ended`` webhook.
    """

    id: UUID
    seq: int
    action: str
    details: str | None
    status: str

    @classmethod
    def _from_dict(cls, d: dict[str, Any]) -> PostCallActionItem:
        return cls(
            id=UUID(d["id"]),
            seq=d["seq"],
            action=d["action"],
            details=d.get("details"),
            status=d["status"],
        )


@dataclass
class PhoneCallForwarding:
    """One attempt to forward a call, ordered oldest-first on a call."""

    id: UUID
    trigger: CallForwardingTrigger
    status: CallForwardingStatus
    target_type: ForwardingTargetType
    target: str
    requested_at: datetime
    dialing_at: datetime | None
    forwarded_at: datetime | None
    ended_at: datetime | None
    failure_code: str | None

    @classmethod
    def _from_dict(cls, d: dict[str, Any]) -> PhoneCallForwarding:
        return cls(
            id=UUID(d["id"]),
            trigger=CallForwardingTrigger(d["trigger"]),
            status=CallForwardingStatus(d["status"]),
            target_type=ForwardingTargetType(d["target_type"]),
            target=d["target"],
            requested_at=datetime.fromisoformat(d["requested_at"]),
            dialing_at=_dt(d.get("dialing_at")),
            forwarded_at=_dt(d.get("forwarded_at")),
            ended_at=_dt(d.get("ended_at")),
            failure_code=d.get("failure_code"),
        )


class SmsOptInStatus(StrEnum):
    """Consent state of a receiver number for the calling org."""

    OPTED_IN = "opted_in"
    OPTED_OUT = "opted_out"


class SmsOptInSource(StrEnum):
    """Channel that recorded the consent transition.

    ``api`` rows came from an org with its own active, customer-managed 10DLC
    campaign calling the opt-in / opt-out endpoints directly.
    ``sms`` rows came from inbound STOP/START.
    """

    SMS = "sms"
    API = "api"


@dataclass
class SmsOptIn:
    """A per-(org, receiver) SMS consent row.

    ``receiver_number`` is E.164 (``+15551234567``). ``opted_in_at`` and
    ``opted_out_at`` are each the time of the most recent event of that
    kind, so both can be populated after the recipient has opted in and out;
    ``status`` is the current state. ``sender_id`` is the SMS sender the
    consent belongs to (``"inkbox"`` for the shared sender).
    """

    id: UUID
    organization_id: str
    receiver_number: str
    status: SmsOptInStatus
    source: SmsOptInSource
    opted_in_at: datetime | None
    opted_out_at: datetime | None
    created_at: datetime
    updated_at: datetime
    sender_id: str | None = None

    @classmethod
    def _from_dict(cls, d: dict[str, Any]) -> SmsOptIn:
        return cls(
            id=UUID(d["id"]),
            organization_id=d["organization_id"],
            receiver_number=d["receiver_number"],
            status=SmsOptInStatus(d["status"]),
            source=SmsOptInSource(d["source"]),
            opted_in_at=_dt(d.get("opted_in_at")),
            opted_out_at=_dt(d.get("opted_out_at")),
            created_at=datetime.fromisoformat(d["created_at"]),
            updated_at=datetime.fromisoformat(d["updated_at"]),
            sender_id=d.get("sender_id"),
        )


class CallerIdStatus(StrEnum):
    """Verification state of a caller ID."""

    PENDING = "pending"
    VERIFIED = "verified"


@dataclass
class CallerId:
    """A phone number your organization can present on outbound calls.

    The number is one you control that is not an Inkbox line. It starts
    ``pending`` and becomes ``verified`` once the one-time code texted to it
    is submitted. Only a verified caller ID can be used on a call.

    ``code_expires_at`` says when the most recently sent code of a pending
    caller ID stops working; a time in the past means the code has expired. It
    is ``None`` once verified, and ``None`` while pending when no code is
    outstanding, such as after the allowed wrong submissions are used up.
    Request a new code in either pending case.
    """

    id: UUID
    phone_number: str
    status: CallerIdStatus
    verified_at: datetime | None
    code_expires_at: datetime | None
    created_at: datetime
    updated_at: datetime

    @classmethod
    def _from_dict(cls, d: dict[str, Any]) -> CallerId:
        return cls(
            id=UUID(d["id"]),
            phone_number=d["phone_number"],
            status=CallerIdStatus(d["status"]),
            verified_at=_dt(d.get("verified_at")),
            code_expires_at=_dt(d.get("code_expires_at")),
            created_at=datetime.fromisoformat(d["created_at"]),
            updated_at=datetime.fromisoformat(d["updated_at"]),
        )


@dataclass
class CallerIdList:
    """Every caller ID your organization holds, with the plan's cap.

    ``caller_ids`` is newest first. ``limit`` is how many caller IDs the plan
    allows, counting pending ones.
    """

    caller_ids: list[CallerId]
    limit: int

    @classmethod
    def _from_dict(cls, d: dict[str, Any]) -> CallerIdList:
        return cls(
            caller_ids=[CallerId._from_dict(c) for c in d["caller_ids"]],
            limit=d["limit"],
        )


@dataclass
class SenderBusiness:
    """The registered business behind a sender.

    ``tcr_brand_id`` is the carrier registry's brand ID, once assigned.
    ``status`` is the registry's status code for the business, e.g. ``UNVERIFIED``.
    """

    status: str | None = None
    tcr_brand_id: str | None = None

    @classmethod
    def _from_dict(cls, d: dict[str, Any]) -> SenderBusiness:
        return cls(status=d.get("status"), tcr_brand_id=d.get("tcr_brand_id"))


@dataclass
class SenderCampaign:
    """The registered campaign (what the sender texts) behind a sender.

    ``tcr_campaign_id`` is the carrier registry's campaign ID, once assigned.
    ``status`` is the registry's status code for the campaign, e.g. ``TCR_PENDING``.
    """

    campaign_id: str
    status: str | None = None
    tcr_campaign_id: str | None = None

    @classmethod
    def _from_dict(cls, d: dict[str, Any]) -> SenderCampaign:
        return cls(
            campaign_id=d["campaign_id"],
            status=d.get("status"),
            tcr_campaign_id=d.get("tcr_campaign_id"),
        )


@dataclass
class Sender:
    """A business your US local numbers text as.

    Every organization has the shared sender (``id="inkbox"``,
    ``kind="shared"``), which texts under Inkbox's registration and accepts
    opt-ins by keyword only. A registered sender is a business you
    registered in the Inkbox Console. Each US local number belongs to one
    sender, and opt-ins and opt-outs are kept per sender: they stay with the
    sender when a number moves. When a registered sender is deleted, its
    opt-outs move to the shared sender and its opt-ins end.

    ``is_default`` is ``True`` for the sender new numbers join when
    provisioning names none; the shared sender reports ``True`` when no
    registered sender is the default.

    ``max_phone_numbers`` is ``None`` for the shared sender.
    ``business`` and ``campaign`` are ``None`` for the shared sender, as
    are ``created_at`` and ``updated_at``. ``business_details`` and
    ``campaign_details`` are the full registration records; only
    ``senders.get`` returns them.
    """

    id: str
    kind: SenderKind | str
    name: str
    status: SenderStatus | str
    is_default: bool
    phone_number_count: int
    description: str | None = None
    status_reason: str | None = None
    max_phone_numbers: int | None = None
    opt_in_methods: list[str] = field(default_factory=list)
    opt_in_keywords: list[str] = field(default_factory=list)
    opt_out_keywords: list[str] = field(default_factory=list)
    business: SenderBusiness | None = None
    campaign: SenderCampaign | None = None
    created_at: datetime | None = None
    updated_at: datetime | None = None
    business_details: dict[str, Any] | None = None
    campaign_details: dict[str, Any] | None = None

    @classmethod
    def _from_dict(cls, d: dict[str, Any]) -> Sender:
        business = d.get("business")
        campaign = d.get("campaign")
        return cls(
            id=str(d["id"]),
            kind=SenderKind._parse(d["kind"]),
            name=d["name"],
            status=SenderStatus._parse(d["status"]),  # type: ignore[arg-type]
            is_default=bool(d.get("is_default", False)),
            phone_number_count=int(d.get("phone_number_count", 0)),
            description=d.get("description"),
            status_reason=d.get("status_reason"),
            max_phone_numbers=d.get("max_phone_numbers"),
            opt_in_methods=list(d.get("opt_in_methods") or []),
            opt_in_keywords=list(d.get("opt_in_keywords") or []),
            opt_out_keywords=list(d.get("opt_out_keywords") or []),
            business=SenderBusiness._from_dict(business) if isinstance(business, dict) else None,
            campaign=SenderCampaign._from_dict(campaign) if isinstance(campaign, dict) else None,
            created_at=_dt(d.get("created_at")),
            updated_at=_dt(d.get("updated_at")),
            business_details=d.get("business_details"),
            campaign_details=d.get("campaign_details"),
        )


@dataclass
class SenderNumberMoveResult:
    """The outcome of one number in a bulk move to a sender.

    ``moved`` is ``False`` when the number was already on the sender.
    ``message`` says why the number cannot text yet when it waits after the
    move, and ``sms_resumes_at`` when texting resumes, if known.
    """

    phone_number_id: str
    moved: bool
    error: str | None = None
    message: str | None = None
    sms_resumes_at: datetime | None = None

    @classmethod
    def _from_dict(cls, d: dict[str, Any]) -> SenderNumberMoveResult:
        return cls(
            phone_number_id=str(d["phone_number_id"]),
            moved=bool(d["moved"]),
            error=d.get("error"),
            message=d.get("message"),
            sms_resumes_at=_dt(d.get("sms_resumes_at")),
        )


@dataclass
class PhoneContactRule:
    """An inbound/outbound allow/block rule scoped to a phone number.

    Returned by the **legacy** per-number routes
    (``inkbox.phone_contact_rules``). The forward-looking, identity-keyed
    shape is :class:`PhoneIdentityContactRule`.
    """

    id: UUID
    phone_number_id: UUID
    action: PhoneRuleAction
    match_type: PhoneRuleMatchType | str
    match_target: str
    status: ContactRuleStatus
    created_at: datetime
    updated_at: datetime
    direction: ContactRuleDirection = ContactRuleDirection.BOTH

    @classmethod
    def _from_dict(cls, d: dict[str, Any]) -> PhoneContactRule:
        return cls(
            direction=ContactRuleDirection(d.get("direction", "both")),
            id=UUID(d["id"]),
            phone_number_id=UUID(d["phone_number_id"]),
            action=PhoneRuleAction(d["action"]),
            match_type=PhoneRuleMatchType._parse(d["match_type"]),
            match_target=d["match_target"],
            status=ContactRuleStatus(d.get("status", "active")),
            created_at=datetime.fromisoformat(d["created_at"]),
            updated_at=datetime.fromisoformat(d["updated_at"]),
        )


@dataclass
class PhoneIdentityContactRule:
    """A phone allow/block rule scoped to an **agent identity**.

    Returned by the identity-keyed routes
    (``inkbox.phone_identity_contact_rules`` /
    ``identity.list_phone_contact_rules()``). Same shape as
    :class:`PhoneContactRule` but keyed by ``agent_identity_id`` instead
    of ``phone_number_id``.

    On a WhatsApp username rule, ``renamed_to`` is the username now used by
    the person who had ``match_target``. A block still applies to them; an
    allow does not.
    """

    id: UUID
    agent_identity_id: UUID
    action: PhoneRuleAction
    match_type: PhoneRuleMatchType | str
    match_target: str
    status: ContactRuleStatus
    created_at: datetime
    updated_at: datetime
    contact: Contact | None = None
    direction: ContactRuleDirection = ContactRuleDirection.BOTH
    renamed_to: str | None = None

    @classmethod
    def _from_dict(cls, d: dict[str, Any]) -> PhoneIdentityContactRule:
        return cls(
            direction=ContactRuleDirection(d.get("direction", "both")),
            contact=Contact._from_dict(d["contact"]) if d.get("contact") is not None else None,
            renamed_to=d.get("renamed_to"),
            id=UUID(d["id"]),
            agent_identity_id=UUID(d["agent_identity_id"]),
            action=PhoneRuleAction(d["action"]),
            match_type=PhoneRuleMatchType._parse(d["match_type"]),
            match_target=d["match_target"],
            status=ContactRuleStatus(d.get("status", "active")),
            created_at=datetime.fromisoformat(d["created_at"]),
            updated_at=datetime.fromisoformat(d["updated_at"]),
        )
