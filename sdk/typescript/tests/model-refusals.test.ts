import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import {
  MODEL_REFUSALS_VERSION,
  MODEL_REFUSAL_REPLIES,
  modelRefusalReason,
  modelRefusalReply,
  type ModelRefusalReason,
} from "../src/index.js";

const reasons = Object.keys(MODEL_REFUSAL_REPLIES) as ModelRefusalReason[];

function wrapped(reason: string): string[] {
  const body = {error: {code: "payment_required", reason, message: `payment required: ${reason}`, type: "invalid_request_error"}};
  return [
    `API Error: 402 ${JSON.stringify(body)}`,
    `402 status code (no body) ${JSON.stringify(body)}`,
    JSON.stringify({type: "result", is_error: true, result: `API Error: 402 ${JSON.stringify(body)}`}),
    JSON.stringify({message: `payment required:\n${reason}`}),
    JSON.stringify(`"${reason}"`).replaceAll('\\"', "\\u0022"),
    `payment required: ${reason}`,
    `model key invalid: ${reason}.`,
    reason,
  ];
}

describe("model refusals", () => {
  it("matches the contract", () => {
    const contract = JSON.parse(readFileSync(new URL("../../../contracts/model-refusals.json", import.meta.url), "utf8"));
    expect(contract.version).toBe(MODEL_REFUSALS_VERSION);
    expect(contract.refusals).toEqual(Object.entries(MODEL_REFUSAL_REPLIES).map(([reason, reply]) => ({reason, reply})));
  });

  it.each(reasons)("finds %s in wrapped error text", (reason) => {
    for (const text of wrapped(reason)) {
      expect(modelRefusalReason(text), text).toBe(reason);
      expect(modelRefusalReply(text)).toBe(MODEL_REFUSAL_REPLIES[reason]);
    }
  });

  it.each([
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
  ])("has no reply for %j", (text) => {
    expect(modelRefusalReason(text)).toBeNull();
    expect(modelRefusalReply(text)).toBeNull();
  });

  it("tells similar reasons apart", () => {
    const included = 'API Error: 402 {"error":{"code":"payment_required","reason":"included_credits_exhausted"}}';
    const customer = 'API Error: 402 {"error":{"code":"payment_required","reason":"customer_credits_exhausted","message":"payment required: customer_credits_exhausted"}}';
    expect(modelRefusalReason(included)).toBe("included_credits_exhausted");
    expect(modelRefusalReason(customer)).toBe("customer_credits_exhausted");
    expect(modelRefusalReply(included)).not.toBe(modelRefusalReply(customer));
    expect(modelRefusalReason("customer_model_key_rejected")).not.toBe(modelRefusalReason("customer_credits_exhausted"));
  });

  it("keeps the reply map read-only", () => {
    expect(Object.isFrozen(MODEL_REFUSAL_REPLIES)).toBe(true);
  });
});
