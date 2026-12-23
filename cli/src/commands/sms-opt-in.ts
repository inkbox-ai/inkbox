import { Command } from "commander";
import { SmsOptInStatus } from "@inkbox/sdk";
import { createClient, getGlobalOpts } from "../client.js";
import { output } from "../output.js";
import { withErrorHandler } from "../errors.js";

export function registerSmsOptInCommands(program: Command): void {
  const optIn = program
    .command("sms-opt-in")
    .description(
      "SMS opt-in / opt-out registry, kept per SMS sender; records stay with their sender " +
        "when a number moves. Opt-ins can be recorded only on an approved registered sender; " +
        "opt-outs on any sender.",
    );
  const senderOption = "--sender <sender-id>";

  optIn
    .command("list")
    .description("List your org's consent rows, newest-updated first")
    .option(
      "--status <state>",
      "Filter by 'opted_in' or 'opted_out' (omit for both)",
    )
    .option("--limit <n>", "Max rows to return (1-200)", "50")
    .option("--offset <n>", "Pagination offset", "0")
    .option(senderOption, "Only rows for this sender (omit for every sender)")
    .action(
      withErrorHandler(async function (
        this: Command,
        cmdOpts: { status?: string; limit: string; offset: string; sender?: string },
      ) {
        const opts = getGlobalOpts(this);
        const inkbox = createClient(opts);
        const rows = await inkbox.smsOptIns.list({
          status: cmdOpts.status as SmsOptInStatus | undefined,
          limit: parseInt(cmdOpts.limit, 10),
          offset: parseInt(cmdOpts.offset, 10),
          senderId: cmdOpts.sender,
        });
        output(rows, {
          json: !!opts.json,
          columns: [
            "receiverNumber",
            "status",
            "source",
            "optedInAt",
            "optedOutAt",
            "updatedAt",
            "senderId",
          ],
        });
      }),
    );

  optIn
    .command("get <receiver-number>")
    .description("Look up the consent state for one recipient (E.164)")
    .option(senderOption, "Sender to read (required when you have several registered senders)")
    .action(
      withErrorHandler(async function (
        this: Command,
        receiverNumber: string,
        cmdOpts: { sender?: string },
      ) {
        const opts = getGlobalOpts(this);
        const inkbox = createClient(opts);
        const row = await inkbox.smsOptIns.get(receiverNumber, { senderId: cmdOpts.sender });
        output(row, { json: !!opts.json });
      }),
    );

  optIn
    .command("opt-in <receiver-number>")
    .description("Mark a recipient as opted in on an approved registered sender (admin-only)")
    .option(senderOption, "Sender to record on (required when you have several registered senders)")
    .action(
      withErrorHandler(async function (
        this: Command,
        receiverNumber: string,
        cmdOpts: { sender?: string },
      ) {
        const opts = getGlobalOpts(this);
        const inkbox = createClient(opts);
        const row = await inkbox.smsOptIns.optIn(receiverNumber, { senderId: cmdOpts.sender });
        output(row, { json: !!opts.json });
      }),
    );

  optIn
    .command("opt-out <receiver-number>")
    .description("Mark a recipient as opted out (admin-only)")
    .option(senderOption, "Sender to record on ('inkbox' for the shared sender; omit for every sender)")
    .action(
      withErrorHandler(async function (
        this: Command,
        receiverNumber: string,
        cmdOpts: { sender?: string },
      ) {
        const opts = getGlobalOpts(this);
        const inkbox = createClient(opts);
        const row = await inkbox.smsOptIns.optOut(receiverNumber, { senderId: cmdOpts.sender });
        output(row, { json: !!opts.json });
      }),
    );
}
