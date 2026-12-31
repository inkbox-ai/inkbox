import assert from "node:assert/strict";
import test from "node:test";
import { execFile, execFileSync } from "node:child_process";
import http from "node:http";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildHostedAgentSetOptions, buildPlaceCallOptions } from "../dist/commands/phone.js";

const cli = fileURLToPath(new URL("../dist/index.js", import.meta.url));

test("MCP file writes preserve grants, idempotency, and credential omission", async () => {
  const dir = await mkdtemp(join(tmpdir(), "mcp-cli-"));
  const file = join(dir, "connection.json");
  const requests = [];
  const connection = { id: "connection-one", agent_identity_id: IDENTITY.id, label: "Calendar", url: "https://tools.example/mcp",
    transport: "streamable_http", auth: { type: "header", configured: true }, enabled: true, allowed_tools: ["lookup"],
    context: {}, config_version: 1, preparation_status: "pending" };
  const mock = await listen(async (req, res) => {
    let body = "";
    for await (const chunk of req) body += chunk;
    requests.push({ method: req.method, url: req.url, key: req.headers["idempotency-key"], body: body ? JSON.parse(body) : null });
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify(req.url.includes("identities") ? IDENTITY : connection));
  });
  const args = ["--api-key", "test-key", "--base-url", `http://127.0.0.1:${mock.port}`, "--json", "phone", "hosted-agent", "mcp"];
  try {
    await writeFile(file, JSON.stringify({ label: "Calendar", url: connection.url, allowedTools: ["lookup"],
      auth: { type: "header", token: "synthetic-secret", headerName: "X-Example-Key" } }));
    let result = await runCli([...args, "create", "-i", "support-bot", "--file", file, "--idempotency-key", "create-one"]);
    assert.ifError(result.error);
    const created = requests.find(request => request.method === "POST");
    assert.equal(created.key, "create-one");
    assert.deepEqual(created.body.allowed_tools, ["lookup"]);
    assert.equal(created.body.auth.token, "synthetic-secret");
    assert.equal(created.body.auth.header_name, "X-Example-Key");
    assert.doesNotMatch(result.stdout + result.stderr, /synthetic-secret/);
    await writeFile(file, JSON.stringify({ expectedVersion: 1, allowedTools: null, context: { mode: "all" } }));
    result = await runCli([...args, "update", connection.id, "--file", file]);
    assert.ifError(result.error);
    assert.deepEqual(requests.at(-1).body, { expected_version: 1, allowed_tools: null, context: { mode: "all" } });
    const count = requests.length;
    await writeFile(file, JSON.stringify({ expectedVersion: 1, allowed_tools: ["lookup"] }));
    result = await runCli([...args, "update", connection.id, "--file", file]);
    assert.ok(result.error);
    assert.equal(requests.length, count);
  } finally {
    mock.server.close();
    await rm(dir, { recursive: true, force: true });
  }
});

function help(...args) {
  return execFileSync(process.execPath, [cli, ...args, "--help"], {
    encoding: "utf8",
  });
}

test("OAuth commands preserve version fences and emit one JSON result while waiting", async () => {
  const requests = [];
  const authorization = { id: IDENTITY.id, connection_id: IDENTITY.id, agent_identity_id: IDENTITY.id,
    status: "pending", expires_at: "2026-10-27T20:00:00Z", config_version: null, requested_scopes: ["read"],
    connect_url: "https://inkbox.ai/console/mcp-connections/oauth/connect", error_code: null };
  const mock = await listen(async (req, res) => {
    let body = "";
    for await (const chunk of req) body += chunk;
    requests.push({ method: req.method, url: req.url, key: req.headers["idempotency-key"], body: body ? JSON.parse(body) : null });
    if (req.method === "DELETE") { res.writeHead(204); res.end(); return; }
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify(req.url.endsWith("/disconnect") ? { success: true, code: "disconnected", config_version: 4 }
      : req.method === "GET" ? { ...authorization, status: "completed", connect_url: null } : authorization));
  });
  const args = ["--api-key", "test-key", "--base-url", `http://127.0.0.1:${mock.port}`, "--json", "phone", "hosted-agent", "mcp", "oauth"];
  try {
    const result = await runCli([...args, "connect", IDENTITY.id, "--expected-version", "3", "--idempotency-key", "connect", "--wait", "5"]);
    assert.ifError(result.error);
    assert.equal(JSON.parse(result.stdout).status, "completed");
    assert.match(result.stderr, /Open this URL/);
    assert.deepEqual(requests[0].body, { expected_version: 3 });
    assert.equal(requests[0].key, "connect");
    assert.equal(requests.filter(r => r.method === "POST").length, 1);
    for (const command of [["status", IDENTITY.id, IDENTITY.id], ["cancel", IDENTITY.id, IDENTITY.id],
      ["disconnect", IDENTITY.id, "--expected-version", "4", "--idempotency-key", "disconnect"]]) {
      assert.ifError((await runCli([...args, ...command])).error);
    }
    assert.equal(requests.at(-1).key, "disconnect");
    const count = requests.length;
    assert.ok((await runCli([...args, "connect", IDENTITY.id, "--expected-version", "0", "--idempotency-key", "bad"])).error);
    assert.equal(requests.length, count);
  } finally { mock.server.close(); }
});

function runCli(args) {
  return new Promise((resolve) => {
    execFile(
      process.execPath,
      [cli, ...args],
      {
        env: {
          ...process.env,
          NODE_USE_ENV_PROXY: "0",
        },
        timeout: 15_000,
      },
      (error, stdout, stderr) => resolve({ error, stdout, stderr }),
    );
  });
}

function listen(handler) {
  return new Promise((resolve) => {
    const server = http.createServer(handler);
    server.listen(0, "127.0.0.1", () => {
      resolve({ server, port: server.address().port });
    });
  });
}

const IDENTITY = {
  id: "eeee5555-0000-0000-0000-000000000001",
  organization_id: "org_test",
  agent_handle: "support-bot",
  display_name: "Support Bot",
  description: null,
  email_address: null,
  created_at: "2026-07-29T00:00:00Z",
  updated_at: "2026-07-29T00:00:00Z",
  mailbox: null,
  phone_number: {
    id: "11111111-1111-1111-1111-111111111111",
    number: "+15550000001",
    type: "local",
    status: "active",
    sms_status: "ready",
    sms_error_code: null,
    sms_error_detail: null,
    sms_ready_at: "2026-07-29T00:00:00Z",
    incoming_call_action: "auto_reject",
    client_websocket_url: null,
    incoming_call_webhook_url: null,
    state: null,
    agent_identity_id: "eeee5555-0000-0000-0000-000000000001",
    created_at: "2026-07-29T00:00:00Z",
    updated_at: "2026-07-29T00:00:00Z",
  },
  tunnel: null,
};

for (const args of [
  ["transcripts", "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb"],
  ["search-transcripts", "--query", "Hello"],
]) {
  test(`${args[0]} shows per-turn numbers and preserves transcript JSON`, async () => {
    const turns = JSON.parse(readFileSync(new URL("../../tests/fixtures/phone_transcript_numbers.json", import.meta.url), "utf8"));
    const mock = await listen((req, res) => {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify(req.url === "/api/v1/identities/support-bot" ? IDENTITY : turns));
    });
    try {
      const options = ["--api-key", "test-key", "--base-url", `http://127.0.0.1:${mock.port}`];
      const result = await runCli([...options, "phone", ...args, "-i", "support-bot"]);
      assert.ifError(result.error);
      assert.match(result.stdout.split("\n")[0], /phoneNumber/);
      assert.match(result.stdout, /\+14155550100/);
      assert.match(result.stdout, /\+14155550101/);
      const json = await runCli([...options, "--json", "phone", ...args, "-i", "support-bot"]);
      assert.ifError(json.error);
      const parsed = JSON.parse(json.stdout);
      assert.equal(parsed[0].phoneNumber, turns[0].phone_number);
      assert.deepEqual(Object.keys(parsed[0]).sort(), ["id", "callId", "seq", "tsMs", "party", "text", "createdAt", "phoneNumber"].sort());
      assert.equal(parsed[2].phoneNumber, null);
      assert.equal(parsed[3].text, turns[3].text);
    } finally {
      mock.server.close();
    }
  });
}

test("phone help exposes authority controls", () => {
  assert.match(help("phone", "call"), /--authority-mode <mode>/);
  assert.match(help("phone", "call"), /--no-voicemail-detection\s+Deprecated; use --on-voicemail ignore/);
  assert.match(help("phone", "call"), /--on-voicemail <action>/);
  assert.match(help("phone", "call"), /leave_message,\s+hang_up, or ignore/);
  assert.match(help("phone", "call"), /--voicemail-message <text>/);
  assert.match(help("phone", "call"), /--on-screener <action>/);
  assert.match(help("phone", "call"), /answer\s+\(default\)\s+or\s+hang_up/);
  assert.match(help("phone", "call"), /dedicated_imessage_number/);
  assert.match(help("phone", "tool-activity"), /--limit <n>/);
  assert.match(help("phone", "tool-activity"), /--offset <n>/);
  assert.match(
    help("phone", "hosted-agent", "set"),
    /--model <model>\s+Deprecated; accepted but ignored/,
  );
  assert.match(help("phone", "hosted-agent", "set"), /--answer-delay-seconds <seconds>/);
  assert.match(help("phone", "hosted-agent", "set"), /--clear-answer-delay\s+Answer incoming calls immediately/);
  assert.match(help("phone", "hosted-agent", "set"), /--silence-timeout-minutes <minutes>/);
  assert.match(help("phone", "hosted-agent", "set"), /--clear-silence-timeout\s+Never end a Voice AI call for silence/);
  assert.match(help("phone", "hosted-agent", "set"), /--default-caller-id <number>/);
  assert.match(help("phone", "hosted-agent", "set"), /--clear-default-caller-id\s+Present the line's own number/);
  assert.match(help("phone", "call"), /--caller-id <number>/);
  const callerIdHelp = help("phone", "caller-id");
  for (const command of ["add <number>", "list", "get <caller-id-id>", "verify \\[options\\] <caller-id-id>",
    "remove <caller-id-id>"]) {
    assert.match(callerIdHelp, new RegExp(command));
  }
  assert.match(help("phone", "caller-id", "verify"), /--code <code>/);
  const authorityHelp = help("phone", "hosted-agent", "authority-mode");
  assert.match(authorityHelp, /admin API key/);
  const incomingHelp = help("phone", "incoming-action");
  assert.match(incomingHelp, /--forward-to-phone <number>/);
  assert.match(incomingHelp, /--forward-to-sip <uri>/);
});

test("hosted-agent voices requires no identity and preserves the full JSON catalog", async () => {
  const requests = [];
  const mock = await listen((req, res) => {
    requests.push({ method: req.method, url: req.url, apiKey: req.headers["x-api-key"] });
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({
      voices: [
        { id: "future-voice", name: "Future Voice", description: "Warm", available: true, preview_url: "https://example.com/voice.wav", mcp_supported: true },
        { id: "unavailable-voice", name: "Unavailable Voice", description: "Clear", available: false, preview_url: null },
        { id: "no-preview", name: "No Preview", description: "Calm", available: true },
      ],
      default_voice: "future-voice",
    }));
  });
  try {
    const result = await runCli([
      "--api-key", "test-key", "--base-url", `http://127.0.0.1:${mock.port}`,
      "--json", "phone", "hosted-agent", "voices",
    ]);
    assert.ifError(result.error);
    assert.deepEqual(requests, [{ method: "GET", url: "/api/v1/phone/hosted-agent-voices", apiKey: "test-key" }]);
    assert.deepEqual(JSON.parse(result.stdout), {
      voices: [
        { id: "future-voice", name: "Future Voice", description: "Warm", available: true, previewUrl: "https://example.com/voice.wav", mcpSupported: true },
        { id: "unavailable-voice", name: "Unavailable Voice", description: "Clear", available: false, previewUrl: null, mcpSupported: false },
        { id: "no-preview", name: "No Preview", description: "Calm", available: true, previewUrl: null, mcpSupported: false },
      ],
      defaultVoice: "future-voice",
    });
    assert.doesNotMatch(help("phone", "hosted-agent", "voices"), /--identity/);
  } finally {
    mock.server.close();
  }
});

test("hosted-agent voices displays the default, unavailable voices, and previews", async () => {
  const mock = await listen((_req, res) => {
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({
      voices: [{ id: "future-voice", name: "Future Voice", description: "Warm", available: false, preview_url: "https://example.com/voice.wav" }],
      default_voice: "future-default",
    }));
  });
  try {
    const result = await runCli([
      "--api-key", "test-key", "--base-url", `http://127.0.0.1:${mock.port}`,
      "phone", "hosted-agent", "voices",
    ]);
    assert.ifError(result.error);
    assert.match(result.stdout, /Default voice: future-default/);
    assert.match(result.stdout, /future-voice.*Future Voice.*Warm.*false.*https:\/\/example.com\/voice.wav/);
  } finally {
    mock.server.close();
  }
});

test("hosted-agent voices retains the default for an empty catalog", async () => {
  const mock = await listen((_req, res) => {
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ voices: [], default_voice: "future-default" }));
  });
  try {
    const result = await runCli([
      "--api-key", "test-key", "--base-url", `http://127.0.0.1:${mock.port}`,
      "phone", "hosted-agent", "voices",
    ]);
    assert.ifError(result.error);
    assert.match(result.stdout, /Default voice: future-default/);
    assert.match(result.stdout, /No results\./);
  } finally {
    mock.server.close();
  }
});

test("hosted-agent voices surfaces API errors without printing a catalog", async () => {
  const mock = await listen((_req, res) => {
    res.writeHead(403, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ detail: "Voice catalog access denied" }));
  });
  try {
    const result = await runCli([
      "--api-key", "test-key", "--base-url", `http://127.0.0.1:${mock.port}`,
      "--json", "phone", "hosted-agent", "voices",
    ]);
    assert.ok(result.error);
    assert.equal(result.stdout, "");
    assert.match(result.stderr, /Voice catalog access denied/);
  } finally {
    mock.server.close();
  }
});

test("incoming-action forward sends one complete SIP destination", async () => {
  const requests = [];
  const mock = await listen((req, res) => {
    let body = "";
    req.setEncoding("utf8");
    req.on("data", (chunk) => { body += chunk; });
    req.on("end", () => {
      requests.push({ method: req.method, url: req.url, body: body ? JSON.parse(body) : null });
      res.writeHead(200, { "Content-Type": "application/json" });
      if (req.url === "/api/v1/identities/support-bot") {
        res.end(JSON.stringify(IDENTITY));
        return;
      }
      res.end(JSON.stringify({
        agent_identity_id: IDENTITY.id,
        incoming_call_action: "forward",
        client_websocket_url: null,
        incoming_call_webhook_url: null,
        forwarding_target_type: "sip",
        forwarding_phone_number: null,
        forwarding_sip_uri: "sip:+14155550100@voice.example.com",
      }));
    });
  });

  try {
    const result = await runCli([
      "--api-key", "test-key",
      "--base-url", `http://127.0.0.1:${mock.port}`,
      "--json", "phone", "incoming-action", "forward",
      "-i", "support-bot",
      "--forward-to-sip", "sip:+14155550100@voice.example.com",
    ]);
    assert.ifError(result.error);
    assert.deepEqual(requests[1].body, {
      incoming_call_action: "forward",
      agent_identity_id: IDENTITY.id,
      forwarding_target_type: "sip",
      forwarding_sip_uri: "sip:+14155550100@voice.example.com",
    });
    assert.equal(JSON.parse(result.stdout).forwardingTargetType, "sip");
  } finally {
    mock.server.close();
  }
});

test("buildPlaceCallOptions disables voicemail detection only when requested", () => {
  const result = buildPlaceCallOptions({
    identity: "support-bot",
    to: "+15551234567",
    voicemailDetection: false,
  });

  assert.deepEqual(result, {
    callOptions: {
      toNumber: "+15551234567",
      voicemailDetection: "disabled",
    },
  });
});

test("buildPlaceCallOptions forwards every --on-voicemail action verbatim", () => {
  for (const onVoicemail of ["leave_message", "hang_up", "ignore"]) {
    const result = buildPlaceCallOptions({
      identity: "support-bot",
      to: "+15551234567",
      hosted: true,
      reason: "Coordinate the appointment",
      onVoicemail,
    });

    assert.deepEqual(result, {
      callOptions: {
        toNumber: "+15551234567",
        mode: "hosted_agent",
        reason: "Coordinate the appointment",
        onVoicemail,
      },
    });
  }
});

test("buildPlaceCallOptions forwards --voicemail-message with leave_message", () => {
  const result = buildPlaceCallOptions({
    identity: "support-bot",
    to: "+15551234567",
    hosted: true,
    reason: "Coordinate the appointment",
    onVoicemail: "leave_message",
    voicemailMessage: "Please call us back.",
  });

  assert.deepEqual(result, {
    callOptions: {
      toNumber: "+15551234567",
      mode: "hosted_agent",
      reason: "Coordinate the appointment",
      onVoicemail: "leave_message",
      voicemailMessage: "Please call us back.",
    },
  });
});

test("buildPlaceCallOptions allows --on-voicemail on client-driven calls", () => {
  // Unlike --authority-mode, voicemail handling applies to every mode; the
  // server decides whether a value fits the call.
  const result = buildPlaceCallOptions({
    identity: "support-bot",
    to: "+15551234567",
    wsUrl: "wss://agent.example.com/audio",
    onVoicemail: "ignore",
  });

  assert.deepEqual(result, {
    callOptions: {
      toNumber: "+15551234567",
      clientWebsocketUrl: "wss://agent.example.com/audio",
      onVoicemail: "ignore",
    },
  });
});

test("buildPlaceCallOptions rejects an unknown --on-voicemail action", () => {
  const result = buildPlaceCallOptions({
    identity: "support-bot",
    to: "+15551234567",
    onVoicemail: "callback",
  });

  assert.deepEqual(result, {
    error: "--on-voicemail must be leave_message, hang_up, or ignore.",
  });
});

test("buildPlaceCallOptions rejects --voicemail-message without leave_message", () => {
  const expected = {
    error: "--voicemail-message requires --on-voicemail leave_message.",
  };
  // Missing --on-voicemail entirely.
  assert.deepEqual(buildPlaceCallOptions({
    identity: "support-bot",
    to: "+15551234567",
    hosted: true,
    reason: "Coordinate the appointment",
    voicemailMessage: "Please call us back.",
  }), expected);
  // Explicit non-leave_message actions.
  for (const onVoicemail of ["hang_up", "ignore"]) {
    assert.deepEqual(buildPlaceCallOptions({
      identity: "support-bot",
      to: "+15551234567",
      hosted: true,
      reason: "Coordinate the appointment",
      onVoicemail,
      voicemailMessage: "Please call us back.",
    }), expected);
  }
});

test("buildPlaceCallOptions forwards every --on-screener action verbatim", () => {
  for (const onScreener of ["answer", "hang_up"]) {
    const result = buildPlaceCallOptions({
      identity: "support-bot",
      to: "+15551234567",
      hosted: true,
      reason: "Coordinate the appointment",
      onVoicemail: "hang_up",
      onScreener,
    });

    assert.deepEqual(result, {
      callOptions: {
        toNumber: "+15551234567",
        mode: "hosted_agent",
        reason: "Coordinate the appointment",
        onVoicemail: "hang_up",
        onScreener,
      },
    });
  }
});

test("buildPlaceCallOptions allows --on-screener answer with any voicemail handling", () => {
  const result = buildPlaceCallOptions({
    identity: "support-bot",
    to: "+15551234567",
    hosted: true,
    reason: "Coordinate the appointment",
    onScreener: "answer",
  });

  assert.deepEqual(result, {
    callOptions: {
      toNumber: "+15551234567",
      mode: "hosted_agent",
      reason: "Coordinate the appointment",
      onScreener: "answer",
    },
  });
});

test("buildPlaceCallOptions rejects an unknown --on-screener action", () => {
  const result = buildPlaceCallOptions({
    identity: "support-bot",
    to: "+15551234567",
    hosted: true,
    reason: "Coordinate the appointment",
    onScreener: "ignore",
  });

  assert.deepEqual(result, {
    error: "--on-screener must be answer or hang_up.",
  });
});

test("buildPlaceCallOptions rejects --on-screener without --hosted", () => {
  const result = buildPlaceCallOptions({
    identity: "support-bot",
    to: "+15551234567",
    wsUrl: "wss://agent.example.com/audio",
    onVoicemail: "hang_up",
    onScreener: "answer",
  });

  assert.deepEqual(result, {
    error: "--on-screener requires --hosted.",
  });
});

test("buildPlaceCallOptions rejects --on-screener hang_up without --on-voicemail hang_up", () => {
  const expected = {
    error: "--on-screener hang_up requires --on-voicemail hang_up.",
  };
  // Missing --on-voicemail entirely (Voice AI calls default to leave_message).
  assert.deepEqual(buildPlaceCallOptions({
    identity: "support-bot",
    to: "+15551234567",
    hosted: true,
    reason: "Coordinate the appointment",
    onScreener: "hang_up",
  }), expected);
  for (const onVoicemail of ["leave_message", "ignore"]) {
    assert.deepEqual(buildPlaceCallOptions({
      identity: "support-bot",
      to: "+15551234567",
      hosted: true,
      reason: "Coordinate the appointment",
      onVoicemail,
      onScreener: "hang_up",
    }), expected);
  }
});

test("buildPlaceCallOptions rejects --voicemail-message with --no-voicemail-detection", () => {
  const result = buildPlaceCallOptions({
    identity: "support-bot",
    to: "+15551234567",
    hosted: true,
    reason: "Coordinate the appointment",
    onVoicemail: "leave_message",
    voicemailMessage: "Please call us back.",
    voicemailDetection: false,
  });

  assert.deepEqual(result, {
    error: "--voicemail-message conflicts with --no-voicemail-detection.",
  });
});

test("buildPlaceCallOptions builds a plain client-driven call", () => {
  const result = buildPlaceCallOptions({
    identity: "support-bot",
    to: "+15551234567",
  });

  // No mode key: the SDK defaults it to client_websocket on the wire.
  assert.deepEqual(result, {
    callOptions: { toNumber: "+15551234567" },
  });
});

test("buildPlaceCallOptions forwards the ws url and origination on client-driven calls", () => {
  const result = buildPlaceCallOptions({
    identity: "support-bot",
    to: "+15551234567",
    wsUrl: "wss://agent.example.com/ws",
    origination: "shared_imessage_number",
  });

  assert.deepEqual(result, {
    callOptions: {
      toNumber: "+15551234567",
      clientWebsocketUrl: "wss://agent.example.com/ws",
      origination: "shared_imessage_number",
    },
  });
});

test("buildPlaceCallOptions forwards shared iMessage origination", () => {
  const result = buildPlaceCallOptions({
    identity: "support-bot",
    to: "+15551234567",
    origination: "shared_imessage_number",
  });

  assert.deepEqual(result, {
    callOptions: {
      toNumber: "+15551234567",
      origination: "shared_imessage_number",
    },
  });
});

test("buildPlaceCallOptions forwards explicit dedicated origination", () => {
  const result = buildPlaceCallOptions({
    identity: "support-bot",
    to: "+15551234567",
    origination: "dedicated_number",
  });

  assert.deepEqual(result, {
    callOptions: {
      toNumber: "+15551234567",
      origination: "dedicated_number",
    },
  });
});

test("buildPlaceCallOptions forwards dedicated iMessage origination", () => {
  const result = buildPlaceCallOptions({
    identity: "support-bot",
    to: "+15551234567",
    origination: "dedicated_imessage_number",
  });

  assert.deepEqual(result, {
    callOptions: {
      toNumber: "+15551234567",
      origination: "dedicated_imessage_number",
    },
  });
});

test("buildPlaceCallOptions rejects an unknown origination", () => {
  const result = buildPlaceCallOptions({
    identity: "support-bot",
    to: "+15551234567",
    origination: "unknown_line",
  });

  assert.deepEqual(result, {
    error:
      "--origination must be dedicated_number, shared_imessage_number, "
      + "or dedicated_imessage_number.",
  });
});

test("buildPlaceCallOptions omits authority so hosted calls inherit the saved default", () => {
  const result = buildPlaceCallOptions({
    identity: "support-bot",
    to: "+15551234567",
    hosted: true,
    reason: "Book a cleaning next week, mornings preferred",
    origination: "shared_imessage_number",
  });

  assert.deepEqual(result, {
    callOptions: {
      toNumber: "+15551234567",
      mode: "hosted_agent",
      reason: "Book a cleaning next week, mornings preferred",
      origination: "shared_imessage_number",
    },
  });
});

test("buildPlaceCallOptions forwards explicit authority overrides", () => {
  for (const authorityMode of ["contact_scoped", "yolo"]) {
    const result = buildPlaceCallOptions({
      identity: "support-bot",
      to: "+15551234567",
      hosted: true,
      reason: "Coordinate the appointment",
      authorityMode,
    });

    assert.deepEqual(result, {
      callOptions: {
        toNumber: "+15551234567",
        mode: "hosted_agent",
        reason: "Coordinate the appointment",
        hostedAgentAuthorityMode: authorityMode,
      },
    });
  }
});

test("buildPlaceCallOptions rejects authority without --hosted", () => {
  const result = buildPlaceCallOptions({
    identity: "support-bot",
    to: "+15551234567",
    authorityMode: "yolo",
  });

  assert.deepEqual(result, {
    error: "--authority-mode requires --hosted.",
  });

  assert.deepEqual(buildPlaceCallOptions({
    identity: "support-bot",
    to: "+15551234567",
    authorityMode: "contact_scoped",
  }), {
    error: "--authority-mode requires --hosted.",
  });
});

test("buildPlaceCallOptions rejects an unknown authority mode", () => {
  const result = buildPlaceCallOptions({
    identity: "support-bot",
    to: "+15551234567",
    authorityMode: "global",
  });

  assert.deepEqual(result, {
    error: "--authority-mode must be contact_scoped or yolo.",
  });
});

test("buildPlaceCallOptions rejects --hosted without --reason", () => {
  const result = buildPlaceCallOptions({
    identity: "support-bot",
    to: "+15551234567",
    hosted: true,
  });

  assert.deepEqual(result, {
    error: "--hosted requires --reason (the agent's task brief).",
  });
});

test("buildPlaceCallOptions rejects --hosted with --ws-url", () => {
  const result = buildPlaceCallOptions({
    identity: "support-bot",
    to: "+15551234567",
    hosted: true,
    reason: "Confirm the appointment",
    wsUrl: "wss://agent.example.com/ws",
  });

  assert.deepEqual(result, {
    error: "--hosted conflicts with --ws-url (Voice AI calls need no socket).",
  });
});

test("buildPlaceCallOptions rejects --reason without --hosted", () => {
  const result = buildPlaceCallOptions({
    identity: "support-bot",
    to: "+15551234567",
    reason: "Confirm the appointment",
  });

  assert.deepEqual(result, {
    error: "--reason is only valid with --hosted.",
  });
});

test("phone call forwards voicemail opt-out and prints the persisted value", async () => {
  const requests = [];
  const mock = await listen((req, res) => {
    let body = "";
    req.setEncoding("utf8");
    req.on("data", (chunk) => {
      body += chunk;
    });
    req.on("end", () => {
      requests.push({
        method: req.method,
        url: req.url,
        body: body ? JSON.parse(body) : null,
      });
      res.writeHead(200, { "Content-Type": "application/json" });
      if (req.url === "/api/v1/identities/support-bot") {
        res.end(JSON.stringify(IDENTITY));
        return;
      }
      res.end(JSON.stringify({
        id: "22222222-2222-2222-2222-222222222222",
        local_phone_number: "+15550000001",
        remote_phone_number: "+15551234567",
        direction: "outbound",
        status: "initiated",
        client_websocket_url: "wss://agent.example.com/audio",
        use_inkbox_tts: null,
        use_inkbox_stt: null,
        hangup_reason: null,
        started_at: null,
        ended_at: null,
        is_blocked: false,
        origin: "dedicated_number",
        mode: "client_websocket",
        hosted_agent_authority_mode: "contact_scoped",
        voicemail_detection: "disabled",
        reason: null,
        post_call_action_items: [],
        created_at: "2026-07-29T00:00:00Z",
        updated_at: "2026-07-29T00:00:00Z",
        rate_limit: {
          calls_used: 1,
          calls_remaining: 99,
          calls_limit: 100,
          minutes_used: 0,
          minutes_remaining: 1000,
          minutes_limit: 1000,
        },
      }));
    });
  });

  try {
    const result = await runCli([
      "--api-key", "test-key",
      "--base-url", `http://127.0.0.1:${mock.port}`,
      "--json",
      "phone", "call",
      "-i", "support-bot",
      "--to", "+15551234567",
      "--ws-url", "wss://agent.example.com/audio",
      "--no-voicemail-detection",
    ]);

    assert.ifError(result.error);
    assert.equal(result.stderr, "");
    assert.deepEqual(requests, [
      {
        method: "GET",
        url: "/api/v1/identities/support-bot",
        body: null,
      },
      {
        method: "POST",
        url: "/api/v1/phone/place-call",
        body: {
          from_number: "+15550000001",
          to_number: "+15551234567",
          client_websocket_url: "wss://agent.example.com/audio",
          mode: "client_websocket",
          origination: "dedicated_number",
          voicemail_detection: "disabled",
        },
      },
    ]);
    assert.equal(JSON.parse(result.stdout).voicemailDetection, "disabled");
    // Legacy responses without on_voicemail print the hang_up fallback.
    assert.equal(JSON.parse(result.stdout).onVoicemail, "hang_up");
    // Responses without on_screener print the answer fallback.
    assert.equal(JSON.parse(result.stdout).onScreener, "answer");
  } finally {
    mock.server.close();
  }
});

test("phone call forwards --on-voicemail and --voicemail-message and prints the persisted value", async () => {
  const requests = [];
  const mock = await listen((req, res) => {
    let body = "";
    req.setEncoding("utf8");
    req.on("data", (chunk) => {
      body += chunk;
    });
    req.on("end", () => {
      requests.push({
        method: req.method,
        url: req.url,
        body: body ? JSON.parse(body) : null,
      });
      res.writeHead(200, { "Content-Type": "application/json" });
      if (req.url === "/api/v1/identities/support-bot") {
        res.end(JSON.stringify(IDENTITY));
        return;
      }
      res.end(JSON.stringify({
        id: "22222222-2222-2222-2222-222222222222",
        local_phone_number: "+15550000001",
        remote_phone_number: "+15551234567",
        direction: "outbound",
        status: "initiated",
        client_websocket_url: null,
        use_inkbox_tts: null,
        use_inkbox_stt: null,
        hangup_reason: null,
        started_at: null,
        ended_at: null,
        is_blocked: false,
        origin: "dedicated_number",
        mode: "hosted_agent",
        hosted_agent_authority_mode: "contact_scoped",
        voicemail_detection: "enabled",
        on_voicemail: "leave_message",
        reason: "Confirm the appointment",
        post_call_action_items: [],
        created_at: "2026-07-29T00:00:00Z",
        updated_at: "2026-07-29T00:00:00Z",
        rate_limit: {
          calls_used: 1,
          calls_remaining: 99,
          calls_limit: 100,
          minutes_used: 0,
          minutes_remaining: 1000,
          minutes_limit: 1000,
        },
      }));
    });
  });

  try {
    const result = await runCli([
      "--api-key", "test-key",
      "--base-url", `http://127.0.0.1:${mock.port}`,
      "--json",
      "phone", "call",
      "-i", "support-bot",
      "--to", "+15551234567",
      "--hosted",
      "--reason", "Confirm the appointment",
      "--on-voicemail", "leave_message",
      "--voicemail-message", "Please call us back.",
      "--outbound-greeting-wait-seconds", "4.5",
    ]);

    assert.ifError(result.error);
    assert.equal(result.stderr, "");
    assert.deepEqual(requests, [
      {
        method: "GET",
        url: "/api/v1/identities/support-bot",
        body: null,
      },
      {
        method: "POST",
        url: "/api/v1/phone/place-call",
        body: {
          from_number: "+15550000001",
          to_number: "+15551234567",
          mode: "hosted_agent",
          reason: "Confirm the appointment",
          origination: "dedicated_number",
          on_voicemail: "leave_message",
          voicemail_message: "Please call us back.",
          outbound_greeting_wait_seconds: 4.5,
        },
      },
    ]);
    const printed = JSON.parse(result.stdout);
    assert.equal(printed.onVoicemail, "leave_message");
    assert.equal(printed.voicemailDetection, "enabled");
  } finally {
    mock.server.close();
  }
});

test("phone call rejects --voicemail-message without --on-voicemail leave_message before any request", async () => {
  const result = await runCli([
    "--api-key", "test-key",
    "--base-url", "http://127.0.0.1:9",
    "phone", "call",
    "-i", "support-bot",
    "--to", "+15551234567",
    "--hosted",
    "--reason", "Confirm the appointment",
    "--voicemail-message", "Please call us back.",
  ]);

  assert.equal(result.error?.code, 1);
  assert.match(result.stderr, /--voicemail-message requires --on-voicemail leave_message\./);
});

test("tool-activity calls the paginated SDK surface and prints the page", async () => {
  const requests = [];
  const mock = await listen((req, res) => {
    requests.push({ method: req.method, url: req.url });
    res.writeHead(200, { "Content-Type": "application/json" });
    if (req.url === "/api/v1/identities/support-bot") {
      res.end(JSON.stringify(IDENTITY));
      return;
    }
    res.end(JSON.stringify({
      items: [{
        id: "11111111-1111-1111-1111-111111111111",
        call_id: "22222222-2222-2222-2222-222222222222",
        tool_name: "send_email",
        status: "succeeded",
        result: { state: "sent" },
        started_at: "2026-07-29T00:00:00Z",
        completed_at: "2026-07-29T00:00:01Z",
      }],
      limit: 2,
      offset: 3,
      has_more: false,
    }));
  });

  try {
    const result = await runCli([
      "--api-key", "test-key",
      "--base-url", `http://127.0.0.1:${mock.port}`,
      "--json",
      "phone", "tool-activity", "22222222-2222-2222-2222-222222222222",
      "-i", "support-bot",
      "--limit", "2",
      "--offset", "3",
    ]);

    assert.ifError(result.error);
    assert.equal(result.stderr, "");
    assert.deepEqual(requests, [
      { method: "GET", url: "/api/v1/identities/support-bot" },
      {
        method: "GET",
        url:
          "/api/v1/phone/calls/22222222-2222-2222-2222-222222222222/tool-invocations"
          + "?limit=2&offset=3",
      },
    ]);
    const page = JSON.parse(result.stdout);
    assert.equal(page.items[0].toolName, "send_email");
    assert.equal(page.limit, 2);
    assert.equal(page.offset, 3);
  } finally {
    mock.server.close();
  }
});

test("authority-mode calls the privileged SDK setter", async () => {
  const requests = [];
  const mock = await listen((req, res) => {
    let body = "";
    req.setEncoding("utf8");
    req.on("data", (chunk) => {
      body += chunk;
    });
    req.on("end", () => {
      requests.push({
        method: req.method,
        url: req.url,
        body: body ? JSON.parse(body) : null,
      });
      res.writeHead(200, { "Content-Type": "application/json" });
      if (req.url === "/api/v1/identities/support-bot") {
        res.end(JSON.stringify(IDENTITY));
        return;
      }
      res.end(JSON.stringify({
        agent_identity_id: IDENTITY.id,
        voice: null,
        model: null,
        effective_voice: "voice-default",
        effective_model: "model-default",
        instructions: null,
        authority_mode: "yolo",
      }));
    });
  });

  try {
    const result = await runCli([
      "--api-key", "test-key",
      "--base-url", `http://127.0.0.1:${mock.port}`,
      "--json",
      "phone", "hosted-agent", "authority-mode", "yolo",
      "-i", "support-bot",
    ]);

    assert.ifError(result.error);
    assert.equal(result.stderr, "");
    assert.deepEqual(requests, [
      {
        method: "GET",
        url: "/api/v1/identities/support-bot",
        body: null,
      },
      {
        method: "PUT",
        url: "/api/v1/phone/hosted-agent-config/authority-mode",
        body: {
          agent_identity_id: IDENTITY.id,
          authority_mode: "yolo",
        },
      },
    ]);
    assert.equal(JSON.parse(result.stdout).authorityMode, "yolo");
  } finally {
    mock.server.close();
  }
});

for (const command of ["get", "refresh"]) {
  for (const [name, phoneNumber, country, state] of [
    ["UK", { ...IDENTITY.phone_number, number: "+447700900123", country: "GB", state: null }, "GB", null],
    ["legacy US", { ...IDENTITY.phone_number, state: "NY" }, "US", "NY"],
    ["no phone", null, null, null],
  ]) {
    test(`identity ${command} preserves ${name} phone metadata`, async () => {
      const mock = await listen((_req, res) => {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ ...IDENTITY, phone_number: phoneNumber }));
      });
      try {
        const result = await runCli([
          "--api-key", "test-key", "--base-url", `http://127.0.0.1:${mock.port}`,
          "--json", "identity", command, "support-bot",
        ]);
        assert.ifError(result.error);
        const output = JSON.parse(result.stdout);
        assert.equal(output.phoneNumber, phoneNumber?.number ?? null);
        assert.equal(output.phoneCountry, country);
        assert.equal(output.phoneState, state);
      } finally {
        mock.server.close();
      }
    });
  }
}

test("text send and list work with a UK identity phone without a state", async () => {
  const requests = [];
  const ukIdentity = {
    ...IDENTITY,
    phone_number: { ...IDENTITY.phone_number, number: "+447700900123", country: "GB", state: null },
  };
  const message = {
    id: "dddd4444-0000-0000-0000-000000000001",
    direction: "inbound",
    local_phone_number: "+447700900123",
    remote_phone_number: "+447700900456",
    text: "Hello",
    type: "sms",
    media: null,
    is_read: false,
    is_blocked: false,
    created_at: "2026-07-29T00:00:00Z",
    updated_at: "2026-07-29T00:00:00Z",
  };
  const mock = await listen(async (req, res) => {
    let body = "";
    for await (const chunk of req) body += chunk;
    requests.push({ method: req.method, url: req.url, body: body ? JSON.parse(body) : null });
    res.writeHead(200, { "Content-Type": "application/json" });
    if (req.method === "POST") {
      res.end(JSON.stringify({ ...message, direction: "outbound", delivery_status: "queued" }));
    } else if (req.url.includes("/texts")) {
      res.end(JSON.stringify([message]));
    } else {
      res.end(JSON.stringify(ukIdentity));
    }
  });
  try {
    const options = ["--api-key", "test-key", "--base-url", `http://127.0.0.1:${mock.port}`, "--json"];
    const sent = await runCli([...options, "text", "send", "-i", "support-bot", "--to", "+447700900456", "--text", "Hello"]);
    assert.ifError(sent.error);
    assert.equal(JSON.parse(sent.stdout).local, "+447700900123");
    assert.equal(JSON.parse(sent.stdout).deliveryStatus, "queued");
    assert.deepEqual(requests.find((request) => request.method === "POST"), {
      method: "POST",
      url: `/api/v1/phone/numbers/${IDENTITY.phone_number.id}/texts`,
      body: { to: "+447700900456", text: "Hello" },
    });
    const received = await runCli([...options, "text", "list", "-i", "support-bot"]);
    assert.ifError(received.error);
    const inbound = JSON.parse(received.stdout)[0];
    assert.equal(inbound.localPhoneNumber, "+447700900123");
    assert.equal(inbound.remotePhoneNumber, "+447700900456");
    assert.equal(inbound.direction, "inbound");
  } finally {
    mock.server.close();
  }
});

test("calls JSON preserves canonical connections without dropping legacy history", async () => {
  const call = JSON.parse(readFileSync(new URL("../../tests/fixtures/phone_call_connections.json", import.meta.url), "utf8"));
  call.origin = "shared_imessage_number";
  call.line_type = "organization_shared";
  const requests = [];
  const mock = await listen((req, res) => {
    requests.push({ method: req.method, url: req.url });
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify(req.url === "/api/v1/identities/support-bot" ? IDENTITY : [call]));
  });
  try {
    const result = await runCli([
      "--api-key", "test-key", "--base-url", `http://127.0.0.1:${mock.port}`, "--json",
      "phone", "calls", "-i", "support-bot",
    ]);
    assert.ifError(result.error);
    assert.equal(result.stderr, "");
    assert.equal(requests.length, 2);
    assert.ok(requests.every(request => request.method === "GET"));
    const calls = JSON.parse(result.stdout);
    assert.equal(calls[0].localPhoneNumber, call.local_phone_number);
    assert.equal(calls[0].lineType, "organization_shared");
    assert.equal(calls[0].connections[2].kind, "conference");
    assert.equal(calls[0].connections[2].status, "connected");
    assert.equal(calls[0].connections[2].connectedAt, "2026-10-09T12:02:03.000Z");
    assert.equal(calls[0].forwardings.length, 1);
    assert.equal(calls[0].forwardings[0].trigger, "incoming_action");
  } finally {
    mock.server.close();
  }
});


test("outbound greeting wait preserves zero and fractional seconds", () => {
  for (const value of ["0", "4.5", "60"]) {
    const result = buildPlaceCallOptions({ identity: "support-bot", to: "+15551234567", hosted: true,
      reason: "Confirm an appointment.", outboundGreetingWaitSeconds: value });
    assert.equal(result.callOptions.outboundGreetingWaitSeconds, Number(value));
  }
  const omitted = buildPlaceCallOptions({ identity: "support-bot", to: "+15551234567", hosted: true,
    reason: "Confirm an appointment." });
  assert.equal(Object.hasOwn(omitted.callOptions, "outboundGreetingWaitSeconds"), false);
});

test("outbound greeting wait rejects invalid values and non-hosted calls", () => {
  for (const value of ["-1", "61", "NaN", "Infinity", "", " ", "hello"]) {
    assert.match(buildPlaceCallOptions({ identity: "support-bot", to: "+15551234567", hosted: true,
      reason: "Confirm an appointment.", outboundGreetingWaitSeconds: value }).error, /0 to 60/);
  }
  assert.match(buildPlaceCallOptions({ identity: "support-bot", to: "+15551234567",
    outboundGreetingWaitSeconds: "0" }).error, /requires --hosted/);
});


test("hosted-agent answer delay accepts whole seconds from 1 to 20", () => {
  for (const value of ["1", "15", "20"]) {
    const result = buildHostedAgentSetOptions({ voice: "warm-voice", answerDelaySeconds: value });
    assert.equal(result.configOptions.answerDelaySeconds, Number(value));
  }
  const omitted = buildHostedAgentSetOptions({ voice: "warm-voice" });
  assert.equal(Object.hasOwn(omitted.configOptions, "answerDelaySeconds"), false);
  const cleared = buildHostedAgentSetOptions({ voice: "warm-voice", clearAnswerDelay: true });
  assert.equal(cleared.configOptions.answerDelaySeconds, null);
});

test("hosted-agent answer delay rejects invalid values and conflicting flags", () => {
  for (const value of ["0", "21", "1.5", "-1", "NaN", "Infinity", "", " ", "hello",
    "1e1", "0x0A", "15.0", "+5", " 15 ", "015"]) {
    assert.match(buildHostedAgentSetOptions({ answerDelaySeconds: value }).error, /1 to 20/);
  }
  assert.match(buildHostedAgentSetOptions({ answerDelaySeconds: "5", clearAnswerDelay: true }).error,
    /mutually exclusive/);
});

test("hosted-agent silence timeout accepts any whole number of minutes from 1", () => {
  for (const value of ["1", "10", "100000"]) {
    const result = buildHostedAgentSetOptions({ silenceTimeoutMinutes: value });
    assert.equal(result.configOptions.silenceTimeoutMinutes, Number(value));
  }
  const omitted = buildHostedAgentSetOptions({ voice: "warm-voice" });
  assert.equal(Object.hasOwn(omitted.configOptions, "silenceTimeoutMinutes"), false);
  const cleared = buildHostedAgentSetOptions({ clearSilenceTimeout: true });
  assert.equal(cleared.configOptions.silenceTimeoutMinutes, null);
  assert.equal(Object.hasOwn(cleared.configOptions, "answerDelaySeconds"), false);
  for (const value of ["0", "1.5", "-1", "NaN", "Infinity", "", " ", "1e1", "0x0A", "+5", "010", "9".repeat(20)]) {
    assert.match(buildHostedAgentSetOptions({ silenceTimeoutMinutes: value }).error, /at least 1/);
  }
  assert.match(buildHostedAgentSetOptions({ silenceTimeoutMinutes: "5", clearSilenceTimeout: true }).error,
    /mutually exclusive/);
});

for (const [name, flags, sent, saved] of [
  ["sets", ["--silence-timeout-minutes", "30"], { silence_timeout_minutes: 30 }, 30],
  ["turns off", ["--clear-silence-timeout"], { silence_timeout_minutes: null }, null],
  ["keeps", [], {}, 45],
]) {
  test(`hosted-agent set ${name} the silence timeout and prints the saved config`, async () => {
    let put;
    const mock = await listen(async (req, res) => {
      let body = "";
      for await (const chunk of req) body += chunk;
      res.writeHead(200, { "Content-Type": "application/json" });
      if (req.url === "/api/v1/identities/support-bot") {
        res.end(JSON.stringify(IDENTITY));
        return;
      }
      put = JSON.parse(body);
      res.end(JSON.stringify({
        agent_identity_id: IDENTITY.id,
        effective_voice: "warm-voice",
        effective_model: "model-default",
        silence_timeout_minutes: saved,
      }));
    });
    try {
      const result = await runCli([
        "--api-key", "test-key", "--base-url", `http://127.0.0.1:${mock.port}`,
        "--json", "phone", "hosted-agent", "set", "-i", "support-bot",
        "--voice", "warm-voice", ...flags,
      ]);
      assert.ifError(result.error);
      assert.deepEqual(put, { agent_identity_id: IDENTITY.id, voice: "warm-voice", ...sent });
      assert.equal(JSON.parse(result.stdout).silenceTimeoutMinutes, saved);
    } finally {
      mock.server.close();
    }
  });
}

for (const [name, flags, sent, saved] of [
  ["sets", ["--answer-delay-seconds", "15"], { answer_delay_seconds: 15 }, 15],
  ["clears", ["--clear-answer-delay"], { answer_delay_seconds: null }, null],
  ["keeps", [], {}, 15],
]) {
  test(`hosted-agent set ${name} the answer delay and prints the saved config`, async () => {
    const requests = [];
    const mock = await listen(async (req, res) => {
      let body = "";
      for await (const chunk of req) body += chunk;
      requests.push({ method: req.method, url: req.url, body: body ? JSON.parse(body) : null });
      res.writeHead(200, { "Content-Type": "application/json" });
      if (req.url === "/api/v1/identities/support-bot") {
        res.end(JSON.stringify(IDENTITY));
        return;
      }
      res.end(JSON.stringify({
        agent_identity_id: IDENTITY.id,
        voice: "warm-voice",
        model: null,
        effective_voice: "warm-voice",
        effective_model: "model-default",
        instructions: null,
        authority_mode: "contact_scoped",
        answer_delay_seconds: saved,
      }));
    });
    try {
      const result = await runCli([
        "--api-key", "test-key", "--base-url", `http://127.0.0.1:${mock.port}`,
        "--json", "phone", "hosted-agent", "set", "-i", "support-bot",
        "--voice", "warm-voice", ...flags,
      ]);
      assert.ifError(result.error);
      assert.equal(result.stderr, "");
      assert.deepEqual(requests, [
        { method: "GET", url: "/api/v1/identities/support-bot", body: null },
        {
          method: "PUT",
          url: "/api/v1/phone/hosted-agent-config",
          body: { agent_identity_id: IDENTITY.id, voice: "warm-voice", ...sent },
        },
      ]);
      assert.equal(JSON.parse(result.stdout).answerDelaySeconds, saved);
    } finally {
      mock.server.close();
    }
  });
}

test("hosted-agent get shows the answer delay and reads a missing one as null", async () => {
  for (const [fields, expected] of [[{ answer_delay_seconds: 15 }, 15], [{}, null]]) {
    const mock = await listen((req, res) => {
      res.writeHead(200, { "Content-Type": "application/json" });
      if (req.url === "/api/v1/identities/support-bot") {
        res.end(JSON.stringify(IDENTITY));
        return;
      }
      res.end(JSON.stringify({
        agent_identity_id: IDENTITY.id,
        voice: null,
        model: null,
        effective_voice: "voice-default",
        effective_model: "model-default",
        instructions: null,
        authority_mode: "contact_scoped",
        ...fields,
      }));
    });
    try {
      const result = await runCli([
        "--api-key", "test-key", "--base-url", `http://127.0.0.1:${mock.port}`,
        "--json", "phone", "hosted-agent", "get", "-i", "support-bot",
      ]);
      assert.ifError(result.error);
      assert.equal(JSON.parse(result.stdout).answerDelaySeconds, expected);
    } finally {
      mock.server.close();
    }
  }
});

test("hosted-agent set rejects an out-of-range answer delay before any request", async () => {
  let hits = 0;
  const mock = await listen((_req, res) => {
    hits += 1;
    res.writeHead(500);
    res.end();
  });
  try {
    const result = await runCli([
      "--api-key", "test-key", "--base-url", `http://127.0.0.1:${mock.port}`,
      "phone", "hosted-agent", "set", "-i", "support-bot", "--answer-delay-seconds", "21",
    ]);
    assert.equal(result.error?.code, 1);
    assert.match(result.stderr, /must be a whole number from 1 to 20/);
    assert.equal(hits, 0);
  } finally {
    mock.server.close();
  }
});


test("buildPlaceCallOptions forwards --caller-id and leaves it off when omitted", () => {
  const given = buildPlaceCallOptions({ identity: "support-bot", to: "+15551234567",
    callerId: "+14155550102" });
  assert.equal(given.callOptions.callerId, "+14155550102");
  const hosted = buildPlaceCallOptions({ identity: "support-bot", to: "+15551234567",
    hosted: true, reason: "Confirm an appointment.", callerId: "+14155550102" });
  assert.equal(hosted.callOptions.callerId, "+14155550102");
  const omitted = buildPlaceCallOptions({ identity: "support-bot", to: "+15551234567" });
  assert.equal(Object.hasOwn(omitted.callOptions, "callerId"), false);
  for (const value of ["", " "]) {
    assert.match(buildPlaceCallOptions({ identity: "support-bot", to: "+15551234567",
      callerId: value }).error, /--caller-id must be a phone number/);
  }
});

test("hosted-agent default caller ID is set, kept when omitted, and cleared", () => {
  const set = buildHostedAgentSetOptions({ voice: "warm-voice", defaultCallerId: "+14155550102" });
  assert.equal(set.configOptions.defaultCallerId, "+14155550102");
  const omitted = buildHostedAgentSetOptions({ voice: "warm-voice" });
  assert.equal(Object.hasOwn(omitted.configOptions, "defaultCallerId"), false);
  const cleared = buildHostedAgentSetOptions({ voice: "warm-voice", clearDefaultCallerId: true });
  assert.equal(cleared.configOptions.defaultCallerId, null);
  // Each kept-when-omitted setting is independent of the other.
  assert.equal(Object.hasOwn(cleared.configOptions, "answerDelaySeconds"), false);
  assert.match(buildHostedAgentSetOptions({ defaultCallerId: "+14155550102",
    clearDefaultCallerId: true }).error, /mutually exclusive/);
  for (const value of ["", " "]) {
    assert.match(buildHostedAgentSetOptions({ defaultCallerId: value }).error,
      /--default-caller-id must be a phone number/);
  }
});

for (const [name, flags, sent, saved] of [
  ["sets", ["--default-caller-id", "+14155550102"], { default_caller_id: "+14155550102" }, "+14155550102"],
  ["clears", ["--clear-default-caller-id"], { default_caller_id: null }, null],
  ["keeps", [], {}, "+14155550102"],
]) {
  test(`hosted-agent set ${name} the default caller ID and prints the saved config`, async () => {
    const requests = [];
    const mock = await listen(async (req, res) => {
      let body = "";
      for await (const chunk of req) body += chunk;
      requests.push({ method: req.method, url: req.url, body: body ? JSON.parse(body) : null });
      res.writeHead(200, { "Content-Type": "application/json" });
      if (req.url === "/api/v1/identities/support-bot") {
        res.end(JSON.stringify(IDENTITY));
        return;
      }
      res.end(JSON.stringify({
        agent_identity_id: IDENTITY.id,
        voice: "warm-voice",
        model: null,
        effective_voice: "warm-voice",
        effective_model: "model-default",
        instructions: null,
        authority_mode: "contact_scoped",
        answer_delay_seconds: null,
        default_caller_id: saved,
      }));
    });
    try {
      const result = await runCli([
        "--api-key", "test-key", "--base-url", `http://127.0.0.1:${mock.port}`,
        "--json", "phone", "hosted-agent", "set", "-i", "support-bot",
        "--voice", "warm-voice", ...flags,
      ]);
      assert.ifError(result.error);
      assert.equal(result.stderr, "");
      assert.deepEqual(requests, [
        { method: "GET", url: "/api/v1/identities/support-bot", body: null },
        {
          method: "PUT",
          url: "/api/v1/phone/hosted-agent-config",
          body: { agent_identity_id: IDENTITY.id, voice: "warm-voice", ...sent },
        },
      ]);
      assert.equal(JSON.parse(result.stdout).defaultCallerId, saved);
    } finally {
      mock.server.close();
    }
  });
}

test("hosted-agent get shows the default caller ID and reads a missing one as null", async () => {
  for (const [fields, expected] of [[{ default_caller_id: "+14155550102" }, "+14155550102"], [{}, null]]) {
    const mock = await listen((req, res) => {
      res.writeHead(200, { "Content-Type": "application/json" });
      if (req.url === "/api/v1/identities/support-bot") {
        res.end(JSON.stringify(IDENTITY));
        return;
      }
      res.end(JSON.stringify({
        agent_identity_id: IDENTITY.id,
        voice: null,
        model: null,
        effective_voice: "voice-default",
        effective_model: "model-default",
        instructions: null,
        authority_mode: "contact_scoped",
        ...fields,
      }));
    });
    try {
      const result = await runCli([
        "--api-key", "test-key", "--base-url", `http://127.0.0.1:${mock.port}`,
        "--json", "phone", "hosted-agent", "get", "-i", "support-bot",
      ]);
      assert.ifError(result.error);
      assert.equal(JSON.parse(result.stdout).defaultCallerId, expected);
    } finally {
      mock.server.close();
    }
  }
});

const PLACED_CALL = {
  id: "22222222-2222-2222-2222-222222222222",
  local_phone_number: "+15550000001",
  remote_phone_number: "+15551234567",
  direction: "outbound",
  status: "initiated",
  client_websocket_url: "wss://agent.example.com/audio",
  use_inkbox_tts: null,
  use_inkbox_stt: null,
  hangup_reason: null,
  started_at: null,
  ended_at: null,
  is_blocked: false,
  origin: "dedicated_number",
  mode: "client_websocket",
  hosted_agent_authority_mode: "contact_scoped",
  voicemail_detection: "enabled",
  on_voicemail: "hang_up",
  reason: null,
  post_call_action_items: [],
  created_at: "2026-07-29T00:00:00Z",
  updated_at: "2026-07-29T00:00:00Z",
  rate_limit: {
    calls_used: 1,
    calls_remaining: 99,
    calls_limit: 100,
    minutes_used: 0,
    minutes_remaining: 1000,
    minutes_limit: 1000,
  },
};

for (const [name, flags, sent, presented] of [
  ["sends --caller-id and prints the presented number", ["--caller-id", "+14155550102"],
    { caller_id: "+14155550102" }, "+14155550102"],
  ["leaves the caller ID off the request when the flag is omitted", [], {}, null],
]) {
  test(`phone call ${name}`, async () => {
    const requests = [];
    const mock = await listen(async (req, res) => {
      let body = "";
      for await (const chunk of req) body += chunk;
      requests.push({ method: req.method, url: req.url, body: body ? JSON.parse(body) : null });
      res.writeHead(200, { "Content-Type": "application/json" });
      if (req.url === "/api/v1/identities/support-bot") {
        res.end(JSON.stringify(IDENTITY));
        return;
      }
      res.end(JSON.stringify(presented === null ? PLACED_CALL : { ...PLACED_CALL, caller_id: presented }));
    });
    try {
      const result = await runCli([
        "--api-key", "test-key", "--base-url", `http://127.0.0.1:${mock.port}`,
        "--json", "phone", "call", "-i", "support-bot", "--to", "+15551234567",
        "--ws-url", "wss://agent.example.com/audio", ...flags,
      ]);
      assert.ifError(result.error);
      assert.equal(result.stderr, "");
      assert.deepEqual(requests.at(-1), {
        method: "POST",
        url: "/api/v1/phone/place-call",
        body: {
          from_number: "+15550000001",
          to_number: "+15551234567",
          client_websocket_url: "wss://agent.example.com/audio",
          mode: "client_websocket",
          origination: "dedicated_number",
          ...sent,
        },
      });
      const printed = JSON.parse(result.stdout);
      assert.equal(printed.callerId, presented);
      // The line the call ran on is still reported as `from`.
      assert.equal(printed.from, "+15550000001");
    } finally {
      mock.server.close();
    }
  });
}

test("phone call forwards --on-screener and prints the persisted value", async () => {
  const requests = [];
  const mock = await listen(async (req, res) => {
    let body = "";
    for await (const chunk of req) body += chunk;
    requests.push({ method: req.method, url: req.url, body: body ? JSON.parse(body) : null });
    res.writeHead(200, { "Content-Type": "application/json" });
    if (req.url === "/api/v1/identities/support-bot") {
      res.end(JSON.stringify(IDENTITY));
      return;
    }
    res.end(JSON.stringify({
      ...PLACED_CALL,
      client_websocket_url: null,
      mode: "hosted_agent",
      reason: "Confirm the appointment",
      on_voicemail: "hang_up",
      on_screener: "hang_up",
    }));
  });
  try {
    const result = await runCli([
      "--api-key", "test-key", "--base-url", `http://127.0.0.1:${mock.port}`,
      "--json", "phone", "call", "-i", "support-bot", "--to", "+15551234567",
      "--hosted", "--reason", "Confirm the appointment",
      "--on-voicemail", "hang_up", "--on-screener", "hang_up",
    ]);
    assert.ifError(result.error);
    assert.equal(result.stderr, "");
    assert.deepEqual(requests.at(-1), {
      method: "POST",
      url: "/api/v1/phone/place-call",
      body: {
        from_number: "+15550000001",
        to_number: "+15551234567",
        mode: "hosted_agent",
        reason: "Confirm the appointment",
        origination: "dedicated_number",
        on_voicemail: "hang_up",
        on_screener: "hang_up",
      },
    });
    const printed = JSON.parse(result.stdout);
    assert.equal(printed.onVoicemail, "hang_up");
    assert.equal(printed.onScreener, "hang_up");
  } finally {
    mock.server.close();
  }
});

test("phone call rejects --no-voicemail-detection with an explicit non-ignore --on-voicemail before any request", async () => {
  const result = await runCli([
    "--api-key", "test-key",
    "--base-url", "http://127.0.0.1:9",
    "phone", "call",
    "-i", "support-bot",
    "--to", "+15551234567",
    "--hosted",
    "--reason", "Confirm the appointment",
    "--on-voicemail", "hang_up",
    "--on-screener", "hang_up",
    "--no-voicemail-detection",
  ]);

  assert.equal(result.error?.code, 1);
  assert.match(
    result.stderr,
    /--on-voicemail hang_up conflicts with --no-voicemail-detection\./,
  );
});

test("buildPlaceCallOptions accepts --no-voicemail-detection with --on-voicemail ignore", () => {
  const result = buildPlaceCallOptions({
    identity: "support-bot",
    to: "+15551234567",
    onVoicemail: "ignore",
    voicemailDetection: false,
  });

  assert.deepEqual(result, {
    callOptions: {
      toNumber: "+15551234567",
      voicemailDetection: "disabled",
      onVoicemail: "ignore",
    },
  });
});

test("phone call rejects --on-screener hang_up without --on-voicemail hang_up before any request", async () => {
  const result = await runCli([
    "--api-key", "test-key",
    "--base-url", "http://127.0.0.1:9",
    "phone", "call",
    "-i", "support-bot",
    "--to", "+15551234567",
    "--hosted",
    "--reason", "Confirm the appointment",
    "--on-screener", "hang_up",
  ]);

  assert.equal(result.error?.code, 1);
  assert.match(result.stderr, /--on-screener hang_up requires --on-voicemail hang_up\./);
});

const TRANSFER_CALL_ID = "22222222-2222-2222-2222-222222222222";

for (const [name, flags, body, key] of [
  ["a number", ["--to", "+14155550123", "--idempotency-key", "retry-1"], { to_number: "+14155550123" }, "retry-1"],
  ["a contact", ["--contact-id", TRANSFER_CALL_ID], { contact_id: TRANSFER_CALL_ID }, undefined],
]) {
  test(`phone transfer sends ${name}`, async () => {
    let sent;
    const mock = await listen(async (req, res) => {
      let raw = "";
      for await (const chunk of req) raw += chunk;
      if (req.url === "/api/v1/identities/support-bot") {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify(IDENTITY));
        return;
      }
      sent = { method: req.method, url: req.url, body: JSON.parse(raw), key: req.headers["idempotency-key"] };
      res.writeHead(202, { "Content-Type": "application/json" });
      res.end(JSON.stringify({
        id: "33333333-3333-4333-8333-333333333333", kind: "handoff", trigger: "agent_tool", status: "requested",
        target_type: "phone", target: "+14155550123", requested_at: "2026-12-28T12:00:00Z",
      }));
    });
    try {
      const result = await runCli([
        "--api-key", "test-key", "--base-url", `http://127.0.0.1:${mock.port}`,
        "--json", "phone", "transfer", TRANSFER_CALL_ID, "-i", "support-bot", ...flags,
      ]);
      assert.ifError(result.error);
      assert.equal(result.stderr, "");
      assert.deepEqual(sent, {
        method: "POST", url: `/api/v1/phone/calls/${TRANSFER_CALL_ID}/transfer`, body, key,
      });
      const printed = JSON.parse(result.stdout);
      assert.equal(printed.status, "requested");
      assert.equal(printed.target, "+14155550123");
    } finally {
      mock.server.close();
    }
  });
}

test("phone transfer requires exactly one destination", async () => {
  const result = await runCli([
    "--api-key", "test-key", "--base-url", "http://127.0.0.1:9",
    "phone", "transfer", TRANSFER_CALL_ID, "-i", "support-bot",
  ]);
  assert.match(result.stderr, /exactly one of --to or --contact-id/);
});

const CALLER_ID_ID = "aaaa1111-0000-0000-0000-000000000030";
const PENDING_CALLER_ID = {
  id: CALLER_ID_ID,
  phone_number: "+14155550102",
  status: "pending",
  verified_at: null,
  code_expires_at: "2026-12-14T12:05:00Z",
  created_at: "2026-12-14T12:00:00Z",
  updated_at: "2026-12-14T12:00:00Z",
};
const VERIFIED_CALLER_ID = {
  ...PENDING_CALLER_ID,
  status: "verified",
  verified_at: "2026-12-14T12:02:00Z",
  code_expires_at: null,
  updated_at: "2026-12-14T12:02:00Z",
};

function callerIdServer(requests) {
  return listen(async (req, res) => {
    let body = "";
    for await (const chunk of req) body += chunk;
    requests.push({ method: req.method, url: req.url, body: body ? JSON.parse(body) : null });
    if (req.method === "DELETE") {
      res.writeHead(204);
      res.end();
      return;
    }
    const base = "/api/v1/phone/caller-ids";
    res.writeHead(req.method === "POST" && req.url === base ? 201 : 200,
      { "Content-Type": "application/json" });
    if (req.method === "GET" && req.url === base) {
      res.end(JSON.stringify({ caller_ids: [VERIFIED_CALLER_ID], limit: 10 }));
    } else if (req.method === "POST" && req.url === base) {
      res.end(JSON.stringify(PENDING_CALLER_ID));
    } else {
      res.end(JSON.stringify(VERIFIED_CALLER_ID));
    }
  });
}

test("caller-id add, verify, get and remove call the caller ID endpoints without an identity", async () => {
  const requests = [];
  const mock = await callerIdServer(requests);
  const args = ["--api-key", "test-key", "--base-url", `http://127.0.0.1:${mock.port}`,
    "--json", "phone", "caller-id"];
  try {
    const added = await runCli([...args, "add", "+14155550102"]);
    assert.ifError(added.error);
    assert.equal(JSON.parse(added.stdout).status, "pending");
    assert.equal(JSON.parse(added.stdout).phoneNumber, "+14155550102");
    assert.ok(JSON.parse(added.stdout).codeExpiresAt);

    const verified = await runCli([...args, "verify", CALLER_ID_ID, "--code", "012345"]);
    assert.ifError(verified.error);
    assert.equal(JSON.parse(verified.stdout).status, "verified");

    const fetched = await runCli([...args, "get", CALLER_ID_ID]);
    assert.ifError(fetched.error);
    assert.equal(JSON.parse(fetched.stdout).id, CALLER_ID_ID);

    const removed = await runCli([...args, "remove", CALLER_ID_ID]);
    assert.ifError(removed.error);
    assert.match(removed.stdout, new RegExp(`Removed caller ID '${CALLER_ID_ID}'`));

    assert.deepEqual(requests, [
      { method: "POST", url: "/api/v1/phone/caller-ids", body: { phone_number: "+14155550102" } },
      { method: "POST", url: `/api/v1/phone/caller-ids/${CALLER_ID_ID}/verify`, body: { code: "012345" } },
      { method: "GET", url: `/api/v1/phone/caller-ids/${CALLER_ID_ID}`, body: null },
      { method: "DELETE", url: `/api/v1/phone/caller-ids/${CALLER_ID_ID}`, body: null },
    ]);
  } finally {
    mock.server.close();
  }
});

test("caller-id list prints the plan limit with the table and the full listing as JSON", async () => {
  const requests = [];
  const mock = await callerIdServer(requests);
  const options = ["--api-key", "test-key", "--base-url", `http://127.0.0.1:${mock.port}`];
  try {
    const table = await runCli([...options, "phone", "caller-id", "list"]);
    assert.ifError(table.error);
    assert.match(table.stdout, /Plan limit: 10/);
    assert.match(table.stdout, /\+14155550102.*verified/);

    const json = await runCli([...options, "--json", "phone", "caller-id", "list"]);
    assert.ifError(json.error);
    const parsed = JSON.parse(json.stdout);
    assert.equal(parsed.limit, 10);
    assert.equal(parsed.callerIds.length, 1);
    assert.equal(parsed.callerIds[0].status, "verified");
    assert.equal(requests.every((request) => request.url === "/api/v1/phone/caller-ids"), true);
  } finally {
    mock.server.close();
  }
});

test("caller-id verify rejects a code that is not 4 to 8 digits before any request", async () => {
  const requests = [];
  const mock = await callerIdServer(requests);
  try {
    for (const code of ["123", "123456789", "12a456", " 123456", "1234.5"]) {
      const result = await runCli([
        "--api-key", "test-key", "--base-url", `http://127.0.0.1:${mock.port}`,
        "phone", "caller-id", "verify", CALLER_ID_ID, "--code", code,
      ]);
      assert.equal(result.error?.code, 1);
      assert.match(result.stderr, /4 to 8 digit code/);
    }
    assert.equal(requests.length, 0);
  } finally {
    mock.server.close();
  }
});

test("caller-id verify surfaces a wrong code as an API error", async () => {
  const mock = await listen((_req, res) => {
    res.writeHead(400, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ detail: {
      error: "caller_id_invalid_code", message: "That code is not correct.", attempts_remaining: 4,
    } }));
  });
  try {
    const result = await runCli([
      "--api-key", "test-key", "--base-url", `http://127.0.0.1:${mock.port}`,
      "phone", "caller-id", "verify", CALLER_ID_ID, "--code", "000000",
    ]);
    assert.ok(result.error);
    assert.equal(result.stdout, "");
    assert.match(result.stderr, /That code is not correct|caller_id_invalid_code/);
  } finally {
    mock.server.close();
  }
});
