import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import http from "node:http";
import test from "node:test";
import { fileURLToPath } from "node:url";

const cli = fileURLToPath(new URL("../dist/index.js", import.meta.url));

function phoneNumber(overrides = {}) {
  return {
    id: "aaaa1111-0000-0000-0000-000000000001",
    number: "+12125550123",
    type: "local",
    status: "active",
    sms_status: "ready",
    incoming_call_action: "auto_reject",
    state: "NY",
    country: "US",
    agent_identity_id: "eeee5555-0000-0000-0000-000000000001",
    created_at: "2026-03-09T00:00:00Z",
    updated_at: "2026-03-09T00:00:00Z",
    ...overrides,
  };
}

async function run(baseUrl, args) {
  return new Promise((resolve) => execFile(process.execPath, [cli, "--base-url", baseUrl, "--api-key", "test-key", ...args], {
    timeout: 15000, env: { ...process.env, NODE_USE_ENV_PROXY: "0", INKBOX_VAULT_KEY: "" },
  }, (error, stdout, stderr) => resolve({ error, stdout, stderr })));
}

async function serve(handler, callback) {
  const server = http.createServer(handler);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  try { await callback(`http://127.0.0.1:${server.address().port}`); }
  finally { await new Promise((resolve) => server.close(resolve)); }
}

test("number provision sends --country only when given and prints country and state", async () => {
  const requests = [];
  await serve(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const body = JSON.parse(Buffer.concat(chunks).toString());
    requests.push({ method: req.method, url: req.url, body });
    const response = body.country === "CA"
      ? phoneNumber({ number: "+14165550123", state: "ON", country: "CA" })
      : phoneNumber();
    res.writeHead(201, { "Content-Type": "application/json" });
    res.end(JSON.stringify(response));
  }, async (url) => {
    const canada = await run(url, ["--json", "number", "provision", "--handle", "sales-agent", "--state", "ON", "--country", "CA"]);
    assert.ifError(canada.error);
    assert.equal(requests.at(-1).method, "POST");
    assert.equal(requests.at(-1).url, "/api/v1/phone/numbers");
    assert.deepEqual(requests.at(-1).body, {
      agent_handle: "sales-agent", type: "local", state: "ON", country: "CA",
    });
    const printed = JSON.parse(canada.stdout);
    assert.equal(printed.country, "CA");
    assert.equal(printed.state, "ON");

    const unitedStates = await run(url, ["--json", "number", "provision", "--handle", "sales-agent", "--state", "NY"]);
    assert.ifError(unitedStates.error);
    assert.deepEqual(requests.at(-1).body, { agent_handle: "sales-agent", type: "local", state: "NY" });
    assert.equal(JSON.parse(unitedStates.stdout).country, "US");

    const byAreaCode = await run(url, ["--json", "number", "provision", "--handle", "sales-agent", "--area-code", "415"]);
    assert.ifError(byAreaCode.error);
    assert.deepEqual(requests.at(-1).body, {
      agent_handle: "sales-agent", type: "local", area_code: "415",
    });

    const conflict = await run(url, ["--json", "number", "provision", "--handle", "sales-agent", "--state", "CA", "--area-code", "415"]);
    assert.ok(conflict.error);
  });
});

test("number availability checks area code availability", async () => {
  const requests = [];
  await serve(async (req, res) => {
    requests.push({ method: req.method, url: req.url });
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({
      country: "CA",
      area_code: "416",
      available: true,
    }));
  }, async (url) => {
    const res = await run(url, ["--json", "number", "availability", "--area-code", "416", "--country", "CA"]);
    assert.ifError(res.error);
    assert.equal(requests.at(-1).method, "GET");
    assert.equal(requests.at(-1).url, "/api/v1/phone/numbers/availability?area_code=416&country=CA");
    assert.deepEqual(JSON.parse(res.stdout), {
      country: "CA",
      areaCode: "416",
      available: true,
    });
  });
});
