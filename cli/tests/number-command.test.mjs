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

    const withSender = await run(url, ["--json", "number", "availability", "--area-code", "415", "--sender", "3f6c1b2e-5a4d-4e8f-9b7a-2c1d0e9f8a71"]);
    assert.ifError(withSender.error);
    assert.equal(
      requests.at(-1).url,
      "/api/v1/phone/numbers/availability?area_code=415&country=US&sender_id=3f6c1b2e-5a4d-4e8f-9b7a-2c1d0e9f8a71",
    );
  });
});

test("pending numbers point the applicant to the Console for verification", async () => {
  const pending = (state) => phoneNumber({
    number: "+447412345678", type: "mobile", status: "pending", state: null, country: "GB",
    activation: {
      state, requirements_status: "pending", action_url: null, deadline_at: "2026-12-10T00:00:00Z",
      review_comment: null, review_updated_at: null, activated_at: null, can_cancel: true,
    },
  });
  let activationState = "id_verification_required";
  await serve(async (req, res) => {
    for await (const _ of req) { /* drain */ }
    res.writeHead(req.method === "POST" ? 201 : 200, { "Content-Type": "application/json" });
    res.end(JSON.stringify(pending(activationState)));
  }, async (url) => {
    const provisioned = await run(url, ["number", "provision", "--handle", "uk-agent", "--country", "GB"]);
    assert.ifError(provisioned.error);
    assert.match(provisioned.stdout, /complete ID verification\. Open the pending number in the Inkbox Console \(Phone → Numbers, or the number's Calls or SMS screen\)/);
    assert.doesNotMatch(provisioned.stdout, /https?:\/\//);

    activationState = "action_required";
    const rejected = await run(url, ["number", "get", "aaaa1111-0000-0000-0000-000000000001"]);
    assert.ifError(rejected.error);
    assert.match(rejected.stdout, /update your country verification documents in the Inkbox Console under Phone → Compliance/);

    activationState = "under_review";
    const reviewing = await run(url, ["number", "get", "aaaa1111-0000-0000-0000-000000000001"]);
    assert.ifError(reviewing.error);
    assert.doesNotMatch(reviewing.stdout, /Action required/);

    activationState = "id_verification_required";
    const json = await run(url, ["--json", "number", "get", "aaaa1111-0000-0000-0000-000000000001"]);
    assert.ifError(json.error);
    assert.equal(JSON.parse(json.stdout).activation.actionUrl, null);
    assert.equal(JSON.parse(json.stdout).activation.reviewComment, null);
  });
});

test("number regulatory-profiles reads status and points to the Console", async () => {
  const profile = (overrides = {}) => ({
    country: "GB", configured: true, status: "approved", can_purchase: true, requires_reupload: false,
    submitted_at: "2026-12-01T00:00:00Z", approved_at: "2026-12-02T00:00:00Z", expires_at: null,
    review_comments: [], requirements: [], updated_at: "2026-12-02T00:00:00Z", ...overrides,
  });
  const australia = profile({
    country: "AU", configured: false, status: null, can_purchase: false, submitted_at: null,
    approved_at: null, updated_at: null,
  });
  const requests = [];
  await serve(async (req, res) => {
    requests.push({ method: req.method, url: req.url });
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify(req.url.endsWith("/AU") ? australia
      : req.url.endsWith("/GB") ? profile() : { profiles: [profile(), australia] }));
  }, async (url) => {
    const listed = await run(url, ["--json", "number", "regulatory-profiles", "list"]);
    assert.ifError(listed.error);
    assert.deepEqual(requests.at(-1), { method: "GET", url: "/api/v1/compliance/regulatory-profiles" });
    assert.deepEqual(JSON.parse(listed.stdout).profiles.map((item) => [item.country, item.can_purchase]), [
      ["GB", true], ["AU", false],
    ]);

    const table = await run(url, ["number", "regulatory-profiles", "list"]);
    assert.ifError(table.error);
    assert.match(table.stdout, /GB/);
    assert.match(table.stdout, /AU/);

    const approved = await run(url, ["number", "regulatory-profiles", "get", "gb"]);
    assert.ifError(approved.error);
    assert.equal(requests.at(-1).url, "/api/v1/compliance/regulatory-profiles/GB");
    assert.doesNotMatch(approved.stdout, /Action required/);

    const missing = await run(url, ["number", "regulatory-profiles", "get", "AU"]);
    assert.ifError(missing.error);
    assert.equal(requests.at(-1).url, "/api/v1/compliance/regulatory-profiles/AU");
    assert.match(missing.stdout, /Inkbox Console under Phone → Compliance/);

    const count = requests.length;
    const unsupported = await run(url, ["number", "regulatory-profiles", "get", "US"]);
    assert.ok(unsupported.error);
    assert.equal(requests.length, count);
  });
});
