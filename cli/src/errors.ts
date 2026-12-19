import {
  A2AProtocolError,
  DuplicateContactRuleError,
  InkboxAPIError,
  InkboxError,
  InkboxVaultKeyError,
  MailImportQuotaExceededError,
  RedundantContactAccessGrantError,
  StorageLimitExceededError,
} from "@inkbox/sdk";
import type { Command } from "commander";
import { getGlobalOpts } from "./client.js";
import { commandOutput, diagnosticJson, finishCommandOutput, noticeFields, renderNotices, validateMetadataOutput } from "./response-metadata.js";

function importAlreadyInFlight(err: InkboxAPIError): boolean {
  return (
    err.statusCode === 409
    && typeof err.detail === "object"
    && err.detail !== null
    && err.detail["error"] === "mail_import_already_in_flight"
  );
}

function errorCode(err: InkboxAPIError): unknown {
  return typeof err.detail === "object" && err.detail !== null ? err.detail["error"] : undefined;
}

// Point SMS sender refusals at the flag or command that resolves them.
function senderHint(err: InkboxAPIError): string | null {
  switch (errorCode(err)) {
    case "sms_pause_not_acknowledged":
      return "Hint: Re-run with --acknowledge-sms-pause to accept that texting pauses during the move.";
    case "sender_id_required":
      return "Hint: Pass --sender <sender-id>. List senders with 'inkbox sender list'.";
    case "sms_sender_not_found":
      return "Hint: List senders with 'inkbox sender list'.";
    case "phone_number_not_found":
      return "Hint: List your numbers with 'inkbox number list'.";
    default:
      return null;
  }
}

function renderDetail(detail: string | Record<string, unknown>): string {
  if (typeof detail === "string") return detail;
  const message = detail?.message;
  const code = detail?.error;
  if (typeof code === "string" && code) {
    return typeof message === "string" && message ? `${code}: ${message}` : code;
  }
  const named = detail?.code;
  // A message that only restates the code reads better as the code itself.
  if (typeof message === "string" && message && !(typeof named === "string" && message === named.replaceAll("_", " "))) return message;
  return typeof named === "string" ? named : JSON.stringify(detail);
}

// A limit error from an A2A agent reports when the limit resets.
function a2aResetAt(err: A2AProtocolError): string | null {
  const data = err.data;
  if (typeof data !== "object" || data === null) return null;
  const resetAt = (data as Record<string, unknown>).reset_at;
  if (typeof resetAt !== "string") return null;
  const parsed = Date.parse(resetAt);
  return Number.isFinite(parsed) ? new Date(parsed).toISOString() : null;
}

function renderAgentSupport(err: InkboxAPIError): void {
  if (err.agentSupport) console.error(`Support: ${err.agentSupport}`);
}

function wantsJson(command: unknown): boolean {
  return !!command && typeof (command as Command).opts === "function"
    && !!getGlobalOpts(command as Command).json;
}

function renderJsonError(err: unknown): void {
  const requestKey = err instanceof Error && "idempotencyKey" in err && typeof err.idempotencyKey === "string"
    ? { idempotencyKey: err.idempotencyKey } : {};
  const billingRequestKey = err instanceof Error && "requestKey" in err && typeof err.requestKey === "string"
    ? { requestKey: err.requestKey } : {};
  if (err instanceof InkboxAPIError) {
    console.error(diagnosticJson({
      ...noticeFields(),
      error: {
        ...requestKey,
        ...billingRequestKey,
        type: err.name,
        message: renderDetail(err.detail),
        statusCode: err.statusCode,
        detail: err.detail,
        retryAfterSeconds: err.retryAfterSeconds,
        agentSupport: err.agentSupport,
      },
    }));
    return;
  }
  if (err instanceof A2AProtocolError) {
    console.error(diagnosticJson({
      ...noticeFields(),
      error: { type: err.name, message: err.message, code: err.code, data: err.data ?? null },
    }));
    return;
  }
  if (err instanceof Error) {
    console.error(diagnosticJson({ error: { type: err.name, message: err.message, ...requestKey, ...billingRequestKey }, ...noticeFields() }));
    return;
  }
  console.error(diagnosticJson({ error: { type: "UnknownError", message: "An unknown error occurred." }, ...noticeFields() }));
}

export function withErrorHandler<T extends unknown[]>(
  fn: (...args: T) => Promise<void>,
): (...args: T) => Promise<void> {
  return async function (this: unknown, ...args: T) {
    const command = this && typeof (this as Command).opts === "function" ? this as Command : undefined;
    const opts = command ? getGlobalOpts(command) : {};
    return commandOutput.run({ json: !!opts.json, envelope: !!opts.withResponseMetadata, notices: [], data: null }, async () => {
      try {
        validateMetadataOutput(command);
        await fn.call(this, ...args);
        finishCommandOutput();
      } catch (err) {
        if (wantsJson(this)) {
          renderJsonError(err);
        } else if (err instanceof DuplicateContactRuleError) {
          console.error(
            `Error: HTTP ${err.statusCode}: duplicate rule (existing_rule_id=${err.existingRuleId})`,
          );
        } else if (err instanceof RedundantContactAccessGrantError) {
          console.error(
            `Error: HTTP ${err.statusCode}: redundant grant — ${err.detailMessage}`,
          );
        } else if (err instanceof StorageLimitExceededError) {
          console.error(
            `Error: HTTP ${err.statusCode}: ${err.detailMessage || renderDetail(err.detail)}`,
          );
          console.error(
            "Hint: Free space with 'inkbox email delete <message-id> -i <handle>' " +
              "or 'inkbox email delete-thread <thread-id> -i <handle>' " +
              "(reclaim is immediate), or upgrade the plan" +
              (err.upgradeUrl ? `: ${err.upgradeUrl}` : "."),
          );
        } else if (err instanceof MailImportQuotaExceededError) {
          console.error(`Error: HTTP ${err.statusCode}: ${err.detailMessage || renderDetail(err.detail)}`);
          if (err.retryAfterSeconds !== null) {
            console.error(`Hint: Retry in ${err.retryAfterSeconds} seconds.`);
          }
        } else if (err instanceof InkboxAPIError) {
          console.error(`Error: HTTP ${err.statusCode}: ${renderDetail(err.detail)}`);
          if (err.retryAfterSeconds !== null) {
            console.error(`Hint: Retry in ${err.retryAfterSeconds} seconds.`);
          }
          if (err.statusCode === 401) {
            console.error("Hint: Check your API key.");
          }
          const hint = senderHint(err);
          if (hint) console.error(hint);
          if (importAlreadyInFlight(err)) {
            console.error(
              "Hint: List the mailbox's jobs with 'inkbox mailbox imports list <email>' " +
                "and release an abandoned one with 'inkbox mailbox imports cancel <email> <job-id>'.",
            );
          }
        } else if (err instanceof InkboxVaultKeyError) {
          console.error(`Error: ${err.message}`);
          console.error(
            "Hint: Set INKBOX_VAULT_KEY or pass --vault-key.",
          );
        } else if (err instanceof A2AProtocolError) {
          console.error(`Error: ${err.message}`);
          const resetAt = a2aResetAt(err);
          if (resetAt) console.error(`Hint: The limit resets at ${resetAt}.`);
        } else if (err instanceof InkboxError) {
          console.error(`Error: ${err.message}`);
        } else if (err instanceof Error) {
          console.error(`Error: ${err.message}`);
        } else {
          console.error("An unknown error occurred.");
        }
        if (!wantsJson(this) && err instanceof InkboxAPIError) renderAgentSupport(err);
        if (!wantsJson(this) && err instanceof Error && "idempotencyKey" in err && typeof err.idempotencyKey === "string") {
          console.error(`Request key: ${err.idempotencyKey}. Keep this key when retrying this message.`);
        }
        if (!wantsJson(this) && err instanceof Error && "requestKey" in err && typeof err.requestKey === "string") {
          console.error(`Request key: ${err.requestKey}. Keep this key and the same arguments when retrying this action.`);
        }
        if (!wantsJson(this)) renderNotices();
        // Allow piped stderr to drain before exiting, including large JSON errors.
        process.exitCode = 1;
      }
    });
  };
}
