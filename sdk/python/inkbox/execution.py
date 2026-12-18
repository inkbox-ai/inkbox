"""Correspondence permissions for schedules and inbound sources."""
import re
from typing import Any, Literal, NotRequired, TypedDict


class ExecutionGrant(TypedDict):
    contacts: list[str]
    addresses: list[str]
    operations: list[Literal["read", "send"]]
    reviewed_addresses: NotRequired[list[str] | None]


def validate_ids(values: Any) -> None:
    if (not isinstance(values, list)
            or any(not isinstance(v, str) or not v or v.strip() != v
                   or re.search(r"[\x00-\x1f\x7f-\x9f\ud800-\udfff]", v) for v in values)
            or len(values) != len(set(values))):
        raise ValueError("Expected a list of distinct, nonempty strings")


def validate_grant(grant: Any) -> None:
    if not isinstance(grant, dict) or set(grant) - {"reviewed_addresses"} != {"contacts", "addresses", "operations"}:
        raise ValueError("Expected contacts, addresses and operations")
    for key in ("contacts", "addresses", "operations"):
        validate_ids(grant[key])
    reviewed = grant.get("reviewed_addresses")
    if reviewed is not None:
        validate_ids(reviewed)
        if len(reviewed) > 500 or any(len(address) > 320 for address in reviewed):
            raise ValueError("Expected at most 500 reviewed addresses of up to 320 characters each")
    if (any(op not in ("read", "send") for op in grant["operations"])
            or bool(grant["operations"]) != bool(grant["contacts"] or grant["addresses"])):
        raise ValueError("Select destinations and read or send operations, or leave all lists empty")
