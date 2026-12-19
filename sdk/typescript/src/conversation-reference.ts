import { createHash } from "node:crypto";
import { validateConversation } from "./conversation.js";

type Lookup = { activationId: string } & ({ eventId: string } | { taskId: string; messageId: string });
type Reader = { id: string; refreshHostedConversation(input: Lookup): Promise<Record<string, unknown>> };
type Task = { taskId: string; messageId: string; contextId: string };

function check(valid: unknown): asserts valid {
  if (!valid) throw new TypeError("Conversation source unavailable");
}

function object(value: unknown): Record<string, unknown> {
  check(value && typeof value === "object" && !Array.isArray(value));
  return value as Record<string, unknown>;
}

/** Retain only source identifiers and a binding digest for a verified persistent event. */
export function conversationReference(event: Record<string, unknown>): string {
  const delivery = object(event.hosted_delivery);
  const b = validateConversation(delivery.conversation);
  check(b.mode === "persistent" && delivery.version === 1 && delivery.starts_agent === true &&
    b.activation_id === delivery.activation_id && b.trigger_id === event.id && event.id === delivery.event_id);
  const data = object(event.data);
  const task = b.channel === "a2a" ? [
    data.task_id, data.context_id, data.message_id,
    object(data.caller).identity_id, object(data.caller).organization_id,
  ] : undefined;
  // History, access revisions and task state can change during the wait.
  const digest = createHash("sha256").update(JSON.stringify([
    event.event_type, b.organization_id, b.identity_id, b.activation_id, b.trigger_id,
    b.channel, b.conversation_id, [...b.live_ids].sort(), task,
  ])).digest("hex");
  return JSON.stringify([1, b.activation_id, b.trigger_id, digest]);
}

/** Safe to record without disclosing the request, response or underlying error. */
export class ConversationRefreshError extends Error {
  readonly retryable: boolean;

  constructor(
    readonly kind: "revoked" | "unsupported" | "transient" | "invalid",
    readonly statusCode: number | null = null,
  ) {
    super("Conversation source unavailable");
    this.name = "ConversationRefreshError";
    this.retryable = kind === "transient" || kind === "unsupported";
  }
}

async function read(identity: Reader, lookup: Lookup) {
  if (typeof identity.refreshHostedConversation !== "function") {
    throw new ConversationRefreshError("unsupported");
  }
  try {
    return await identity.refreshHostedConversation(lookup);
  } catch (error) {
    const code = (error as { statusCode?: unknown } | null)?.statusCode;
    const status = typeof code === "number" && Number.isInteger(code) && code >= 400 && code <= 599
      ? code : null;
    // Older servers also use 404 for a pending delivery. Never infer revocation from it.
    if (status === 410) throw new ConversationRefreshError("revoked", status);
    if (status === 404 || status === 405 || status === 501) {
      throw new ConversationRefreshError("unsupported", status);
    }
    throw new ConversationRefreshError("transient", status);
  }
}

/**
 * Re-read a queued delivery just before native submission. Task recovery may
 * discover an ordinary delivery without a conversation. A previously enriched
 * delivery always requires a fresh matching conversation, even if empty.
 */
export async function refreshConversation(
  identity: Reader, activationId: string, source: { reference?: string; task?: Task },
): Promise<Record<string, unknown> | undefined> {
  try {
    const { reference, task } = source;
    let lookup: Lookup;
    check(activationId && identity.id);
    if (reference !== undefined) {
      const parts: unknown = JSON.parse(reference);
      check(Array.isArray(parts) && parts.length === 4 && parts[0] === 1 &&
        parts[1] === activationId && typeof parts[2] === "string" && parts[2]);
      lookup = { activationId, eventId: parts[2] };
    } else {
      check(task?.taskId && task.messageId && task.contextId);
      lookup = { activationId, taskId: task.taskId, messageId: task.messageId };
    }
    const event = await read(identity, lookup);
    const delivery = object(event.hosted_delivery);
    check(delivery.activation_id === activationId && delivery.version === 1 &&
      delivery.starts_agent === true && event.id && delivery.event_id === event.id);
    if (task) {
      const data = object(event.data);
      check((event.event_type === "a2a.task.created" || event.event_type === "a2a.task.message") &&
        data.task_id === task.taskId && data.context_id === task.contextId &&
        data.message_id === task.messageId);
      if (reference === undefined && !("conversation" in delivery)) return undefined;
    }
    const bundle = validateConversation(delivery.conversation);
    check(bundle.identity_id === identity.id && bundle.mode === "persistent" &&
      bundle.activation_id === activationId && bundle.trigger_id === event.id);
    if (reference !== undefined) check(conversationReference(event) === reference);
    return event;
  } catch (error) {
    if (error instanceof ConversationRefreshError) throw error;
    throw new ConversationRefreshError("invalid");
  }
}
