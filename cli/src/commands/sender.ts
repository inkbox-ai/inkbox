import { Command } from "commander";
import type { Sender, SenderNumberMoveResult } from "@inkbox/sdk";
import { createClient, getGlobalOpts } from "../client.js";
import { output, printStatus } from "../output.js";
import { withErrorHandler } from "../errors.js";

function senderRow(sender: Sender): Record<string, unknown> {
  return {
    id: sender.id,
    name: sender.name,
    kind: sender.kind,
    status: sender.status,
    isDefault: sender.isDefault,
    phoneNumberCount: sender.phoneNumberCount,
    maxPhoneNumbers: sender.maxPhoneNumbers ?? "",
  };
}

function collectIds(value: string, previous: string[] = []): string[] {
  return [...previous, ...value.split(",").map((part) => part.trim()).filter(Boolean)];
}

function moveRow(result: SenderNumberMoveResult): Record<string, unknown> {
  return {
    phoneNumberId: result.phoneNumberId,
    moved: result.moved,
    smsResumesAt: result.smsResumesAt?.toISOString() ?? "",
    error: result.error ?? "",
    message: result.message ?? "",
  };
}

function printStatusGuidance(sender: Sender, asJson: boolean): void {
  if (asJson) return;
  if (sender.status === "action_required") {
    printStatus("Action required: finish this sender's registration in the Inkbox Console under Phone → Compliance.");
  } else if (sender.status === "rejected" && sender.statusReason) {
    printStatus(`Rejected: ${sender.statusReason}`);
  }
}

export function registerSenderCommands(program: Command): void {
  const sender = program
    .command("sender")
    .description(
      "SMS senders: the businesses your US local numbers text as. The shared " +
        "sender is 'inkbox'; register more in the Inkbox Console under Phone → Compliance.",
    );

  sender
    .command("list")
    .description("List your senders, shared sender first")
    .option("--limit <n>", "Max senders to return", (v) => parseInt(v, 10))
    .option("--offset <n>", "Pagination offset", (v) => parseInt(v, 10))
    .action(
      withErrorHandler(async function (
        this: Command,
        cmdOpts: { limit?: number; offset?: number },
      ): Promise<void> {
        const opts = getGlobalOpts(this);
        const senders = await createClient(opts).senders.list({
          limit: cmdOpts.limit,
          offset: cmdOpts.offset,
        });
        if (opts.json) {
          output(senders, { json: true });
          return;
        }
        output(senders.map(senderRow), {
          json: false,
          columns: ["id", "name", "kind", "status", "isDefault", "phoneNumberCount", "maxPhoneNumbers"],
        });
      }),
    );

  sender
    .command("get <sender-id>")
    .description("Show one sender ('inkbox' for the shared sender)")
    .action(
      withErrorHandler(async function (this: Command, senderId: string): Promise<void> {
        const opts = getGlobalOpts(this);
        const found = await createClient(opts).senders.get(senderId);
        output(found as unknown as Record<string, unknown>, { json: !!opts.json });
        printStatusGuidance(found, !!opts.json);
      }),
    );

  sender
    .command("set-default <sender-id>")
    .description(
      "Set the sender new numbers join when provisioning names none (admin-only). " +
        "Existing numbers do not move.",
    )
    .action(
      withErrorHandler(async function (this: Command, senderId: string): Promise<void> {
        const opts = getGlobalOpts(this);
        const updated = await createClient(opts).senders.setDefault(senderId);
        if (opts.json) {
          output(updated as unknown as Record<string, unknown>, { json: true });
          return;
        }
        printStatus(`Default sender is now '${updated.name}' (${updated.id}). Existing numbers did not move.`);
      }),
    );

  sender
    .command("move-numbers <sender-id>")
    .description(
      "Move numbers to this sender, all or nothing (admin-only). Numbers that have been " +
        "texting pause for about 24 hours, also when they move from the shared sender to an approved one; on a sender that is not approved yet, " +
        "they resume only after that sender is approved and the 24-hour pause ends. Calls are unaffected. Opt-ins and opt-outs stay with the old sender. " +
        "A number that is not yours, or is released, fails with 404 phone_number_not_found.",
    )
    .option("--numbers <ids>", "Phone number IDs to move (repeat or comma-separate)", collectIds)
    .option("--from-sender <sender-id>", "Move the numbers on this sender; with --numbers, every listed number must be on it or nothing moves (404)")
    .option(
      "--acknowledge-sms-pause",
      "Accept that numbers that can text now pause: ~24h, or, on an unapproved target sender, until it is approved and ~24h have passed",
    )
    .action(
      withErrorHandler(async function (
        this: Command,
        senderId: string,
        cmdOpts: { numbers?: string[]; fromSender?: string; acknowledgeSmsPause?: boolean },
      ): Promise<void> {
        // An empty --numbers must not fall through to a move of every number on --from-sender.
        if (cmdOpts.numbers !== undefined && cmdOpts.numbers.length === 0) {
          throw new Error("--numbers was given but lists no phone number IDs");
        }
        if (cmdOpts.numbers === undefined && cmdOpts.fromSender === undefined) {
          throw new Error("pass --numbers, --from-sender, or both");
        }
        const opts = getGlobalOpts(this);
        const results = await createClient(opts).senders.moveNumbers(senderId, {
          ...(cmdOpts.numbers !== undefined ? { phoneNumberIds: cmdOpts.numbers } : {}),
          ...(cmdOpts.fromSender !== undefined ? { fromSenderId: cmdOpts.fromSender } : {}),
          acknowledgeSmsPause: !!cmdOpts.acknowledgeSmsPause,
        });
        if (opts.json) {
          output(results, { json: true });
          return;
        }
        output(results.map(moveRow), {
          json: false,
          columns: ["phoneNumberId", "moved", "smsResumesAt", "error", "message"],
        });
        const moved = results.filter((r) => r.moved).length;
        printStatus(`Moved ${moved} of ${results.length} number(s) to '${senderId}'.`);
      }),
    );
}
