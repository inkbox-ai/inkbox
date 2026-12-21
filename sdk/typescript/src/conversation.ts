/** Prepare context from an authenticated hosted delivery. This does not verify a signature. */
import { createHash } from "node:crypto";

/** A2A replies forward both expectedCallerMessageId and messageId to the API. */
export const supportsGuardedA2AReplies = true;

export interface ConversationMessage {
  id: string;
  revision: string;
  direction: "inbound" | "outbound";
  speaker: string;
  at: string;
  text: string;
}

interface RecentConversation {
  channel: string;
  at: string;
  id: string;
}

export interface ConversationBundle {
  version: 1;
  mode: "persistent" | "ephemeral";
  organization_id: string;
  identity_id: string;
  activation_id: string;
  execution_id: string;
  scope_revision: string;
  channel: string;
  conversation_id: string;
  trigger_id: string;
  live_ids: string[];
  history: ConversationMessage[];
  facts: string[];
  memories: string[];
  recent: RecentConversation[];
  truncated: boolean;
}

/** Metadata carried by an authenticated hosted event. */
export interface HostedDelivery {
  version: 1;
  activation_id: string;
  event_id: string;
  starts_agent: boolean;
  conversation?: ConversationBundle;
}

export interface PreparedConversation {
  session_key: string;
  history: ConversationMessage[];
  /** Supply only to the current model request. Never append to the transcript. */
  temporary: string;
  truncated: boolean;
}

function check(valid: unknown): asserts valid {
  if (!valid) throw new TypeError("Invalid conversation data");
}

function record(value: unknown, keys: string[]): Record<string, unknown> {
  check(value && typeof value === "object" && !Array.isArray(value));
  check([Object.prototype, null].includes(Object.getPrototypeOf(value)));
  check(Reflect.ownKeys(value).length === keys.length && keys.every(k => Object.hasOwn(value, k)));
  return value as Record<string, unknown>;
}

function string(value: unknown, body = false): string {
  check(typeof value === "string" && !/[\uD800-\uDFFF]/u.test(value));
  check(body || (/\S/u.test(value) && !/[\x00-\x1f\x7f-\x9f]/.test(value)));
  return value;
}

function array<T>(value: unknown, parse: (item: unknown) => T): T[] {
  check(Array.isArray(value));
  return Array.from(value, parse);
}

function timestamp(value: unknown): string {
  const at = string(value);
  check(/^(?!0000)\d{4}-\d\d-\d\dT(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,6})?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/.test(at));
  const day = new Date(at.slice(0, 10));
  check(Number.isFinite(day.getTime()) && day.toISOString().startsWith(at.slice(0, 10)));
  return at;
}

// Date.parse keeps milliseconds. Compare the remaining microseconds separately.
function compare(a: {at: string}, b: {at: string}): number {
  const micros = (at: string) => Number((at.match(/\.(\d+)/)?.[1] ?? "").padEnd(6, "0"));
  return Date.parse(a.at) - Date.parse(b.at) || micros(a.at) - micros(b.at);
}

function message(value: unknown): ConversationMessage {
  const row = record(value, ["id", "revision", "direction", "speaker", "at", "text"]);
  check(row.direction === "inbound" || row.direction === "outbound");
  return {
    id: string(row.id), revision: string(row.revision), direction: row.direction,
    speaker: string(row.speaker), at: timestamp(row.at), text: string(row.text, true),
  };
}

export function validateConversation(value: unknown): ConversationBundle {
  const row = record(value, [
    "version", "mode", "organization_id", "identity_id", "activation_id", "execution_id",
    "scope_revision", "channel", "conversation_id", "trigger_id", "live_ids", "history",
    "facts", "memories", "recent", "truncated",
  ]);
  check(row.version === 1 && (row.mode === "persistent" || row.mode === "ephemeral"));
  check(typeof row.truncated === "boolean");
  const unique = new Map<string, ConversationMessage>();
  for (const item of array(row.history, message)) {
    const previous = unique.get(item.id);
    check(!previous || JSON.stringify(previous) === JSON.stringify(item));
    unique.set(item.id, item);
  }
  const recent = array(row.recent, item => {
    const r = record(item, ["channel", "at", "id"]);
    return { channel: string(r.channel), at: timestamp(r.at), id: string(r.id) };
  });
  return {
    version: 1, mode: row.mode, organization_id: string(row.organization_id),
    identity_id: string(row.identity_id), activation_id: string(row.activation_id),
    execution_id: string(row.execution_id), scope_revision: string(row.scope_revision),
    channel: string(row.channel), conversation_id: string(row.conversation_id),
    trigger_id: string(row.trigger_id), live_ids: array(row.live_ids, v => string(v)),
    history: [...unique.values()].sort(compare), facts: array(row.facts, v => string(v, true)),
    memories: array(row.memories, v => string(v, true)), recent: recent.sort((a, b) => compare(b, a)),
    truncated: row.truncated,
  };
}

export interface ConversationOptions {
  knownIds?: readonly (readonly string[])[];
  /** Remaining history budget after reserving the live input, hints, tools and answer. */
  budget?: number;
}

export function prepareConversation(value: unknown, options: ConversationOptions = {}): PreparedConversation {
  const b = validateConversation(value);
  check(options && typeof options === "object" && !Array.isArray(options));
  check([Object.prototype, null].includes(Object.getPrototypeOf(options)));
  check(Reflect.ownKeys(options).every(key => key === "budget" || key === "knownIds"));
  const { knownIds = [], budget = 8000 } = options;
  check(Number.isSafeInteger(budget) && budget >= 0);
  const known = new Set(array(knownIds, pair => {
    check(Array.isArray(pair) && pair.length === 2);
    return JSON.stringify([string(pair[0]), string(pair[1])]);
  }));
  const session_key = createHash("sha256").update(JSON.stringify([
    b.mode, b.organization_id, b.identity_id, b.activation_id, b.scope_revision, b.channel, b.conversation_id,
  ])).digest("hex");
  const live = new Set([b.trigger_id, ...b.live_ids]);
  const prior = b.history.filter(item => !live.has(item.id));
  let truncated = b.truncated || prior.length > 30;
  const history: ConversationMessage[] = [];
  // Count compact JSON bytes, including brackets and commas, as a conservative token bound.
  let remaining = Math.min(budget, 8000) - 2;
  for (const item of prior.slice(-30).reverse()) {
    if (known.has(JSON.stringify([item.id, item.revision]))) continue;
    const cost = Buffer.byteLength(JSON.stringify(item)) + (history.length ? 1 : 0);
    if (cost > remaining) {
      truncated = true;
      break;
    }
    remaining -= cost;
    history.unshift(item);
  }
  const notes = [];
  if (truncated) notes.push("Some earlier messages were omitted. Use Inkbox tools for details if needed.");
  if (b.facts.length) notes.push("Contact facts: " + JSON.stringify(b.facts));
  if (b.memories.length) notes.push("Memories: " + JSON.stringify(b.memories));
  const recent = new Map<string, RecentConversation>();
  for (const item of b.recent) {
    if (item.channel === b.channel && item.id === b.conversation_id) continue;
    const key = JSON.stringify([item.channel, item.id]);
    if (!recent.has(key)) recent.set(key, item);
    if (recent.size === 5) break;
  }
  if (recent.size) notes.push("Other recent correspondence: " + JSON.stringify([...recent.values()]));
  return { session_key, history, temporary: notes.join("\n"), truncated };
}

export { ConversationRefreshError, conversationReference, refreshConversation } from "./conversation-reference.js";
export { preparePersistentConversation, runIsolatedConversation, type ConversationBinding } from "./conversation-binding.js";
