"""Hosted-agent settings for an Inkbox identity."""
import re
from dataclasses import dataclass, field
from typing import Any, Literal, TypedDict, NotRequired


HostingHarness = Literal['codex', 'hermes', 'claude_code', 'opencode', 'deepseek', 'openclaw', 'pi']
HostingModel = str
ExecutionMode = Literal["persistent", "ephemeral"]


def validate_hosting_model(model: str) -> None:
    if not isinstance(model, str) or not re.fullmatch(r"[A-Za-z0-9._-]{1,64}", model):
        raise ValueError("Expected a model ID of 1 to 64 ASCII letters, digits, dots, underscores or hyphens")


class HostingPortSetting(TypedDict):
    port: int
    public: bool


class HostingPort(HostingPortSetting):
    url: str | None
    token_url: str | None  # url with a ?_token= access token; keep private


class HostingPortsUpdate(TypedDict):
    """Omitted fields are unchanged. Pass the ``version`` you read; a stale one gets 409 ``stale_version``."""

    version: int
    default_port: NotRequired[int | None]
    ports: NotRequired[list[HostingPortSetting]]


@dataclass
class HostingPorts:
    url: str | None = None
    default_port: int | None = None
    ports: list[HostingPort] = field(default_factory=list)
    version: int = 0

    @classmethod
    def from_dict(cls, data: dict[str, Any]) -> 'HostingPorts':
        return cls(**{key: value for key, value in data.items() if key in cls.__dataclass_fields__})


class HostingQuotaBlocker(TypedDict):
    """The limit that blocked setup when ``last_error`` is ``hosting_quota_exceeded``."""

    resource: Literal['machines']
    usage: int
    limit: int


class HostingUpdate(TypedDict):
    """Partial command: omit to preserve; enabled defaults to activate/retry.

    Only credential_binding_id accepts None (model usage billed by Inkbox).
    Empty events disable triggers; follow_defaults/reset_instructions reset
    their settings. enabled=False removes hosting.
    """

    expected_generation: int
    execution_mode: NotRequired[ExecutionMode]
    ephemeral_mcp_server_ids: NotRequired[list[str]]
    reviewed_mcp_versions: NotRequired[dict[str, int]]
    enabled: NotRequired[bool]
    harness: NotRequired[HostingHarness]
    default_model: NotRequired[HostingModel]
    catalog_revision: NotRequired[str]
    tier: NotRequired[Literal['medium']]
    shape_id: NotRequired[str]
    instructions: NotRequired[str]
    trigger_events: NotRequired[list[str]]
    follow_defaults: NotRequired[bool]
    credential_binding_id: NotRequired[str | None]
    idle_timeout_seconds: NotRequired[Literal[60, 180, 300, 900, 1800, 3600]]
    idle_stop_enabled: NotRequired[bool]  # False keeps the agent always on
    reset_instructions: NotRequired[bool]


@dataclass
class HostingConfiguration:
    mode: str
    identity_id: str
    state: str = 'disabled'
    generation: int = 0
    applied_generation: int = 0
    machine_id: str | None = None
    harness: str | None = None
    default_model: str = 'gpt-6.1-terra'
    tier: str | None = None
    shape_id: str | None = None
    instructions: str = ''
    trigger_events: list[str] = field(default_factory=list)
    follow_defaults: bool = True
    credential_binding_id: str | None = None
    idle_timeout_seconds: int = 60
    idle_stop_enabled: bool = True
    last_error: str | None = None
    updated_at: str | None = None
    url: str | None = None
    delivery: Literal['internal', 'tunnel'] = 'tunnel'
    # New fields go last so positional construction keeps working.
    default_trigger_events: list[str] = field(default_factory=list)
    quota_blocker: HostingQuotaBlocker | None = None
    execution_mode: ExecutionMode = "persistent"
    ephemeral_mcp_server_ids: list[str] = field(default_factory=list)
    ephemeral_available: bool = False
    ephemeral_trigger_events: list[str] = field(default_factory=list)

    @classmethod
    def from_dict(cls, data: dict[str, Any]) -> 'HostingConfiguration':
        return cls(**{key: value for key, value in data.items() if key in cls.__dataclass_fields__})


@dataclass
class HostingDelivery:
    id: str
    event: str
    state: str
    attempts: int
    received_at: str
    last_error: str | None
    retryable: bool

    @classmethod
    def from_dict(cls, data: dict[str, Any]) -> 'HostingDelivery':
        return cls(**{key: value for key, value in data.items() if key in cls.__dataclass_fields__})


class HostingExecutionTool(TypedDict):
    name: str
    status: str


@dataclass
class HostingExecution:
    id: str
    trigger: str
    state: str
    created_at: str
    duration_ms: int | None
    queue_ms: int | None
    reason: str | None
    tools: list[HostingExecutionTool]
    mail_message_id: str | None = None
    finished_at: str | None = None

    @classmethod
    def from_dict(cls, data: dict[str, Any]) -> 'HostingExecution':
        return cls(
            id=data["id"], trigger=data["trigger"], state=data["state"], created_at=data["created_at"],
            duration_ms=data.get("duration_ms"), queue_ms=data.get("queue_ms"), reason=data.get("reason"),
            mail_message_id=data.get("mail_message_id"), finished_at=data.get("finished_at"),
            tools=[{"name": t["name"], "status": t["status"]} for t in data["tools"]],
        )


@dataclass
class HostingExecutionPage:
    items: list[HostingExecution]
    next_before: str | None
    temporary_vcpu_seconds_24h: int | None = None
