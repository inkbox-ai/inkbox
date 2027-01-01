import assert from "node:assert/strict";
import test from "node:test";
import { execFile } from "node:child_process";
import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { Command } from "commander";
import {
  buildIMessageSendOptions,
  IMESSAGE_SENDABLE_REACTIONS,
  registerIMessageCommands,
} from "../dist/commands/imessage.js";

test("iMessage reaction choices match the named outbound allowlist", () => {
  assert.deepEqual(IMESSAGE_SENDABLE_REACTIONS, [
    "love",
    "like",
    "dislike",
    "laugh",
    "emphasize",
    "question",
    "eyes",
  ]);
  assert.equal(IMESSAGE_SENDABLE_REACTIONS.includes("custom"), false);
  assert.equal(IMESSAGE_SENDABLE_REACTIONS.includes("🔥"), false);

  const program = new Command();
  registerIMessageCommands(program);
  const imessage = program.commands.find((command) => command.name() === "imessage");
  const react = imessage?.commands.find((command) => command.name() === "react");
  const reactionOption = react?.options.find((option) => option.long === "--reaction");
  assert.deepEqual(reactionOption?.argChoices, IMESSAGE_SENDABLE_REACTIONS);
  assert.equal(reactionOption?.mandatory, true);
});

test("iMessage unreact is registered and requires an identity", () => {
  const program = new Command();
  registerIMessageCommands(program);
  const imessage = program.commands.find((command) => command.name() === "imessage");
  const unreact = imessage?.commands.find((command) => command.name() === "unreact");
  assert.ok(unreact, "unreact command is registered");
  assert.equal(unreact?.registeredArguments?.[0]?.name(), "reaction-id");
  const identity = unreact?.options.find((option) => option.long === "--identity");
  assert.equal(identity?.mandatory, true);
});

test("buildIMessageSendOptions preserves a scalar recipient", () => {
  assert.deepEqual(buildIMessageSendOptions({
    identity: "support-bot",
    to: " +15551234567 ",
    text: "Hello",
  }), { sendOptions: { to: "+15551234567", text: "Hello" } });
});

test("buildIMessageSendOptions builds a group send", () => {
  assert.deepEqual(buildIMessageSendOptions({
    identity: "support-bot",
    to: "+15551234567, +15557654321",
    text: "Hello group",
    mediaUrl: "https://example.com/photo.jpg",
    sendStyle: "confetti",
  }), {
    sendOptions: {
      to: ["+15551234567", "+15557654321"],
      text: "Hello group",
      mediaUrls: ["https://example.com/photo.jpg"],
      sendStyle: "confetti",
    },
  });
});

test("buildIMessageSendOptions builds a conversation reply", () => {
  assert.deepEqual(buildIMessageSendOptions({
    identity: "support-bot",
    conversationId: "eeee1111-0000-0000-0000-0000000000fa",
    text: "Reply",
    mediaUrl: "https://example.com/reply.jpg",
    sendStyle: "lasers",
  }), {
    sendOptions: {
      conversationId: "eeee1111-0000-0000-0000-0000000000fa",
      text: "Reply",
      mediaUrls: ["https://example.com/reply.jpg"],
      sendStyle: "lasers",
    },
  });
});

test("buildIMessageSendOptions rejects conflicting destinations", () => {
  assert.deepEqual(buildIMessageSendOptions({
    identity: "support-bot",
    to: "+15551234567",
    conversationId: "eeee1111-0000-0000-0000-0000000000fa",
    text: "Hello",
  }), { error: "Pass either --to or --conversation-id, not both." });
});

test("buildIMessageSendOptions rejects missing destination or content", () => {
  assert.deepEqual(buildIMessageSendOptions({
    identity: "support-bot",
    text: "Hello",
  }), { error: "Pass --to or --conversation-id." });
  assert.deepEqual(buildIMessageSendOptions({
    identity: "support-bot",
    to: "+15551234567",
  }), { error: "Pass --text, --media-url, or both." });
});

test("buildIMessageSendOptions sends voice note options only when set", () => {
  assert.deepEqual(buildIMessageSendOptions({
    identity: "support-bot", conversationId: "conversation", text: "Hello", voiceNote: true, fallbackToText: false,
  }), { sendOptions: { conversationId: "conversation", text: "Hello", sendAsVoiceNote: true, fallbackToText: false } });
  assert.deepEqual(buildIMessageSendOptions({
    identity: "support-bot", conversationId: "conversation", text: "Hello", voiceNote: true, fallbackToText: true,
  }), { sendOptions: { conversationId: "conversation", text: "Hello", sendAsVoiceNote: true } });
  assert.deepEqual(buildIMessageSendOptions({
    identity: "support-bot", conversationId: "conversation", text: "Hello", sendStyle: "slam", voiceNote: true,
  }), { error: "--voice-note requires --text and no --media-url or --send-style." });
  assert.deepEqual(buildIMessageSendOptions({
    identity: "support-bot", conversationId: "conversation", text: "Hello", fallbackToText: false,
  }), { error: "--no-fallback-to-text requires --voice-note." });
});

test("threaded replies require a conversation and retain the message target", () => {
  assert.deepEqual(buildIMessageSendOptions({ identity: "support-bot", conversationId: "conversation", replyToMessageId: "message", text: "Agreed" }), {
    sendOptions: { conversationId: "conversation", replyToMessageId: "message", plainReplyFallback: true, text: "Agreed" },
  });
  assert.deepEqual(buildIMessageSendOptions({ identity: "support-bot", to: "+15550100101", replyToMessageId: "message", text: "Agreed" }), {
    error: "--reply-to-message-id requires --conversation-id.",
  });
});

test("thread commands expose cursor pagination and conversation list filtering", () => {
  const program = new Command();
  registerIMessageCommands(program);
  const imessage = program.commands.find((command) => command.name() === "imessage");
  for (const name of ["thread", "conversation-thread"]) {
    const command = imessage.commands.find((command) => command.name() === name);
    assert.ok(command);
    assert.ok(command.options.some((option) => option.long === "--cursor"));
    assert.equal(command.options.some((option) => option.long === "--offset"), false);
    assert.ok(command.options.find((option) => option.long === "--identity").mandatory);
  }
  for (const name of ["list", "conversation"]) {
    assert.ok(imessage.commands.find((command) => command.name() === name).options.some((option) => option.long === "--thread-id"));
  }
});


test("an empty explicit reply target never becomes an ordinary message", () => {
  assert.deepEqual(buildIMessageSendOptions({ identity: "support-bot", conversationId: "conversation", replyToMessageId: "", text: "Agreed" }), {
    error: "--reply-to-message-id must not be empty.",
  });
});


test("plain fallback flag defaults on and can require native threading", () => {
  for (const strict of [false, true]) {
    const program = new Command();
    registerIMessageCommands(program);
    const send = program.commands.find((command) => command.name() === "imessage")
      .commands.find((command) => command.name() === "send");
    let parsed;
    send.action((options) => { parsed = buildIMessageSendOptions(options); });
    send.parse(["--identity", "support-bot", "--conversation-id", "conversation",
      "--reply-to-message-id", "message", "--text", "Agreed", ...(strict ? ["--no-plain-reply-fallback"] : [])], { from: "user" });
    assert.deepEqual(parsed, { sendOptions: { conversationId: "conversation",
      replyToMessageId: "message", plainReplyFallback: !strict, text: "Agreed" } });
  }
});

test("ordinary sends omit default fallback but reject an explicit strict flag", () => {
  for (const plainReplyFallback of [undefined, true]) {
    assert.deepEqual(buildIMessageSendOptions({ identity: "support-bot", conversationId: "conversation", text: "Hello", plainReplyFallback }), {
      sendOptions: { conversationId: "conversation", text: "Hello" },
    });
  }
  assert.deepEqual(buildIMessageSendOptions({ identity: "support-bot", conversationId: "conversation", text: "Hello", plainReplyFallback: false }), {
    error: "--no-plain-reply-fallback requires --reply-to-message-id.",
  });
});

const cli = fileURLToPath(new URL("../dist/index.js", import.meta.url));
const exec = promisify(execFile);
const identityId = "10000000-0000-0000-0000-000000000001";
const conversationId = "20000000-0000-0000-0000-000000000002";
const threadId = "30000000-0000-0000-0000-000000000003";
const messageId = "40000000-0000-0000-0000-000000000004";

async function withIMessageServer(t) {
  const calls = [];
  const message = { id: messageId, conversation_id: conversationId, assignment_id: null,
    direction: "inbound", content: "Hello", message_type: "message", service: "imessage",
    status: "received", is_read: false, reply_to_message_id: null, thread_id: threadId,
    thread_root_message_id: messageId, created_at: "2026-01-01T00:00:00Z", updated_at: "2026-01-01T00:00:00Z" };
  const page = { conversation_id: conversationId, thread_id: threadId,
    thread_root_message_id: messageId, messages: [message], next_cursor: "next+/=" };
  const server = createServer((request, response) => {
    const url = new URL(request.url, "http://localhost");
    calls.push({ method: request.method, path: url.pathname, query: Object.fromEntries(url.searchParams) });
    response.setHeader("content-type", "application/json");
    if (url.pathname === "/api/v1/identities/support-bot") {
      response.end(JSON.stringify({ id: identityId, organization_id: "org_example", agent_handle: "support-bot",
        imessage_enabled: true, created_at: message.created_at, updated_at: message.updated_at }));
    } else if (url.pathname === "/api/v1/imessage/messages") {
      response.end(JSON.stringify([message]));
    } else {
      response.end(JSON.stringify(page));
    }
  });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  t.after(async () => { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); });
  const run = (...args) => exec(process.execPath, [cli, "--base-url", `http://127.0.0.1:${server.address().port}`,
    "--api-key", "test-only", "--json", "imessage", ...args, "--identity", "support-bot"],
  { env: { ...process.env, NODE_USE_ENV_PROXY: "0" }, timeout: 10000 });
  return { calls, run };
}

test("thread commands forward scoped cursors and return usable chronological pages", async (t) => {
  const { calls, run } = await withIMessageServer(t);
  const first = JSON.parse((await run("thread", messageId, "--limit", "2")).stdout);
  assert.equal(first.messages[0].id, messageId);
  assert.equal(first.messages[0].threadRootMessageId, messageId);
  assert.equal(first.nextCursor, "next+/=");
  const second = JSON.parse((await run("thread", messageId, "--limit", "2", "--cursor", first.nextCursor)).stdout);
  assert.equal(second.threadId, threadId);
  const byConversation = JSON.parse((await run("conversation-thread", conversationId, threadId,
    "--limit", "3", "--cursor", first.nextCursor)).stdout);
  assert.equal(byConversation.conversationId, conversationId);
  assert.equal(byConversation.messages[0].replyToMessageId, null);
  assert.deepEqual(calls, [
    { method: "GET", path: "/api/v1/identities/support-bot", query: {} },
    { method: "GET", path: `/api/v1/imessage/messages/${messageId}/thread`,
      query: { agent_identity_id: identityId, limit: "2" } },
    { method: "GET", path: "/api/v1/identities/support-bot", query: {} },
    { method: "GET", path: `/api/v1/imessage/messages/${messageId}/thread`,
      query: { agent_identity_id: identityId, limit: "2", cursor: "next+/=" } },
    { method: "GET", path: "/api/v1/identities/support-bot", query: {} },
    { method: "GET", path: `/api/v1/imessage/conversations/${conversationId}/threads/${threadId}`,
      query: { agent_identity_id: identityId, limit: "3", cursor: "next+/=" } },
  ]);
});

test("thread-filtered lists preserve offset pagination and identity scope", async (t) => {
  const { calls, run } = await withIMessageServer(t);
  for (const args of [["list", "--conversation-id", conversationId], ["conversation", conversationId]]) {
    const messages = JSON.parse((await run(...args, "--thread-id", threadId, "--limit", "4", "--offset", "8")).stdout);
    assert.equal(messages[0].threadId, threadId);
    assert.deepEqual(calls.at(-1), { method: "GET", path: "/api/v1/imessage/messages",
      query: { agent_identity_id: identityId, conversation_id: conversationId, thread_id: threadId, limit: "4", offset: "8" } });
  }
});

test("invalid thread flag combinations fail before any identity or message request", async (t) => {
  const { calls, run } = await withIMessageServer(t);
  await assert.rejects(run("list", "--thread-id", threadId), error => {
    assert.match(error.stderr, /--thread-id requires --conversation-id/);
    return true;
  });
  await assert.rejects(run("send", "--conversation-id", conversationId, "--text", "Hello", "--no-plain-reply-fallback"), error => {
    assert.match(error.stderr, /--no-plain-reply-fallback requires --reply-to-message-id/);
    return true;
  });
  assert.deepEqual(calls, []);
});


test("react prints the resolved target and part instead of assuming the requested target", async t => {
  const primaryId = "50000000-0000-4000-8000-000000000005";
  const bodies = [];
  const server = createServer(async (request, response) => {
    response.setHeader("content-type", "application/json");
    if (request.url === "/api/v1/identities/support-bot") {
      response.end(JSON.stringify({ id: identityId, organization_id: "org_example", agent_handle: "support-bot",
        imessage_enabled: true, created_at: "2026-01-01T00:00:00Z", updated_at: "2026-01-01T00:00:00Z" }));
    } else if (request.method === "POST" && request.url === "/api/v1/imessage/reactions") {
      let body = "";
      for await (const chunk of request) body += chunk;
      bodies.push(JSON.parse(body));
      response.writeHead(201).end(JSON.stringify({
        id: "60000000-0000-4000-8000-000000000006", conversation_id: conversationId,
        assignment_id: null, target_message_id: primaryId, part_index: 2,
        direction: "outbound", reaction: "like", remote_number: "+15550001111",
        created_at: "2026-01-01T00:00:00Z", updated_at: "2026-01-01T00:00:00Z",
      }));
    } else { response.writeHead(404).end(); }
  });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  t.after(async () => { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); });
  const result = await exec(process.execPath, [cli, "--base-url", `http://127.0.0.1:${server.address().port}`,
    "--api-key", "test-only", "--json", "imessage", "react", messageId, "--identity", "support-bot", "--reaction", "like"],
  { env: { ...process.env, NODE_USE_ENV_PROXY: "0" }, timeout: 10000 });
  const reaction = JSON.parse(result.stdout);
  assert.equal(reaction.targetMessageId, primaryId);
  assert.equal(reaction.partIndex, 2);
  assert.deepEqual(bodies, [{ message_id: messageId, reaction: "like", part_index: 0 }]);
});

test("bundled iMessage skills distinguish admin linking from sending to a group", () => {
  for (const [name, create, send] of [
    ["inkbox-cli", "imessage group-connect", "imessage send"],
    ["inkbox-python", "imessages.create_group_connection", "send_imessage(to=["],
    ["inkbox-ts", "imessages.createGroupConnection", "sendIMessage({ to: ["],
    ["inkbox-all", "imessages().create_group_connection", "send_imessage_group"],
  ]) {
    const document = readFileSync(new URL(`../../skills/${name}/SKILL.md`, import.meta.url), "utf8");
    const heading = name === "inkbox-all" ? "## iMessage groups\n" : "## iMessage\n";
    const section = document.split(heading)[1]?.split("\n## ")[0];
    assert.ok(section?.includes(create), name);
    assert.ok(section.includes(send), name);
    assert.match(section, /admin API key/);
    assert.match(section, /Inkbox shared numbers/);
  }
});

test("group connection commands create, read, list, change number, and disconnect through the real SDK", async (t) => {
  const group = JSON.parse(readFileSync(new URL("../../tests/fixtures/imessage-group-connections.json", import.meta.url), "utf8"));
  const id = group.pending.id, calls = [];
  const open = new Set([id, group.direct.id]);
  let created = false;
  const server = createServer(async (req, res) => {
    const url = new URL(req.url, "http://localhost");
    let raw = "";
    for await (const chunk of req) raw += chunk;
    calls.push({ path: url.pathname, query: Object.fromEntries(url.searchParams), method: req.method,
      body: raw && req.headers["content-type"]?.includes("json") ? JSON.parse(raw) : null, key: req.headers["idempotency-key"] });
    res.setHeader("content-type", "application/json");
    if (req.method === "DELETE" && url.pathname.startsWith("/api/v1/imessage/group-connections/")) {
      if (open.delete(url.pathname.split("/").at(-1))) { res.writeHead(204).end(); return; }
      res.writeHead(404).end(JSON.stringify({ detail: "Group connection not found" })); return;
    }
    if (req.method === "POST" && url.pathname === "/api/v1/imessage/group-connections") {
      res.statusCode = created ? 200 : 201;
      created = true;
    }
    if (req.method === "POST" && url.pathname === `/api/v1/imessage/group-connections/${group.direct.id}/change-number`) {
      res.writeHead(409).end(JSON.stringify({ detail: {
        error: "imessage_group_connection_not_pending",
        message: "Only a group connection that is still waiting for its code can change number.",
      } }));
      return;
    }
    const routes = {
      "/api/v1/imessage/messages": { message: { id: messageId, conversation_id: group.direct.conversation_id,
        direction: "outbound", message_type: "message", service: "imessage", is_group: true,
        assignment_id: null, is_read: false, created_at: group.direct.created_at, updated_at: group.direct.updated_at } },
      "/api/v1/identities/agent": { id: group.identity_id, organization_id: "org_example", agent_handle: "agent", imessage_enabled: true, imessage_number: null,
        created_at: group.pending.created_at, updated_at: group.pending.created_at },
      "/api/v1/imessage/group-connections": req.method === "POST" ? group.pending : [group.pending, group.direct],
      [`/api/v1/imessage/group-connections/${group.direct.id}`]: group.direct,
      [`/api/v1/imessage/group-connections/${id}/change-number`]: {
        ...group.changed, updated_at: "2026-10-01T12:11:00Z", expires_at: "2026-10-01T12:21:00Z",
      },
    };
    if (!(url.pathname in routes)) { res.writeHead(404).end(); return; }
    res.end(JSON.stringify(routes[url.pathname]));
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(async () => { server.closeAllConnections(); await new Promise((resolve) => server.close(resolve)); });
  const base = [cli, "--api-key", "test-only", "--base-url", `http://127.0.0.1:${server.address().port}`];
  const options = { env: { ...process.env, NODE_USE_ENV_PROXY: "0" }, timeout: 10000 };
  const run = async (...args) => JSON.parse((await exec(process.execPath, [...base, "--json", "imessage", ...args], options)).stdout);
  const pending = await run("group-connect", "--identity", "agent");
  assert.equal(pending.number, group.pending.number);
  assert.equal(pending.code, group.code);
  assert.equal(pending.status, "pending");
  assert.equal(pending.expiresAt, "2026-10-01T12:10:00.000Z");
  assert.equal(calls.at(-1).method, "POST");
  assert.equal(calls.at(-1).path, "/api/v1/imessage/group-connections");
  assert.deepEqual(calls.at(-1).body, { agent_identity_id: group.identity_id });
  assert.equal(calls.at(-1).key, undefined);
  const connectAt = async (now) => (await exec(process.execPath, [
    "--import", `data:text/javascript,Date.now=()=>${Date.parse(now)}`,
    ...base, "imessage", "group-connect", "-i", "agent",
  ], options)).stdout;
  const text = await connectAt("2026-10-01T12:09:00Z");
  assert.match(text, /^Number: \+12025550190$/m);
  assert.match(text, /^Code: 082913$/m);
  assert.match(text, /post the code there as plain text before 2026-10-01T12:10:00\.000Z/);
  assert.deepEqual(calls.at(-1).body, { agent_identity_id: group.identity_id });
  const grace = await connectAt("2026-10-01T12:11:00Z");
  assert.match(grace, /expired at 2026-10-01T12:10:00\.000Z/);
  assert.ok(grace.includes(`inkbox imessage get-group-connection ${id}`));
  assert.doesNotMatch(grace, /post the code|082913|\+12025550190/);
  const active = await run("get-group-connection", group.direct.id);
  assert.equal(active.status, "active");
  assert.equal(active.code, null);
  assert.equal(active.groupName, null);
  assert.equal(active.conversationId, group.direct.conversation_id);
  assert.equal(calls.at(-1).method, "GET");
  assert.equal(calls.at(-1).path, `/api/v1/imessage/group-connections/${group.direct.id}`);
  await assert.rejects(() => run("change-group-number", active.id), (error) => {
    assert.equal(error.code, 1);
    const failure = JSON.parse(error.stderr).error;
    assert.equal(failure.statusCode, 409);
    assert.equal(failure.detail.error, "imessage_group_connection_not_pending");
    return true;
  });
  assert.deepEqual((await run("group-connections", "--identity", "agent")).map((row) => row.status), ["pending", "active"]);
  assert.deepEqual(calls.at(-1).query, { agent_identity_id: group.identity_id });
  const [, direct] = await run("group-connections");
  assert.equal(direct.origin, "direct");
  assert.equal(direct.code, null);
  assert.equal(direct.expiresAt, null);
  assert.equal(calls.at(-1).path, "/api/v1/imessage/group-connections");
  assert.deepEqual(calls.at(-1).query, {});
  const table = (await exec(process.execPath, [...base, "imessage", "group-connections"], options)).stdout;
  assert.match(table.split("\n")[0], /^id\s+agentIdentityId\s+number\s+origin\s+code\s+status\s+groupName\s+expiresAt\s*$/);
  const changed = await run("change-group-number", id);
  assert.equal(changed.number, group.changed.number);
  assert.equal(changed.code, group.code);
  assert.equal(changed.expiresAt, "2026-10-01T12:21:00.000Z");
  assert.equal(calls.at(-1).method, "POST");
  assert.equal(calls.at(-1).path, `/api/v1/imessage/group-connections/${id}/change-number`);
  assert.equal(calls.at(-1).body, null);
  const to = ["+12025550101", "+12025550102"];
  const sent = await run("send", "-i", "agent", "--to", to.join(","), "--text", "Hello");
  assert.equal(sent.conversationId, group.direct.conversation_id);
  assert.deepEqual(calls.at(-1).body, { to, text: "Hello" });
  assert.deepEqual(calls.at(-1).query, { agent_identity_id: group.identity_id });
  for (const [command, connectionId] of [["delete-group-connection", id], ["group-disconnect", group.direct.id]]) {
    assert.deepEqual(await run(command, connectionId), { released: true });
    assert.equal(calls.at(-1).method, "DELETE");
    assert.equal(calls.at(-1).path, `/api/v1/imessage/group-connections/${connectionId}`);
    await assert.rejects(() => run(command, connectionId), (error) => {
      assert.equal(error.code, 1);
      assert.match(error.stderr, /"statusCode":\s*404/);
      assert.match(error.stderr, /Group connection not found/);
      assert.equal(error.stdout, "");
      return true;
    });
    assert.equal(calls.at(-1).method, "DELETE");
  }
  const before = calls.length;
  await assert.rejects(() => run("group-connect"));
  await assert.rejects(() => run("group-connect", "--identity", "agent", "--contact-id", group.identity_id));
  assert.equal(calls.length, before);
  const help = async (...args) => (await exec(process.execPath, [cli, "imessage", ...args, "--help"], options)).stdout.replace(/\s+/g, " ");
  const commands = await help();
  for (const command of ["group-connect", "group-connections", "get-group-connection", "change-group-number", "delete-group-connection"]) {
    assert.match(commands, new RegExp(` ${command}[ |]`), command);
    assert.ok((await help(command)).includes("(admin API key only)"), command);
  }
});

test("organization lines and cursor search send exact requests and preserve result envelopes", async (t) => {
  const f = JSON.parse(readFileSync(new URL("../../tests/fixtures/imessage-lines.json", import.meta.url), "utf8"));
  const calls = [];
  const spare = f.inventory.lines[1];
  const server = createServer(async (req, res) => {
    const url = new URL(req.url, "http://localhost");
    let raw = "";
    for await (const chunk of req) raw += chunk;
    const body = raw ? JSON.parse(raw) : null;
    calls.push({ method: req.method, path: url.pathname, query: Object.fromEntries(url.searchParams),
      body, key: req.headers["idempotency-key"] });
    const routes = {
      "GET /api/v1/imessage/lines": f.inventory,
      "POST /api/v1/imessage/lines": f.added,
      [`PATCH /api/v1/imessage/lines/${spare.id}`]: body?.line_type === "dedicated" ? spare : f.shared,
      "GET /api/v1/imessage/connections": f.page,
      [`GET /api/v1/imessage/connections/${f.page.items[2].id}`]: f.page.items[2],
      "GET /api/v1/imessage/connections/counts": f.counts,
    };
    const result = routes[req.method + " " + url.pathname];
    res.writeHead(result ? (req.method === "POST" ? 201 : 200) : 404, { "content-type": "application/json" });
    res.end(JSON.stringify(result));
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(async () => { server.closeAllConnections(); await new Promise((resolve) => server.close(resolve)); });
  const base = [cli, "--api-key", "test-only", "--base-url", `http://127.0.0.1:${server.address().port}`];
  const options = { env: { ...process.env, NODE_USE_ENV_PROXY: "0" }, timeout: 10000 };
  const run = async (...args) => JSON.parse((await exec(process.execPath, [...base, "--json", "imessage", ...args], options)).stdout);
  assert.equal((await run("lines")).inkboxShared.personCount, 0);
  await assert.rejects(run("add-lines", "--quantity", "2oops", "--idempotency-key", "claim"));
  await assert.rejects(run("add-lines"));
  assert.equal(calls.length, 1);
  const added = await run("add-lines", "--quantity", "1", "--idempotency-key", "claim");
  assert.equal(added.lines[0].lineType, "organization_shared");
  assert.deepEqual(calls.at(-1), { method: "POST", path: "/api/v1/imessage/lines",
    query: {}, body: { quantity: 1 }, key: "claim" });
  assert.equal((await run("share-line", spare.id)).lineType, "organization_shared");
  assert.deepEqual(calls.at(-1).body, { line_type: "organization_shared" });
  assert.equal((await run("stop-sharing-line", spare.id)).lineType, "dedicated");
  assert.deepEqual(calls.at(-1).body, { line_type: "dedicated" });
  const page = await run("connections", "--q", "+1 (202)", "--include-ended", "--cursor", "page+/=",
    "--line-id", spare.id, "--line-type", "organization_shared", "--sort", "oldest", "--kind", "group", "--limit", "4");
  assert.deepEqual(calls.at(-1).query, { q: "+1 (202)", include_ended: "true", cursor: "page+/=",
    line_id: spare.id, line_type: "organization_shared", sort: "oldest", kind: "group", limit: "4" });
  assert.equal(page.items[2].endReason, "line_unshared");
  assert.equal(page.nextCursor, "page+/=");
  const table = (await exec(process.execPath, [...base, "imessage", "connections", "--q", "agent", "--include-ended"], options)).stdout;
  assert.match(table, /localNumber\s+lineType/);
  assert.match(table, /line_unshared/);
  assert.match(table, /nextCursor\s+page\+\/=/);
  await run("connections", "--participants", "+12025550101", "--include-ended");
  assert.deepEqual(calls.at(-1).query, { participants: "+12025550101", include_ended: "true", limit: "50" });
  assert.equal((await run("get-connection", f.page.items[2].id)).endReason, "line_unshared");
  await assert.rejects(run("get-connection", "counts"));
  assert.equal((await run("connection-counts")).agents[0].groupCount, 1);
});
