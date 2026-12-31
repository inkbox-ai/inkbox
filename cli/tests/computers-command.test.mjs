import { createHash } from "node:crypto";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { readFileSync } from "node:fs";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import http from "node:http";
import test from "node:test";
import { fileURLToPath } from "node:url";

const cli = fileURLToPath(new URL("../dist/index.js", import.meta.url));
const wire = JSON.parse(readFileSync(new URL("../../contracts/computer-templates.json", import.meta.url), "utf8"));
for (const command of ["templates", "shapes", "capabilities"]) test(`computers ${command} reads the catalog without mutating`, async () => {
  const payload = command === "templates" ? wire : JSON.parse(readFileSync(new URL(`../../contracts/${command === "shapes" ? "computer-shapes" : "hosting-capabilities"}.json`, import.meta.url), "utf8"));
  const requests = [];
  const server = http.createServer((req, res) => {
    requests.push([req.method, req.url]);
    res.writeHead(200, {"content-type": "application/json"});
    res.end(JSON.stringify(payload));
  });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  try {
    const stdout = await new Promise((resolve, reject) => execFile(process.execPath,
      [cli, "--api-key", "synthetic-key", "--base-url", `http://127.0.0.1:${server.address().port}`, "--json", "computers", command],
      {timeout: 15000, env: {...process.env, NODE_USE_ENV_PROXY: "0"}},
      (error, stdout) => error ? reject(error) : resolve(stdout)));
    assert.deepEqual(JSON.parse(stdout), payload);
    const endpoint = {
      templates: "templates?include_all_harnesses=true&include_pi=true",
      shapes: "shapes",
      capabilities: "hosting/capabilities?include_pi=true&version=2&execution_mode=persistent",
    }[command];
    assert.deepEqual(requests, [["GET", `/api/v1/computers/${endpoint}`]]);
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
});

const machine = {id: "computer", organization_id: "org", identity_id: "agent-id", template_id: "plain", name: "build", tier: "small",
  vcpus: 1, memory_mib: 4096, disk_bytes: 12000000000, desired: "running", observed: "running", version: 1, sleep_mode: "always_on",
  idle_timeout_seconds: 600, last_activity_at: "2026-12-01T00:00:00Z"};

const exited = {state: "exited", exit_code: 3, signal: null, stdout_bytes: 4, stderr_bytes: 4};

async function withComputers(action, receipt = exited) {
  const requests = [];
  const b64 = (text) => Buffer.from(text).toString("base64");
  const server = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const raw = Buffer.concat(chunks);
    const path = req.url.replace("/api/v1/computers", "");
    requests.push({method: req.method, path, key: req.headers["idempotency-key"],
      body: req.headers["content-type"] === "application/json" && raw.length ? JSON.parse(raw) : raw.toString()});
    const json = (body) => { res.writeHead(200, {"content-type": "application/json"}); res.end(JSON.stringify(body)); };
    if (path.startsWith("/hosting/capabilities?"))
      return json(JSON.parse(readFileSync(new URL("../../contracts/hosting-capabilities-v2.json", import.meta.url), "utf8")));
    if (path.startsWith("/secret-bindings")) {
      const keys = JSON.parse(readFileSync(new URL("../../contracts/model-keys-v2.json", import.meta.url), "utf8"));
      if (requests.at(-1).body?.name === "Reject") {
        res.writeHead(400, {"content-type": "application/json"});
        return res.end(JSON.stringify({detail: "Rejected " + requests.at(-1).body.api_key}));
      }
      return json(path === "/secret-bindings?version=2" ? keys : keys.items[0]);
    }
    if (req.method === "POST" && path === "/machines") return json({machine, operation_id: "op"});
    if (req.method === "GET" && path.startsWith("/machines?")) return json({items: [machine]});
    if (path.startsWith("/machines/computer/execs?")) return json({items: [], next_cursor: "cursor"});
    if (path.includes("/events?snapshot=true")) return json({events: [], terminal: false, next_cursor: 7, more_output: false, receipt: null});
    if (path === "/execs/exec/cancel") return json({operation_id: "op"});
    if (path === "/machines/computer/files/transfers") {
      if (requests.at(-1).body.action === "inspect") return json({version: "v", size_bytes: 5});
      return json({operation_id: "op"});
    }
    if (req.method === "PUT" && path.startsWith("/machines/computer/files/transfers/")) {
      const offset = Number(new URL(req.url, "http://localhost").searchParams.get("offset"));
      return json({next_offset: offset + raw.length});
    }
    if (req.method === "DELETE" && path.startsWith("/machines/computer")) return json({operation_id: "op"});
    if (path === "/machines/computer/execs") return json({id: "exec", operation_id: "op"});
    if (path === "/operations/op") return json({id: "op", machine_id: "computer", kind: "exec", state: "succeeded", error_code: null});
    if (path === "/execs/exec") return json({id: "exec", terminal: true, receipt});
    if (path.startsWith("/execs/exec/events")) {
      res.writeHead(200, {"content-type": "text/event-stream"});
      res.end(`event: exec\ndata: ${JSON.stringify({receipt, stdout: {data_base64: b64("out\n")}, stderr: {data_base64: b64("err\n")}})}\n\n`);
      return;
    }
    if (req.method === "PUT" && path.startsWith("/machines/computer/files")) return json({operation_id: "op"});
    if (req.method === "GET" && path.startsWith("/machines/computer/files")) {
      res.writeHead(200, {"content-type": "application/octet-stream", "x-eof": "true", "x-next-offset": "5"});
      return res.end("hello");
    }
    res.writeHead(404, {"content-type": "application/json"});
    res.end(JSON.stringify({error: {code: "not_found"}}));
  });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  const run = (args, global = [], stdin = "") => new Promise(resolve => execFile(process.execPath,
    [cli, "--api-key", "synthetic-key", "--base-url", `http://127.0.0.1:${server.address().port}`, ...global, "computer", ...args],
    {timeout: 15000, env: {...process.env, NODE_USE_ENV_PROXY: "0"}},
    (error, stdout, stderr) => resolve({error, stdout, stderr})).stdin.end(stdin));
  try { await action(run, requests); }
  finally { await new Promise(resolve => server.close(resolve)); }
}

test("computer create and list send the owner and an idempotency key", async () => {
  await withComputers(async (run, requests) => {
    const created = await run(["create", "--name", "build", "--template", "plain", "--shape", "v1-cpu1-ram4gb", "--identity", "agent-id"]);
    assert.ifError(created.error);
    assert.deepEqual(requests[0].body, {name: "build", template_id: "plain", shape_id: "v1-cpu1-ram4gb", identity_id: "agent-id"});
    assert.match(requests[0].key, /^[0-9a-f-]{36}$/);
    const listed = await run(["list", "--limit", "5"]);
    assert.ifError(listed.error);
    assert.equal(requests[1].path, "/machines?limit=5");
    assert.match(listed.stdout, /agent-id/);
  });
});

test("computer exec prints output and exits with the command's code", async () => {
  await withComputers(async (run, requests) => {
    const result = await run(["exec", "computer", "--env", "A=b", "--", "ls", "-la"]);
    assert.equal(result.error?.code, 3, result.stderr);
    assert.equal(result.stdout, "out\n");
    assert.equal(result.stderr, "err\n");
    assert.deepEqual(requests[0].body, {argv: ["/bin/sh", "-c", "ls -la"], env: {A: "b"}, cwd: "/", timeout_ms: 300000, output_limit_bytes: 1048576});
  });
});

test("computer exec fails when the command is signaled or times out", async () => {
  await withComputers(async (run) => {
    const text = await run(["exec", "computer", "--", "make"]);
    assert.equal(text.error?.code, 137, text.stderr);
    assert.match(text.stderr, /Command exited \(signal 9\)\./);
    const json = await run(["exec", "computer", "--", "make"], ["--json"]);
    assert.equal(json.error?.code, 137, json.stderr);
    assert.equal(JSON.parse(json.stdout).signal, 9);
  }, {...exited, exit_code: null, signal: 9});
  await withComputers(async (run) => {
    const result = await run(["exec", "computer", "--", "make"]);
    assert.equal(result.error?.code, 1, result.stderr);
    assert.match(result.stderr, /Command timed_out\./);
  }, {...exited, state: "timed_out", exit_code: 0});
});

test("computer exec warns on stderr when output was truncated without changing the exit code", async () => {
  await withComputers(async (run) => {
    const result = await run(["exec", "computer", "--", "cat", "big"]);
    assert.equal(result.error?.code, 3, result.stderr);
    assert.equal(result.stdout, "out\n");
    assert.match(result.stderr, /Warning: stdout and stderr output is incomplete \(truncated\)\./);
  }, {...exited, stdout_truncated: true, stderr_truncated: true});
  await withComputers(async (run) => {
    assert.doesNotMatch((await run(["exec", "computer", "--", "ls"])).stderr, /truncated/);
  });
});

test("computer cp uploads and downloads files", async () => {
  const dir = await mkdtemp(join(tmpdir(), "inkbox-cp-"));
  try {
    await writeFile(join(dir, "up.txt"), "upload");
    await withComputers(async (run, requests) => {
      assert.ifError((await run(["cp", join(dir, "up.txt"), "computer:/tmp/up.txt"])).error);
      assert.deepEqual(requests[0], {method: "PUT", path: "/machines/computer/files?path=%2Ftmp%2Fup.txt&mode=384", key: requests[0].key, body: "upload"});
      assert.ifError((await run(["cp", "computer:/tmp/down.txt", join(dir, "down.txt")])).error);
      assert.equal(await readFile(join(dir, "down.txt"), "utf8"), "hello");
      assert.match((await run(["cp", "a", "b"])).stderr, /Exactly one/);
    });
  } finally {
    await rm(dir, {recursive: true});
  }
});

test("computer capabilities selects an existing agent and mode", async () => {
  await withComputers(async (run, requests) => {
    const result = await run(["capabilities", "--identity-id", "agent", "--execution-mode", "ephemeral"]);
    assert.ifError(result.error);
    const catalog = JSON.parse(result.stdout);
    assert.equal(catalog.catalog_revision, "catalog-example");
    assert.equal(catalog.items[0].providers[3].routes[1].model_author, "google");
    assert.equal(requests[0].path, "/hosting/capabilities?include_pi=true&version=2&execution_mode=ephemeral&identity_id=agent");
    assert.ok((await run(["capabilities", "--machine-id", "machine", "--identity-id", "agent"])).error);
    assert.equal(requests.length, 1);
  });
});

test("model keys use versioned reads and accept secrets on stdin without a model request", async () => {
  await withComputers(async (run, requests) => {
    const args = ["--provider", "openrouter", "--name", "Router", "--key-stdin"];
    const secret = "synthetic-secret";
    const body = {provider: "openrouter", name: "Router", api_key: secret};
    for (const command of [["list"], ["get", "router"], ["create", ...args, "--idempotency-key", "once"],
      ["rotate", "router", ...args, "--expected-version", "1"], ["revoke", "router"]]) {
      const result = await run(["model-keys", ...command], ["--json"], secret + "\n");
      assert.ifError(result.error);
      assert.ok(!(result.stdout + result.stderr).includes(secret));
    }
    assert.deepEqual(requests.map(r => [r.method, r.path]), [
      ["GET", "/secret-bindings?version=2"], ["GET", "/secret-bindings/router?version=2"],
      ["POST", "/secret-bindings"], ["PUT", "/secret-bindings/router"], ["DELETE", "/secret-bindings/router"],
    ]);
    assert.equal(requests[2].key, "once");
    assert.deepEqual(requests[2].body, body);
    assert.deepEqual(requests[3].body, {...body, expected_version: 1});
    const rejected = await run(["model-keys", "create", "--provider", "openrouter", "--name", "Reject",
      "--key-stdin", "--idempotency-key", "twice"], [], secret);
    assert.ok(rejected.error);
    assert.ok(!(rejected.stdout + rejected.stderr).includes(secret));
    assert.ok(!("verify_inference" in requests[5].body));
  });
});

test("computers pages command history, reads snapshots and requests cancellation", async () => {
  await withComputers(async (run, requests) => {
    const page = await run(["execs", "computer", "--after", "job", "--limit", "2"]);
    assert.ifError(page.error);
    assert.equal(JSON.parse(page.stdout).next_cursor, "cursor");
    assert.equal(requests[0].path, "/machines/computer/execs?after=job&limit=2");
    const snapshot = await run(["exec-events", "exec", "--after", "7"]);
    assert.ifError(snapshot.error);
    assert.equal(JSON.parse(snapshot.stdout).next_cursor, 7);
    assert.equal(requests[1].path, "/execs/exec/events?snapshot=true&after=7");
    const cancel = await run(["exec-cancel", "exec"]);
    assert.ifError(cancel.error);
    assert.equal(JSON.parse(cancel.stdout).operation_id, "op");
    const remove = await run(["delete-if-unchanged", "computer", "--expected-version", "3", "--expected-disk-generation", "initial"]);
    assert.ifError(remove.error);
    assert.equal(requests.at(-1).path, "/machines/computer?expected_version=3&expected_disk_generation=initial");
  });
});

test("files stages binary chunks, publishes their digest and protects downloads and deletion", async () => {
  const dir = await mkdtemp(join(tmpdir(), "inkbox-file-"));
  try {
    await withComputers(async (run, requests) => {
      const flags = ["--path", "/a", "--transfer-id", "t", "--disk-generation", "initial"];
      const source = join(dir, "source");
      const destination = join(dir, "destination");
      const bytes = Buffer.alloc(5_000_002, 255);
      await writeFile(source, bytes);
      const upload = await run(["files", "upload", "computer", source, ...flags, "--idempotency-key", "publish"]);
      assert.ifError(upload.error);
      assert.match(requests[0].path, /transfers\/t\?.*offset=0$/);
      assert.match(requests[1].path, /offset=5000000$/);
      assert.equal(requests[2].key, "publish");
      assert.deepEqual(requests[2].body, {path: "/a", transfer_id: "t", disk_generation: "initial",
        action: "publish", size_bytes: bytes.length, sha256: createHash("sha256").update(bytes).digest("hex")});
      await writeFile(source, "");
      assert.ifError((await run(["files", "upload", "computer", source, ...flags])).error);
      assert.equal(requests.at(-2).method, "PUT");
      assert.equal(requests.at(-2).body, "");
      assert.equal(requests.at(-1).body.size_bytes, 0);
      const download = ["files", "download", "computer", destination, ...flags];
      assert.ifError((await run(download)).error);
      assert.match(requests.at(-2).path, /version=v/);
      assert.equal(requests.at(-1).body.action, "abort");
      assert.ok((await run(download)).error);
      assert.equal(await readFile(destination, "utf8"), "hello");
      assert.ok((await run(["files", "delete", "computer", ...flags])).error);
      assert.ifError((await run(["files", "delete", "computer", ...flags, "--file-version", "v", "--idempotency-key", "remove"])).error);
      assert.equal(requests.at(-1).method, "DELETE");
      assert.equal(requests.at(-1).key, "remove");
      assert.deepEqual(requests.at(-1).body, {transfer_id: "t", path: "/a", disk_generation: "initial", version: "v"});
      assert.ifError((await run(["files", "restore", "computer", ...flags, "--file-version", "v", "--idempotency-key", "restore"])).error);
      assert.equal(requests.at(-1).method, "POST");
      assert.equal(requests.at(-1).key, "restore");
      assert.deepEqual(requests.at(-1).body, {...requests.at(-2).body, action: "restore"});
    });
  } finally {
    await rm(dir, {recursive: true, force: true});
  }
});
