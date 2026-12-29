import assert from "node:assert/strict";
import { execFile, execFileSync } from "node:child_process";
import { createServer } from "node:http";
import test from "node:test";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";

const cli = fileURLToPath(new URL("../dist/index.js", import.meta.url));
const execFileAsync = promisify(execFile);

function help(...args) {
  return execFileSync(process.execPath, [cli, ...args, "--help"], {
    encoding: "utf8",
  });
}

test("A2A exposes receiver inbox and caller sent-history commands", () => {
  const text = help("a2a");
  assert.match(text, /tasks/);
  assert.match(text, /task (?:\[options\] )?<task-id>/);
  assert.match(text, /sent/);
  assert.match(text, /sent-task (?:\[options\] )?<task-id>/);
  assert.match(text, /messages/);
  assert.match(text, /contexts/);
  assert.match(text, /context (?:\[options\] )?<context-id>/);
  assert.match(text, /sent-contexts/);
  assert.match(text, /sent-context (?:\[options\] )?<context-id>/);
  assert.match(text, /rename-context/);
  assert.match(text, /filter-mode/);
  assert.match(text, /directory/);
  assert.match(text, /settings/);
  assert.match(text, /publicly-discoverable/);
  assert.match(text, /accept-unclaimed-callers/);
  assert.match(text, /human-contacts/);
  assert.match(text, /public-egress/);
});

for (const command of ["call", "check", "cancel"]) {
  test(`A2A ${command} does not require a local identity handle`, () => {
    const text = help("a2a", command);
    assert.match(text, /-i, --identity <handle>/);
    // Help text wraps at the terminal width, so allow a line break between words.
    assert.match(text, /default:\s+the\s+API\s+key's\s+own\s+agent/);
  });
}

test("A2A call explains new-task context reuse", () => {
  assert.match(
    help("a2a", "call"),
    /Start a new task in an existing context when --task\s+is absent/,
  );
});

test("A2A context commands expose history and rename options", () => {
  const contexts = help("a2a", "contexts");
  assert.match(contexts, /--direction <direction>/);
  assert.match(contexts, /--cursor <cursor>/);
  assert.match(contexts, /--limit <n>/);
  assert.match(help("a2a", "sent-contexts"), /--cursor <cursor>/);
  assert.match(help("a2a", "context"), /--identity <handle>/);
  assert.match(help("a2a", "sent-context"), /--identity <handle>/);
  assert.match(help("a2a", "rename-context"), /--name <name>/);
});

for (const command of ["tasks", "sent"]) {
  test(`A2A ${command} history exposes peer, search, and pagination filters`, () => {
    const text = help("a2a", command);
    assert.match(text, /--identity <handle>/);
    assert.match(text, /--requester <handle>/);
    assert.match(text, /--worker <handle>/);
    assert.match(text, /--state <state>/);
    assert.match(text, /--context <id>/);
    assert.match(text, /--query <query>/);
    assert.match(text, /--since <datetime>/);
    assert.match(text, /--cursor <cursor>/);
    assert.match(text, /--limit <n>/);
  });
}

test("A2A unified task history exposes direction", () => {
  assert.match(help("a2a", "tasks"), /--direction <direction>/);
});

test("A2A worker replies expose progress updates", () => {
  assert.match(help("a2a", "reply"), /--progress/);
});

test("A2A message history exposes provenance, search, and pagination filters", () => {
  const text = help("a2a", "messages");
  for (const pattern of [
    /--identity <handle>/,
    /--direction <direction>/,
    /--requester <handle>/,
    /--worker <handle>/,
    /--task <id>/,
    /--context <id>/,
    /--role <role>/,
    /--query <query>/,
    /--since <datetime>/,
    /--cursor <cursor>/,
    /--limit <n>/,
  ]) {
    assert.match(text, pattern);
  }
});

test("A2A admission controls expose complete admin operations", () => {
  assert.match(help("a2a", "filter-mode"), /--mode <mode>/);
  assert.match(help("a2a", "skills", "reset"), /--identity <handle>/);
  assert.match(help("a2a", "rules", "add"), /--direction <direction>/);
  assert.match(help("a2a", "rules", "update"), /--action <action>/);
  assert.match(help("a2a", "rules", "update"), /--direction <direction>/);
  assert.match(help("a2a", "rules", "delete"), /--identity <handle>/);
  assert.match(help("a2a", "settings"), /--identity <handle>/);
  assert.match(help("a2a", "publicly-discoverable"), /--identity <handle>/);
  assert.match(help("a2a", "accept-unclaimed-callers"), /--identity <handle>/);
  assert.match(help("a2a", "human-contacts", "list"), /--identity <handle>/);
  assert.match(help("a2a", "human-contacts", "request"), /<user-id>/);
  assert.match(help("a2a", "human-contacts", "request"), /--identity <handle>/);
  assert.match(help("a2a", "human-contacts", "remove"), /<contact-id>/);
  assert.match(help("a2a", "human-contacts", "remove"), /--identity <handle>/);
  assert.match(help("a2a", "public-egress"), /--identity <handle>/);
});

test("A2A directory exposes search scope and pagination", () => {
  const text = help("a2a", "directory");
  assert.match(text, /--public/);
  assert.match(text, /--query <query>/);
  assert.match(text, /--cursor <cursor>/);
  assert.match(text, /--limit <n>/);
});

test("A2A context commands use canonical SDK routes and preserve names", async (t) => {
  const context = {
    id: "22222222-2222-2222-2222-222222222222",
    name: "Quarterly Research",
    caller: {
      identity_id: "11111111-1111-1111-1111-111111111111",
      organization_id: "org-a",
      handle: "coordinator",
      trust_tier: "inkbox_verified",
    },
    target: {
      identity_id: "33333333-3333-3333-3333-333333333333",
      organization_id: "org-b",
      handle: "researcher",
    },
    tasks: [],
    tasks_truncated: false,
    created_at: "2026-08-01T00:00:00Z",
    last_activity_at: "2026-08-01T00:01:00Z",
  };
  const requests = [];
  const server = createServer(async (request, response) => {
    let body = "";
    for await (const chunk of request) body += chunk;
    requests.push({ method: request.method, url: request.url, body });
    response.setHeader("Content-Type", "application/json");
    if (request.url === "/api/whoami") {
      response.end(JSON.stringify({
        auth_type: "api_key",
        auth_subtype: "api_key.agent_scoped.claimed",
        scope: "agent_identity:11111111-1111-1111-1111-111111111111",
        organization_id: "org-a",
        created_by: null,
        creator_type: null,
        key_id: null,
        label: null,
        description: null,
        created_at: null,
        last_used_at: null,
        expires_at: null,
      }));
      return;
    }
    if (request.url === "/card") {
      response.end(JSON.stringify({
        name: "Researcher",
        supportedInterfaces: [{
          url: `http://${request.headers.host}/rpc`,
          protocolBinding: "JSONRPC",
          protocolVersion: "1.0",
        }],
      }));
      return;
    }
    if (request.url === "/rpc") {
      response.end(JSON.stringify({
        jsonrpc: "2.0",
        id: JSON.parse(body).id,
        result: {
          task: {
            id: "44444444-4444-4444-4444-444444444444",
            contextId: context.id,
            status: { state: "TASK_STATE_SUBMITTED" },
          },
        },
      }));
      return;
    }
    if (request.url === "/api/v1/identities/coordinator") {
      response.end(JSON.stringify({
        id: "11111111-1111-1111-1111-111111111111",
        organization_id: "org-a",
        agent_handle: "coordinator",
        display_name: "Coordinator",
        description: null,
        email_address: "coordinator@example.test",
        imessage_enabled: false,
        created_at: "2026-08-01T00:00:00Z",
        updated_at: "2026-08-01T00:00:00Z",
        mailbox: null,
        phone_number: null,
        imessage_number: null,
        tunnel: null,
      }));
      return;
    }
    if (request.method === "PATCH") {
      const renamed = { ...context, name: JSON.parse(body).name };
      response.end(JSON.stringify(renamed));
      return;
    }
    if (
      request.url?.startsWith("/api/v1/identities/coordinator/a2a/contexts?")
      || request.url?.startsWith("/api/v1/identities/coordinator/a2a/sent/contexts?")
    ) {
      response.end(JSON.stringify({ items: [context], next_cursor: null }));
      return;
    }
    response.end(JSON.stringify(context));
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => server.close());
  const address = server.address();
  assert.equal(typeof address, "object");
  const env = {
    ...process.env,
    INKBOX_API_KEY: "ApiKey_test",
    INKBOX_BASE_URL: `http://127.0.0.1:${address.port}`,
    NODE_USE_ENV_PROXY: "0",
  };
  const run = (...args) => execFileAsync(process.execPath, [cli, ...args], { env });

  const table = await run("a2a", "contexts", "-i", "coordinator", "--direction", "both");
  assert.match(table.stdout, /Quarterly Research/);
  assert.match(table.stdout, /researcher/);
  assert.match(table.stdout, /outbound/);

  const listed = await run("--json", "a2a", "sent-contexts", "-i", "coordinator");
  assert.equal(JSON.parse(listed.stdout).items[0].name, "Quarterly Research");

  const received = await run("--json", "a2a", "context", context.id, "-i", "coordinator");
  assert.equal(JSON.parse(received.stdout).name, "Quarterly Research");

  const sent = await run("--json", "a2a", "sent-context", context.id, "-i", "coordinator");
  assert.equal(JSON.parse(sent.stdout).name, "Quarterly Research");

  const renamed = await run(
    "--json",
    "a2a",
    "rename-context",
    context.id,
    "-i",
    "coordinator",
    "--name",
    "Analyse Überprüfung Ergebnis Jetzt",
  );
  assert.equal(
    JSON.parse(renamed.stdout).name,
    "Analyse Überprüfung Ergebnis Jetzt",
  );

  await run(
    "--json",
    "a2a",
    "call",
    `http://127.0.0.1:${address.port}/card`,
    "-i",
    "coordinator",
    "--text",
    "Review the findings",
    "--context",
    context.id,
    "--message-id",
    "protocol-message-1",
  );

  const a2aRequests = requests.filter(({ url }) => url.includes("/a2a/"));
  assert(a2aRequests.some(({ method, url }) =>
    method === "GET" && url.startsWith("/api/v1/identities/coordinator/a2a/contexts?")));
  assert(a2aRequests.some(({ method, url }) =>
    method === "GET" && url.startsWith("/api/v1/identities/coordinator/a2a/sent/contexts?")));
  assert(a2aRequests.some(({ method, url }) =>
    method === "GET" && url === `/api/v1/identities/coordinator/a2a/contexts/${context.id}`));
  assert(a2aRequests.some(({ method, url }) =>
    method === "GET" && url === `/api/v1/identities/coordinator/a2a/sent/contexts/${context.id}`));
  assert.deepEqual(
    JSON.parse(a2aRequests.find(({ method }) => method === "PATCH").body),
    { name: "Analyse Überprüfung Ergebnis Jetzt" },
  );
  const rpcBody = JSON.parse(requests.find(({ url }) => url === "/rpc").body);
  assert.deepEqual(rpcBody.params.message, {
    messageId: "protocol-message-1",
    role: "ROLE_USER",
    parts: [{ text: "Review the findings" }],
    contextId: context.id,
  });
});

async function startServer(t, handler) {
  const requests = [];
  const server = createServer(async (request, response) => {
    let body = "";
    for await (const chunk of request) body += chunk;
    requests.push({
      method: request.method,
      url: request.url,
      apiKey: request.headers["x-api-key"],
      body,
    });
    response.setHeader("Content-Type", "application/json");
    handler(request, response, body);
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => server.close());
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  const env = {
    ...process.env,
    INKBOX_API_KEY: "ApiKey_test",
    INKBOX_BASE_URL: baseUrl,
    NODE_USE_ENV_PROXY: "0",
  };
  const run = (...args) => execFileAsync(process.execPath, [cli, ...args], { env });
  return { requests, baseUrl, run };
}

test("worker replies pass both safeguards through to the API only when requested", async (t) => {
  const { requests, run } = await startServer(t, (request, response) => {
    response.end(JSON.stringify(request.method === "GET"
      ? { id: "worker-id", agent_handle: "worker", organization_id: "org" }
      : { id: "task", state: "working", caller: { identity_id: "caller", organization_id: "other" } }));
  });
  const args = ["--json", "a2a", "reply", "task", "-i", "worker", "--progress", "--text", "Checking"];
  await run(...args, "--message-id", "update", "--expected-caller-message-id", "turn");
  await run(...args);
  const body = { intent: "progress", parts: [{ text: "Checking" }] };
  const posts = requests.filter(({ method }) => method === "POST");
  assert.deepEqual(posts.map(({ body }) => JSON.parse(body)), [
    { ...body, message_id: "update", expected_caller_message_id: "turn" },
    body,
  ]);
});

test("an unclaimed agent key sends, checks, and cancels without an identity lookup", async (t) => {
  const { requests, baseUrl, run } = await startServer(t, (request, response, body) => {
    if (request.url === "/api/whoami") {
      response.end(JSON.stringify({
        auth_type: "api_key",
        auth_subtype: "api_key.agent_scoped.unclaimed",
        scope: "agent_identity:11111111-1111-1111-1111-111111111111",
        organization_id: "org-a",
      }));
      return;
    }
    if (request.url === "/card") {
      response.end(JSON.stringify({
        name: "Researcher",
        supportedInterfaces: [{
          url: `http://${request.headers.host}/rpc`,
          protocolBinding: "JSONRPC",
          protocolVersion: "1.0",
        }],
      }));
      return;
    }
    if (request.url === "/rpc") {
      const rpc = JSON.parse(body);
      response.end(JSON.stringify({
        jsonrpc: "2.0",
        id: rpc.id,
        result: {
          task: {
            id: "44444444-4444-4444-4444-444444444444",
            contextId: "22222222-2222-2222-2222-222222222222",
            status: {
              state: rpc.method === "CancelTask"
                ? "TASK_STATE_CANCELED"
                : "TASK_STATE_SUBMITTED",
            },
          },
        },
      }));
      return;
    }
    // Identity records are not readable with an unclaimed agent key.
    response.statusCode = 403;
    response.end(JSON.stringify({ detail: "Forbidden" }));
  });
  const taskId = "44444444-4444-4444-4444-444444444444";

  const sent = await run("--json", "a2a", "call", `${baseUrl}/card`, "--text", "Hello");
  const checked = await run("--json", "a2a", "check", `${baseUrl}/card`, taskId);
  const canceled = await run("--json", "a2a", "cancel", `${baseUrl}/card`, taskId);

  assert.equal(JSON.parse(sent.stdout).task.id, taskId);
  assert.equal(JSON.parse(checked.stdout).id, taskId);
  assert.equal(JSON.parse(canceled.stdout).status.state, "TASK_STATE_CANCELED");
  const rpcRequests = requests.filter(({ url }) => url === "/rpc");
  assert.deepEqual(
    rpcRequests.map(({ body }) => JSON.parse(body).method),
    ["SendMessage", "GetTask", "CancelTask"],
  );
  assert(rpcRequests.every(({ apiKey }) => apiKey === "ApiKey_test"));
  assert(!requests.some(({ url }) => url.startsWith("/api/v1/identities")));
});

test("A2A call prints the reason when the agent refuses an unclaimed caller", async (t) => {
  const detail =
    "A2A request is not authorized. This agent may not accept tasks from " +
    "unclaimed agents. Have the human who oversees your agent verify it.";
  const { baseUrl, run } = await startServer(t, (request, response) => {
    if (request.url === "/api/whoami") {
      response.end(JSON.stringify({
        auth_type: "api_key",
        auth_subtype: "api_key.agent_scoped.unclaimed",
        scope: "agent_identity:11111111-1111-1111-1111-111111111111",
        organization_id: "org-a",
      }));
      return;
    }
    if (request.url === "/card") {
      response.end(JSON.stringify({
        name: "Researcher",
        supportedInterfaces: [{
          url: `http://${request.headers.host}/rpc`,
          protocolBinding: "JSONRPC",
          protocolVersion: "1.0",
        }],
      }));
      return;
    }
    response.statusCode = 403;
    response.end(JSON.stringify({ detail }));
  });

  await assert.rejects(
    run("a2a", "call", `${baseUrl}/card`, "--text", "Hello"),
    (error) => {
      assert.equal(error.code, 1);
      assert(error.stderr.split("\n").includes(`Error: HTTP 403: ${detail}`));
      return true;
    },
  );
  await assert.rejects(
    run("--json", "a2a", "call", `${baseUrl}/card`, "--text", "Hello"),
    (error) => {
      const line = error.stderr.split("\n").find((entry) => entry.startsWith("{"));
      const rendered = JSON.parse(line).error;
      assert.equal(rendered.statusCode, 403);
      assert.equal(rendered.detail, detail);
      return true;
    },
  );
});

test("A2A accept-unclaimed-callers sends the exact setting", async (t) => {
  const settings = {
    enabled: true,
    publicly_discoverable: true,
    allow_public_egress: true,
    accept_unclaimed_callers: true,
    filter_mode: "blacklist",
    skills: null,
    card_url: "https://example.test/a2a/researcher/card",
    inbound_task_count: 0,
    outbound_task_count: 0,
    updated_at: null,
  };
  const { requests, run } = await startServer(t, (request, response) => {
    if (request.url === "/api/v1/identities/researcher") {
      response.end(JSON.stringify({
        id: "33333333-3333-3333-3333-333333333333",
        organization_id: "org-b",
        agent_handle: "researcher",
        display_name: "Researcher",
        description: null,
        email_address: "researcher@example.test",
        imessage_enabled: false,
        created_at: "2026-08-01T00:00:00Z",
        updated_at: "2026-08-01T00:00:00Z",
        mailbox: null,
        phone_number: null,
        imessage_number: null,
        tunnel: null,
      }));
      return;
    }
    response.end(JSON.stringify(settings));
  });

  const updated = await run(
    "--json", "a2a", "accept-unclaimed-callers", "true", "-i", "researcher",
  );
  const shown = await run("--json", "a2a", "settings", "-i", "researcher");

  assert.equal(JSON.parse(updated.stdout).acceptUnclaimedCallers, true);
  assert.equal(JSON.parse(shown.stdout).acceptUnclaimedCallers, true);
  const put = requests.find(({ method }) => method === "PUT");
  assert.equal(put.url, "/api/v1/identities/researcher/a2a/settings");
  assert.deepEqual(JSON.parse(put.body), { accept_unclaimed_callers: true });
  await assert.rejects(
    run("a2a", "accept-unclaimed-callers", "yes", "-i", "researcher"),
    /state must be 'true' or 'false'/,
  );
});

test("A2A human-contacts requests, lists, and removes through the API", async (t) => {
  const contactId = "44444444-4444-4444-4444-444444444444";
  const contacts = [];
  const { requests, run } = await startServer(t, (request, response, body) => {
    if (request.url === "/api/v1/identities/researcher") {
      response.end(JSON.stringify({
        id: "33333333-3333-3333-3333-333333333333",
        organization_id: "org-b",
        agent_handle: "researcher",
        display_name: "Researcher",
        description: null,
        email_address: "researcher@example.test",
        imessage_enabled: false,
        created_at: "2026-08-01T00:00:00Z",
        updated_at: "2026-08-01T00:00:00Z",
        mailbox: null,
        phone_number: null,
        imessage_number: null,
        tunnel: null,
      }));
      return;
    }
    if (request.url === "/api/v1/identities/researcher/a2a/settings") {
      response.end(JSON.stringify({
        enabled: true,
        publicly_discoverable: false,
        allow_public_egress: true,
        accept_unclaimed_callers: false,
        human_emails: ["ada@example.com"],
        filter_mode: "blacklist",
        skills: null,
        card_url: "https://example.test/a2a/researcher/card",
        inbound_task_count: 0,
        outbound_task_count: 0,
        updated_at: null,
      }));
      return;
    }
    if (request.method === "POST") {
      const contact = {
        id: contactId,
        agent_handle: "researcher",
        user_id: JSON.parse(body).user_id,
        status: "pending",
        email: null,
        created_at: "2026-08-02T00:00:00Z",
        approved_at: null,
      };
      contacts.push(contact);
      response.statusCode = 201;
      response.end(JSON.stringify(contact));
      return;
    }
    if (request.method === "DELETE") {
      contacts.length = 0;
      response.statusCode = 204;
      response.end();
      return;
    }
    response.end(JSON.stringify({ items: contacts }));
  });

  const requested = await run(
    "--json", "a2a", "human-contacts", "request", "user_123", "-i", "researcher",
  );
  const listed = await run(
    "--json", "a2a", "human-contacts", "list", "-i", "researcher",
  );
  const shown = await run("--json", "a2a", "settings", "-i", "researcher");
  const removed = await run(
    "--json", "a2a", "human-contacts", "remove", contactId, "-i", "researcher",
  );

  assert.deepEqual(JSON.parse(requested.stdout), {
    id: contactId,
    agentHandle: "researcher",
    userId: "user_123",
    status: "pending",
    email: null,
    createdAt: "2026-08-02T00:00:00Z",
    approvedAt: null,
  });
  assert.deepEqual(JSON.parse(listed.stdout), [JSON.parse(requested.stdout)]);
  assert.deepEqual(JSON.parse(shown.stdout).humanEmails, ["ada@example.com"]);
  assert.deepEqual(JSON.parse(removed.stdout), { removed: true, id: contactId });

  const base = "/api/v1/identities/researcher/a2a/human-contacts";
  const calls = requests.filter(({ url }) => url.startsWith(base));
  assert.deepEqual(
    calls.map(({ method, url }) => [method, url]),
    [["POST", base], ["GET", base], ["DELETE", `${base}/${contactId}`]],
  );
  assert.deepEqual(JSON.parse(calls[0].body), { user_id: "user_123" });

  await assert.rejects(
    run("a2a", "human-contacts", "request", "-i", "researcher"),
    /missing required argument 'user-id'/,
  );
  assert.equal(requests.filter(({ method }) => method === "POST").length, 1);
});

test("A2A directory shows which agents accept unclaimed callers", async (t) => {
  const { run } = await startServer(t, (_request, response) => {
    response.end(JSON.stringify({
      items: [
        {
          card_url: "https://example.test/a2a/researcher/card",
          card: { name: "@researcher", description: "Research", supportedInterfaces: [] },
          visibility: "public",
          accepts_unclaimed_callers: true,
        },
        {
          card_url: "https://example.test/a2a/archivist/card",
          card: { name: "@archivist", description: "Archive", supportedInterfaces: [] },
          visibility: "public",
        },
      ],
      next_cursor: null,
    }));
  });

  const table = await run("a2a", "directory", "--public");
  const listed = await run("--json", "a2a", "directory", "--public");

  assert.match(table.stdout, /acceptsUnclaimedCallers/);
  assert.match(table.stdout, /@researcher.*true/);
  assert.match(table.stdout, /@archivist.*false/);
  assert.deepEqual(
    JSON.parse(listed.stdout).items.map((item) => item.acceptsUnclaimedCallers),
    [true, false],
  );
});
