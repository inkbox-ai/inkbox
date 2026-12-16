import { Command } from "commander";
import type { Sender } from "@inkbox/sdk";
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
}
