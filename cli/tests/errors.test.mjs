import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import test from "node:test";
import { A2AProtocolError, InkboxAPIError, StorageLimitExceededError } from "@inkbox/sdk";
import { withErrorHandler } from "../dist/errors.js";

const BILLING_URL = "https://inkbox.ai/console/billing";

// Capture error output and restore the test runner's exit status.
async function runAndCapture(err, json = false) {
  const lines = [];
  const origError = console.error;
  const origExitCode = process.exitCode;
  let exitCode = null;
  console.error = (...args) => lines.push(args.join(" "));
  try {
    await withErrorHandler(async () => {
      throw err;
    }).call(json ? { opts: () => ({ json: true }), parent: null } : undefined);
    exitCode = process.exitCode;
  } finally {
    console.error = origError;
    process.exitCode = origExitCode;
  }
  return { lines, exitCode };
}

test("withErrorHandler renders a 402 storage-limit error with a free-space hint", async () => {
  const { lines, exitCode } = await runAndCapture(
    new StorageLimitExceededError(402, {
      error: "storage_limit_exceeded",
      message:
        "This inbox has reached its storage limit of 2 GiB. Delete messages " +
        `to free space, or upgrade your plan for more: ${BILLING_URL}`,
      upgrade_url: BILLING_URL,
      limit_bytes: 2147483648,
    }),
  );

  assert.equal(exitCode, 1);
  assert.match(
    lines[0],
    /^Error: HTTP 402: This inbox has reached its storage limit of 2 GiB\./,
  );
  // Both delete commands require -i/--identity, so the hint must be copy-pastable.
  assert.match(lines[1], /inkbox email delete <message-id> -i <handle>/);
  assert.match(lines[1], /inkbox email delete-thread <thread-id> -i <handle>/);
  assert.ok(lines[1].endsWith(BILLING_URL));
});

test("withErrorHandler degrades to the generic API error for a string 402 (old server)", async () => {
  const { lines, exitCode } = await runAndCapture(
    new InkboxAPIError(402, "This inbox has reached its storage limit."),
  );

  assert.equal(exitCode, 1);
  assert.equal(
    lines[0],
    "Error: HTTP 402: This inbox has reached its storage limit.",
  );
  assert.equal(lines.length, 1); // no storage hint on an untyped 402
});

test("withErrorHandler renders the message from structured API details", async () => {
  const { lines, exitCode } = await runAndCapture(
    new InkboxAPIError(400, {
      error: "mail_import_invalid_request",
      message: "The import request is invalid.",
    }),
  );

  assert.equal(exitCode, 1);
  assert.deepEqual(lines, [
    "Error: HTTP 400: mail_import_invalid_request: The import request is invalid.",
  ]);
});

test("withErrorHandler renders the Support Agent escalation and checks", async () => {
  const agentSupport =
    "If you cannot resolve this issue, contact the Support Agent. " +
    "Agent Card: https://inkbox.ai/a2a/support/card. " +
    "Check GET https://inkbox.ai/api/v1/identities/{agent_handle}/a2a/settings.";
  const { lines, exitCode } = await runAndCapture(
    new InkboxAPIError(400, "bad request", null, agentSupport),
  );

  assert.equal(exitCode, 1);
  assert.deepEqual(lines, [
    "Error: HTTP 400: bad request",
    `Support: ${agentSupport}`,
  ]);
});

for (const code of [
  "a2a_invitation_issuer_rate_limited",
  "a2a_invitation_issuer_outstanding_limit",
  "a2a_invitation_recipient_unavailable",
  "a2a_invitation_membership_verification_unavailable",
]) {
  test(`withErrorHandler renders invitation Retry-After guidance for ${code}`, async () => {
    const { lines, exitCode } = await runAndCapture(
      new InkboxAPIError(429, { code, message: "Try again later." }, 900),
    );

    assert.equal(exitCode, 1);
    assert.deepEqual(lines, [
      "Error: HTTP 429: Try again later.",
      "Hint: Retry in 900 seconds.",
    ]);
  });
}

for (const [name, message, data] of [
  [
    "an agent's limit on tasks from unclaimed callers",
    "This agent is not accepting more tasks from unclaimed agents right now.",
    {
      quota_type: "a2a.unclaimed_tasks_per_worker_per_24h",
      reset_at: "2026-07-25T00:00:00+00:00",
      retry_after_seconds: 3600,
    },
  ],
  [
    "the caller's outbound message limit",
    "The outbound A2A message quota has been reached. Verifying the agent raises this limit.",
    {
      quota_type: "outbound_a2a_messages_per_identity_per_24hours",
      limit: 100,
      reset_at: "2026-07-25T00:00:00+00:00",
    },
  ],
]) {
  test(`withErrorHandler shows when ${name} resets`, async () => {
    const error = new A2AProtocolError(-32002, message, data);

    const text = await runAndCapture(error);
    const json = await runAndCapture(error, true);

    assert.equal(text.exitCode, 1);
    assert.deepEqual(text.lines, [
      `Error: A2A error -32002: ${message}`,
      "Hint: The limit resets at 2026-07-25T00:00:00.000Z.",
    ]);
    assert.deepEqual(JSON.parse(json.lines[0]).error, {
      type: "A2AProtocolError",
      message: `A2A error -32002: ${message}`,
      code: -32002,
      data,
    });
  });
}

test("withErrorHandler renders an A2A task message limit without a reset hint", async () => {
  const message = "This task has reached its message limit for unclaimed agents. Start a new task.";

  const { lines, exitCode } = await runAndCapture(new A2AProtocolError(-32004, message));

  assert.equal(exitCode, 1);
  assert.deepEqual(lines, [`Error: A2A error -32004: ${message}`]);
});

test("withErrorHandler renders the reason an A2A agent refused a call", async () => {
  const detail =
    "A2A request is not authorized. This agent may not accept tasks from " +
    "unclaimed agents. Have the human who oversees your agent verify it.";
  const error = new InkboxAPIError(403, detail);

  const text = await runAndCapture(error);
  const json = await runAndCapture(error, true);

  assert.equal(text.exitCode, 1);
  assert.deepEqual(text.lines, [`Error: HTTP 403: ${detail}`]);
  const rendered = JSON.parse(json.lines[0]).error;
  assert.equal(rendered.type, "InkboxAPIError");
  assert.equal(rendered.statusCode, 403);
  assert.equal(rendered.message, detail);
  assert.equal(rendered.detail, detail);
});

test("withErrorHandler ignores an A2A reset time that is not a date", async () => {
  const { lines } = await runAndCapture(
    new A2AProtocolError(-32002, "Limit reached", { reset_at: "soon" }),
  );

  assert.deepEqual(lines, ["Error: A2A error -32002: Limit reached"]);
});

test("withErrorHandler shows the code when the message only restates it", async () => {
  const { lines, exitCode } = await runAndCapture(
    new InkboxAPIError(409, { code: "hosted_computer", message: "hosted computer", retryable: false }),
  );

  assert.equal(exitCode, 1);
  assert.equal(lines[0], "Error: HTTP 409: hosted_computer");
});

test("withErrorHandler explains how to release an in-flight mailbox import", async () => {
  const { lines, exitCode } = await runAndCapture(
    new InkboxAPIError(409, {
      error: "mail_import_already_in_flight",
      message: "An import is already in flight for this mailbox.",
    }),
  );

  assert.equal(exitCode, 1);
  assert.equal(
    lines[0],
    "Error: HTTP 409: mail_import_already_in_flight: An import is already in flight for this mailbox.",
  );
  assert.match(lines[1], /inkbox mailbox imports list <email>/);
  assert.match(lines[1], /inkbox mailbox imports cancel <email> <job-id>/);
});

test("withErrorHandler points SMS sender refusals at --sender", async () => {
  const { lines, exitCode } = await runAndCapture(
    new InkboxAPIError(400, {
      error: "sender_id_required",
      message: "Name the sender: this organization has more than one.",
    }),
  );

  assert.equal(exitCode, 1);
  assert.deepEqual(lines, [
    "Error: HTTP 400: sender_id_required: Name the sender: this organization has more than one.",
    "Hint: Pass --sender <sender-id>. List senders with 'inkbox sender list'.",
  ]);
});

test("withErrorHandler renders Retry-After guidance for generic API errors", async () => {
  const { lines } = await runAndCapture(
    new InkboxAPIError(409, { error: "draft_busy", message: "Try later." }, 12),
  );

  assert.deepEqual(lines, [
    "Error: HTTP 409: draft_busy: Try later.",
    "Hint: Retry in 12 seconds.",
  ]);
});

test("withErrorHandler emits one stable JSON error object to stderr", async () => {
  const detail = {
    error: "draft_generation_conflict",
    message: "The draft changed.",
    current_generation: 5,
  };
  const { lines, exitCode } = await runAndCapture(
    new InkboxAPIError(409, detail, 12, "Contact support."),
    true,
  );

  assert.equal(exitCode, 1);
  assert.equal(lines.length, 1);
  assert.deepEqual(JSON.parse(lines[0]), {
    error: {
      type: "InkboxAPIError",
      message: "draft_generation_conflict: The draft changed.",
      statusCode: 409,
      detail,
      retryAfterSeconds: 12,
      agentSupport: "Contact support.",
    },
  });
});

test("large Unicode API errors remain complete JSON when stderr is piped", () => {
  const result = spawnSync(process.execPath, ["--input-type=module", "-e", `
    import { InkboxAPIError } from "@inkbox/sdk";
    import { withErrorHandler } from "./dist/errors.js";
    await withErrorHandler(async () => {
      throw new InkboxAPIError(422, { input: "😀".repeat(262144) });
    }).call({ opts: () => ({ json: true }), parent: null });
  `], { cwd: new URL("..", import.meta.url), maxBuffer: 4 * 1024 * 1024 });

  assert.ifError(result.error);
  assert.equal(result.status, 1);
  assert.equal(result.stdout.length, 0);
  const stderr = new TextDecoder("utf-8", { fatal: true }).decode(result.stderr);
  const { error } = JSON.parse(stderr);
  assert.equal(error.statusCode, 422);
  assert.equal(error.detail.input, "😀".repeat(262144));
});
