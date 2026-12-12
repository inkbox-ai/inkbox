"""Canonical replies for model calls Inkbox refused for account reasons.

Mirrors ``contracts/model-refusals.json`` in the SDK repository.
"""
from __future__ import annotations

import re
from types import MappingProxyType

VERSION = 1
MODEL_REFUSAL_REPLIES = MappingProxyType({
    'included_credits_unavailable': "This agent can't reply right now. Its owner needs to add a payment method or a model API key in Inkbox.",
    'included_credits_exhausted': "This agent can't reply right now. Its owner needs to pay the latest Inkbox invoice or add a model API key.",
    'spending_limit_reached': "This agent can't reply right now. Its Inkbox account reached its spending limit; its owner can raise it or add a model API key.",
    'model_capacity_reserved': "This agent can't reply right now. Its Inkbox account reached its usage limit; its owner can add a model API key or try later.",
    'customer_model_key_rejected': "This agent can't reply right now. Its model API key was rejected; its owner needs to update it in Inkbox.",
    'customer_credits_exhausted': "This agent can't reply right now. Its model provider account is out of credit; its owner needs to add credit or update its model API key in Inkbox.",
})
# A token may follow a JSON escape such as \n or " in a re-encoded error body.
_PATTERN = re.compile(
    r'(?:(?<![A-Za-z0-9_])|(?<=\\[nrt])|(?<=\\u[0-9A-Fa-f]{4}))('
    + '|'.join(map(re.escape, MODEL_REFUSAL_REPLIES))
    + r')(?![A-Za-z0-9_])'
)


def refusal_reason(text: str) -> str | None:
    """The first refusal reason named in an error text, or None."""
    match = _PATTERN.search(text) if isinstance(text, str) else None
    return match[1] if match else None


def refusal_reply(text: str) -> str | None:
    """The reply to send for a refused model call, or None when the text names no refusal reason."""
    reason = refusal_reason(text)
    return MODEL_REFUSAL_REPLIES[reason] if reason else None
