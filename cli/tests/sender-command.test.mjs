import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import http from "node:http";
import test from "node:test";
import { fileURLToPath } from "node:url";

const cli = fileURLToPath(new URL("../dist/index.js", import.meta.url));

const SHARED = {
  id: "inkbox", kind: "shared", name: "Inkbox shared sender", description: "Shared.",
  status: "approved", status_reason: null, is_default: false, phone_number_count: 3,
  max_phone_numbers: null, opt_in_methods: ["keyword"], opt_in_keywords: ["START"],
  opt_out_keywords: ["STOP"], business: null, campaign: null, created_at: null, updated_at: null,
};

const REGISTERED = {
  ...SHARED, id: "snd_client_one", kind: "registered", name: "Client One", description: null,
  status: "action_required", is_default: true, phone_number_count: 5, max_phone_numbers: 49,
  opt_in_methods: ["keyword", "api"], business: { tcr_brand_id: "BEXAMPL", status: "UNVERIFIED" },
  campaign: { campaign_id: "camp-1", tcr_campaign_id: "CEXAMPL", status: "TCR_PENDING" },
  created_at: "2026-10-01T12:00:00Z", updated_at: "2026-12-01T12:00:00Z",
};

function phoneNumber(overrides = {}) {
  return {
    id: "aaaa1111-0000-0000-0000-000000000001", number: "+12125550123", type: "local",
    status: "active", sms_status: "ready", incoming_call_action: "auto_reject", state: "NY",
    country: "US", agent_identity_id: "eeee5555-0000-0000-0000-000000000001",
    created_at: "2026-03-09T00:00:00Z", updated_at: "2026-03-09T00:00:00Z", sender_id: "inkbox",
    ...overrides,
  };
}

const OPT_IN = {
  id: "aaaa1111-0000-0000-0000-000000000020", organization_id: "org_test",
  receiver_number: "+15551234567", status: "opted_in", source: "api",
  opted_in_at: "2026-05-15T12:00:00Z", opted_out_at: null,
  created_at: "2026-05-15T12:00:00Z", updated_at: "2026-05-15T12:00:00Z", sender_id: "snd_client_one",
};

async function run(baseUrl, args) {
  return new Promise((resolve) => execFile(process.execPath, [cli, "--base-url", baseUrl, "--api-key", "test-key", ...args], {
    timeout: 15000, env: { ...process.env, NODE_USE_ENV_PROXY: "0", INKBOX_VAULT_KEY: "" },
  }, (error, stdout, stderr) => resolve({ error, stdout, stderr })));
}

async function serve(handler, callback) {
  const requests = [];
  const server = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const raw = Buffer.concat(chunks).toString();
    const request = { method: req.method, url: req.url, body: raw ? JSON.parse(raw) : null };
    requests.push(request);
    const [status, body] = handler(request);
    res.writeHead(status, { "Content-Type": "application/json" });
    res.end(JSON.stringify(body));
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  try { await callback(`http://127.0.0.1:${server.address().port}`, requests); }
  finally { await new Promise((resolve) => server.close(resolve)); }
}

test("sender list, get and set-default", async () => {
  await serve((req) => {
    if (req.method === "PUT") return [200, { ...SHARED, is_default: true }];
    if (req.url.startsWith("/api/v1/compliance/senders/")) return [200, REGISTERED];
    return [200, [SHARED, REGISTERED]];
  }, async (url, requests) => {
    const table = await run(url, ["sender", "list", "--limit", "5"]);
    assert.ifError(table.error);
    assert.equal(requests.at(-1).url, "/api/v1/compliance/senders?limit=5");
    assert.match(table.stdout, /snd_client_one/);
    assert.match(table.stdout, /action_required/);

    const json = await run(url, ["--json", "sender", "list"]);
    assert.ifError(json.error);
    assert.equal(requests.at(-1).url, "/api/v1/compliance/senders");
    assert.deepEqual(JSON.parse(json.stdout).map((s) => s.id), ["inkbox", "snd_client_one"]);

    const one = await run(url, ["sender", "get", "snd_client_one"]);
    assert.ifError(one.error);
    assert.equal(requests.at(-1).url, "/api/v1/compliance/senders/snd_client_one");
    assert.match(one.stdout, /Action required: finish this sender's registration in the Inkbox Console/);

    const setDefault = await run(url, ["sender", "set-default", "inkbox"]);
    assert.ifError(setDefault.error);
    assert.equal(requests.at(-1).method, "PUT");
    assert.equal(requests.at(-1).url, "/api/v1/compliance/senders/default");
    assert.deepEqual(requests.at(-1).body, { sender_id: "inkbox" });
    assert.match(setDefault.stdout, /Existing numbers did not move/);
  });
});

test("number provision --sender, list --sender and move-sender", async () => {
  await serve((req) => {
    if (req.method === "POST") {
      return [201, phoneNumber({ sender_id: "snd_client_one", sms_status: "pending", sms_error_code: "sender_not_approved" })];
    }
    if (req.method === "PUT") {
      return [200, phoneNumber({ sender_id: "snd_client_one", sms_status: "pending", sms_error_code: "sender_move_hold", sms_resumes_at: "2026-03-10T00:00:00Z" })];
    }
    return [200, [phoneNumber()]];
  }, async (url, requests) => {
    const provisioned = await run(url, ["number", "provision", "--handle", "sales-agent", "--sender", "snd_client_one"]);
    assert.ifError(provisioned.error);
    assert.deepEqual(requests.at(-1).body, { agent_handle: "sales-agent", type: "local", sender_id: "snd_client_one" });
    assert.match(provisioned.stdout, /Texting starts once sender 'snd_client_one' is approved/);

    const withoutSender = await run(url, ["--json", "number", "provision", "--handle", "sales-agent"]);
    assert.ifError(withoutSender.error);
    assert.deepEqual(requests.at(-1).body, { agent_handle: "sales-agent", type: "local" });

    const listed = await run(url, ["--json", "number", "list", "--sender", "inkbox"]);
    assert.ifError(listed.error);
    assert.equal(requests.at(-1).url, "/api/v1/phone/numbers?sender_id=inkbox");
    assert.equal(JSON.parse(listed.stdout)[0].senderId, "inkbox");

    const moved = await run(url, ["number", "move-sender", "aaaa1111-0000-0000-0000-000000000001", "--sender", "snd_client_one"]);
    assert.ifError(moved.error);
    assert.equal(requests.at(-1).url, "/api/v1/phone/numbers/aaaa1111-0000-0000-0000-000000000001/sender");
    assert.deepEqual(requests.at(-1).body, { sender_id: "snd_client_one", acknowledge_sms_pause: false });
    assert.match(moved.stdout, /Texting resumes at 2026-03-10T00:00:00.000Z/);

    const acknowledged = await run(url, ["--json", "number", "move-sender", "aaaa1111-0000-0000-0000-000000000001", "--sender", "snd_client_one", "--acknowledge-sms-pause"]);
    assert.ifError(acknowledged.error);
    assert.deepEqual(requests.at(-1).body, { sender_id: "snd_client_one", acknowledge_sms_pause: true });
    assert.equal(JSON.parse(acknowledged.stdout).smsResumesAt, "2026-03-10T00:00:00.000Z");

    const missing = await run(url, ["number", "move-sender", "aaaa1111-0000-0000-0000-000000000001"]);
    assert.ok(missing.error);
  });
});

test("sender move-numbers", async () => {
  const results = {
    results: [
      {
        phone_number_id: "aaaa1111-0000-0000-0000-000000000001", moved: true, error: null,
        message: "Texting resumes once the carriers finish moving the number.",
        sms_resumes_at: "2026-03-10T00:00:00Z",
      },
      {
        phone_number_id: "aaaa1111-0000-0000-0000-000000000002", moved: false, error: null,
        message: null, sms_resumes_at: null,
      },
    ],
  };
  await serve(() => [200, results], async (url, requests) => {
    const table = await run(url, [
      "sender", "move-numbers", "snd_client_one",
      "--numbers", "aaaa1111-0000-0000-0000-000000000001,aaaa1111-0000-0000-0000-000000000002",
    ]);
    assert.ifError(table.error);
    assert.equal(requests.at(-1).method, "POST");
    assert.equal(requests.at(-1).url, "/api/v1/compliance/senders/snd_client_one/numbers");
    assert.deepEqual(requests.at(-1).body, {
      acknowledge_sms_pause: false,
      phone_number_ids: ["aaaa1111-0000-0000-0000-000000000001", "aaaa1111-0000-0000-0000-000000000002"],
    });
    assert.match(table.stdout, /2026-03-10T00:00:00.000Z/);
    assert.match(table.stdout, /Moved 1 of 2 number\(s\) to 'snd_client_one'/);

    const json = await run(url, [
      "--json", "sender", "move-numbers", "inkbox", "--from-sender", "snd_client_one",
      "--numbers", "aaaa1111-0000-0000-0000-000000000001", "--acknowledge-sms-pause",
    ]);
    assert.ifError(json.error);
    assert.deepEqual(requests.at(-1).body, {
      acknowledge_sms_pause: true,
      phone_number_ids: ["aaaa1111-0000-0000-0000-000000000001"],
      from_sender_id: "snd_client_one",
    });
    assert.deepEqual(JSON.parse(json.stdout).map((r) => r.moved), [true, false]);

    const count = requests.length;
    const missing = await run(url, ["sender", "move-numbers", "inkbox"]);
    assert.ok(missing.error);
    assert.match(missing.stderr, /pass --numbers, --from-sender, or both/);
    assert.equal(requests.length, count);
  });
});

test("sms-opt-in commands pass --sender as sender_id", async () => {
  await serve((req) => [200, req.url.startsWith("/api/v1/phone/sms-opt-ins?") ? [OPT_IN] : OPT_IN], async (url, requests) => {
    const listed = await run(url, ["--json", "sms-opt-in", "list", "--sender", "snd_client_one"]);
    assert.ifError(listed.error);
    assert.match(requests.at(-1).url, /sender_id=snd_client_one/);
    assert.equal(JSON.parse(listed.stdout)[0].senderId, "snd_client_one");

    for (const [command, suffix] of [["get", ""], ["opt-in", "/opt-in"], ["opt-out", "/opt-out"]]) {
      const res = await run(url, ["--json", "sms-opt-in", command, "+15551234567", "--sender", "snd_client_one"]);
      assert.ifError(res.error);
      assert.equal(requests.at(-1).url, `/api/v1/phone/sms-opt-ins/+15551234567${suffix}?sender_id=snd_client_one`);
    }

    const noSender = await run(url, ["--json", "sms-opt-in", "opt-out", "+15551234567"]);
    assert.ifError(noSender.error);
    assert.equal(requests.at(-1).url, "/api/v1/phone/sms-opt-ins/+15551234567/opt-out");
  });
});

test("an unacknowledged pause points to --acknowledge-sms-pause", async () => {
  await serve(() => [409, { detail: { error: "sms_pause_not_acknowledged", message: "This number stops texting until the sender is approved." } }], async (url) => {
    const res = await run(url, ["number", "move-sender", "aaaa1111-0000-0000-0000-000000000001", "--sender", "snd_new"]);
    assert.ok(res.error);
    assert.match(res.stderr, /HTTP 409: sms_pause_not_acknowledged/);
    assert.match(res.stderr, /Hint: Re-run with --acknowledge-sms-pause/);
  });
});
