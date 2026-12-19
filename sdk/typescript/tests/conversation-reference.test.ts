import { expect, it, vi } from "vitest";
import { conversationReference, refreshConversation } from "../src/conversation.js";

const task = { taskId: "task", contextId: "context", messageId: "external-id" };
function fixture() {
  return {
    id: "event", event_type: "a2a.task.message",
    data: {
      task_id: task.taskId, message_id: task.messageId, context_id: task.contextId,
      caller: { identity_id: "caller", organization_id: "another" },
    },
    hosted_delivery: {
      version: 1, starts_agent: true, activation_id: "activation", event_id: "event",
      conversation: {
        version: 1, organization_id: "org", identity_id: "worker", activation_id: "activation",
        execution_id: "run", scope_revision: "revision", mode: "persistent", channel: "a2a",
        conversation_id: "task", trigger_id: "event", live_ids: ["internal-id"],
        history: [], recent: [], truncated: false, facts: ["old fact"], memories: [],
      },
    },
  };
}

it("recovers only a matching source with a current projection", async () => {
  const reference = conversationReference(fixture());
  expect(reference).not.toContain("old fact");
  const event = fixture();
  Object.assign(event.hosted_delivery.conversation, { scope_revision: "current", facts: [] });
  const user = { id: "worker", refreshHostedConversation: vi.fn(async () => event) };
  const read = (activation = "activation") => refreshConversation(user, activation, { reference });
  await expect(read("changed")).rejects.toThrow();
  expect(user.refreshHostedConversation).not.toHaveBeenCalled();
  expect(await read()).toBe(event);
  expect(user.refreshHostedConversation).toHaveBeenCalledWith({ activationId: "activation", eventId: "event" });
  for (const key of ["identity_id", "activation_id", "organization_id", "conversation_id", "trigger_id", "channel", "mode", "live_ids"]) {
    user.refreshHostedConversation.mockResolvedValueOnce(fixtureWith(key, key === "live_ids" ? ["changed"] : "other"));
    await expect(read()).rejects.toThrow();
  }
  event.data.message_id = "other";
  await expect(read()).rejects.toThrow();
  user.refreshHostedConversation.mockRejectedValueOnce(new Error("private"));
  await expect(read()).rejects.toThrow(/^Conversation source unavailable$/);
  function fixtureWith(key: string, value: unknown) {
    const result = fixture();
    Object.assign(result.hosted_delivery.conversation, { [key]: value });
    return result;
  }
});

it("recovers task discovery and refuses a downgrade of an enriched event", async () => {
  const event = fixture();
  const reference = conversationReference(event);
  const user = { id: "worker", refreshHostedConversation: vi.fn(async () => event) };
  expect(await refreshConversation(user, "activation", { task })).toBe(event);
  expect(user.refreshHostedConversation).toHaveBeenCalledWith({
    activationId: "activation", taskId: "task", messageId: "external-id",
  });
  Reflect.deleteProperty(event.hosted_delivery, "conversation");
  await expect(refreshConversation(user, "activation", { reference, task })).rejects.toThrow();
  expect(await refreshConversation(user, "activation", { task })).toBeUndefined();
  event.data.context_id = "other";
  await expect(refreshConversation(user, "activation", { task })).rejects.toThrow();
});

it.each([
  [410, "revoked", false],
  [404, "unsupported", true],
  [405, "unsupported", true],
  [501, "unsupported", true],
  [429, "transient", true],
  [503, "transient", true],
  [null, "transient", true],
] as const)("retains only safe refresh failure metadata for %s", async (statusCode, kind, retryable) => {
  const cause = Object.assign(new Error("private"), { statusCode, detail: "private" });
  const user = { id: "worker", refreshHostedConversation: vi.fn().mockRejectedValue(cause) };
  const request = refreshConversation(user, "activation", { task });
  await expect(request).rejects.toMatchObject({
    message: "Conversation source unavailable", statusCode, kind, retryable,
  });
  await request.catch(error => {
    expect(error).not.toHaveProperty("cause");
    expect(JSON.stringify(error)).not.toContain("private");
  });
});

it("distinguishes an older client from an invalid binding", async () => {
  const user = { id: "worker", refreshHostedConversation: vi.fn(async () => fixture()) };
  await expect(refreshConversation(user, "changed", { task })).rejects.toMatchObject({
    kind: "invalid", retryable: false, statusCode: null,
  });
  Reflect.deleteProperty(user, "refreshHostedConversation");
  await expect(refreshConversation(user, "activation", { task })).rejects.toMatchObject({
    kind: "unsupported", retryable: true, statusCode: null,
  });
});
