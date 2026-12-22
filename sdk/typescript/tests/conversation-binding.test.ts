import assert from "node:assert/strict";
import { test } from "vitest";
import { preparePersistentConversation, runIsolatedConversation as runIsolated } from "../src/conversation.js";

const binding = {
  activation_id: "active",
  execution_id: "run",
  identity_id: "agent",
  organization_id: "org",
  scope_revision: "one",
};
const externalTool = "mcp_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa_bbbbbbbbbbbbbbbb";
const catalog = [
  "task_read",
  "task_reply",
  "reply",
  "private_reply",
  "schedule",
  "history",
  "inkbox_a2a_call",
  "inkbox_a2a_reply",
  "mcp",
  "recent_executions",
  externalTool,
];
function fixture() {
  const message = {
    id: "prior",
    revision: "rev",
    speaker: "Alex",
    at: "2026-01-01T00:00:00Z",
    text: "old",
    direction: "outbound",
  };
  return {
    id: "event",
    event_type: "imessage.received",
    data: {
      message: { id: "live", conversation_id: "thread", direction: "inbound", content: "hello" },
    },
    hosted_delivery: {
      version: 1,
      activation_id: "active",
      event_id: "event",
      starts_agent: true,
      conversation: {
        ...binding,
        version: 1,
        mode: "ephemeral",
        channel: "imessage",
        conversation_id: "thread",
        trigger_id: "event",
        live_ids: ["live", "fragment"],
        history: [
          message,
          { ...message, id: "fragment", text: "skip" },
          { ...message, id: "live", text: "skip" },
        ],
        truncated: false,
        facts: ["temporary"],
        memories: [],
        recent: [],
      },
    },
  };
}

test("only matching hosted scope may start a turn", async () => {
  let called = false;
  const fail = async () => {
    called = true;
  };
  for (const key of Object.keys(binding)) {
    await assert.rejects(
      runIsolated(fixture(), { ...binding, [key]: "other", broker: fail, run_turn: fail }),
    );
  }
  for (const patch of [
    { id: "swapped" },
    { event_type: "a2a.sent_task.updated" },
    { event_type: "chat" },
  ]) {
    await assert.rejects(
      runIsolated({ ...fixture(), ...patch }, { ...binding, broker: fail, run_turn: fail }),
    );
  }
  const quiet = fixture();
  quiet.hosted_delivery.starts_agent = false;
  await assert.rejects(runIsolated(quiet, { ...binding, broker: fail, run_turn: fail }));
  assert.equal(called, false);
});

test(
  "one live input, read-only history, selected tools",
  async () => {
    const ids = new Set();
    let turns = 0;
    let after!: () => Promise<unknown>;
    await runIsolated(fixture(), {
      ...binding,
      async broker(id, operation, args) {
        assert.match(id, /^[a-f0-9-]{36}$/);
        assert(!ids.has(id));
        ids.add(id);
        if (operation === "mcp" && !args.name) return { tools: catalog.map((name) => ({ name })) };
        return operation;
      },
      async run_turn(request, invoke) {
        turns++;
        assert.match(request.context, /Alex.*old/);
        assert.match(request.context, /temporary/);
        assert.doesNotMatch(request.context, /skip/);
        assert.deepEqual(request.live, {
          id: "event",
          event_type: "imessage.received",
          data: fixture().data,
        });
        assert.deepEqual(request.tools, [
          "reply",
          "private_reply",
          "history",
          externalTool,
        ]);
        await assert.rejects(invoke("bad", "inkbox_a2a_reply", {}));
        await assert.rejects(invoke("bad", "mcp", { name: "task_reply" }));
        await assert.rejects(
          invoke("bad", "private_reply", {
            source_message_id: "prior",
            text: "hello",
            channel: "sms",
          }),
        );
        await assert.rejects(invoke("bad", "schedule", {}));
        assert.equal(await invoke("other", externalTool, {}), "mcp");
        await assert.rejects(invoke("other", externalTool, {}));
        after = () => invoke("late", externalTool, {});
      },
    });
    assert.equal(turns, 1);
    assert.equal(ids.size, 2);
    await assert.rejects(after());
  },
);

function taskEvent() {
  const event = fixture();
  event.event_type = "a2a.task.message";
  Object.assign(event.hosted_delivery.conversation, {
    channel: "a2a",
    conversation_id: "task",
    live_ids: ["retained"],
  });
  Object.assign(event.data, {
    task_id: "task",
    message_id: "external",
    state: "submitted",
    sender: { identity_id: "caller", organization_id: "caller-org" },
    context_id: "context",
    caller: { identity_id: "caller", organization_id: "caller-org" },
  });
  return event;
}

test("incoming tasks allow only triggering task reads and worker replies", async () => {
  await runIsolated(taskEvent(), {
    ...binding,
    async broker(_id, operation) {
      return operation === "mcp" ? { tools: catalog.map((name) => ({ name })) } : operation;
    },
    async run_turn(request, invoke) {
      assert.deepEqual(request.tools, ["task_read", "task_reply"]);
      const args = { task_id: "task", state: "working", text: "Checking" };
      await assert.rejects(invoke("x", "task_reply", { ...args, task_id: "sibling" }));
      await assert.rejects(invoke("x", "task_read", { task_id: "sibling" }));
      assert.deepEqual(await invoke("x", "task_reply", { ...args, state: "caller" }), {
        error: "invalid_arguments", reason: "literal_error", field: "state",
      });
      await assert.rejects(invoke("x", "schedule", {}));
      assert.equal(await invoke("a", "task_reply", args), "task_reply");
    },
  });
});

test(
  "scheduled prompts stay with the owner",
  async () => {
    const event = fixture();
    const data = {
      schedule_id: "job",
      occurrence_id: "run",
      name: "Reminder",
      prompt: "Check",
      intended_due_at: "2026-01-01T00:00:00Z",
    };
    Object.assign(event, { event_type: "schedule.fired", data });
    Object.assign(event.hosted_delivery.conversation, {
      channel: "schedule",
      conversation_id: "job",
      live_ids: ["event"],
      history: [],
      facts: [],
    });
    let calls = 0;
    await assert.rejects(
      runIsolated(event, {
        ...binding,
        async broker() {
          calls++;
        },
        async run_turn() {
          calls++;
        },
      }),
    );
    assert.equal(calls, 0);
  },
);

test(
  "execution keys change with authorization and a small budget cannot replay history",
  async () => {
    const keys = new Set();
    for (const scope_revision of ["one", "two"]) {
      const event = fixture();
      event.hosted_delivery.conversation.scope_revision = scope_revision;
      await runIsolated(event, {
        ...binding,
        budget: 2,
        scope_revision,
        async broker() {
          return { tools: [] };
        },
        async run_turn(request) {
          keys.add(request.session_key);
          assert.doesNotMatch(request.context, /Alex|skip/);
          assert.deepEqual(request.tools, []);
        },
      });
    }
    assert.equal(keys.size, 2);
  },
);

test(
  "Inbound webhooks stay with the owner",
  async () => {
    const event = fixture();
    const data = {
      source: { id: "inbsrc_webhook" },
      handler: { type: "agent" },
      request: { body: "hello" },
      delivery_id: "run",
    };
    Object.assign(event, { event_type: "inbound.received", data });
    Object.assign(event.hosted_delivery.conversation, {
      channel: "inbound",
      conversation_id: "webhook",
      live_ids: ["event"],
      history: [],
      facts: [],
    });
    let count = 0;
    const host = {
      ...binding,
      async broker() {
        count++;
        return { tools: [{ name: "task_read" }] };
      },
      async run_turn() {
        count++;
      },
    };
    await assert.rejects(runIsolated(event, host));
    assert.equal(count, 0);
  },
);

test("a worker may only answer the caller on an active incoming task", async () => {
  const event = fixture();
  const caller = { identity_id: "peer", organization_id: "other" };
  const data = {
    caller,
    sender: caller,
    task_id: "task",
    context_id: "context",
    state: "submitted",
    message_id: "external",
  };
  Object.assign(event, { event_type: "a2a.task.created", data });
  Object.assign(event.hosted_delivery.conversation, {
    channel: "a2a",
    conversation_id: "task",
    live_ids: ["source"],
  });
  let turns = 0;
  for (const patch of [
    { sender: { ...caller, identity_id: "agent" } },
    { task_id: "wrong" },
    { state: "completed" },
  ])
    await assert.rejects(
      runIsolated(
        { ...event, data: { ...data, ...patch } },
        {
          ...binding,
          async broker() {
            turns++;
          },
          async run_turn() {
            turns++;
          },
        },
      ),
    );
  assert.equal(turns, 0);
  await runIsolated(event, {
    ...binding,
    async broker() {
      return { tools: [{ name: "task_reply" }] };
    },
    async run_turn(_request, invoke) {
      const args = { task_id: "task", state: "input_required", text: "Which date?" };
      await invoke("one", "task_reply", args);
      await assert.rejects(invoke("two", "task_reply", args));
    },
  });
});

test(
  "history search, attachments and replies require an exact offered tool",
  async () => {
    const seen: string[] = [];
    await runIsolated(fixture(), {
      ...binding,
      async broker(_id, name, args) {
        if (name === "mcp")
          return { tools: ["history", "reply", "attachment"].map((name) => ({ name })) };
        seen.push(name);
        return args;
      },
      async run_turn(_request, invoke) {
        const search = { channel: "email", query: "status", limit: 3 };
        assert.deepEqual(await invoke("first", "history", search), search);
        await invoke("groups", "history", { channel: "imessage", list_groups: true });
        await invoke("file", "attachment", {
          channel: "email",
          conversation_id: "message-thread",
          message_id: "prior",
        });
        const reply = { channel: "imessage", conversation_id: "thread", text: "ok" };
        await assert.rejects(invoke("bad", "reply", { ...reply, destination: "new" }));
        await assert.rejects(invoke("bad", "reply", { ...reply, cc: ["extra"] }));
        await assert.rejects(
          invoke("bad", "private_reply", {
            source_message_id: "live",
            channel: "email",
            text: "hello",
          }),
        );
        await invoke("answer", "reply", reply);
      },
    });
    assert.deepEqual(seen, ["history", "history", "attachment", "reply"]);
  },
);

test("the broker resolves omitted non-call targets and can ask for a destination", async () => {
  const reply = { channel: "imessage", text: "Hello" };
  const explicit = { ...reply, destination: "recipient" };
  const sent = { status: "sent" };
  const unresolved = { error: "invalid_arguments", reason: "missing", field: "destination" };
  const seen: unknown[] = [];
  await runIsolated(fixture(), {
    ...binding,
    async broker(_, name, args) {
      if (name === "mcp") return { tools: [{ name: "reply" }] };
      seen.push(args);
      return seen.length === 2 ? unresolved : sent;
    },
    async run_turn(_, invoke) {
      assert.deepEqual(await invoke("one", "reply", reply), sent);
      assert.deepEqual(await invoke("two", "reply", reply), unresolved);
      assert.deepEqual(await invoke("three", "reply", explicit), sent);
      await assert.rejects(invoke("empty", "reply", { ...reply, destination: "" }));
    },
  });
  assert.deepEqual(seen, [reply, reply, explicit]);
});

test("calls require the matching reply tool to offer the channel", async () => {
  for (const offered of ["none", "reply", "private_reply"]) {
    const seen: string[] = [];
    await runIsolated(fixture(), {
      ...binding,
      async broker(_id, name, args) {
        if (name === "mcp")
          return {
            tools: ["reply", "private_reply"].map((tool) => ({
              name: tool,
              inputSchema: {
                properties: { channel: { enum: tool === offered ? ["call", "sms"] : ["sms"] } },
              },
            })),
          };
        seen.push(name);
        return args;
      },
      async run_turn(_request, invoke) {
        const direct = { channel: "call", destination: "example", text: "Check in" };
        const privateReply = { channel: "call", source_message_id: "live", text: "Check in" };
        await assert.rejects(invoke("bad", "reply", { channel: "call", text: "hi" }));
        await assert.rejects(invoke("bad", "reply", { ...direct, subject: "extra" }));
        await assert.rejects(
          invoke("bad", "reply", { channel: "call", conversation_id: "room", text: "hi" }),
        );
        await assert.rejects(
          invoke("bad", "private_reply", { ...privateReply, destination: "extra" }),
        );
        await assert.rejects(
          invoke("bad", "private_reply", { ...privateReply, source_message_id: "prior" }),
        );
        if (offered === "reply") await invoke("one", "reply", direct);
        else await assert.rejects(invoke("one", "reply", direct));
        if (offered === "private_reply") await invoke("two", "private_reply", privateReply);
        else await assert.rejects(invoke("two", "private_reply", privateReply));
      },
    });
    assert.deepEqual(seen, offered === "none" ? [] : [offered]);
  }
});

test("persistent background belongs to the authenticated activation and identity", () => {
  const event = fixture();
  event.hosted_delivery.conversation.mode = "persistent";
  Object.assign(event.hosted_delivery.conversation, { memories: ["remember this"] });
  const withMemory = preparePersistentConversation(event, "agent", "active");
  assert.match(withMemory.context, /remember this/);
  assert.ok(withMemory.reference);
  const withoutMemory = preparePersistentConversation(event, "agent", "active", false);
  assert.doesNotMatch(withoutMemory.context, /remember this/);
  assert.equal(withMemory.reference, withoutMemory.reference);
  assert.throws(() => preparePersistentConversation(event, "another", "active"));
  assert.throws(() => preparePersistentConversation(event, "agent", "another"));
});

test.each(["input_required", "completed", "failed"])(
  "task pages and retry only before final effect (%s)",
  async (state) => {
    const results = [
      { error: "invalid_arguments", reason: "string_too_long", field: "text" },
      { error: "temporarily_unavailable", retryable: true },
      { error: "unknown", retryable: true },
    ];
    await runIsolated(taskEvent(), {
      ...binding,
      async broker(_id, name, args) {
        if (name === "mcp") return { tools: [{ name: "task_read" }, { name: "task_reply" }] };
        return name === "task_read" ? args : results.shift();
      },
      async run_turn(_, invoke) {
        const args = { task_id: "task", state, text: "Answer" };
        for (const [reason, patch] of [
          ["missing", {}], ["string_too_short", { text: "" }], ["string_type", { text: null }],
          ["string_pattern_mismatch", { text: " \t\n" }],
        ] as const) {
          assert.deepEqual(await invoke(reason, "task_reply", { task_id: "task", state, ...patch }), {
            error: "invalid_arguments", reason, field: "text",
          });
          await assert.rejects(invoke(reason, "task_reply", args));
        }
        assert.deepEqual(await invoke("space", "task_reply", { ...args, state: "working", text: " " }), {
          error: "invalid_arguments", reason: "string_pattern_mismatch", field: "text",
        });
        const first = invoke("first", "task_reply", { ...args, text: "x".repeat(8001) });
        await assert.rejects(invoke("concurrent", "task_reply", args));
        await first;
        await assert.rejects(invoke("first", "task_reply", args));
        const page = { task_id: "task", cursor: "😀".repeat(128) };
        await assert.rejects(invoke("bad", "task_read", { task_id: "other", cursor: null }));
        await assert.rejects(invoke("bad", "task_read", { ...page, offset: 2 }));
        for (const [reason, cursor] of [
          ["string_type", null], ["string_too_short", ""], ["string_pattern_mismatch", " \t\n"],
          ["string_too_long", "x".repeat(129)],
        ] as const) {
          const id = "cursor-" + reason;
          assert.deepEqual(await invoke(id, "task_read", { ...page, cursor }), {
            error: "invalid_arguments", reason, field: "cursor",
          });
          await assert.rejects(invoke(id, "task_read", page));
        }
        assert.deepEqual(await invoke("start", "task_read", { task_id: "task" }), { task_id: "task" });
        assert.deepEqual(await invoke("page", "task_read", page), page);
        await invoke("second", "task_reply", args);
        await invoke("third", "task_reply", args);
        await assert.rejects(invoke("fourth", "task_reply", args));
      },
    });
  },
);

test.each([
  ["message.bounced", "email"],
  ["message.failed", "email"],
  ["text.delivery_failed", "sms"],
  ["slack.message_send_failed", "slack"],
  ["whatsapp.delivery_failed", "whatsapp"],
  ["imessage.delivered", "imessage"],
  ["imessage.delivery_failed", "imessage"],
  ["imessage.reaction_received", "imessage"],
])("%s accepts only isolated feedback about the original message", async (event_type, channel) => {
  const { id, hosted_delivery } = fixture();
  const bundle = hosted_delivery.conversation;
  Object.assign(bundle, { channel, live_ids: ["live"] });
  const feedback = { message_id: "live", conversation_id: bundle.conversation_id };
  if (event_type === "imessage.reaction_received")
    Object.assign(feedback, { reaction_id: "react", reactor: "Alex", reaction: "custom", custom_emoji: "🌱" });
  else if (channel !== "slack")
    Object.assign(feedback, { peer: "Alex", text: "🌱".repeat(4096) });
  const event = { id, event_type, data: { feedback }, hosted_delivery };
  let calls = 0;
  const fail = async () => { calls++; };
  for (const bad of [
    { ...event, event_type: "computer.failed" },
    { ...event, companion: {} },
    { ...event, data: { feedback, sender: "provider" } },
    ...[
      { message_id: "other" }, { conversation_id: "other" }, { text: "x".repeat(4097) },
      { peer: 1 }, { raw: "provider body" }, { reactor: "" },
    ].map(patch => ({ ...event, data: { feedback: { ...feedback, ...patch } } })),
    ...[{ channel: "call" }, { live_ids: ["other", "live"] }].map(patch => ({
      ...event, hosted_delivery: { ...hosted_delivery, conversation: { ...bundle, ...patch } },
    })),
  ]) await assert.rejects(runIsolated(bad, { ...binding, broker: fail, run_turn: fail }));
  assert.equal(calls, 0);
  assert.throws(() => preparePersistentConversation({
    ...event, hosted_delivery: { ...hosted_delivery, conversation: { ...bundle, mode: "persistent" } },
  }, binding.identity_id, binding.activation_id));
  await runIsolated(event, {
    ...binding,
    async broker() { return { tools: [{ name: "history" }, { name: "task_reply" }] }; },
    async run_turn(request) {
      calls++;
      assert.deepEqual(request.live, { id, event_type, data: { feedback } });
      assert.deepEqual(request.tools, ["history"]);
    },
  });
  assert.equal(calls, 1);
});
