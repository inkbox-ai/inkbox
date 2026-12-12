// Mirrors contracts/model-refusals.json in the SDK repository.
export const MODEL_REFUSALS_VERSION = 1;

export const MODEL_REFUSAL_REPLIES = Object.freeze({
  included_credits_unavailable: "This agent can't reply right now. Its owner needs to add a payment method or a model API key in Inkbox.",
  included_credits_exhausted: "This agent can't reply right now. Its owner needs to pay the latest Inkbox invoice or add a model API key.",
  spending_limit_reached: "This agent can't reply right now. Its Inkbox account reached its spending limit; its owner can raise it or add a model API key.",
  model_capacity_reserved: "This agent can't reply right now. Its Inkbox account reached its usage limit; its owner can add a model API key or try later.",
  customer_model_key_rejected: "This agent can't reply right now. Its model API key was rejected; its owner needs to update it in Inkbox.",
  customer_credits_exhausted: "This agent can't reply right now. Its model provider account is out of credit; its owner needs to add credit or update its model API key in Inkbox.",
} as const);

export type ModelRefusalReason = keyof typeof MODEL_REFUSAL_REPLIES;

// A token may follow a JSON escape such as \n or " in a re-encoded error body.
const PATTERN = new RegExp(
  String.raw`(?:(?<![A-Za-z0-9_])|(?<=\\[nrt])|(?<=\\u[0-9A-Fa-f]{4}))(` +
    Object.keys(MODEL_REFUSAL_REPLIES).join("|") +
    String.raw`)(?![A-Za-z0-9_])`,
);

/** The first refusal reason named in an error text, or null. */
export function modelRefusalReason(text: string): ModelRefusalReason | null {
  const match = typeof text === "string" ? PATTERN.exec(text) : null;
  return match ? (match[1] as ModelRefusalReason) : null;
}

/** The reply to send for a refused model call, or null when the text names no refusal reason. */
export function modelRefusalReply(text: string): string | null {
  const reason = modelRefusalReason(text);
  return reason ? MODEL_REFUSAL_REPLIES[reason] : null;
}
