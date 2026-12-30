import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import http from "node:http";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const cli = fileURLToPath(new URL("../dist/index.js", import.meta.url));
const config = {mode: "inkbox", identity_id: "identity", state: "ready", generation: 2, applied_generation: 2, default_model: "gpt-6-luna"};

test("provider harness configuration retains the saved key and bills Claude models to Inkbox", async () => {
  await withApi(async (run, requests) => {
    for (const [harness, model] of [["claude_code","claude-sonnet-5-5"],["deepseek","deepseek-v4-pro"],["opencode","claude-fable-5-2"],["openclaw","deepseek-flash"]]) {
      const result = await run(["configure","example","--expected-generation","0","--harness",harness,"--default-model",model,"--model-key","saved-key"]);
      assert.ifError(result.error);
      assert.deepEqual(requests.at(-1).body, {expected_generation:0,harness,default_model:model,credential_binding_id:"saved-key"});
    }
    assert.ifError((await run(["configure","example","--expected-generation","0","--harness","claude_code","--default-model","claude-sonnet-5-5","--credits"])).error);
    assert.deepEqual(requests.at(-1).body, {expected_generation:0,harness:"claude_code",default_model:"claude-sonnet-5-5",credential_binding_id:null});
    assert.equal(requests.length,5);
  });
});

async function withApi(action, response = () => config) {
  const requests = [];
  const server = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    requests.push({method: req.method, path: req.url, body: chunks.length ? JSON.parse(Buffer.concat(chunks)) : null});
    const out = response(req);
    res.writeHead(out?.status ?? 200, {"content-type": "application/json"});
    res.end(JSON.stringify(out?.status ? out.body : out));
  });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  const run = (args, json = true) => new Promise(resolve => execFile(process.execPath,
    [cli, "--api-key", "test-key", "--base-url", `http://127.0.0.1:${server.address().port}`, ...(json ? ["--json"] : []), "identity", "hosting", ...args],
    {timeout: 15000, env: {...process.env, NODE_USE_ENV_PROXY: "0"}},
    (error, stdout, stderr) => resolve({error, stdout, stderr})));
  try { await action(run, requests); }
  finally { await new Promise(resolve => server.close(resolve)); }
}

test("hosting configuration preserves empty triggers and explicit model credits", async () => {
  await withApi(async (run, requests) => {
    const result = await run(["configure", "example", "--expected-generation", "1", "--events", "", "--credits"]);
    assert.ifError(result.error);
    assert.deepEqual(requests, [{method: "PUT", path: "/api/v1/identities/example/hosting", body: {
      expected_generation: 1, trigger_events: [], credential_binding_id: null,
    }}]);
    assert.equal(JSON.parse(result.stdout).generation, 2);
  });
});

test("chat rename patches the selected conversation", async () => {
  await withApi(async (run, requests) => {
    const result = await run(["chat", "rename", "example", "conversation", "--title", "Inbox review", "--idempotency-key", "rename-once"]);
    assert.ifError(result.error);
    assert.deepEqual(requests, [{method: "PATCH", path: "/api/v1/identities/example/hosting/chat/conversations/conversation", body: {title: "Inbox review"}}]);
  });
});

test("manual pause and resume require an intent key and call the matching action once", async () => {
  const keys = [];
  await withApi(async (run, requests) => {
    for (const action of ["pause", "resume"]) {
      assert.ok((await run(["workspace", action, "example"])).error);
      assert.ifError((await run(["workspace", action, "example", "--idempotency-key", `${action}-once`])).error);
    }
    assert.deepEqual(keys, ["pause-once", "resume-once"]);
    assert.deepEqual(requests, ["pause", "resume"].map(action => ({
      method: "POST", path: `/api/v1/identities/example/hosting/workspace/actions/${action}`, body: {},
    })));
  }, req => { keys.push(req.headers["idempotency-key"]); return { operation_id: "operation" }; });
});

test("workspace resize forwards version and size without implicitly starting or stopping", async () => {
  await withApi(async (run, requests) => {
    const args = ["workspace", "resize", "example", "--shape", "v1-cpu2-ram8gb", "--expected-version", "4", "--idempotency-key", "resize-once"];
    assert.ifError((await run(args)).error);
    assert.deepEqual(requests, [{method:"POST",path:"/api/v1/identities/example/hosting/workspace/resize",body:{shape_id:"v1-cpu2-ram8gb",expected_version:4}}]);
    assert.ok((await run([...args, "--disk-bytes", "-1"])).error);
    assert.equal(requests.length, 1);
  }, () => ({operation_id:"operation",version:5,snapshot_id:null}));
});

test("initial hosting shape is sent without the legacy size alias", async () => {
  await withApi(async (run, requests) => {
    const args = ["configure", "example", "--expected-generation", "0", "--shape", "v1-cpu2-ram8gb"];
    assert.ifError((await run(args)).error);
    assert.deepEqual(requests[0].body, {expected_generation:0,shape_id:"v1-cpu2-ram8gb"});
    assert.ok((await run([...args,"--size","medium"])).error);
    assert.equal(requests.length,1);
  });
});

test("removing hosting sends the generation and preserves omitted configuration", async () => {
  await withApi(async (run, requests) => {
    const result = await run(["remove", "example", "--expected-generation", "2"]);
    assert.ifError(result.error);
    assert.deepEqual(requests[0].body, {expected_generation: 2, enabled: false});
  });
});

test("conflicting hosting options and invalid generations fail before a request", async () => {
  await withApi(async (run, requests) => {
    for (const args of [
      ["--expected-generation", "1", "--events", "mail.received", "--default-events"],
      ["--expected-generation", "1", "--model-key", "saved-key", "--credits"],
      ["--expected-generation", "0", "--model-key", ""],
      ["--expected-generation", "-1"],
      ["--expected-generation", "9007199254740992"],
      ["--expected-generation", "1", "--idle-seconds", "59"],
      ["--expected-generation", "1", "--idle-seconds", "600"],
      ["--expected-generation", "1", "--idle-seconds", "120"],
      ["--expected-generation", "1", "--size", "small"],
      ["--expected-generation", "1", "--size", "large"],
      ["--expected-generation", "1", "--idle-seconds", "301"],
      ["--expected-generation", "1", "--idle-seconds", "86400"],
      ["--expected-generation", "1", "--always-on", "--idle-stop"],
      ["--expected-generation", "1", "--default-model", "upstream/id"],
    ]) {
      const result = await run(["configure", "example", ...args]);
      assert.ok(result.error);
    }
    assert.equal(requests.length, 0);
  });
});

test("hosting accepts only supported idle choices and preserves the default model", async () => {
  await withApi(async (run, requests) => {
    for (const seconds of [60, 180, 300]) {
      const result = await run(["configure", "example", "--expected-generation", "1", "--idle-seconds", String(seconds), "--idle-stop", "--default-model", "gpt-6-luna"]);
      assert.ifError(result.error);
      assert.deepEqual(requests.at(-1).body, {expected_generation:1,idle_timeout_seconds:seconds,idle_stop_enabled:true,default_model:"gpt-6-luna"});
      assert.equal(JSON.parse(result.stdout).defaultModel, "gpt-6-luna");
    }
    const result = await run(["get", "example"]);
    assert.ifError(result.error);
    assert.equal(JSON.parse(result.stdout).defaultModel, "gpt-6-luna");
  });
});

test("chat permissions persists the selected mode and rejects unknown modes", async () => {
  await withApi(async (run, requests) => {
    const result = await run(["chat", "permissions", "example", "conversation", "--mode", "yolo", "--idempotency-key", "mode-once"]);
    assert.ifError(result.error);
    assert.deepEqual(requests, [{method: "PATCH", path: "/api/v1/identities/example/hosting/chat/conversations/conversation", body: {permission_mode: "yolo"}}]);
    const invalid = await run(["chat", "permissions", "example", "conversation", "--mode", "always", "--idempotency-key", "mode-twice"]);
    assert.ok(invalid.error);
    assert.equal(requests.length, 1);
  });
});

for (const [args, endpoint] of [[['chat', 'list'], 'chat/conversations'], [['workspace', 'terminals'], 'workspace/terminals'], [['workspace', 'schedules'], 'workspace/schedules']]) {
  test(`${args.join(' ')} forwards cursor and page size`, async () => {
    await withApi(async (run, requests) => {
      assert.ifError((await run([...args, 'example', '--after', 'next-page', '--limit', '20'])).error);
      const url = new URL(requests[0].path, 'https://example.test');
      assert.equal(url.pathname, `/api/v1/identities/example/hosting/${endpoint}`);
      assert.equal(url.searchParams.get('after'), 'next-page');
      assert.equal(url.searchParams.get('limit'), '20');
      for (const limit of ['0', '-1', '101', '1.5', 'abc', '9007199254740992']) {
        assert.ok((await run([...args, 'example', '--limit', limit])).error);
      }
      assert.equal(requests.length, 1);
    });
  });
}


test("schedule history pages through runs and chat messages select their output", async () => {
  await withApi(async (run, requests) => {
    const history = ["workspace", "schedule-history", "example", "job"];
    const messages = ["chat", "messages", "example", "conversation"];
    const first = await run(history);
    assert.ifError(first.error);
    const { next_cursor, items } = JSON.parse(first.stdout);
    assert.ifError((await run([...history, "--after", next_cursor, "--limit", "20"])).error);
    assert.ifError((await run([...messages, "--turn-id", items[0].turn_id, "--after", "page", "--snapshot", "snap", "--limit", "10"])).error);
    assert.ifError((await run([...messages, "--message-id", "msg"])).error);
    assert.ok((await run([...history, "--limit", "101"])).error);
    assert.ok((await run([...messages, "--limit", "0"])).error);
    const urls = requests.map(r => new URL(r.path, "https://example.test"));
    assert.equal(urls.length, 4);
    assert.equal(urls[1].pathname, "/api/v1/identities/example/hosting/workspace/schedules/job/occurrences");
    assert.deepEqual(Object.fromEntries(urls[1].searchParams), {after: "older", limit: "20"});
    assert.deepEqual(Object.fromEntries(urls[2].searchParams), {turn_id: "turn", after: "page", snapshot: "snap", limit: "10"});
    assert.deepEqual(Object.fromEntries(urls[3].searchParams), {message_id: "msg", limit: "50"});
  }, () => ({items: [{turn_id: "turn"}], next_cursor: "older"}));
});

test("chat list forwards origin and rejects unknown origins", async () => {
  await withApi(async (run, requests) => {
    assert.ifError((await run(['chat', 'list', 'example', '--origin', 'chat'])).error);
    assert.equal(new URL(requests[0].path, 'https://example.test').searchParams.get('origin'), 'chat');
    assert.ok((await run(['chat', 'list', 'example', '--origin', 'invalid'])).error);
    assert.equal(requests.length, 1);
  });
});


test("schedule list exposes its cursor in both output modes and retrieves paused jobs beyond page one", async () => {
  const cursor = "page2+/=";
  await withApi(async (run, requests) => {
    const args = ["workspace", "schedules", "example"];
    const help = await run([...args, "--help"]);
    assert.ifError(help.error);
    assert.match(help.stdout, /--after <cursor>/);
    assert.match(help.stdout, /next_cursor/);
    assert.match(help.stdout, /--limit <count>/);
    assert.equal(requests.length, 0);
    const first = await run(args);
    assert.ifError(first.error);
    const page = JSON.parse(first.stdout);
    assert.equal(page.items.length, 50);
    assert.equal(page.next_cursor, cursor);
    const initialUrl = new URL(requests[0].path, "https://example.test");
    assert.equal(initialUrl.searchParams.get("limit"), "50");
    assert.equal(initialUrl.searchParams.has("after"), false);
    const human = await run(args, false);
    assert.ifError(human.error);
    assert.match(human.stdout, /next_cursor\s+page2\+\/=/);
    const next = await run([...args, "--after", page.next_cursor, "--limit", "100"]);
    assert.ifError(next.error);
    assert.deepEqual(JSON.parse(next.stdout), {items: [{id: "job51", enabled: false}], next_cursor: null});
    const nextUrl = new URL(requests.at(-1).path, "https://example.test");
    assert.equal(nextUrl.searchParams.get("after"), cursor);
    assert.equal(nextUrl.searchParams.get("limit"), "100");
    assert.ifError((await run([...args, "--limit", "1"])).error);
    assert.equal(new URL(requests.at(-1).path, "https://example.test").searchParams.get("limit"), "1");
  }, req => new URL(req.url, "https://example.test").searchParams.get("after") === cursor
    ? {items: [{id: "job51", enabled: false}], next_cursor: null}
    : {items: Array.from({length: 50}, (_, i) => ({id: `job${i + 1}`, enabled: false})), next_cursor: cursor});
});


test("chat upload accepts the 5 MB contract boundary and rejects one byte over before HTTP", async () => {
  const directory = await mkdtemp(join(tmpdir(), "inkbox-upload-"));
  const path = join(directory, "attachment.bin");
  try {
    await withApi(async (run, requests) => {
      for (const size of [300_000, 5_000_000]) {
        const data = Buffer.alloc(size, 0xa5);
        await writeFile(path, data);
        const result = await run(["chat", "upload", "example", path, "--name", "attachment.bin", "--idempotency-key", `upload-${size}`]);
        assert.ifError(result.error);
        const request = requests.at(-1);
        assert.equal(request.method, "POST");
        assert.equal(request.path, "/api/v1/identities/example/hosting/chat/files");
        assert.deepEqual(Buffer.from(request.body.data_base64, "base64"), data);
      }
      await writeFile(path, Buffer.alloc(5_000_001));
      const result = await run(["chat", "upload", "example", path, "--name", "attachment.bin", "--idempotency-key", "too-large"]);
      assert.ok(result.error);
      assert.match(result.stderr, /5 MB \(5,000,000 bytes\)/);
      assert.equal(requests.length, 2);
    });
  } finally {
    await rm(directory, {recursive: true, force: true});
  }
});

test("published chat file schema advertises the decoded 5 MB limit", async () => {
  const schema = JSON.parse(await readFile(new URL("../../contracts/event-v1.schema.json", import.meta.url), "utf8"));
  assert.deepEqual(schema.$defs.ArtifactData.properties.size_bytes, {
    maximum: 5_000_000, minimum: 0, title: "Size Bytes", type: "integer",
  });
});

const portsView = {url: "https://agent.example.test", default_port: 3000, version: 4, ports: [
  {port: 3000, public: false, url: "https://agent.example.test", token_url: "https://agent.example.test?_token=t"},
  {port: 8080, public: true, url: null, token_url: null},
]};

test("ports show, default, set and rotate-token use the ports subresource", async () => {
  await withApi(async (run, requests) => {
    const shown = await run(["ports", "show", "example"]);
    assert.ifError(shown.error);
    assert.equal(JSON.parse(shown.stdout).ports[0].tokenUrl, "https://agent.example.test?_token=t");
    assert.ifError((await run(["ports", "default", "example", "8080"])).error);
    assert.ifError((await run(["ports", "default", "example", "none"])).error);
    assert.ifError((await run(["ports", "set", "example", "3000", "--public"])).error);
    assert.ifError((await run(["ports", "rotate-token", "example", "3000"])).error);
    assert.deepEqual(requests, [
      {method: "GET", path: "/api/v1/identities/example/hosting/ports", body: null},
      {method: "GET", path: "/api/v1/identities/example/hosting/ports", body: null},
      {method: "PATCH", path: "/api/v1/identities/example/hosting/ports", body: {version: 4, default_port: 8080}},
      {method: "GET", path: "/api/v1/identities/example/hosting/ports", body: null},
      {method: "PATCH", path: "/api/v1/identities/example/hosting/ports", body: {version: 4, default_port: null}},
      {method: "GET", path: "/api/v1/identities/example/hosting/ports", body: null},
      {method: "PATCH", path: "/api/v1/identities/example/hosting/ports", body: {version: 4, ports: [{port: 8080, public: true}, {port: 3000, public: true}]}},
      {method: "POST", path: "/api/v1/identities/example/hosting/ports/3000/token", body: {}},
    ]);
    const human = await run(["ports", "show", "example"], false);
    assert.ifError(human.error);
    assert.match(human.stdout, /tokenUrl/);
  }, () => portsView);
});

test("ports set re-reads and retries once on a stale version", async () => {
  let gets = 0, patches = 0;
  await withApi(async (run, requests) => {
    assert.ifError((await run(["ports", "set", "example", "9000", "--private"])).error);
    assert.deepEqual(requests.map(r => [r.method, r.body?.version]), [["GET", undefined], ["PATCH", 4], ["GET", undefined], ["PATCH", 5]]);
    assert.ok((await run(["ports", "set", "example", "9000", "--private"])).error);
    assert.equal(requests.length, 8);
  }, req => {
    if (req.method === "GET") return {...portsView, version: 4 + (gets++ % 2)};
    return ++patches === 2 ? portsView : {status: 409, body: {detail: {error: "stale_version"}}};
  });
});

test("ports default adds an unlisted port and retries once on a stale version", async () => {
  let gets = 0, patches = 0;
  await withApi(async (run, requests) => {
    assert.ifError((await run(["ports", "default", "example", "9000"])).error);
    const listed = [{port: 3000, public: false}, {port: 8080, public: true}, {port: 9000, public: false}];
    assert.deepEqual(requests.filter(r => r.method === "PATCH").map(r => r.body), [
      {version: 4, default_port: 9000, ports: listed},
      {version: 5, default_port: 9000, ports: listed},
    ]);
  }, req => {
    if (req.method === "GET") return {...portsView, version: 4 + gets++};
    return ++patches === 2 ? portsView : {status: 409, body: {detail: {code: "stale_version"}}};
  });
});

test("invalid port settings fail before a request", async () => {
  await withApi(async (run, requests) => {
    for (const args of [
      ["ports", "default", "example", "0"],
      ["ports", "default", "example", "65536"],
      ["ports", "set", "example", "3000"],
      ["ports", "set", "example", "3000", "--public", "--private"],
      ["ports", "rotate-token", "example", "abc"],
    ]) assert.ok((await run(args)).error, args.join(" "));
    assert.equal(requests.length, 0);
  }, () => portsView);
});

test("hosting configuration keeps a pi agent always on or sets a longer idle timeout", async () => {
  await withApi(async (run, requests) => {
    assert.ifError((await run(["configure", "example", "--expected-generation", "1", "--harness", "pi", "--always-on"])).error);
    assert.deepEqual(requests.at(-1).body, {expected_generation: 1, harness: "pi", idle_stop_enabled: false});
    assert.ifError((await run(["configure", "example", "--expected-generation", "2", "--idle-seconds", "3600"])).error);
    assert.deepEqual(requests.at(-1).body, {expected_generation: 2, idle_timeout_seconds: 3600});
    const conflict = await run(["configure", "example", "--expected-generation", "2", "--always-on", "--idle-seconds", "900"]);
    assert.match(conflict.stderr, /always on or an idle timeout/);
    assert.match((await run(["configure", "example", "--expected-generation", "2", "--idle-seconds", "600"])).stderr, /60, 180, 300, 900, 1800 or 3600/);
    assert.equal(requests.length, 2);
  });
});

test("execution mode and MCP selection change only on explicit updates", async () => {
  await withApi(async (run, requests) => {
    const args = ["configure", "example", "--expected-generation", "2"];
    for (const flags of [
      ["--execution-mode", "unknown"], ["--ephemeral-mcp-server-ids", "one,,two"],
      ["--ephemeral-mcp-server-ids", "one,two,three,four"],
      ["--ephemeral-mcp-server-ids", "one", "--reviewed-mcp-versions", '{"two":1}'],
      ["--ephemeral-mcp-server-ids", "one,one"], ["--idle-seconds", "1.8e2"],
    ]) assert.ok((await run([...args, ...flags])).error);
    assert.equal(requests.length, 0);
    const result = await run([...args, "--execution-mode", "ephemeral", "--ephemeral-mcp-server-ids", "one,two",
      "--reviewed-mcp-versions", '{"one":2,"two":1}']);
    assert.ifError(result.error);
    assert.deepEqual(requests[0].body, {expected_generation: 2, execution_mode: "ephemeral", ephemeral_mcp_server_ids: ["one", "two"], reviewed_mcp_versions: {one: 2, two: 1}});
    assert.equal(JSON.parse(result.stdout).ephemeralAvailable, true);
    assert.deepEqual(JSON.parse(result.stdout).ephemeralTriggerEvents, ["message.received"]);
    assert.ifError((await run([...args, "--ephemeral-mcp-server-ids", ""])).error);
    assert.deepEqual(requests[1].body, {expected_generation: 2, ephemeral_mcp_server_ids: []});
  }, () => ({...config, ephemeral_available: true, ephemeral_trigger_events: ["message.received"]}));
});

test("execution output includes first-page usage and the visible message ID", async () => {
  await withApi(async run => {
    const args = ["executions", "example"];
    const json = await run(args);
    assert.ifError(json.error);
    const page = JSON.parse(json.stdout);
    assert.equal(page.temporaryVcpuSeconds24h, 0);
    assert.equal(page.items[0].mailMessageId, "mail-1");
    assert.equal(page.items[0].finishedAt, "2026-01-01T00:00:01Z");
    const text = await run(args, false);
    assert.ifError(text.error);
    assert.match(text.stdout, /temporaryVcpuSeconds24h +0/);
    assert.match(text.stdout, /mail-1/);
  }, () => ({items: [{
    id: "one", trigger: "message.received", state: "completed", created_at: "2026-01-01T00:00:00Z",
    duration_ms: 15, queue_ms: 1, reason: null, tools: [], mail_message_id: "mail-1", finished_at: "2026-01-01T00:00:01Z",
  }], next_before: null, temporary_vcpu_seconds_24h: 0}));
});

test("recent executions validate and forward the cursor", async () => {
  await withApi(async (run, requests) => {
    assert.ok((await run(["executions", "example", "--limit", "0"])).error);
    assert.ok((await run(["executions", "example", "--before", "bad"])).error);
    const result = await run(["executions", "example", "--limit", "4", "--before", "00000000-0000-4000-8000-000000000001"]);
    assert.ifError(result.error);
    assert.equal(requests[0].path, "/api/v1/identities/example/hosting/executions?limit=4&before=00000000-0000-4000-8000-000000000001");
    assert.equal(JSON.parse(result.stdout).nextBefore, "next");
  }, req => {
    assert.equal(req.method, "GET");
    assert.equal(req.headers["x-api-key"], "test-key");
    return {items: [], next_before: "next"};
  });
});

test("owner schedules send the specified task and preserve it on a timing-only edit", async () => {
  await withApi(async (run, requests) => {
    const fields = {name: "Digest", task: {kind: "prompt", prompt: "Summarize the inbox"},
      timing: {kind: "interval", seconds: 3600}};
    const edit = {timing: {kind: "interval", seconds: 7200}};
    assert.ifError((await run(["workspace", "create-schedule", "example", "--fields", JSON.stringify(fields),
      "--idempotency-key", "create"])).error);
    assert.ifError((await run(["workspace", "update-schedule", "example", "job", "--expected-revision", "1",
      "--fields", JSON.stringify(edit), "--idempotency-key", "edit"])).error);
    const path = "/api/v1/identities/example/hosting/workspace/schedules";
    assert.deepEqual(requests, [
      {method: "POST", path, body: {expected_revision: 0, fields}},
      {method: "PUT", path: path + "/job", body: {expected_revision: 1, fields: edit}},
    ]);
  });
});

test("configure omits the creation default and accepts catalog routes and revisions", async () => {
  await withApi(async (run, requests) => {
    const args = ["configure", "example", "--expected-generation", "0", "--harness", "deepseek", "--catalog-revision", "revision"];
    assert.ifError((await run([...args, "--credits"])).error);
    const base = {expected_generation: 0, harness: "deepseek", catalog_revision: "revision"};
    assert.deepEqual(requests[0].body, {...base, credential_binding_id: null});
    for (const id of ["or-anthropic-claude-sonnet-5.6", "future.v1_2", "gpt-6.1-terra"]) {
      assert.ifError((await run([...args, "--model-key", "saved", "--default-model", id])).error);
      assert.deepEqual(requests.at(-1).body, {...base, credential_binding_id: "saved", default_model: id});
    }
    const chat = ["chat", "send", "example", "thread", "--message", "Hello", "--idempotency-key"];
    assert.ifError((await run([...chat, "first", "--model", "gpt-6.1-terra"])).error);
    assert.equal(requests.at(-1).body.model, "gpt-6.1-terra");
    assert.ifError((await run([...chat, "second"])).error);
    assert.ok(!("model" in requests.at(-1).body));
  });
});
