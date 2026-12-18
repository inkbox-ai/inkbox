"""Prepare context from an authenticated hosted delivery. This does not verify a signature."""
from __future__ import annotations

import hashlib
import json
import re
from collections.abc import Sequence
from datetime import datetime
from typing import Any, Literal, NotRequired, TypedDict, cast


class ConversationMessage(TypedDict):
    id: str
    revision: str
    direction: Literal["inbound", "outbound"]
    speaker: str
    at: str
    text: str


class RecentConversation(TypedDict):
    channel: str
    at: str
    id: str


class ConversationBundle(TypedDict):
    version: Literal[1]
    mode: Literal["persistent", "ephemeral"]
    organization_id: str
    identity_id: str
    activation_id: str
    execution_id: str
    scope_revision: str
    channel: str
    conversation_id: str
    trigger_id: str
    live_ids: list[str]
    history: list[ConversationMessage]
    facts: list[str]
    memories: list[str]
    recent: list[RecentConversation]
    truncated: bool


class HostedDelivery(TypedDict):
    """Metadata carried by an authenticated hosted event."""

    version: Literal[1]
    activation_id: str
    event_id: str
    starts_agent: bool
    conversation: NotRequired[ConversationBundle]


class ScheduleFiredData(TypedDict):
    schedule_id: str
    occurrence_id: str
    name: str
    prompt: str
    intended_due_at: str


class ScheduleFiredEvent(TypedDict):
    id: str
    event_type: Literal["schedule.fired"]
    timestamp: str
    data: ScheduleFiredData
    hosted_delivery: HostedDelivery


class PreparedConversation(TypedDict):
    session_key: str
    history: list[ConversationMessage]
    temporary: str
    truncated: bool


def _check(valid: bool) -> None:
    if not valid:
        raise ValueError("Invalid conversation data")


def _record(value: Any, schema: type) -> dict[str, Any]:
    _check(type(value) is dict and value.keys() == schema.__annotations__.keys())
    return {key: value[key] for key in schema.__annotations__}


def _string(value: Any, *, body: bool = False) -> str:
    _check(type(value) is str and not re.search(r"[\ud800-\udfff]", value))
    if not body:
        _check(bool(re.search(r"[^\s\ufeff]", value)) and not re.search(r"[\x00-\x1f\x7f-\x9f]", value))
    return value


def _timestamp(value: Any) -> str:
    at = _string(value)
    _check(bool(re.fullmatch(
        r"\d{4}-\d\d-\d\dT(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d"
        r"(?:\.\d{1,6})?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)", at, re.ASCII
    )))
    try:
        datetime.fromisoformat(at)
    except ValueError:
        raise ValueError("Invalid conversation data") from None
    return at


def validate_conversation(bundle: object) -> ConversationBundle:
    """Validate a v1 bundle, preserving source order for equal timestamps."""
    row = _record(bundle, ConversationBundle)
    _check(type(row["version"]) is int and row["version"] == 1)
    _check(row["mode"] in ("persistent", "ephemeral") and type(row["truncated"]) is bool)
    for key in ("organization_id", "identity_id", "activation_id", "execution_id",
                "scope_revision", "channel", "conversation_id", "trigger_id"):
        _string(row[key])
    for key in ("history", "live_ids", "facts", "memories", "recent"):
        _check(type(row[key]) is list)
    for key in ("live_ids", "facts", "memories"):
        row[key] = [_string(item, body=key != "live_ids") for item in row[key]]

    unique = {}
    for raw in row["history"]:
        message = _record(raw, ConversationMessage)
        for key in ("id", "revision", "speaker"):
            _string(message[key])
        _timestamp(message["at"])
        _string(message["text"], body=True)
        _check(message["direction"] in ("inbound", "outbound"))
        _check(unique.setdefault(message["id"], message) == message)
    row["history"] = sorted(unique.values(), key=lambda m: datetime.fromisoformat(m["at"]))
    recent = []
    for raw in row["recent"]:
        item = _record(raw, RecentConversation)
        _string(item["channel"])
        _string(item["id"])
        _timestamp(item["at"])
        recent.append(item)
    row["recent"] = sorted(recent, key=lambda r: datetime.fromisoformat(r["at"]), reverse=True)
    return cast(ConversationBundle, row)


def _json(value: Any) -> str:
    return json.dumps(value, ensure_ascii=False, separators=(",", ":"))


def prepare_conversation(
    bundle: object, *, known_ids: Sequence[Sequence[str]] = (), budget: int = 8000,
) -> PreparedConversation:
    """Return missing history and notes for this request only. Never persist temporary notes."""
    b = validate_conversation(bundle)
    _check(type(budget) is int and 0 <= budget <= 2**53 - 1)
    _check(isinstance(known_ids, (tuple, list)))
    known = set()
    for pair in known_ids:
        _check(isinstance(pair, (tuple, list)) and len(pair) == 2)
        known.add((_string(pair[0]), _string(pair[1])))

    session_key = hashlib.sha256(_json([
        b["mode"], b["organization_id"], b["identity_id"], b["activation_id"],
        b["scope_revision"], b["channel"], b["conversation_id"],
    ]).encode()).hexdigest()
    live = {b["trigger_id"], *b["live_ids"]}
    prior = [m for m in b["history"] if m["id"] not in live]
    truncated = b["truncated"] or len(prior) > 30
    history: list[ConversationMessage] = []
    # Count compact JSON bytes, including brackets and commas, as a conservative token bound.
    remaining = min(budget, 8000) - 2
    for message in reversed(prior[-30:]):
        if (message["id"], message["revision"]) in known:
            continue
        cost = len(_json(message).encode()) + bool(history)
        if cost > remaining:
            truncated = True
            break
        remaining -= cost
        history.append(message)
    history.reverse()

    notes = []
    if truncated:
        notes.append("Some earlier messages were omitted. Use Inkbox tools for details if needed.")
    if b["facts"]:
        notes.append("Contact facts: " + _json(b["facts"]))
    if b["memories"]:
        notes.append("Memories: " + _json(b["memories"]))
    recent: dict[tuple[str, str], RecentConversation] = {}
    for item in b["recent"]:
        key = item["channel"], item["id"]
        if key == (b["channel"], b["conversation_id"]):
            continue
        recent.setdefault(key, item)
        if len(recent) == 5:
            break
    if recent:
        notes.append("Other recent correspondence: " + _json(list(recent.values())))
    return {"session_key": session_key, "history": history, "temporary": "\n".join(notes),
            "truncated": truncated}
