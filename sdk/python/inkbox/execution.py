"""Validate MCP server selections for hosted execution."""
import re
from typing import Any


def validate_ids(values: Any) -> None:
    if (not isinstance(values, list)
            or any(not isinstance(v, str) or not v or v.strip() != v
                   or re.search(r"[\x00-\x1f\x7f-\x9f\ud800-\udfff]", v) for v in values)
            or len(values) != len(set(values))):
        raise ValueError("Expected a list of distinct, nonempty strings")
