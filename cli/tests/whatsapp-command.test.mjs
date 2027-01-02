import assert from "node:assert/strict";
import test from "node:test";
import { execFile } from "node:child_process";
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { buildWhatsAppSendOptions } from "../dist/commands/whatsapp.js";
const f = JSON.parse(
  readFileSync(
    new URL("../../tests/fixtures/whatsapp.json", import.meta.url),
    "utf8",
  ),
);
const onboarding = JSON.parse(readFileSync(new URL("../../tests/fixtures/whatsapp-onboarding.json", import.meta.url), "utf8"));
const v2 = JSON.parse(readFileSync(new URL("../../tests/fixtures/whatsapp-v2.json", import.meta.url), "utf8"));
const exec = promisify(execFile),
  cli = fileURLToPath(new URL("../dist/index.js", import.meta.url));
test("one-to-one send selectors and owned attachment options", () => {
  assert.deepEqual(
    buildWhatsAppSendOptions({
      conversationId: f.conversation.id,
      mediaId: f.media.id,
      idempotencyKey: "stable",
    }),
    {
      conversationId: f.conversation.id,
      mediaIds: [f.media.id],
      idempotencyKey: "stable",
    },
  );
  assert.throws(
    () =>
      buildWhatsAppSendOptions({ to: "+15555550101,+15555550101", text: "hi" }),
    /one E.164/,
  );
  assert.throws(
    () =>
      buildWhatsAppSendOptions({
        to: "+15555550101",
        conversationId: f.conversation.id,
        text: "hi",
      }),
    /exactly one/,
  );
});
test("CLI uses real SDK ownership, current delivery state, fresh media, and local read boundary", async (t) => {
  const calls = [];
  const server = createServer(async (req, res) => {
    const url = new URL(req.url, "http://localhost");
    let raw = "";
    for await (const chunk of req) raw += chunk;
    calls.push({
      path: url.pathname,
      query: Object.fromEntries(url.searchParams),
      method: req.method,
      body: raw ? JSON.parse(raw) : null,
      key: req.headers["idempotency-key"],
    });
    res.setHeader("content-type", "application/json");
    const routes = {
      "/api/v1/identities/agent": {
        id: f.identity_id,
        organization_id: "org_example",
        agent_handle: "agent",
        created_at: f.message.created_at,
        updated_at: f.message.updated_at,
      },
      "/api/v1/identities/agent/channel-status": { whatsapp: f.status },
      "/api/v1/whatsapp/messages":
        req.method === "POST" ? { message: f.message } : [f.inbound_message],
      [`/api/v1/whatsapp/messages/${f.message.id}`]: f.message,
      "/api/v1/whatsapp/reactions": { reaction: v2.reaction },
      [`/api/v1/whatsapp/reactions/${v2.reaction.id}`]: { reaction: req.method === "DELETE" ? v2.removed_reaction : v2.reaction },
      [`/api/v1/whatsapp/messages/${v2.message.id}/thread`]: v2.thread,
      [`/api/v1/whatsapp/conversations/${v2.thread.conversation_id}/threads/${v2.thread.thread_id}`]: v2.thread,
      "/api/v1/whatsapp/limits": f.limits,
      "/api/v1/whatsapp/onboarding": onboarding,
      "/api/v1/whatsapp/conversations": [f.conversation_summary],
      [`/api/v1/whatsapp/media/${f.media.id}`]: f.media,
      "/api/v1/whatsapp/typing": { status: "sent" },
      "/api/v1/whatsapp/mark-read": {
        conversation_id: f.conversation.id,
        updated_count: 2,
      },
    };
    if (!(url.pathname in routes)) {
      res.writeHead(404).end();
      return;
    }
    res.end(JSON.stringify(routes[url.pathname]));
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(async () => {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  });
  const run = async (...args) =>
    JSON.parse(
      (
        await exec(
          process.execPath,
          [
            cli,
            "--api-key",
            "test-only",
            "--base-url",
            `http://127.0.0.1:${server.address().port}`,
            "--json",
            "whatsapp",
            ...args,
            "--identity",
            "agent",
          ],
          { env: { ...process.env, NODE_USE_ENV_PROXY: "0" }, timeout: 10000 },
        )
      ).stdout,
    );
  const sent = await run(
    "send",
    "--conversation-id",
    f.conversation.id,
    "--text",
    "Hello",
    "--media-id",
    f.media.id,
    "--idempotency-key",
    "stable",
  );
  assert.equal(sent.status, "sent");
  assert.equal(sent.deliveryState, "unknown");
  const send = calls.find((c) => c.method === "POST");
  assert.deepEqual(send.body, {
    conversation_id: f.conversation.id,
    text: "Hello",
    media_ids: [f.media.id],
  });
  assert.equal(send.query.agent_identity_id, f.identity_id);
  assert.equal(send.key, "stable");
  assert.equal(
    (await run("list", "--conversation-id", f.conversation.id, "--unread"))[0]
      .media[0].status,
    "unavailable",
  );
  await run("list", "--unread-only", "--start-datetime", "2026-03-08", "--end-datetime", "2026-03-08", "--tz", "America/New_York");
  assert.equal(calls.at(-1).query.include_groups, undefined);
  assert.equal(calls.at(-1).query.is_read, "false");
  assert.equal(calls.at(-1).query.start_datetime, "2026-03-08");
  assert.equal(calls.at(-1).query.tz, "America/New_York");
  await run("conversation", f.conversation.id, "--limit", "10");
  assert.equal(calls.at(-1).path, "/api/v1/whatsapp/messages");
  assert.equal(calls.at(-1).query.conversation_id, f.conversation.id);
  assert.equal(calls.at(-1).query.include_groups, undefined);
  assert.equal((await run("get", f.message.id)).id, f.message.id);
  assert.equal((await run("conversations"))[0].unreadCount, 2);
  assert.equal((await run("get-media", f.media.id)).id, f.media.id);
  assert.equal((await run("status")).enabled, true);
  assert.equal((await run("typing", f.conversation.id)).status, "sent");
  assert.deepEqual(calls.at(-1).body, { conversation_id: f.conversation.id });
  await run("mark-read", "--conversation-id", f.conversation.id);
  assert.deepEqual(calls.at(-1).body, { conversation_id: f.conversation.id });
  const draft = await run("onboarding");
  assert.equal(draft.messageLink, onboarding.connect_link);
  assert.equal(draft.messageQrPngDataUrl, onboarding.connect_qr_png_data_url);
  assert.equal(draft.connectCommand, onboarding.connect_command);
  assert.equal(draft.ready, true);
  assert.equal(calls.at(-1).path, "/api/v1/whatsapp/onboarding");
  assert.equal(calls.at(-1).method, "GET");
  assert.equal(calls.at(-1).body, null);
  assert.deepEqual(calls.at(-1).query, { agent_identity_id: f.identity_id });
  const limits = await run("limits");
  assert.deepEqual(Object.keys(limits).sort(), ["agentIdentityId", "limits", "usage"]);
  assert.equal(limits.limits["whatsapp.future_limit"], 7);
  assert.equal(limits.limits["whatsapp.texts_per_agent_identity_per_24h"], 1000);
  assert.deepEqual(limits.usage, { "whatsapp.texts_per_agent_identity_per_24h": 2 });
  assert.equal(calls.at(-1).query.agent_identity_id, f.identity_id);
  assert.equal(
    (
      await run(
        "mark-read",
        "--conversation-id",
        f.conversation.id,
        "--through-message-id",
        f.message.id,
      )
    ).updatedCount,
    2,
  );
  assert.deepEqual(calls.at(-1).body, {
    conversation_id: f.conversation.id,
    through_message_id: f.message.id,
  });
  const beforeMultipleRecipients = calls.length;
  await assert.rejects(() => run("send", "--to", "+15555550101,+15555550102", "--text", "Hello"));
  assert.equal(calls.length, beforeMultipleRecipients);
  await run("send", "--conversation-id", f.conversation.id, "--reply-to-message-id", v2.message.id, "--text", "Quoted", "--idempotency-key", "quote-stable");
  assert.equal(calls.at(-1).body.reply_to_message_id, v2.message.id);
  await run("send", "--conversation-id", f.conversation.id, "--reply-to-message-id", v2.message.id, "--text", "Native", "--no-plain-reply-fallback", "--idempotency-key", "native-required");
  assert.equal(calls.at(-1).body.plain_reply_fallback, false);
  assert.equal((await run("react", v2.message.id, "--reaction", "love", "--idempotency-key", "reaction-stable")).status, "applied");
  assert.deepEqual(calls.at(-1).body, { message_id: v2.message.id, reaction: "love" });
  assert.equal(calls.at(-1).key, "reaction-stable");
  assert.equal(calls.at(-1).query.agent_identity_id, f.identity_id);
  assert.equal((await run("get-reaction", v2.reaction.id)).id, v2.reaction.id);
  assert.equal((await run("remove-reaction", v2.reaction.id, "--idempotency-key", "remove-stable")).status, "removed");
  assert.equal(calls.at(-1).method, "DELETE");
  assert.equal(calls.at(-1).key, "remove-stable");
  assert.equal((await run("unreact", v2.reaction.id, "--idempotency-key", "remove-alias")).status, "removed");
  assert.equal(calls.at(-1).method, "DELETE");
  assert.equal(calls.at(-1).key, "remove-alias");
  assert.equal((await run("thread", v2.message.id, "--cursor", "opaque+cursor")).threadId, v2.thread.thread_id);
  assert.equal(calls.at(-1).query.cursor, "opaque+cursor");
  assert.equal((await run("conversation-thread", v2.thread.conversation_id, v2.thread.thread_id)).threadRootMessageId, v2.thread.thread_root_message_id);
  await run("list", "--conversation-id", f.conversation.id, "--thread-id", v2.thread.thread_id);
  assert.equal(calls.at(-1).query.include_groups, undefined);
  assert.equal(calls.at(-1).query.thread_id, v2.thread.thread_id);
  await run("conversations");
  assert.equal(calls.at(-1).query.include_groups, undefined);
  for (const command of ["list", "conversations"]) {
    const beforeConflictingFlags = calls.length;
    await assert.rejects(() => run(command, "--include-groups", "--direct-only"));
    assert.equal(calls.length, beforeConflictingFlags, "invalid flags must not request the identity");
  }
  const plain = await exec(process.execPath, [cli, "--api-key", "test-only", "--base-url",
    `http://127.0.0.1:${server.address().port}`, "whatsapp", "conversation", f.conversation.id,
    "--identity", "agent"], { env: { ...process.env, NODE_USE_ENV_PROXY: "0" }, timeout: 10000 });
  assert.match(plain.stdout.split("\n")[0], /^id\s+conversationId\s+direction\s+groupName\s+remoteNumber\s+localNumber\s+lineType\s+senderNumber\s+content\s+status\s+deliveryState$/);
  const beforeEmptyQuote = calls.length;
  for (const selector of [["--conversation-id", f.conversation.id], ["--to", "+15555550101"]]) {
    await assert.rejects(() => run("send", ...selector, "--reply-to-message-id", "", "--text", "Do not silently send plain"));
  }
  assert.equal(calls.length, beforeEmptyQuote);
});

test("direct recipient selectors and quoted replies", () => {
  for (const item of v2.send_cases) {
    const body = item.body;
    const options = { to: body.to, conversationId: body.conversation_id, replyToMessageId: body.reply_to_message_id, text: body.text };
    if (item.valid) assert.doesNotThrow(() => buildWhatsAppSendOptions(options), item.name);
    else assert.throws(() => buildWhatsAppSendOptions(options), undefined, item.name);
  }
});

test("an explicitly empty quote target is rejected instead of becoming a plain send", () => {
  for (const selector of [{ conversationId: f.conversation.id }, { to: "+15555550101" }]) {
    assert.throws(() => buildWhatsAppSendOptions({ ...selector, replyToMessageId: "", text: "Reply" }), /requires/);
  }
  assert.deepEqual(buildWhatsAppSendOptions({ conversationId: f.conversation.id, text: "Plain" }), { conversationId: f.conversation.id, text: "Plain" });
});

test("list selectors preserve dates", async () => {
  const { buildWhatsAppListOptions } = await import("../dist/commands/whatsapp.js");
  assert.deepEqual(buildWhatsAppListOptions({}), {});
  assert.deepEqual(buildWhatsAppListOptions({startDatetime: "2026-03-08", endDatetime: "2026-03-08", tz: "America/New_York"}), {startDatetime: "2026-03-08", endDatetime: "2026-03-08", tz: "America/New_York"});
});

test("native reply requirement is explicit and irrelevant without a quote", () => {
  const quoted = buildWhatsAppSendOptions({conversationId: f.conversation.id, replyToMessageId: f.message.id, text: "Reply", plainReplyFallback: false});
  assert.equal(quoted.plainReplyFallback, false);
  assert.equal(buildWhatsAppSendOptions({conversationId: f.conversation.id, text: "Hello", plainReplyFallback: false}).plainReplyFallback, undefined);
});

test("bundled WhatsApp skills teach direct recipients, inbound-only groups, and fresh connection keys", () => {
  for (const name of ["inkbox-cli", "inkbox-python", "inkbox-ts", "inkbox-all"]) {
    const document = readFileSync(new URL(`../../skills/${name}/SKILL.md`, import.meta.url), "utf8");
    const section = document.split("## WhatsApp dedicated and shared numbers\n")[1]?.split("\n## ")[0];
    assert.ok(section, `missing WhatsApp section in ${name}`);
    assert.match(section, /one E\.164 string or an existing conversation ID/);
    assert.match(section, /arrays, including singleton arrays, and comma-separated lists are rejected/);
    assert.match(section, /receive a message from another participant before sending content/);
    assert.match(section, /Do not create groups/);
    assert.match(section, /Use a new key for each new connect or disconnect; reuse a key only to retry that same request\./);
    assert.match(section, /Shared numbers never start conversations/);
    assert.doesNotMatch(section, /1–8 unique|create\/select a group|Group uncertainty|Group sends require/);
  }
});

test("quoted group animation options use conversation IDs, not display names", () => {
  assert.deepEqual(buildWhatsAppSendOptions({conversationId: f.conversation.id, replyToMessageId: f.message.id,
    mediaId: f.media.id, gifPlayback: true, idempotencyKey: "group-animation"}), {
    conversationId: f.conversation.id, replyToMessageId: f.message.id,
    mediaIds: [f.media.id], gifPlayback: true, idempotencyKey: "group-animation",
  });
  assert.throws(() => buildWhatsAppSendOptions({conversationId: f.conversation.id, text: "hello", gifPlayback: true}), /requires --media-id/);
});

test("voice note options are sent only when set", () => {
  assert.deepEqual(buildWhatsAppSendOptions({conversationId: f.conversation.id, text: "hello", voiceNote: true, fallbackToText: false}), {
    conversationId: f.conversation.id, text: "hello", sendAsVoiceNote: true, fallbackToText: false,
  });
  assert.deepEqual(buildWhatsAppSendOptions({conversationId: f.conversation.id, text: "hello", voiceNote: true, fallbackToText: true}), {
    conversationId: f.conversation.id, text: "hello", sendAsVoiceNote: true,
  });
  assert.throws(() => buildWhatsAppSendOptions({conversationId: f.conversation.id, mediaId: f.media.id, voiceNote: true}), /requires --text/);
  assert.throws(() => buildWhatsAppSendOptions({conversationId: f.conversation.id, text: "hello", fallbackToText: false}), /requires --voice-note/);
});

test("group names appear in conversation tables and nullable metadata survives JSON", async (t) => {
  const group = JSON.parse(readFileSync(new URL("../../tests/fixtures/whatsapp-groups.json", import.meta.url), "utf8"));
  const server = createServer((req, res) => {
    res.setHeader("content-type", "application/json");
    if (req.url.startsWith("/api/v1/identities/agent")) res.end(JSON.stringify({id:f.identity_id,organization_id:"org_example",agent_handle:"agent",created_at:f.message.created_at,updated_at:f.message.updated_at}));
    else if (req.url.startsWith("/api/v1/whatsapp/conversations")) res.end(JSON.stringify([group.summary]));
    else if (req.url.startsWith("/api/v1/whatsapp/messages")) res.end(JSON.stringify([{...group.blocked_inbound_message,sender_number:"+15555550101",unresolved_participant_count:0,is_blocked:false}]));
    else { res.statusCode = 404; res.end("{}"); }
  });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  t.after(async () => { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); });
  const run = async (json, command = "conversations") => (await exec(process.execPath,[cli,"--api-key","test-only","--base-url",`http://127.0.0.1:${server.address().port}`,...(json ? ["--json"] : []),"whatsapp",command,"--identity","agent"],{env:{...process.env,NODE_USE_ENV_PROXY:"0"},timeout:10000})).stdout;
  assert.match(await run(false), /Project garden/);
  const messages = await run(false, "list");
  assert.match(messages, /senderNumber/);
  assert.match(messages, /\+15555550101/);
  const row = JSON.parse(await run(true))[0];
  assert.equal(row.isGroup, true); assert.equal(row.groupName, "Project garden"); assert.equal(row.remoteNumber, null);
});

test("shared-number connect, connections, disconnect, router, and media recipient use the real SDK", async (t) => {
  const shared = JSON.parse(readFileSync(new URL("../../tests/fixtures/whatsapp-shared.json", import.meta.url), "utf8"));
  const calls = [];
  const server = createServer(async (req, res) => {
    const url = new URL(req.url, "http://localhost");
    let raw = "";
    for await (const chunk of req) raw += chunk;
    calls.push({ path: url.pathname, query: Object.fromEntries(url.searchParams), method: req.method,
      body: raw && req.headers["content-type"]?.includes("json") ? JSON.parse(raw) : null, key: req.headers["idempotency-key"] });
    res.setHeader("content-type", "application/json");
    const routes = {
      "/api/v1/identities/agent": { id: shared.identity_id, organization_id: "org_example", agent_handle: "agent",
        created_at: shared.assignment.created_at, updated_at: shared.assignment.created_at },
      "/api/v1/whatsapp/connect": shared.connect,
      "/api/v1/whatsapp/disconnect": shared.disconnect,
      "/api/v1/whatsapp/assignments": [shared.assignment],
      "/api/v1/whatsapp/triage-number": shared.triage,
      "/api/v1/whatsapp/media": f.media,
    };
    if (!(url.pathname in routes)) { res.writeHead(404).end(); return; }
    res.end(JSON.stringify(routes[url.pathname]));
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(async () => { server.closeAllConnections(); await new Promise((resolve) => server.close(resolve)); });
  const run = async (...args) => JSON.parse((await exec(process.execPath, [cli, "--api-key", "test-only", "--base-url",
    `http://127.0.0.1:${server.address().port}`, "--json", "whatsapp", ...args],
    { env: { ...process.env, NODE_USE_ENV_PROXY: "0" }, timeout: 10000 })).stdout);
  const body = { agent_identity_id: shared.identity_id, recipient_number: shared.recipient_number };
  const connected = await run("connect", "--identity", "agent", "--recipient", shared.recipient_number, "--idempotency-key", "c-1");
  assert.equal(connected.assignedNumber, shared.connect.assigned_number);
  assert.equal(connected.awaitingInbound, true);
  assert.deepEqual(calls.at(-1).body, body);
  assert.equal(calls.at(-1).key, "c-1");
  const [assignment] = await run("assignments", "--identity", "agent");
  assert.equal(assignment.remoteNumber, shared.recipient_number);
  assert.equal(assignment.localNumber, shared.assignment.local_number);
  assert.equal(assignment.lineType, "inkbox_shared");
  assert.equal(calls.at(-1).query.agent_identity_id, shared.identity_id);
  const released = await run("disconnect", "--identity", "agent", "--recipient", shared.recipient_number, "--idempotency-key", "d-1");
  assert.deepEqual(released, { assignmentId: shared.disconnect.assignment_id, disconnected: true });
  assert.deepEqual(calls.at(-1).body, body);
  assert.equal(calls.at(-1).key, "d-1");
  assert.equal((await run("triage-number")).connectCommand, "connect @agent");
  await run("upload-media", fileURLToPath(new URL("../package.json", import.meta.url)), "--identity", "agent", "--recipient", shared.recipient_number);
  assert.equal(calls.at(-1).query.recipient_number, shared.recipient_number);
  const before = calls.length;
  await assert.rejects(() => run("connect", "--identity", "agent", "--recipient", "+1555,+1556", "--idempotency-key", "c-2"));
  await assert.rejects(() => run("connect", "--identity", "agent", "--recipient", shared.recipient_number));
  assert.equal(calls.length, before);
});

test("group connection commands create, read, list, change number, and disconnect through the real SDK", async (t) => {
  const group = JSON.parse(readFileSync(new URL("../../tests/fixtures/whatsapp-group-connections.json", import.meta.url), "utf8"));
  const id = group.pending.id, ended = "80000000-0000-4000-8000-000000000009", calls = [];
  const server = createServer(async (req, res) => {
    const url = new URL(req.url, "http://localhost");
    let raw = "";
    for await (const chunk of req) raw += chunk;
    calls.push({ path: url.pathname, query: Object.fromEntries(url.searchParams), method: req.method,
      body: raw && req.headers["content-type"]?.includes("json") ? JSON.parse(raw) : null, key: req.headers["idempotency-key"] });
    res.setHeader("content-type", "application/json");
    if (req.method === "DELETE" && url.pathname === `/api/v1/whatsapp/group-connections/${id}`) { res.writeHead(204).end(); return; }
    if (req.method === "DELETE" && url.pathname === `/api/v1/whatsapp/group-connections/${ended}`) {
      res.writeHead(404).end(JSON.stringify({ detail: "Group connection not found" })); return;
    }
    if (url.pathname === "/api/v1/whatsapp/media") {
      res.end(JSON.stringify({ id: "40000000-0000-4000-8000-000000000004", filename: "package.json", content_type: "application/octet-stream", size: 3, status: "ready", url: null }));
      return;
    }
    const routes = {
      "/api/v1/identities/agent": { id: group.identity_id, organization_id: "org_example", agent_handle: "agent",
        created_at: group.pending.created_at, updated_at: group.pending.created_at },
      "/api/v1/whatsapp/group-connections": req.method === "POST" ? group.pending : [group.pending, group.active],
      [`/api/v1/whatsapp/group-connections/${id}`]: group.active,
      [`/api/v1/whatsapp/group-connections/${id}/change-number`]: group.changed,
    };
    if (!(url.pathname in routes)) { res.writeHead(404).end(); return; }
    res.end(JSON.stringify(routes[url.pathname]));
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(async () => { server.closeAllConnections(); await new Promise((resolve) => server.close(resolve)); });
  const base = [cli, "--api-key", "test-only", "--base-url", `http://127.0.0.1:${server.address().port}`];
  const options = { env: { ...process.env, NODE_USE_ENV_PROXY: "0" }, timeout: 10000 };
  const run = async (...args) => JSON.parse((await exec(process.execPath, [...base, "--json", "whatsapp", ...args], options)).stdout);
  const pending = await run("group-connect", "--identity", "agent");
  assert.equal(pending.number, group.pending.number);
  assert.equal(pending.code, group.code);
  assert.equal(pending.status, "pending");
  assert.equal(pending.expiresAt, "2026-10-01T12:10:00.000Z");
  assert.equal(calls.at(-1).method, "POST");
  assert.equal(calls.at(-1).path, "/api/v1/whatsapp/group-connections");
  assert.deepEqual(calls.at(-1).body, { agent_identity_id: group.identity_id });
  assert.equal(calls.at(-1).key, undefined);
  const text = (await exec(process.execPath, [...base, "whatsapp", "group-connect", "-i", "agent"], options)).stdout;
  assert.match(text, /^Number: \+15555550190$/m);
  assert.match(text, /^Code: 482913$/m);
  assert.match(text, /send the code there before 2026-10-01T12:10:00\.000Z/);
  assert.deepEqual(calls.at(-1).body, { agent_identity_id: group.identity_id });
  const active = await run("get-group-connection", id);
  assert.equal(active.status, "active");
  assert.equal(active.code, null);
  assert.equal(active.groupName, "Project garden");
  assert.equal(active.conversationId, group.active.conversation_id);
  assert.equal(calls.at(-1).method, "GET");
  assert.equal(calls.at(-1).path, `/api/v1/whatsapp/group-connections/${id}`);
  assert.deepEqual((await run("group-connections", "--identity", "agent")).map((row) => row.status), ["pending", "active"]);
  assert.deepEqual(calls.at(-1).query, { agent_identity_id: group.identity_id });
  await run("group-connections");
  assert.equal(calls.at(-1).path, "/api/v1/whatsapp/group-connections");
  assert.deepEqual(calls.at(-1).query, {});
  const table = (await exec(process.execPath, [...base, "whatsapp", "group-connections"], options)).stdout;
  assert.match(table.split("\n")[0], /^id\s+agentIdentityId\s+number\s+code\s+status\s+groupName\s+expiresAt\s*$/);
  const changed = await run("change-group-number", id);
  assert.equal(changed.number, group.changed.number);
  assert.equal(changed.code, group.code);
  assert.equal(changed.expiresAt, "2026-10-01T12:15:00.000Z");
  assert.equal(calls.at(-1).method, "POST");
  assert.equal(calls.at(-1).path, `/api/v1/whatsapp/group-connections/${id}/change-number`);
  assert.equal(calls.at(-1).body, null);
  for (const command of ["delete-group-connection", "group-disconnect"]) {
    assert.deepEqual(await run(command, id), { released: true });
    assert.equal(calls.at(-1).method, "DELETE");
    assert.equal(calls.at(-1).path, `/api/v1/whatsapp/group-connections/${id}`);
  }
  for (const command of ["delete-group-connection", "group-disconnect"]) {
    await assert.rejects(() => run(command, ended), (error) => {
      assert.equal(error.code, 1);
      assert.match(error.stderr, /"statusCode":\s*404/);
      assert.match(error.stderr, /Group connection not found/);
      assert.equal(error.stdout, "");
      return true;
    });
    assert.equal(calls.at(-1).method, "DELETE");
  }
  const file = fileURLToPath(new URL("../package.json", import.meta.url));
  await run("upload-media", file, "--identity", "agent", "--conversation-id", group.active.conversation_id);
  assert.equal(calls.at(-1).path, "/api/v1/whatsapp/media");
  assert.equal(calls.at(-1).query.conversation_id, group.active.conversation_id);
  assert.equal(calls.at(-1).query.agent_identity_id, group.identity_id);
  assert.equal("recipient_number" in calls.at(-1).query, false);
  const before = calls.length;
  await assert.rejects(() => run("upload-media", file, "--identity", "agent", "--conversation-id", "nope"));
  await assert.rejects(() => run("upload-media", file, "--identity", "agent", "--conversation-id", group.active.conversation_id, "--recipient", "+15555550101"));
  await assert.rejects(() => run("group-connect"));
  await assert.rejects(() => run("group-connect", "--identity", "agent", "--contact-id", group.identity_id));
  assert.equal(calls.length, before);
  const help = async (...args) => (await exec(process.execPath, [cli, "whatsapp", ...args, "--help"], options)).stdout.replace(/\s+/g, " ");
  const commands = await help();
  for (const command of ["group-connect", "group-connections", "get-group-connection", "change-group-number", "delete-group-connection"]) {
    assert.match(commands, new RegExp(` ${command}[ |]`), command);
    assert.ok((await help(command)).includes("(admin API key only)"), command);
  }
});

test("management commands preserve router identity, false, clear and pagination", async t => {
  const calls = [];
  const router = { id: f.conversation.id, number: "+15555550100", revision: 2, state: "enabled", profile_display_name: null, accepting_new_connections: false };
  const number = { id: f.conversation.id, number: "+15555550100", revision: 2, state: "disabled", agent_identity_id: null, binding_state: null, assignable: false, unavailable_reason: "Requires setup" };
  const server = createServer(async (req, res) => {
    const url = new URL(req.url, "http://localhost");
    let raw = "";
    for await (const chunk of req) raw += chunk;
    calls.push({ path: decodeURIComponent(url.pathname), query: Object.fromEntries(url.searchParams), body: raw ? JSON.parse(raw) : null });
    res.setHeader("content-type", "application/json");
    res.end(JSON.stringify(url.pathname === "/api/v1/whatsapp/numbers" ? { numbers: [number], has_more: true }
      : url.pathname.startsWith("/api/v1/whatsapp/numbers/") ? number
      : url.pathname === "/api/v1/whatsapp/router" ? { router } : { items: [], has_more: false }));
  });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  t.after(async () => { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); });
  const run = async (...args) => JSON.parse((await exec(process.execPath, [cli, "--api-key", "test-only", "--base-url",
    `http://127.0.0.1:${server.address().port}`, "--json", "whatsapp", ...args],
    { env: { ...process.env, NODE_USE_ENV_PROXY: "0" }, timeout: 10000 })).stdout);
  assert.equal((await run("numbers", "--offset", "100")).hasMore, true);
  assert.equal(calls.at(-1).query.offset, "100");
  await run("assign-number", f.conversation.id, "--revision", "1", "--detach");
  assert.deepEqual(calls.at(-1).body, { expected_revision: 1, agent_identity_id: null });
  assert.equal((await run("router")).id, router.id);
  await run("update-router", router.id, "--revision", "1", "--name", "", "--accepting", "false");
  assert.deepEqual(calls.at(-1).body, { expected_router_id: router.id, expected_revision: 1, profile_display_name: null, accepting_new_connections: false });
  await run("router-threads", "--offset", "50", "--limit", "10");
  assert.deepEqual(calls.at(-1).query, { offset: "50", limit: "10" });
  await run("router-messages", "+15555550101", "--offset", "10");
  assert.equal(calls.at(-1).path, "/api/v1/whatsapp/router/conversations/+15555550101/messages");
});

test("usernames identify senders without a visible number and can be matched by contact rules", async (t) => {
  const names = JSON.parse(readFileSync(new URL("../../tests/fixtures/whatsapp-usernames.json", import.meta.url), "utf8"));
  const bodies = [];
  const server = createServer(async (req, res) => {
    let raw = "";
    for await (const chunk of req) raw += chunk;
    res.setHeader("content-type", "application/json");
    if (req.url.startsWith(`/api/v1/identities/${names.agent_handle}/phone-contact-rules`)) {
      if (req.method === "POST") { bodies.push(JSON.parse(raw)); res.end(JSON.stringify(names.rule)); }
      else res.end(JSON.stringify(names.rules));
    }
    else if (req.url.startsWith("/api/v1/identities/")) res.end(JSON.stringify({id:f.identity_id,organization_id:"org_example",agent_handle:names.agent_handle,created_at:f.message.created_at,updated_at:f.message.updated_at}));
    else if (req.url.startsWith("/api/v1/whatsapp/conversations")) res.end(JSON.stringify([names.summary]));
    else if (req.url.startsWith("/api/v1/whatsapp/messages")) res.end(JSON.stringify([names.message, {...names.message, id: f.message.id, sender_number: "+15555550101", sender_username: "garden.friend"}]));
    else { res.statusCode = 404; res.end("{}"); }
  });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  t.after(async () => { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); });
  const run = async (json, ...args) => (await exec(process.execPath,[cli,"--api-key","test-only","--base-url",`http://127.0.0.1:${server.address().port}`,...(json ? ["--json"] : []),...args],{env:{...process.env,NODE_USE_ENV_PROXY:"0"},timeout:10000})).stdout;
  const whatsapp = (json, command) => run(json, "whatsapp", command, "--identity", names.agent_handle);

  const table = await whatsapp(false, "list");
  assert.match(table, /@oak_tree/);
  assert.match(table, /\+15555550101/);
  const [message, numbered] = JSON.parse(await whatsapp(true, "list"));
  assert.equal(message.senderNumber, null); assert.equal(message.senderUsername, "oak_tree");
  assert.equal(numbered.senderNumber, "+15555550101"); assert.equal(numbered.senderUsername, "garden.friend");
  assert.equal(message.mentions[0].username, "garden.friend");
  assert.equal(message.reactions[0].remoteUsername, "garden.friend");
  const [conversation] = JSON.parse(await whatsapp(true, "conversations"));
  assert.deepEqual(conversation.members[1], { phoneNumber: null, username: "oak_tree" });
  assert.equal(conversation.members.length, 4);

  const rule = JSON.parse(await run(true, "identity", "phone-rules", "create", names.agent_handle,
    "--action", "block", "--match-target", names.create_rule.match_target, "--match-type", "whatsapp_username"));
  assert.deepEqual(bodies, [names.create_rule]);
  assert.equal(rule.matchType, "whatsapp_username"); assert.equal(rule.matchTarget, "oak_tree");
  const rules = JSON.parse(await run(true, "identity", "phone-rules", "list", names.agent_handle));
  assert.deepEqual(rules.map((row) => row.matchType), ["exact_number", "whatsapp_username", "future_match"]);
  const help = await run(false, "identity", "phone-rules", "create", "--help");
  assert.match(help, /whatsapp_username/);
});
