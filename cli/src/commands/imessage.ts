import { readFile } from "node:fs/promises";
import { basename } from "node:path";
import { Command, Option } from "commander";
import { addDirectionalRuleOptions, directionalRuleOptions } from "../contact-rules.js";
import { printStatus } from "../output.js";
import type { AgentIdentity, IMessageConnectionSearchOptions } from "@inkbox/sdk";
import { createClient, getGlobalOpts } from "../client.js";
import { output, outputContactRules } from "../output.js";
import { withErrorHandler } from "../errors.js";

export const IMESSAGE_SENDABLE_REACTIONS = [
  "love",
  "like",
  "dislike",
  "laugh",
  "emphasize",
  "question",
  "eyes",
] as const;

const IMESSAGE_LIST_COLUMNS = [
  "id",
  "direction",
  "conversationId",
  "remoteNumber",
  "localNumber",
  "lineType",
  "service",
  "content",
  "isRead",
  "createdAt",
];

const IMESSAGE_GROUP_LIST_COLUMNS = [
  "id",
  "direction",
  "conversationId",
  "remoteNumber",
  "localNumber",
  "lineType",
  "senderNumber",
  "participants",
  "isGroup",
  "service",
  "content",
  "isRead",
  "createdAt",
];

const IMESSAGE_CONVERSATION_COLUMNS = [
  "id",
  "remoteNumber",
  "localNumber",
  "lineType",
  "latestText",
  "latestDirection",
  "latestHasMedia",
  "unreadCount",
  "totalCount",
  "latestMessageAt",
];

const IMESSAGE_GROUP_CONVERSATION_COLUMNS = [
  "id",
  "remoteNumber",
  "localNumber",
  "lineType",
  "participants",
  "isGroup",
  "groupCreationStatus",
  "latestText",
  "latestDirection",
  "latestHasMedia",
  "unreadCount",
  "totalCount",
  "latestMessageAt",
];

const LINE_COLUMNS = [
  "id", "number", "lineType", "status", "agentHandle", "agentCount", "personCount", "groupCount",
];

const GROUP_CONNECTION_COLUMNS = [
  "id", "agentIdentityId", "number", "origin", "code", "status", "groupName", "expiresAt",
];

const CONTACT_RULE_COLUMNS = [
  "direction",
  "id",
  "agentIdentityId",
  "action",
  "matchType",
  "matchTarget",
  "contact",
  "status",
  "createdAt",
];

type SendIMessageOptions = Parameters<AgentIdentity["sendIMessage"]>[0];

export interface IMessageSendCommandOptions {
  identity: string;
  to?: string;
  conversationId?: string;
  replyToMessageId?: string;
  plainReplyFallback?: boolean;
  text?: string;
  mediaUrl?: string;
  sendStyle?: string;
  voiceNote?: boolean;
  fallbackToText?: boolean;
  idempotencyKey?: string;
}

export function buildIMessageSendOptions(
  cmdOpts: IMessageSendCommandOptions,
): { sendOptions: SendIMessageOptions } | { error: string } {
  const recipients = (cmdOpts.to ?? "")
    .split(",")
    .map((recipient) => recipient.trim())
    .filter(Boolean);
  if (recipients.length > 0 && cmdOpts.conversationId) {
    return { error: "Pass either --to or --conversation-id, not both." };
  }
  if (recipients.length === 0 && !cmdOpts.conversationId) {
    return { error: "Pass --to or --conversation-id." };
  }
  if (!cmdOpts.text && !cmdOpts.mediaUrl) {
    return { error: "Pass --text, --media-url, or both." };
  }
  if (cmdOpts.replyToMessageId !== undefined && !cmdOpts.replyToMessageId.trim()) {
    return { error: "--reply-to-message-id must not be empty." };
  }
  if (cmdOpts.replyToMessageId !== undefined && !cmdOpts.conversationId) {
    return { error: "--reply-to-message-id requires --conversation-id." };
  }
  if (cmdOpts.plainReplyFallback === false && cmdOpts.replyToMessageId === undefined) {
    return { error: "--no-plain-reply-fallback requires --reply-to-message-id." };
  }
  if (cmdOpts.voiceNote && (!cmdOpts.text || cmdOpts.mediaUrl || cmdOpts.sendStyle)) {
    return { error: "--voice-note requires --text and no --media-url or --send-style." };
  }
  if (cmdOpts.fallbackToText === false && !cmdOpts.voiceNote) {
    return { error: "--no-fallback-to-text requires --voice-note." };
  }
  const sendOptions: SendIMessageOptions = {};
  if (cmdOpts.replyToMessageId !== undefined) {
    sendOptions.replyToMessageId = cmdOpts.replyToMessageId;
    sendOptions.plainReplyFallback = cmdOpts.plainReplyFallback ?? true;
  }
  if (cmdOpts.idempotencyKey !== undefined) sendOptions.idempotencyKey = cmdOpts.idempotencyKey;
  if (recipients.length > 0) {
    sendOptions.to = recipients.length === 1 ? recipients[0] : recipients;
  }
  if (cmdOpts.conversationId) sendOptions.conversationId = cmdOpts.conversationId;
  if (cmdOpts.text) sendOptions.text = cmdOpts.text;
  if (cmdOpts.mediaUrl) sendOptions.mediaUrls = [cmdOpts.mediaUrl];
  if (cmdOpts.sendStyle) sendOptions.sendStyle = cmdOpts.sendStyle;
  if (cmdOpts.voiceNote) sendOptions.sendAsVoiceNote = true;
  if (cmdOpts.voiceNote && cmdOpts.fallbackToText === false) sendOptions.fallbackToText = false;
  return { sendOptions };
}

function registerContactRuleCommands(parent: Command): void {
  const rule = parent
    .command("contact-rule")
    .description("Manage per-identity iMessage allow/block rules");

  rule
    .command("list")
    .description("List iMessage contact rules for an identity")
    .requiredOption("-i, --identity <handle>", "Agent identity handle")
    .option("--action <action>", "Filter by 'allow' or 'block'")
    .option("--limit <n>", "Max results", "50")
    .option("--offset <n>", "Pagination offset", "0")
    .action(
      withErrorHandler(async function (
        this: Command,
        cmdOpts: { identity: string; action?: string; limit: string; offset: string },
      ) {
        const opts = getGlobalOpts(this);
        const inkbox = createClient(opts);
        const rules = await inkbox.imessageContactRules.list(cmdOpts.identity, {
          ...directionalRuleOptions(this),
          action: cmdOpts.action as never,
          limit: parseInt(cmdOpts.limit, 10),
          offset: parseInt(cmdOpts.offset, 10),
        });
        outputContactRules(rules, { json: !!opts.json, columns: CONTACT_RULE_COLUMNS });
      }),
    );

  rule
    .command("create")
    .description("Create an iMessage contact rule for an identity")
    .requiredOption("-i, --identity <handle>", "Agent identity handle")
    .requiredOption("--action <action>", "'allow' or 'block'")
    .requiredOption("--match-target <number>", "Phone number to match (E.164)")
    .action(
      withErrorHandler(async function (
        this: Command,
        cmdOpts: { identity: string; action: string; matchTarget: string },
      ) {
        if (cmdOpts.action !== "allow" && cmdOpts.action !== "block") {
          throw new Error("--action must be 'allow' or 'block'");
        }
        const opts = getGlobalOpts(this);
        const inkbox = createClient(opts);
        const row = await inkbox.imessageContactRules.create(cmdOpts.identity, {
          ...directionalRuleOptions(this),
          action: cmdOpts.action as never,
          matchTarget: cmdOpts.matchTarget,
        });
        output(row, { json: !!opts.json });
      }),
    );

  rule
    .command("update <rule-id>")
    .description("Update an iMessage contact rule's action (admin-only)")
    .requiredOption("-i, --identity <handle>", "Agent identity handle")
    .requiredOption("--action <action>", "'allow' or 'block'")
    .action(
      withErrorHandler(async function (
        this: Command,
        ruleId: string,
        cmdOpts: { identity: string; action: string },
      ) {
        if (cmdOpts.action !== undefined && cmdOpts.action !== "allow" && cmdOpts.action !== "block") {
          throw new Error("--action must be 'allow' or 'block'");
        }
        const opts = getGlobalOpts(this);
        const inkbox = createClient(opts);
        const row = await inkbox.imessageContactRules.update(
          cmdOpts.identity,
          ruleId,
          { action: cmdOpts.action as never, ...directionalRuleOptions(this) },
        );
        output(row, { json: !!opts.json });
      }),
    );

  rule
    .command("delete <rule-id>")
    .description("Delete an iMessage contact rule (admin-only)")
    .requiredOption("-i, --identity <handle>", "Agent identity handle")
    .action(
      withErrorHandler(async function (
        this: Command,
        ruleId: string,
        cmdOpts: { identity: string },
      ) {
        const opts = getGlobalOpts(this);
        const inkbox = createClient(opts);
        await inkbox.imessageContactRules.delete(cmdOpts.identity, ruleId);
        printStatus(`Deleted iMessage contact rule '${ruleId}'.`);
      }),
    );

  rule
    .command("list-all")
    .description("Org-wide list of iMessage contact rules (admin-only)")
    .option("--agent-identity-id <id>", "Narrow to one agent identity by id")
    .option("--action <action>", "Filter by 'allow' or 'block'")
    .option("--limit <n>", "Max results", "50")
    .option("--offset <n>", "Pagination offset", "0")
    .action(
      withErrorHandler(async function (
        this: Command,
        cmdOpts: {
          agentIdentityId?: string;
          action?: string;
          limit: string;
          offset: string;
        },
      ) {
        const opts = getGlobalOpts(this);
        const inkbox = createClient(opts);
        const rules = await inkbox.imessageContactRules.listAll({
          ...directionalRuleOptions(this),
          agentIdentityId: cmdOpts.agentIdentityId,
          action: cmdOpts.action as never,
          limit: parseInt(cmdOpts.limit, 10),
          offset: parseInt(cmdOpts.offset, 10),
        });
        outputContactRules(rules, { json: !!opts.json, columns: CONTACT_RULE_COLUMNS });
      }),
    );
  addDirectionalRuleOptions(rule);
}

export function registerIMessageCommands(program: Command): void {
  const imessage = program
    .command("imessage")
    .description("Send iMessages and manage numbers and connections");

  imessage
    .command("lines")
    .description("List your iMessage numbers and Inkbox shared number usage (admin API key only)")
    .action(withErrorHandler(async function (this: Command) {
      const global = getGlobalOpts(this);
      const result = await createClient(global).imessages.listLines();
      if (global.json) return output(result, { json: true });
      output(result.lines, { json: false, columns: LINE_COLUMNS });
      const ownsShared = result.lines.some((line) => line.lineType === "organization_shared");
      // Once an organization shares its own numbers, only earlier connections stay on Inkbox numbers.
      if (ownsShared) printStatus("Inkbox shared numbers: %d people", result.inkboxShared.personCount);
      else printStatus("Inkbox shared numbers: %d agents, %d people", result.inkboxShared.agentCount, result.inkboxShared.personCount);
    }));

  imessage
    .command("add-lines")
    .description("Add shared numbers within quota (admin API key only; watch the short video in the Inkbox console first)")
    .option("--quantity <n>", "How many numbers to add, 1–10", "1")
    .requiredOption("--idempotency-key <key>", "Generate once; reuse with the same quantity on retries")
    .action(withErrorHandler(async function (this: Command, opts: { quantity: string; idempotencyKey: string }) {
      const global = getGlobalOpts(this);
      if (!/^(?:[1-9]|10)$/.test(opts.quantity)) throw new Error("Quantity must be an integer from 1 to 10.");
      const result = await createClient(global).imessages.addLines({
        quantity: Number(opts.quantity), idempotencyKey: opts.idempotencyKey,
      });
      output(global.json ? result : result.lines, { json: !!global.json, columns: LINE_COLUMNS });
    }));

  for (const [name, description, method] of [
    ["share-line", "Share a number nobody uses yet among your agents", "shareLine"],
    ["stop-sharing-line", "Disconnect everyone on this number and keep it, with nobody using it; billing stays unchanged", "stopSharingLine"],
  ] as const) {
    imessage
      .command(name + " <line-id>")
      .description(description + " (admin API key only)")
      .action(withErrorHandler(async function (this: Command, lineId: string) {
        const global = getGlobalOpts(this);
        output(await createClient(global).imessages[method](lineId), { json: !!global.json });
      }));
  }

  imessage
    .command("connections")
    .description("Search people and groups (admin API key only)")
    .option("--q <query>", "Contact name, number or agent handle")
    .option("--participants <addresses...>", "Match any exact email address or E.164 phone number, including in groups")
    .option("-i, --identity <handle>", "Only this agent identity")
    .option("--line-id <id>", "Only this number")
    .addOption(new Option("--line-type <type>").choices(["dedicated", "organization_shared", "inkbox_shared"]))
    .addOption(new Option("--kind <kind>").choices(["person", "group"]))
    .addOption(new Option("--status <status>").choices(["connected", "no_messages"]))
    .option("--include-ended", "Also return ended connections after live results (requires --q or --participants, and connected status)")
    .addOption(new Option("--sort <order>").choices(["newest", "oldest"]))
    .option("--cursor <cursor>", "Continue with the same filters")
    .option("--limit <n>", "Page size, 1–100", "50")
    .action(withErrorHandler(async function (
      this: Command,
      opts: Omit<IMessageConnectionSearchOptions, "limit" | "agentIdentityId"> & { identity?: string; limit: string },
    ) {
      const global = getGlobalOpts(this);
      if (!/^[0-9]+$/.test(opts.limit)) throw new Error("Limit must be an integer from 1 to 100.");
      const client = createClient(global);
      const identity = opts.identity ? await client.getIdentity(opts.identity) : null;
      const page = await client.imessages.searchConnections({
        q: opts.q, kind: opts.kind, status: opts.status, includeEnded: opts.includeEnded,
        participants: opts.participants,
        agentIdentityId: identity?.id, lineId: opts.lineId, lineType: opts.lineType,
        sort: opts.sort, cursor: opts.cursor, limit: Number(opts.limit),
      });
      if (global.json) return output(page, { json: true });
      const { items, ...summary } = page;
      output(items, { json: false, columns: [
        "id", "kind", "status", "participants", "agentHandle", "localNumber", "lineType",
        "lastMessageAt", "codeExpiresAt", "endedAt", "endReason", "canDisconnect",
      ] });
      output(summary, { json: false });
    }));

  imessage
    .command("get-connection <connection-id>")
    .description("Read one connection, connected or ended: its number, status and end reason (admin API key only)")
    .action(withErrorHandler(async function (this: Command, connectionId: string) {
      const global = getGlobalOpts(this);
      output(await createClient(global).imessages.getConnection(connectionId), { json: !!global.json });
    }));

  imessage
    .command("connection-counts")
    .description("Count people and groups per agent (admin API key only)")
    .action(withErrorHandler(async function (this: Command) {
      const global = getGlobalOpts(this);
      const result = await createClient(global).imessages.getConnectionCounts();
      output(global.json ? result : result.agents, {
        json: !!global.json, columns: ["agentIdentityId", "personCount", "groupCount"],
      });
    }));

  imessage
    .command("triage-number")
    .description("Show the iMessage router number and the command humans text to connect")
    .action(
      withErrorHandler(async function (this: Command) {
        const opts = getGlobalOpts(this);
        const inkbox = createClient(opts);
        const triage = await inkbox.imessages.getTriageNumber();
        output(
          {
            number: triage.number,
            connectCommand: triage.connectCommand,
          },
          { json: !!opts.json },
        );
      }),
    );

  imessage
    .command("group-connect")
    .description("Request a shared number and a one-time code for an existing iMessage group; sends nothing (admin API key only)")
    .requiredOption("-i, --identity <handle>", "Agent identity handle")
    .action(withErrorHandler(async function (this: Command, opts: { identity: string }) {
      const global = getGlobalOpts(this);
      const client = createClient(global);
      const identity = await client.getIdentity(opts.identity);
      const connection = await client.imessages.createGroupConnection({ agentIdentityId: identity.id });
      if (global.json) {
        output(connection, { json: true });
        return;
      }
      if (connection.expiresAt && Date.now() > connection.expiresAt.getTime()) {
        console.log(`The code expired at ${connection.expiresAt.toISOString()}.`);
        console.log(`If you sent it in time, poll with: inkbox imessage get-group-connection ${connection.id}`);
      } else {
        console.log(`Number: ${connection.number}`);
        console.log(`Code: ${connection.code ?? "-"}`);
        if (connection.expiresAt) {
          console.log(`Add the number to the iMessage group, then post the code there as plain text before ${connection.expiresAt.toISOString()}.`);
        }
      }
      console.log(`Connection: ${connection.id} (${connection.status})`);
    }));

  imessage
    .command("group-connections")
    .description("List pending and active group connections on shared numbers (admin API key only)")
    .option("-i, --identity <handle>", "Only this agent identity")
    .action(withErrorHandler(async function (this: Command, opts: { identity?: string }) {
      const global = getGlobalOpts(this);
      const client = createClient(global);
      const identity = opts.identity ? await client.getIdentity(opts.identity) : null;
      const rows = await client.imessages.listGroupConnections(identity ? { agentIdentityId: identity.id } : {});
      output(rows, { json: !!global.json, columns: GROUP_CONNECTION_COLUMNS });
    }));

  imessage
    .command("get-group-connection <connection-id>")
    .description("Read a group connection; poll until active or released (admin API key only)")
    .action(withErrorHandler(async function (this: Command, connectionId: string) {
      const global = getGlobalOpts(this);
      output(await createClient(global).imessages.getGroupConnection(connectionId), { json: !!global.json });
    }));

  imessage
    .command("change-group-number <connection-id>")
    .description("Offer a different shared number for a pending group connection with a fresh deadline (admin API key only)")
    .action(withErrorHandler(async function (this: Command, connectionId: string) {
      const global = getGlobalOpts(this);
      output(await createClient(global).imessages.changeGroupConnectionNumber(connectionId), { json: !!global.json });
    }));

  imessage
    .command("delete-group-connection <connection-id>")
    .alias("group-disconnect")
    .description("Disconnect the agent from a group or cancel a pending request; fails with HTTP 404 once the connection has ended (admin API key only)")
    .action(withErrorHandler(async function (this: Command, connectionId: string) {
      const global = getGlobalOpts(this);
      await createClient(global).imessages.deleteGroupConnection(connectionId);
      output({ released: true }, { json: !!global.json });
    }));

  imessage
    .command("get <message-id>")
    .description("Read an iMessage and its current delivery status")
    .requiredOption("-i, --identity <handle>", "Agent identity handle")
    .action(withErrorHandler(async function (this: Command, messageId: string, options: { identity: string }) {
      const global = getGlobalOpts(this);
      const client = createClient(global);
      const identity = await client.getIdentity(options.identity);
      output(await client.imessages.get(messageId, { agentIdentityId: identity.id }), { json: !!global.json });
    }));

  imessage
    .command("send")
    .description("Send an iMessage or reply to an existing conversation. New groups use the agent's own line or an organization-owned shared line.")
    .option("--idempotency-key <key>", "Reuse this key when retrying the same message")
    .requiredOption("-i, --identity <handle>", "Agent identity handle")
    .option("--to <numbers>", "One E.164 recipient or a comma-separated group")
    .option("--conversation-id <id>", "Existing conversation UUID to reply into")
    .option("--reply-to-message-id <id>", "Reply to this message within the conversation")
    .option("--no-plain-reply-fallback", "Require native threading; fail instead of sending an ordinary message")
    .option("--text <text>", "Message body")
    .option("--media-url <url>", "Media URL (at most one)")
    .option(
      "--send-style <style>",
      "Expressive style for one-to-one or group sends (e.g. slam, confetti)",
    )
    .option("--voice-note", "Speak --text (at most 600 characters) in the agent's voice and send it as a native voice note")
    .option("--no-fallback-to-text", "With --voice-note, fail instead of sending the text when a voice note can't be produced")
    .action(
      withErrorHandler(async function (
        this: Command,
        cmdOpts: IMessageSendCommandOptions,
      ) {
        const sendResult = buildIMessageSendOptions(cmdOpts);
        if ("error" in sendResult) {
          console.error(sendResult.error);
          process.exit(1);
        }

        const opts = getGlobalOpts(this);
        const inkbox = createClient(opts);
        const identity = await inkbox.getIdentity(cmdOpts.identity);
        const msg = await identity.sendIMessage(sendResult.sendOptions);
        output(
          {
            id: msg.id,
            localNumber: msg.localNumber,
            lineType: msg.lineType,
            direction: msg.direction,
            remote: msg.remoteNumber,
            sender: msg.senderNumber,
            participants: msg.participants,
            isGroup: msg.isGroup,
            conversationId: msg.conversationId,
            replyToMessageId: msg.replyToMessageId,
            threadId: msg.threadId,
            threadRootMessageId: msg.threadRootMessageId,
            service: msg.service,
            content: msg.content,
            status: msg.status,
            createdAt: msg.createdAt,
          },
          { json: !!opts.json },
        );
      }),
    );

  imessage
    .command("list")
    .description("List iMessages")
    .requiredOption("-i, --identity <handle>", "Agent identity handle")
    .option("--conversation-id <id>", "Narrow to one conversation")
    .option("--thread-id <id>", "Narrow to a thread (requires --conversation-id)")
    .option("--limit <n>", "Max results", "50")
    .option("--offset <n>", "Pagination offset", "0")
    .option("--unread-only", "Show only unread messages")
    .option("--include-groups", "Include group messages")
    .option("--start-datetime <date>", "Only messages with created_at >= this date/instant")
    .option("--end-datetime <date>", "Only messages with created_at <= this date (bare date is whole-day inclusive)")
    .option("--tz <zone>", "IANA timezone for bare/zone-less dates (default UTC)")
    .action(
      withErrorHandler(async function (
        this: Command,
        cmdOpts: {
          identity: string;
          conversationId?: string;
          threadId?: string;
          limit: string;
          offset: string;
          unreadOnly?: boolean;
          includeGroups?: boolean;
          startDatetime?: string;
          endDatetime?: string;
          tz?: string;
        },
      ) {
        if (cmdOpts.threadId !== undefined && !cmdOpts.conversationId) {
          throw new Error("--thread-id requires --conversation-id.");
        }
        const opts = getGlobalOpts(this);
        const inkbox = createClient(opts);
        const identity = await inkbox.getIdentity(cmdOpts.identity);
        const msgs = await identity.listIMessages({
          conversationId: cmdOpts.conversationId,
          threadId: cmdOpts.threadId,
          limit: parseInt(cmdOpts.limit, 10),
          offset: parseInt(cmdOpts.offset, 10),
          isRead: cmdOpts.unreadOnly ? false : undefined,
          includeGroups: cmdOpts.includeGroups,
          startDatetime: cmdOpts.startDatetime,
          endDatetime: cmdOpts.endDatetime,
          tz: cmdOpts.tz,
        });
        output(msgs, {
          json: !!opts.json,
          columns: cmdOpts.includeGroups || msgs.some((message) => message.isGroup)
            ? IMESSAGE_GROUP_LIST_COLUMNS
            : IMESSAGE_LIST_COLUMNS,
        });
      }),
    );

  imessage
    .command("assignments")
    .description("List recipients actively connected to this identity (newest first)")
    .requiredOption("-i, --identity <handle>", "Agent identity handle")
    .option("--limit <n>", "Max results", "50")
    .option("--offset <n>", "Pagination offset", "0")
    .action(
      withErrorHandler(async function (
        this: Command,
        cmdOpts: { identity: string; limit: string; offset: string },
      ) {
        const opts = getGlobalOpts(this);
        const inkbox = createClient(opts);
        const identity = await inkbox.getIdentity(cmdOpts.identity);
        const rows = await identity.listIMessageAssignments({
          limit: parseInt(cmdOpts.limit, 10),
          offset: parseInt(cmdOpts.offset, 10),
        });
        output(rows, {
          json: !!opts.json,
          columns: ["id", "remoteNumber", "localNumber", "lineType", "status", "createdAt"],
        });
      }),
    );

  imessage
    .command("disconnect <assignment-id>")
    .description("Release an active connection (admin API key only); the recipient is not notified and can reconnect")
    .action(
      withErrorHandler(async function (this: Command, assignmentId: string) {
        const opts = getGlobalOpts(this);
        const inkbox = createClient(opts);
        await inkbox.imessages.releaseAssignment(assignmentId);
        output({ id: assignmentId, released: true }, { json: !!opts.json });
      }),
    );

  imessage
    .command("conversations")
    .description("List iMessage conversation summaries")
    .requiredOption("-i, --identity <handle>", "Agent identity handle")
    .option("--limit <n>", "Max results", "50")
    .option("--offset <n>", "Pagination offset", "0")
    .option("--include-groups", "Include group conversations")
    .option("--participants <addresses...>", "Match any email address or E.164 phone number")
    .option("--contact-id <id>", "Match a saved contact; mutually exclusive with --participants")
    .option("--start-datetime <date>", "Only conversations with created_at >= this date/instant")
    .option("--end-datetime <date>", "Only conversations with created_at <= this date (bare date is whole-day inclusive)")
    .option("--tz <zone>", "IANA timezone for bare/zone-less dates (default UTC)")
    .action(
      withErrorHandler(async function (
        this: Command,
        cmdOpts: {
          identity: string;
          limit: string;
          offset: string;
          includeGroups?: boolean;
          participants?: string[];
          contactId?: string;
          startDatetime?: string;
          endDatetime?: string;
          tz?: string;
        },
      ) {
        const opts = getGlobalOpts(this);
        const inkbox = createClient(opts);
        const identity = await inkbox.getIdentity(cmdOpts.identity);
        const convos = await identity.listIMessageConversations({
          limit: parseInt(cmdOpts.limit, 10),
          offset: parseInt(cmdOpts.offset, 10),
          includeGroups: cmdOpts.includeGroups,
          startDatetime: cmdOpts.startDatetime,
          endDatetime: cmdOpts.endDatetime,
          tz: cmdOpts.tz,
          participants: cmdOpts.participants,
          contactId: cmdOpts.contactId,
        });
        output(convos, {
          json: !!opts.json,
          columns: cmdOpts.includeGroups || convos.some((conversation) => conversation.isGroup)
            ? IMESSAGE_GROUP_CONVERSATION_COLUMNS
            : IMESSAGE_CONVERSATION_COLUMNS,
        });
      }),
    );

  imessage
    .command("conversation <conversation-id>")
    .description("Get messages in an iMessage conversation")
    .requiredOption("-i, --identity <handle>", "Agent identity handle")
    .option("--thread-id <id>", "Narrow to one thread")
    .option("--limit <n>", "Max results", "50")
    .option("--offset <n>", "Pagination offset", "0")
    .action(
      withErrorHandler(async function (
        this: Command,
        conversationId: string,
        cmdOpts: { identity: string; limit: string; offset: string; threadId?: string },
      ) {
        const opts = getGlobalOpts(this);
        const inkbox = createClient(opts);
        const identity = await inkbox.getIdentity(cmdOpts.identity);
        const msgs = await identity.listIMessages({
          conversationId,
          threadId: cmdOpts.threadId,
          limit: parseInt(cmdOpts.limit, 10),
          offset: parseInt(cmdOpts.offset, 10),
        });
        output(msgs, {
          json: !!opts.json,
          columns: msgs.some((message) => message.isGroup)
            ? IMESSAGE_GROUP_LIST_COLUMNS
            : IMESSAGE_LIST_COLUMNS,
        });
      }),
    );

  imessage
    .command("thread <message-id>")
    .description("Get a chronological thread page using any message in it")
    .requiredOption("-i, --identity <handle>", "Agent identity handle")
    .option("--limit <n>", "Max results (1–200)", "50")
    .option("--cursor <cursor>", "Continue from the previous page's nextCursor")
    .action(withErrorHandler(async function (this: Command, messageId: string, options: { identity: string; limit: string; cursor?: string }) {
      const global = getGlobalOpts(this);
      const identity = await createClient(global).getIdentity(options.identity);
      output(await identity.getIMessageThread(messageId, {
        limit: parseInt(options.limit, 10), cursor: options.cursor,
      }), { json: !!global.json });
    }));

  imessage
    .command("conversation-thread <conversation-id> <thread-id>")
    .description("Get a chronological thread page by conversation and thread IDs")
    .requiredOption("-i, --identity <handle>", "Agent identity handle")
    .option("--limit <n>", "Max results (1–200)", "50")
    .option("--cursor <cursor>", "Continue from the previous page's nextCursor")
    .action(withErrorHandler(async function (this: Command, conversationId: string, threadId: string, options: { identity: string; limit: string; cursor?: string }) {
      const global = getGlobalOpts(this);
      const identity = await createClient(global).getIdentity(options.identity);
      output(await identity.getIMessageConversationThread(conversationId, threadId, {
        limit: parseInt(options.limit, 10), cursor: options.cursor,
      }), { json: !!global.json });
    }));

  imessage
    .command("react <message-id>")
    .description("React to an inbound one-to-one or group message")
    .requiredOption("-i, --identity <handle>", "Agent identity handle")
    .addOption(
      new Option(
        "--reaction <kind>",
        `Tapback kind: ${IMESSAGE_SENDABLE_REACTIONS.join(", ")}`,
      )
        .choices([...IMESSAGE_SENDABLE_REACTIONS])
        .makeOptionMandatory(),
    )
    .option("--part-index <n>", "Part of a multi-part message to react to", "0")
    .action(
      withErrorHandler(async function (
        this: Command,
        messageId: string,
        cmdOpts: { identity: string; reaction: string; partIndex: string },
      ) {
        const opts = getGlobalOpts(this);
        const inkbox = createClient(opts);
        const identity = await inkbox.getIdentity(cmdOpts.identity);
        const reaction = await identity.sendIMessageReaction({
          messageId,
          reaction: cmdOpts.reaction,
          partIndex: parseInt(cmdOpts.partIndex, 10),
        });
        output(
          {
            id: reaction.id,
            localNumber: reaction.localNumber,
            lineType: reaction.lineType,
            assignmentId: reaction.assignmentId,
            reaction: reaction.reaction,
            targetMessageId: reaction.targetMessageId,
            partIndex: reaction.partIndex,
            conversationId: reaction.conversationId,
            createdAt: reaction.createdAt,
          },
          { json: !!opts.json },
        );
      }),
    );

  imessage
    .command("unreact <reaction-id>")
    .description("Take back a tapback this identity sent")
    .requiredOption("-i, --identity <handle>", "Agent identity handle")
    .action(
      withErrorHandler(async function (
        this: Command,
        reactionId: string,
        cmdOpts: { identity: string },
      ) {
        const opts = getGlobalOpts(this);
        const inkbox = createClient(opts);
        const identity = await inkbox.getIdentity(cmdOpts.identity);
        await identity.removeIMessageReaction(reactionId);
        output({ id: reactionId, removed: true }, { json: !!opts.json });
      }),
    );

  imessage
    .command("mark-conversation-read <conversation-id>")
    .description("Send a one-to-one read receipt and mark inbound messages read")
    .requiredOption("-i, --identity <handle>", "Agent identity handle")
    .action(
      withErrorHandler(async function (
        this: Command,
        conversationId: string,
        cmdOpts: { identity: string },
      ) {
        const opts = getGlobalOpts(this);
        const inkbox = createClient(opts);
        const identity = await inkbox.getIdentity(cmdOpts.identity);
        const result = await identity.markIMessageConversationRead(conversationId);
        printStatus(
          `Marked ${result.updatedCount} message(s) in conversation ${result.conversationId} as read.`,
        );
      }),
    );

  imessage
    .command("typing <conversation-id>")
    .description("Show a typing indicator to a one-to-one recipient")
    .requiredOption("-i, --identity <handle>", "Agent identity handle")
    .action(
      withErrorHandler(async function (
        this: Command,
        conversationId: string,
        cmdOpts: { identity: string },
      ) {
        const opts = getGlobalOpts(this);
        const inkbox = createClient(opts);
        const identity = await inkbox.getIdentity(cmdOpts.identity);
        await identity.sendIMessageTyping(conversationId);
        printStatus(`Sent typing indicator for conversation ${conversationId}.`);
      }),
    );

  imessage
    .command("upload-media <file>")
    .description("Upload a media file (max 10 MiB) and print a URL usable with 'imessage send --media-url'")
    .requiredOption("-i, --identity <handle>", "Agent identity handle")
    .option("--content-type <type>", "MIME type of the file")
    .action(
      withErrorHandler(async function (
        this: Command,
        file: string,
        cmdOpts: { identity: string; contentType?: string },
      ) {
        const opts = getGlobalOpts(this);
        const inkbox = createClient(opts);
        const identity = await inkbox.getIdentity(cmdOpts.identity);
        const content = await readFile(file);
        const upload = await identity.uploadIMessageMedia({
          content: new Uint8Array(content),
          filename: basename(file),
          contentType: cmdOpts.contentType,
        });
        output(
          {
            mediaUrl: upload.mediaUrl,
            contentType: upload.contentType,
            size: upload.size,
          },
          { json: !!opts.json },
        );
      }),
    );

  registerContactRuleCommands(imessage);
}
