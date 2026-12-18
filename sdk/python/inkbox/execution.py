"""Correspondence permissions for schedules and inbound sources."""
import re
from typing import Any, Literal, TypedDict


class ExecutionGrant(TypedDict):
    contacts: list[str]
    addresses: list[str]
    operations: list[Literal["read", "send"]]


def validate_ids(values: Any) -> None:
    if (not isinstance(values, list)
            or any(not isinstance(v, str) or not v or v.strip() != v
                   or re.search(r"[\x00-\x1f\x7f-\x9f\ud800-\udfff]", v) for v in values)
            or len(values) != len(set(values))):
        raise ValueError("Expected a list of distinct, nonempty strings")


def validate_grant(grant: Any) -> None:
    if not isinstance(grant, dict) or set(grant) != {"contacts", "addresses", "operations"}:
        raise ValueError("Expected contacts, addresses and operations")
    for values in grant.values():
        validate_ids(values)
    if (any(op not in ("read", "send") for op in grant["operations"])
            or bool(grant["operations"]) != bool(grant["contacts"] or grant["addresses"])):
        raise ValueError("Select destinations and read or send operations, or leave all lists empty")
