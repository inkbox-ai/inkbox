import { Command } from "commander";
import { addDirectionalRuleOptions, directionalRuleOptions } from "../contact-rules.js";
import {
  FilterMode,
  ForwardingTargetType,
  PhoneRuleAction,
  PhoneRuleMatchType,
} from "@inkbox/sdk";
import { createClient, getGlobalOpts } from "../client.js";
import { output, printStatus } from "../output.js";
import { withErrorHandler } from "../errors.js";

// API keys receive the activation state only: the ID-verification link and review
// notes are shown to signed-in users in the Inkbox Console.
function printActivationGuidance(
  activation: { state: string } | null | undefined,
  asJson: boolean,
): void {
  if (asJson || !activation) return;
  if (activation.state === "action_required") {
    printStatus(
      "Action required: review the requested changes and update your country verification " +
        "documents in the Inkbox Console under Phone → Compliance.",
    );
  } else if (activation.state === "id_verification_required") {
    printStatus(
      "Action required: the applicant must complete ID verification. Open the pending number " +
        "in the Inkbox Console (Phone → Numbers, or the number's Calls or SMS screen).",
    );
  }
}

// Explain why a number on an SMS sender cannot text yet.
function printSenderGuidance(
  num: { smsErrorCode?: string | null; smsResumesAt?: Date | null; senderId?: string | null },
  asJson: boolean,
): void {
  if (asJson) return;
  if (num.smsErrorCode === "sender_not_approved") {
    printStatus(
      num.senderId
        ? `Texting starts once sender '${num.senderId}' is approved and, for a number that could text before, its 24-hour pause has ended. Check it with 'inkbox sender get ${num.senderId}'.`
        : "Texting starts once the number's sender is approved and, for a number that could text before, its 24-hour pause has ended. Check it with 'inkbox sender list'.",
    );
  } else if (num.smsResumesAt && num.smsResumesAt.getTime() > Date.now()) {
    printStatus(`Texting resumes at ${num.smsResumesAt.toISOString()}, after its 24-hour pause. Calls are unaffected.`);
  }
}

function renderFilterModeChangeNotice(
  pn: { filterModeChangeNotice?: unknown },
): void {
  const notice = pn.filterModeChangeNotice as {
    redundantRuleCount: number;
    redundantRuleAction: string;
    newFilterMode: string;
  } | null | undefined;
  if (!notice) return;
  console.error(
    `Note: ${notice.redundantRuleCount} active '${notice.redundantRuleAction}' ` +
      `rule(s) are now redundant under '${notice.newFilterMode}'. ` +
      `Review with 'inkbox number rules list --number <id>'.`,
  );
}

function assertFilterMode(raw: string): FilterMode {
  if (raw !== FilterMode.WHITELIST && raw !== FilterMode.BLACKLIST) {
    throw new Error(`--filter-mode must be 'whitelist' or 'blacklist' (got '${raw}')`);
  }
  return raw;
}

function registerRegulatoryProfileCommands(parent: Command): void {
  const profiles = parent
    .command("regulatory-profiles")
    .description(
      "Check UK (GB) and Australia (AU) verification status. Profiles are submitted " +
        "in the Inkbox Console under Phone → Compliance.",
    );

  profiles
    .command("list")
    .description("Show the verification status for every supported country")
    .action(
      withErrorHandler(async function (this: Command): Promise<void> {
        const opts = getGlobalOpts(this);
        const res = await createClient(opts).regulatoryProfiles.list();
        if (opts.json) {
          output(res as unknown as Record<string, unknown>, { json: true });
          return;
        }
        output(
          res.profiles.map((profile) => ({
            country: profile.country,
            configured: profile.configured,
            status: profile.status ?? "",
            canPurchase: profile.can_purchase,
            requiresReupload: profile.requires_reupload,
          })),
          {
            json: false,
            columns: ["country", "configured", "status", "canPurchase", "requiresReupload"],
          },
        );
      }),
    );

  profiles
    .command("get <country>")
    .description("Show the verification status for GB or AU")
    .action(
      withErrorHandler(async function (this: Command, country: string): Promise<void> {
        const opts = getGlobalOpts(this);
        const profile = await createClient(opts).regulatoryProfiles.get(country);
        output(profile as unknown as Record<string, unknown>, { json: !!opts.json });
        if (!opts.json && (!profile.configured || profile.requires_reupload)) {
          printStatus(
            "Action required: submit or update this country's verification in the Inkbox " +
              "Console under Phone → Compliance.",
          );
        }
      }),
    );
}

function registerNumberRulesCommands(parent: Command): void {
  const rules = parent
    .command("rules")
    .description(
      "[deprecated] Contact rules scoped to a phone number. Use " +
        "'inkbox identity phone-rules ...' instead (keyed by agent handle).",
    );

  rules
    .command("list")
    .description("List rules for a number, or org-wide with --all-numbers")
    .option("--number <id>", "Phone number id")
    .option("--all-numbers", "List all rules across all numbers (admin-only)")
    .option("--phone-number-id <id>", "Narrow the org-wide list to a single number id")
    .option("--action <action>", "Filter by action: allow or block")
    .option("--match-type <type>", "Filter by match_type: exact_number or whatsapp_username")
    .option("--limit <n>", "Max rows", (v) => parseInt(v, 10))
    .option("--offset <n>", "Offset", (v) => parseInt(v, 10))
    .action(
      withErrorHandler(async function (
        this: Command,
        cmdOpts: {
          number?: string;
          allNumbers?: boolean;
          phoneNumberId?: string;
          action?: string;
          matchType?: string;
          limit?: number;
          offset?: number;
        },
      ) {
        const opts = getGlobalOpts(this);
        const inkbox = createClient(opts);
        let rows;
        if (cmdOpts.allNumbers) {
          rows = await inkbox.phoneContactRules.listAll({
            ...directionalRuleOptions(this),
            phoneNumberId: cmdOpts.phoneNumberId,
            action: cmdOpts.action as PhoneRuleAction | undefined,
            matchType: cmdOpts.matchType as PhoneRuleMatchType | undefined,
            limit: cmdOpts.limit,
            offset: cmdOpts.offset,
          });
        } else {
          if (!cmdOpts.number) {
            throw new Error("--number <id> or --all-numbers is required");
          }
          rows = await inkbox.phoneContactRules.list(cmdOpts.number, {
            ...directionalRuleOptions(this),
            action: cmdOpts.action as PhoneRuleAction | undefined,
            matchType: cmdOpts.matchType as PhoneRuleMatchType | undefined,
            limit: cmdOpts.limit,
            offset: cmdOpts.offset,
          });
        }
        output(rows, {
          json: !!opts.json,
          columns: ["id", "phoneNumberId", "action", "direction", "matchType", "matchTarget", "status"],
        });
      }),
    );

  rules
    .command("get <rule-id>")
    .description("Get a single rule")
    .requiredOption("--number <id>", "Phone number id")
    .action(
      withErrorHandler(async function (
        this: Command,
        ruleId: string,
        cmdOpts: { number: string },
      ) {
        const opts = getGlobalOpts(this);
        const inkbox = createClient(opts);
        const rule = await inkbox.phoneContactRules.get(cmdOpts.number, ruleId);
        output(rule as unknown as Record<string, unknown>, { json: !!opts.json });
      }),
    );

  rules
    .command("create")
    .description("Create an allow or block rule")
    .requiredOption("--number <id>", "Phone number id")
    .requiredOption("--action <action>", "allow or block")
    .requiredOption("--match-target <value>", "E.164 phone number, or a WhatsApp username with --match-type whatsapp_username")
    .option("--match-type <type>", "exact_number (default) or whatsapp_username (WhatsApp only)", PhoneRuleMatchType.EXACT_NUMBER)
    .action(
      withErrorHandler(async function (
        this: Command,
        cmdOpts: {
          number: string;
          action: string;
          matchType: string;
          matchTarget: string;
        },
      ) {
        const opts = getGlobalOpts(this);
        const inkbox = createClient(opts);
        const rule = await inkbox.phoneContactRules.create(cmdOpts.number, {
          ...directionalRuleOptions(this),
          action: cmdOpts.action as PhoneRuleAction,
          matchType: cmdOpts.matchType as PhoneRuleMatchType,
          matchTarget: cmdOpts.matchTarget,
        });
        output(rule as unknown as Record<string, unknown>, { json: !!opts.json });
      }),
    );

  rules
    .command("update <rule-id>")
    .description("Update the action on a rule (admin-only)")
    .requiredOption("--number <id>", "Phone number id")
    .requiredOption("--action <action>", "allow or block")
    .action(
      withErrorHandler(async function (
        this: Command,
        ruleId: string,
        cmdOpts: { number: string; action: string },
      ) {
        const opts = getGlobalOpts(this);
        const inkbox = createClient(opts);
        const rule = await inkbox.phoneContactRules.update(cmdOpts.number, ruleId, {
          ...directionalRuleOptions(this),
          action: cmdOpts.action as PhoneRuleAction,
        });
        output(rule as unknown as Record<string, unknown>, { json: !!opts.json });
      }),
    );

  rules
    .command("delete <rule-id>")
    .description("Delete a rule (admin-only)")
    .requiredOption("--number <id>", "Phone number id")
    .action(
      withErrorHandler(async function (
        this: Command,
        ruleId: string,
        cmdOpts: { number: string },
      ) {
        const opts = getGlobalOpts(this);
        const inkbox = createClient(opts);
        await inkbox.phoneContactRules.delete(cmdOpts.number, ruleId);
        printStatus(`Deleted phone contact rule '${ruleId}' on ${cmdOpts.number}.`);
      }),
    );
  addDirectionalRuleOptions(rules);
}

export function registerNumberCommands(program: Command): void {
  const number = program
    .command("number")
    .description("Org-level phone number operations");

  number
    .command("list")
    .description("List all phone numbers")
    .option("--sender <sender-id>", "Only numbers on this SMS sender ('inkbox' for the shared sender)")
    .action(
      withErrorHandler(async function (this: Command, cmdOpts: { sender?: string }): Promise<void> {
        const opts = getGlobalOpts(this);
        const inkbox = createClient(opts);
        const numbers = await inkbox.phoneNumbers.list(
          cmdOpts.sender !== undefined ? { senderId: cmdOpts.sender } : {},
        );
        if (opts.json) {
          output(numbers, { json: true });
          return;
        }
        const rows = numbers.map((n): Record<string, unknown> => ({
          number: n.number,
          id: n.id,
          type: n.type,
          country: n.country,
          state: n.state,
          status: n.status,
          activationState: n.activation?.state ?? "",
          filterMode: n.filterMode,
          inboundFilterMode: n.inboundFilterMode ?? n.filterMode,
          outboundFilterMode: n.outboundFilterMode ?? n.filterMode,
          agentIdentityId: n.agentIdentityId,
          createdAt: n.createdAt,
          senderId: n.senderId ?? "",
        }));
        output(rows, {
          json: false,
          columns: [
            "number",
            "id",
            "type",
            "country",
            "state",
            "status",
            "activationState",
            "filterMode",
            "inboundFilterMode",
            "outboundFilterMode",
            "agentIdentityId",
            "createdAt",
            "senderId",
          ],
        });
      }),
    );

  number
    .command("availability")
    .description("Check availability for a 3-digit area code or mobile prefix")
    .requiredOption("--area-code <code>", "3-digit area code (US/CA) or 3-digit mobile prefix (7xx for GB, 4xx for AU)")
    .option("--country <country>", "Country: US (default), CA, GB, or AU", "US")
    .option(
      "--sender <sender-id>",
      "SMS sender the number would join; pass the same one you will give 'number provision' (default: your default sender)",
    )
    .action(
      withErrorHandler(async function (
        this: Command,
        cmdOpts: { areaCode: string; country: string; sender?: string },
      ): Promise<void> {
        const opts = getGlobalOpts(this);
        const inkbox = createClient(opts);
        const res = await inkbox.phoneNumbers.checkAvailability({
          areaCode: cmdOpts.areaCode,
          country: cmdOpts.country,
          ...(cmdOpts.sender !== undefined ? { senderId: cmdOpts.sender } : {}),
        });
        output(
          {
            country: res.country,
            areaCode: res.areaCode,
            available: res.available,
          },
          { json: !!opts.json },
        );
      }),
    );

  number
    .command("provision")
    .description("Provision a new phone number")
    .requiredOption("--handle <handle>", "Agent handle to provision for")
    .option("--type <type>", "Number type: local (US/CA default) or mobile (GB/AU default)")
    .option("--state <state>", "State or province code (US/CA only, e.g. NY or ON with --country CA)")
    .option("--country <country>", "Country: US (default), CA, GB, or AU")
    .option("--area-code <code>", "Specific 3-digit area code (US/CA) or mobile prefix (GB 7xx / AU 4xx; mutually exclusive with --state)")
    .option("--sender <sender-id>", "SMS sender for a US local number (default: your organization's default sender; ignored for other number types)")
    .action(
      withErrorHandler(async function (
        this: Command,
        cmdOpts: { handle: string; type?: string; state?: string; country?: string; areaCode?: string; sender?: string },
      ): Promise<void> {
        if (cmdOpts.state && cmdOpts.areaCode) {
          throw new Error("--state and --area-code are mutually exclusive");
        }
        const opts = getGlobalOpts(this);
        const inkbox = createClient(opts);
        const num = await inkbox.phoneNumbers.provision({
          agentHandle: cmdOpts.handle,
          type: cmdOpts.type,
          state: cmdOpts.state,
          country: cmdOpts.country,
          areaCode: cmdOpts.areaCode,
          ...(cmdOpts.sender !== undefined ? { senderId: cmdOpts.sender } : {}),
        });
        output(
          {
            number: num.number,
            id: num.id,
            type: num.type,
            country: num.country,
            state: num.state,
            status: num.status,
            ...(num.activation ? { activation: num.activation } : {}),
            senderId: num.senderId ?? null,
            smsStatus: num.smsStatus,
            smsErrorCode: num.smsErrorCode ?? null,
            filterMode: num.filterMode,
            inboundFilterMode: num.inboundFilterMode ?? num.filterMode,
            outboundFilterMode: num.outboundFilterMode ?? num.filterMode,
            agentIdentityId: num.agentIdentityId,
          },
          { json: !!opts.json },
        );
        printActivationGuidance(num.activation, !!opts.json);
        printSenderGuidance(num, !!opts.json);
      }),
    );

  number
    .command("get <id>")
    .description("Get phone number details")
    .action(
      withErrorHandler(async function (this: Command, id: string): Promise<void> {
        const opts = getGlobalOpts(this);
        const inkbox = createClient(opts);
        const num = await inkbox.phoneNumbers.get(id);
        output(
          {
            number: num.number,
            id: num.id,
            type: num.type,
            status: num.status,
            smsStatus: num.smsStatus,
            smsErrorCode: num.smsErrorCode ?? null,
            smsErrorDetail: num.smsErrorDetail ?? null,
            smsReadyAt: num.smsReadyAt,
            senderId: num.senderId ?? null,
            senderStatus: num.senderStatus ?? null,
            smsResumesAt: num.smsResumesAt ?? null,
            incomingCallAction: num.incomingCallAction ?? null,
            clientWebsocketUrl: num.clientWebsocketUrl ?? null,
            incomingCallWebhookUrl: num.incomingCallWebhookUrl ?? null,
            forwardingTargetType: num.forwardingTargetType ?? null,
            forwardingPhoneNumber: num.forwardingPhoneNumber ?? null,
            forwardingSipUri: num.forwardingSipUri ?? null,
            filterMode: num.filterMode,
            inboundFilterMode: num.inboundFilterMode ?? num.filterMode,
            outboundFilterMode: num.outboundFilterMode ?? num.filterMode,
            country: num.country,
            state: num.state,
            ...(num.activation ? { activation: num.activation } : {}),
            agentIdentityId: num.agentIdentityId,
            createdAt: num.createdAt,
          },
          { json: !!opts.json },
        );
        printActivationGuidance(num.activation, !!opts.json);
        printSenderGuidance(num, !!opts.json);
      }),
    );

  number
    .command("move-sender <id>")
    .description(
      "Move a US local number to another SMS sender (admin-only). A number that has been " +
        "texting pauses for about 24 hours, also when it moves from the shared sender to an approved one; on a sender that is not approved yet, " +
        "it resumes only after that sender is approved and the 24-hour pause ends. Calls are unaffected. Opt-ins and opt-outs stay with the old sender. " +
        "A number that is not yours, or is released, fails with 404 phone_number_not_found.",
    )
    .requiredOption("--sender <sender-id>", "Target sender ('inkbox' for the shared sender)")
    .option(
      "--acknowledge-sms-pause",
      "Accept that a number that can text now pauses: ~24h, or, on an unapproved target sender, until it is approved and ~24h have passed",
    )
    .action(
      withErrorHandler(async function (
        this: Command,
        id: string,
        cmdOpts: { sender: string; acknowledgeSmsPause?: boolean },
      ): Promise<void> {
        const opts = getGlobalOpts(this);
        const num = await createClient(opts).phoneNumbers.moveToSender(id, cmdOpts.sender, {
          acknowledgeSmsPause: !!cmdOpts.acknowledgeSmsPause,
        });
        output(
          {
            number: num.number,
            id: num.id,
            senderId: num.senderId ?? null,
            senderStatus: num.senderStatus ?? null,
            smsStatus: num.smsStatus,
            smsErrorCode: num.smsErrorCode ?? null,
            smsResumesAt: num.smsResumesAt ?? null,
          },
          { json: !!opts.json },
        );
        printSenderGuidance(num, !!opts.json);
      }),
    );

  number
    .command("update <id>")
    .description("Update phone number configuration")
    .option(
      "--incoming-call-action <action>",
      "Incoming call action: auto_accept, auto_reject, webhook, hosted_agent, or forward",
    )
    .option("--client-websocket-url <url>", "Client WebSocket URL for audio bridging")
    .option("--incoming-call-webhook-url <url>", "Webhook URL for incoming calls")
    .option("--forward-to-phone <number>", "Forward to a complete E.164 number")
    .option("--forward-to-sip <uri>", "Forward to a SIP URI with a public DNS hostname")
    .option("--filter-mode <mode>", "Contact-rule filter mode: whitelist or blacklist (admin-only)")
    .action(
      withErrorHandler(async function (
        this: Command,
        id: string,
        cmdOpts: {
          incomingCallAction?: string;
          clientWebsocketUrl?: string;
          incomingCallWebhookUrl?: string;
          filterMode?: string;
          forwardToPhone?: string;
          forwardToSip?: string;
        },
      ) {
        const opts = getGlobalOpts(this);
        const inkbox = createClient(opts);
        if (cmdOpts.forwardToPhone && cmdOpts.forwardToSip) {
          throw new Error("--forward-to-phone and --forward-to-sip are mutually exclusive");
        }
        if (cmdOpts.incomingCallAction === "forward" && !cmdOpts.forwardToPhone && !cmdOpts.forwardToSip) {
          throw new Error("forward requires --forward-to-phone or --forward-to-sip");
        }
        if (cmdOpts.incomingCallAction !== "forward" && (cmdOpts.forwardToPhone || cmdOpts.forwardToSip)) {
          throw new Error("forwarding destination flags require --incoming-call-action forward");
        }
        const num = await inkbox.phoneNumbers.update(id, {
          incomingCallAction: cmdOpts.incomingCallAction,
          clientWebsocketUrl: cmdOpts.clientWebsocketUrl,
          incomingCallWebhookUrl: cmdOpts.incomingCallWebhookUrl,
          forwardingTargetType: cmdOpts.forwardToPhone
            ? ForwardingTargetType.PHONE
            : cmdOpts.forwardToSip
              ? ForwardingTargetType.SIP
              : undefined,
          forwardingPhoneNumber: cmdOpts.forwardToPhone,
          forwardingSipUri: cmdOpts.forwardToSip,
          filterMode:
            cmdOpts.filterMode !== undefined
              ? assertFilterMode(cmdOpts.filterMode)
              : undefined,
        });
        output(
          {
            number: num.number,
            id: num.id,
            type: num.type,
            status: num.status,
            incomingCallAction: num.incomingCallAction ?? null,
            clientWebsocketUrl: num.clientWebsocketUrl ?? null,
            incomingCallWebhookUrl: num.incomingCallWebhookUrl ?? null,
            forwardingTargetType: num.forwardingTargetType ?? null,
            forwardingPhoneNumber: num.forwardingPhoneNumber ?? null,
            forwardingSipUri: num.forwardingSipUri ?? null,
            filterMode: num.filterMode,
            inboundFilterMode: num.inboundFilterMode ?? num.filterMode,
            outboundFilterMode: num.outboundFilterMode ?? num.filterMode,
            agentIdentityId: num.agentIdentityId,
          },
          { json: !!opts.json },
        );
        renderFilterModeChangeNotice(num);
      }),
    );

  number
    .command("release <id>")
    .description("Release a phone number or cancel a pending international number order")
    .option("--expected-status <status>", "Require current status before releasing: pending | active")
    .action(
      withErrorHandler(async function (this: Command, id: string, cmdOpts: { expectedStatus?: string }) {
        const opts = getGlobalOpts(this);
        const expectedStatus = cmdOpts.expectedStatus?.trim().toLowerCase();
        if (expectedStatus && expectedStatus !== "pending" && expectedStatus !== "active") {
          throw new Error("--expected-status must be 'pending' or 'active'");
        }
        const inkbox = createClient(opts);
        await inkbox.phoneNumbers.release(
          id,
          expectedStatus ? { expectedStatus: expectedStatus as "pending" | "active" } : undefined,
        );
        printStatus(`Released phone number '${id}'.`);
      }),
    );

  registerRegulatoryProfileCommands(number);
  registerNumberRulesCommands(number);
}
