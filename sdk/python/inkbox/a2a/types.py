"""Types for the Inkbox A2A inbox and the standard A2A 1.0 wire."""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import datetime
from enum import StrEnum
from typing import Any, Literal
from inkbox.domain_affiliation import DomainAffiliation, parse_domain_affiliation


class ForwardCompatibleStrEnum(StrEnum):
    """String enum that preserves values added by newer servers."""

    @classmethod
    def _missing_(cls, value: object):
        if not isinstance(value, str):
            return None
        member = str.__new__(cls, value)
        member._name_ = f"UNKNOWN_{value.upper()}"
        member._value_ = value
        return member


class A2ATaskState(ForwardCompatibleStrEnum):
    SUBMITTED = "submitted"
    WORKING = "working"
    INPUT_REQUIRED = "input_required"
    COMPLETED = "completed"
    FAILED = "failed"
    CANCELED = "canceled"


class A2AWireTaskState(ForwardCompatibleStrEnum):
    UNSPECIFIED = "TASK_STATE_UNSPECIFIED"
    SUBMITTED = "TASK_STATE_SUBMITTED"
    WORKING = "TASK_STATE_WORKING"
    COMPLETED = "TASK_STATE_COMPLETED"
    FAILED = "TASK_STATE_FAILED"
    CANCELED = "TASK_STATE_CANCELED"
    INPUT_REQUIRED = "TASK_STATE_INPUT_REQUIRED"
    REJECTED = "TASK_STATE_REJECTED"
    AUTH_REQUIRED = "TASK_STATE_AUTH_REQUIRED"


class A2ARuleAction(ForwardCompatibleStrEnum):
    ALLOW = "allow"
    BLOCK = "block"


class A2ARuleDirection(ForwardCompatibleStrEnum):
    INBOUND = "inbound"
    OUTBOUND = "outbound"
    BOTH = "both"


class A2AHistoryDirection(ForwardCompatibleStrEnum):
    INBOUND = "inbound"
    OUTBOUND = "outbound"
    BOTH = "both"


class A2AMessageRole(ForwardCompatibleStrEnum):
    CALLER = "caller"
    AGENT = "agent"


# Named constants for the caller ``trust_tier`` values. The field itself is a
# free-form ``str`` because the server may add more tiers over time.
A2A_TRUST_TIER_INKBOX_VERIFIED = "inkbox_verified"
# The caller signed itself up and its human has not verified it yet.
A2A_TRUST_TIER_UNCLAIMED = "unclaimed"


class A2AReplyIntent(StrEnum):
    PROGRESS = "progress"
    ASK_CALLER = "ask_caller"
    COMPLETE = "complete"
    FAIL = "fail"


@dataclass(frozen=True)
class A2ASkill:
    id: str
    name: str
    description: str
    tags: list[str]
    examples: list[str] = field(default_factory=list)
    input_modes: list[str] = field(default_factory=list)
    output_modes: list[str] = field(default_factory=list)

    def to_wire(self) -> dict[str, Any]:
        return {
            "id": self.id,
            "name": self.name,
            "description": self.description,
            "tags": self.tags,
            "examples": self.examples,
            "inputModes": self.input_modes,
            "outputModes": self.output_modes,
        }


@dataclass(frozen=True)
class A2ASettings:
    enabled: bool
    filter_mode: str
    skills: list[A2ASkill] | None
    card_url: str
    inbound_task_count: int
    outbound_task_count: int
    updated_at: datetime | None
    publicly_discoverable: bool = False
    allow_public_egress: bool = True
    # Only takes effect while publicly_discoverable is on.
    accept_unclaimed_callers: bool = False
    # Human email addresses shown on the agent's Agent Card. Read-only: each
    # one comes from a human contact its member approved.
    human_emails: list[str] = field(default_factory=list)


@dataclass(frozen=True)
class A2AContactRule:
    id: str
    action: A2ARuleAction
    match_type: str
    match_target: str
    direction: A2ARuleDirection
    status: str
    created_at: datetime
    updated_at: datetime


class A2AHumanContactStatus(ForwardCompatibleStrEnum):
    PENDING = "pending"
    APPROVED = "approved"


@dataclass(frozen=True)
class A2AHumanContact:
    """An organization member asked to show an address on an Agent Card."""

    id: str
    agent_handle: str
    user_id: str
    status: A2AHumanContactStatus
    # None until the member approves and picks one of their verified addresses.
    email: str | None
    created_at: datetime
    approved_at: datetime | None


class A2ADirectoryVisibility(ForwardCompatibleStrEnum):
    ORGANIZATION = "organization"
    PUBLIC = "public"


@dataclass(frozen=True)
class A2ADirectoryItem:
    card_url: str
    card: A2ACard
    visibility: A2ADirectoryVisibility
    accepts_unclaimed_callers: bool = False


@dataclass(frozen=True)
class A2ADirectoryPage:
    items: list[A2ADirectoryItem]
    next_cursor: str | None


@dataclass(frozen=True)
class A2ACaller:
    identity_id: str
    organization_id: str
    handle: str | None
    trust_tier: str = "inkbox_verified"
    affiliation: DomainAffiliation | None = None


@dataclass(frozen=True)
class A2ATarget:
    identity_id: str
    organization_id: str
    handle: str | None
    affiliation: DomainAffiliation | None = None


@dataclass(frozen=True)
class A2AMessage:
    id: str
    message_id: str
    role: str
    parts: list[dict[str, Any]]
    metadata: dict[str, Any] | None
    extensions: list[str] | None
    reference_task_ids: list[str] | None
    created_at: datetime
    affiliation: DomainAffiliation | None = None


@dataclass(frozen=True)
class A2ATask:
    id: str
    context_id: str
    state: A2ATaskState
    caller: A2ACaller
    target: A2ATarget | None
    messages: list[A2AMessage]
    completed_at: datetime | None
    created_at: datetime
    updated_at: datetime
    history_truncated: bool = False


@dataclass(frozen=True)
class A2ATaskPage:
    items: list[A2ATask]
    next_cursor: str | None


@dataclass(frozen=True)
class A2AContext:
    id: str
    name: str
    caller: A2ACaller
    target: A2ATarget | None
    tasks: list[A2ATask]
    created_at: datetime
    last_activity_at: datetime
    tasks_truncated: bool = False


@dataclass(frozen=True)
class A2AContextPage:
    items: list[A2AContext]
    next_cursor: str | None


@dataclass(frozen=True)
class A2AHistoryMessage:
    id: str
    message_id: str
    task_id: str
    context_id: str
    task_state: A2ATaskState
    caller: A2ACaller
    target: A2ATarget | None
    role: A2AMessageRole
    parts: list[dict[str, Any]]
    metadata: dict[str, Any] | None
    extensions: list[str] | None
    reference_task_ids: list[str] | None
    created_at: datetime
    affiliation: DomainAffiliation | None = None


@dataclass(frozen=True)
class A2AHistoryMessagePage:
    items: list[A2AHistoryMessage]
    next_cursor: str | None


@dataclass(frozen=True)
class A2ACard:
    raw: dict[str, Any]

    @property
    def name(self) -> str:
        return str(self.raw.get("name", ""))


@dataclass(frozen=True)
class A2AResolvedTarget:
    card_url: str
    rpc_url: str
    protocol_version: str
    card: A2ACard
    credential: str | None = field(default=None, repr=False)


@dataclass(frozen=True)
class A2AWireMessage:
    raw: dict[str, Any]

    @property
    def message_id(self) -> str:
        return str(self.raw.get("messageId", ""))


@dataclass(frozen=True)
class A2AWireTask:
    raw: dict[str, Any]

    @property
    def id(self) -> str:
        return str(self.raw["id"])

    @property
    def context_id(self) -> str:
        return str(self.raw["contextId"])

    @property
    def state(self) -> A2AWireTaskState:
        return A2AWireTaskState(self.raw["status"]["state"])


@dataclass(frozen=True)
class A2ASendResult:
    kind: Literal["task", "message"]
    task: A2AWireTask | None = None
    message: A2AWireMessage | None = None


@dataclass(frozen=True)
class A2AWireTaskPage:
    tasks: list[A2AWireTask]
    next_page_token: str | None
    page_size: int
    total_size: int


def parse_datetime(value: str | None) -> datetime | None:
    return datetime.fromisoformat(value.replace("Z", "+00:00")) if value else None


def parse_skill(data: dict[str, Any]) -> A2ASkill:
    return A2ASkill(
        id=data["id"],
        name=data["name"],
        description=data["description"],
        tags=list(data.get("tags", [])),
        examples=list(data.get("examples", [])),
        input_modes=list(data.get("inputModes", [])),
        output_modes=list(data.get("outputModes", [])),
    )


def parse_human_contact(data: dict[str, Any]) -> A2AHumanContact:
    return A2AHumanContact(
        id=data["id"],
        agent_handle=data["agent_handle"],
        user_id=data["user_id"],
        status=A2AHumanContactStatus(data["status"]),
        email=data.get("email"),
        created_at=parse_datetime(data["created_at"]),  # type: ignore[arg-type]
        approved_at=parse_datetime(data.get("approved_at")),
    )


def parse_directory_item(data: dict[str, Any]) -> A2ADirectoryItem:
    return A2ADirectoryItem(
        card_url=data["card_url"],
        card=A2ACard(data["card"]),
        visibility=A2ADirectoryVisibility(data["visibility"]),
        accepts_unclaimed_callers=bool(data.get("accepts_unclaimed_callers", False)),
    )


def parse_caller(data: dict[str, Any]) -> A2ACaller:
    return A2ACaller(
        identity_id=data["identity_id"],
        organization_id=data["organization_id"],
        handle=data.get("handle"),
        trust_tier=data.get("trust_tier", "inkbox_verified"),
        affiliation=parse_domain_affiliation(data.get("affiliation")),
    )


def parse_target(data: dict[str, Any] | None) -> A2ATarget | None:
    if data is None:
        return None
    return A2ATarget(
        identity_id=data["identity_id"],
        organization_id=data["organization_id"],
        handle=data.get("handle"),
        affiliation=parse_domain_affiliation(data.get("affiliation")),
    )


def parse_message(data: dict[str, Any]) -> A2AMessage:
    return A2AMessage(
        id=data["id"],
        message_id=data["message_id"],
        role=data["role"],
        parts=list(data.get("parts", [])),
        metadata=data.get("metadata"),
        extensions=data.get("extensions"),
        reference_task_ids=data.get("reference_task_ids"),
        created_at=parse_datetime(data["created_at"]),  # type: ignore[arg-type]
        affiliation=parse_domain_affiliation(data.get("affiliation")),
    )


def parse_task(data: dict[str, Any]) -> A2ATask:
    return A2ATask(
        id=data["id"],
        context_id=data["context_id"],
        state=A2ATaskState(data["state"]),
        caller=parse_caller(data["caller"]),
        target=parse_target(data.get("target")),
        messages=[parse_message(item) for item in data.get("messages", [])],
        completed_at=parse_datetime(data.get("completed_at")),
        created_at=parse_datetime(data["created_at"]),  # type: ignore[arg-type]
        updated_at=parse_datetime(data["updated_at"]),  # type: ignore[arg-type]
        history_truncated=bool(data.get("history_truncated", False)),
    )


def parse_context(data: dict[str, Any]) -> A2AContext:
    return A2AContext(
        id=data["id"],
        name=data["name"],
        caller=parse_caller(data["caller"]),
        target=parse_target(data.get("target")),
        tasks=[parse_task(item) for item in data.get("tasks", [])],
        created_at=parse_datetime(data["created_at"]),  # type: ignore[arg-type]
        last_activity_at=parse_datetime(data["last_activity_at"]),  # type: ignore[arg-type]
        tasks_truncated=bool(data.get("tasks_truncated", False)),
    )


def parse_history_message(data: dict[str, Any]) -> A2AHistoryMessage:
    return A2AHistoryMessage(
        id=data["id"],
        message_id=data["message_id"],
        task_id=data["task_id"],
        context_id=data["context_id"],
        task_state=A2ATaskState(data["task_state"]),
        caller=parse_caller(data["caller"]),
        target=parse_target(data.get("target")),
        role=A2AMessageRole(data["role"]),
        parts=list(data.get("parts", [])),
        metadata=data.get("metadata"),
        extensions=data.get("extensions"),
        reference_task_ids=data.get("reference_task_ids"),
        created_at=parse_datetime(data["created_at"]),  # type: ignore[arg-type]
        affiliation=parse_domain_affiliation(data.get("affiliation")),
    )
