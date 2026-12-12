import json
from pathlib import Path

import pytest

from inkbox.model_refusals import MODEL_REFUSAL_REPLIES, VERSION, refusal_reason, refusal_reply

CONTRACT = Path(__file__).resolve().parents[3] / "contracts/model-refusals.json"


def test_replies_match_the_contract():
    contract = json.loads(CONTRACT.read_text())
    assert contract["version"] == VERSION
    assert contract["refusals"] == [{"reason": reason, "reply": reply} for reason, reply in MODEL_REFUSAL_REPLIES.items()]


def wrapped(reason):
    body = {"error": {"code": "payment_required", "reason": reason,
                      "message": f"payment required: {reason}", "type": "invalid_request_error"}}
    return [
        f"API Error: 402 {json.dumps(body)}",
        f"Error code: 402 - {body!r}",
        json.dumps({"type": "result", "is_error": True, "result": f"API Error: 402 {json.dumps(body)}"}),
        json.dumps({"message": f"payment required:\n{reason}"}),
        json.dumps(f'"{reason}"', ensure_ascii=True).replace('\\"', "\\u0022"),
        f"payment required: {reason}",
        f"model key invalid: {reason}.",
        reason,
    ]


@pytest.mark.parametrize("reason", list(MODEL_REFUSAL_REPLIES))
def test_reason_is_found_in_wrapped_error_text(reason):
    for text in wrapped(reason):
        assert refusal_reason(text) == reason, text
        assert refusal_reply(text) == MODEL_REFUSAL_REPLIES[reason]


@pytest.mark.parametrize("text", [
    'API Error: 429 {"error":{"type":"rate_limit_error","message":"Rate limited"}}',
    'API Error: 529 {"error":{"type":"overloaded_error","message":"Overloaded"}}',
    "Service Unavailable",
    "payment required",
    'API Error: 402 {"error":{"code":"payment_required","message":"payment required"}}',
    "model key invalid: model_key_invalid",
    "xincluded_credits_unavailable",
    "spending_limit_reached_soon",
    "credits_exhausted",
    "customer_credits_exhausted_v2",
    "payment required: customer_credits",
    "Included credits unavailable",
    "",
    None,
])
def test_other_errors_have_no_refusal_reply(text):
    assert refusal_reason(text) is None
    assert refusal_reply(text) is None


def test_similar_reasons_are_told_apart():
    included = 'API Error: 402 {"error":{"code":"payment_required","reason":"included_credits_exhausted"}}'
    customer = 'API Error: 402 {"error":{"code":"payment_required","reason":"customer_credits_exhausted","message":"payment required: customer_credits_exhausted"}}'
    assert refusal_reason(included) == "included_credits_exhausted"
    assert refusal_reason(customer) == "customer_credits_exhausted"
    assert refusal_reply(included) != refusal_reply(customer)
    assert refusal_reason("customer_model_key_rejected") != refusal_reason("customer_credits_exhausted")


def test_reply_map_is_read_only():
    with pytest.raises(TypeError):
        MODEL_REFUSAL_REPLIES["included_credits_unavailable"] = "changed"
