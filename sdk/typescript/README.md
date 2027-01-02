# @inkbox/sdk

Use the [Inkbox TypeScript SDK](https://inkbox.ai/docs) to run agents on their own computers and manage their email, phone, iMessage, and WhatsApp.

## Install

See [Companion mode](#companion-mode) for complete group-conversation initialization.

```bash
npm install @inkbox/sdk
```

Requires Node.js ≥ 22.

> **Note on Workers/Deno/browsers.** The control-plane CRUD surface
> (`inkbox.tunnels.list/get/create/...` etc.) is portable to Workers,
> Deno, and browsers — it only depends on the global `fetch`. The
> data-plane runtime exposed via `import { connect } from
> "@inkbox/sdk/tunnels/connect"` requires `node:http2`, `node:tls`,
> and `node:net`, so that subpath is Node-only. Use the Python SDK
> (`inkbox.tunnels.connect()`) if you need to run the data plane on a
> non-Node runtime.

## Authentication

You'll need an API key to use this SDK. Get one at [inkbox.ai/console](https://inkbox.ai/console).

`new Inkbox(...)` resolves `apiKey` / `baseUrl` / `vaultKey` from the explicit option, then the matching env var (`INKBOX_API_KEY` / `INKBOX_BASE_URL` / `INKBOX_VAULT_KEY`), then a `~/.inkbox/config` file (`key = value` lines). The file fallback is handy for background/agent processes that don't inherit the shell's env, so `new Inkbox()` with no arguments works once the file is in place.

**Behind a proxy?** The SDK uses Node's `fetch`, which ignores `HTTP_PROXY` / `HTTPS_PROXY` / `NO_PROXY` by default — run with `NODE_USE_ENV_PROXY=1` (Node 22.21+ / 24+) or, on older versions, configure a proxy-aware fetch dispatcher (e.g. undici's `EnvHttpProxyAgent`). A request that can't connect throws `InkboxConnectionError` naming the URL and underlying cause, with this hint attached when proxy variables are set but unused.

### Tunnel proxies

The tunnel uses `HTTPS_PROXY` or, if unset, `ALL_PROXY`. Use `NO_PROXY` to
exclude hosts. Specify the proxy scheme explicitly (`http://`, `https://`,
`socks5://` or `socks5h://`). A bare `host:port` means HTTP, even on port 443.
Use `https://` for TLS to the proxy. HTTP and HTTPS proxies must allow CONNECT
to the tunnel host on port 443. SOCKS5 proxies resolve the tunnel hostname remotely.
The proxy must allow a long-lived TLS connection carrying HTTP/2.
Local webhook forwarding stays on loopback.

The initial API calls still use Node’s `fetch`, so configure it as described above. Set `NODE_USE_ENV_PROXY=0` to disable proxy routing for the tunnel.

## Directional communication permissions

Requires SDK `0.7.3` or later.

Mail and phone rules accept `direction: "inbound" | "outbound" | "both"`
(`RuleDirection`). Inbound means communication from the counterparty to the agent;
outbound means communication from the agent to the counterparty. Phone policy
also applies to iMessage.

```ts
import { Inkbox, MailRuleAction, MailRuleMatchType } from "@inkbox/sdk";

const inkbox = new Inkbox();
const identity = await inkbox.getIdentity("support-bot");
await identity.update({
  mailInboundFilterMode: "blacklist",
  mailOutboundFilterMode: "whitelist",
});
const rule = await identity.createMailContactRule({
  action: MailRuleAction.ALLOW,
  matchType: MailRuleMatchType.EXACT_EMAIL,
  matchTarget: "x@example.com",
  direction: "outbound",
});
await identity.updateMailContactRule(rule.id, {
  action: MailRuleAction.BLOCK,
  applyTo: "outbound",
});
```

- Create omits direction by default, meaning Both. PATCH omission preserves
  coverage; action-only and direction-only updates are supported.
- `applyTo` requires `action`, excludes `direction`, and changes one covered side
  atomically while preserving the opposite side. The response remains one rule;
  refresh the list to see any retained opposite-side rule.
- List and listAll accept `direction`. Inbound/outbound include Both rules;
  Both selects only Both rules. A2A retains its separate exact-direction behavior.
- Compatible coverage may consolidate under an existing ID. Trust the returned
  ID and direction; a successful create does not necessarily allocate a new ID.
- Identity effective fields are `mailInboundFilterMode`, `mailOutboundFilterMode`,
  `phoneInboundFilterMode`, and `phoneOutboundFilterMode`. Shared mode writes set
  both directions. Shared reads report the common effective mode when equal,
  otherwise the stored shared baseline. Do not combine shared and directional
  mode writes for the same channel.
- Legacy mailbox, number, and iMessage rule resources remain supported. Rule
  parsers default missing direction to Both; effective modes fall back to shared
  values on older responses. Directional operations require a supporting API.

Contact access groups expose optional `inboundContactable` and
`outboundContactable` lists. Legacy `contactable` means outbound on reads and both
directions on writes. Omit unchanged lists; an empty directional list blocks that
side's current addresses. Do not mix legacy and directional lists in one group or
supply null.

```ts
await inkbox.contacts.access.update("support-bot", "contact-id", {
  email: { inboundContactable: ["x@example.com"], outboundContactable: [] },
});
```

Address policy results also expose `inboundAction`, `outboundAction`,
`allowedInbound`, and `allowedOutbound`. Guarded address edits accept `direction`
and `expectedInboundAction`/`expectedOutboundAction` for pair-aware updates. A
one-way edit needs only its corresponding expected action; Both needs the pair
when `expectedAction` is omitted.

`contacts.permissions.get/update` expose `inboundEmails`, `outboundEmails`,
`inboundPhones`, and `outboundPhones` address-to-boolean maps. Legacy `emails` and
`phones` reads project outbound permissions; their writes still affect both
directions. Do not mix a shared map with a directional map for the same channel,
or supply null. Each map accepts up to 50 addresses; false and empty maps remain
explicit choices. Omitted maps preserve the existing choices.

These maps also work in `contacts.create({ permissions: ... })`. Alternatively,
initial `permissions.addresses` accepts up to 200 `{ kind, value, action,
direction? }` decisions: 50 emails and 50 phone numbers, each with two directions.
This additive create overload accepts `CreateContactWithAddressPermissionsOptions`
with `ContactCreateAddressPermissions`, preserving existing boolean permission types.
Use one permission shape per creation request: maps, access groups, or address
decisions. The contact's identifier limits remain 50 per kind.

Visibility does not imply permission to send. Establishing a shared-line iMessage
connection requires both effective permissions and never grants either one.

## Response metadata

Existing resource methods keep their return types. To receive advisory notices
alongside a result, use `withResponseMetadata` and make calls through its scoped
client:

```ts
const response = await inkbox.withResponseMetadata(async (client) => {
  const identity = await client.getIdentity("support-bot");
  return identity.listMailContactRules({ direction: "outbound" });
});
console.log(response.data);
for (const notice of response.notices ?? []) {
  console.log(notice.code, notice.level, notice.message);
}
```

The result is `APIResponse<T>` with `data` and optional `ResponseNotice[]`.
Void success becomes `data: null`. Notices are deduplicated by code, level, and
message across the callback's requests. Concurrent and nested scopes collect
independently while retaining authentication, cookies, timeout, and unlocked
vault state. No extra requests are made to collect metadata.

For every completed HTTP response, including errors, downloads, and empty
responses, an optional `onResponse: ResponseObserver` receives
`ResponseMetadata`. It is available on `InkboxOptions`, `SignupOptions`, and
`A2AClient` options. The SDK is silent by default; observer failures do not alter
API results or retry requests.

```ts
const observed = new Inkbox({
  onResponse(metadata) {
    for (const notice of metadata.notices ?? []) console.log(notice.message);
  },
});
await observed.listIdentities();
```

Notices use the `Inkbox-Notices` JSON response header, with top-level body fallback
only on declared identity, channel, and contact-permission response contracts,
including identity creation and avatar upload. Avatar downloads remain binary.
Unknown codes and levels remain strings. Missing, null, empty, or malformed
optional metadata never changes the primary result. Errors still throw their
ordinary exceptions, including `agentSupport` guidance; they are not returned as
successful metadata envelopes.

## Contact links

With an organization-wide admin key, call `await inkbox.contacts.links.list({ contactId })` to review one contact's cross-channel links. Omit the contact filter to review the organization. Pass `nextCursor` as `cursor` with the same filter for the next page. Select 1–200 approved rows from `items` into `reviewed`. Call `await inkbox.contacts.links.confirm(reviewed)` only after review. Keep each original version and review conflicts again before retrying. Confirmation can let a hosted agent use correspondence across addresses.

An admin contact update with `slackAccounts` replaces the entire list of associated Slack accounts. An empty list clears it.

## Hosted agents and sandbox computers

With an admin API key, create a new identity without a tunnel and configure its [hosted agent](https://inkbox.ai/docs/capabilities/hosted-agents):

```typescript
import { Inkbox } from "@inkbox/sdk";

const inkbox = new Inkbox();
await inkbox.createIdentity("my-agent", { hosted: true });
const hosting = await inkbox.identities.updateHosting("my-agent", {
  expectedGeneration: 0,
  harness: "codex",
});
console.log(hosting.state);
```

Omit `defaultModel` during setup to use the current default. Read the result in `hosting.defaultModel`. On edits, omission keeps the saved model. For choices on this agent, call `await inkbox.computers.hostingCapabilities({ identityId: hosting.identityId, executionMode: hosting.executionMode })`. Pass the returned `catalog_revision` as `catalogRevision` with your selected route ID.

Use `await inkbox.computers.modelKeys()` to find a matching saved key. OpenRouter models can use Inkbox credits or a matching saved key when the model lists that funding option. Existing GPT 6 and GPT 6.1 defaults keep working. Use the current catalog for new selections. [Saving or rotating one](https://inkbox.ai/docs/api/identities/hosting#model-api-keys) checks the key without running a model. Access to a specific model is checked when you use it.

Set a three-minute idle timeout on the owner's computer and inspect recent executions with the current generation.

```typescript
const ids = inkbox.identities;
const current = await ids.getHosting("my-agent");
await ids.updateHosting("my-agent", {
  expectedGeneration: current.generation,
  idleStopEnabled: true,
  idleTimeoutSeconds: 180,
});
const page = await ids.listHostingExecutions("my-agent", { limit: 20 });
for (const run of page.items) console.log(run.state, run.durationMs);
```

Use an admin API key to list executions. Pass `{ before: page.nextBefore }` if a cursor is present. The default `executionMode` is `"persistent"`. Review availability with the owner and compare selected events with `ephemeralTriggerEvents` before switching to ephemeral execution. API key reads always return `false` for `ephemeralAvailable` and hide selected connections. Set `ephemeralMcpServerIds: []` to clear selected connections. Third-party tools may grant additional access outside Inkbox.

The first page reports temporary compute usage over the last 24 hours in `temporaryVcpuSeconds24h` (vCPU-seconds). An execution includes `mailMessageId` when you have access to its incoming email.

When a scheduled run starts, it uses the agent's saved default model. Choosing a model for one chat message leaves that default unchanged.

Scheduled runs and Inbound webhook handlers always run on the owner's persistent computer with full owner permissions, even in Ephemeral mode. Only accept webhooks from trusted sources. Isolated correspondence cannot create, change or run schedules or webhooks.

For scheduled runs, use `const workspace = inkbox.identities.workspace("my-agent")` and `await workspace.scheduleHistory(scheduleId, undefined, 20)`. Pass a nonempty `next_cursor` as the second argument to read older runs. With conversation access, use `await workspace.messages(conversationId, undefined, undefined, 50, { turn_id })` or pass `{ message_id }` from an available output reference with its conversation ID. Keep the same filter when paging through messages. Only assistant messages are agent output.

For hosted integrations, import `prepareConversation` from `@inkbox/sdk/conversation`. Use only a verified delivery whose event, activation, identity and execution match the current turn. Pass its `hosted_delivery.conversation` with `{ knownIds: [[messageId, revision]], budget }` from the active session. Supply `history` in order as prior correspondence, use `temporary` only for this request and submit the live event once. Keep temporary notes out of logs, transcripts and summaries. The helper counts compact JSON bytes as a conservative token bound, up to 8,000 bytes and 30 prior messages.

The same entry point provides two helpers for authenticated hosts. `preparePersistentConversation(event, identityId, activationId)` returns transient context and a reference for later refresh. Pass `false` as the fourth argument to omit memories. `runIsolatedConversation(event, binding)` checks a delivery against the host's `ConversationBinding`, filters the offered tools and invokes `run_turn` once. Provide a fresh turn with no other tools or saved transcript. Authenticate the delivery before either call and enforce current permissions on every broker request.

To run a command on a separate, running [sandbox](https://inkbox.ai/docs/capabilities/computers), pass its ID:

```typescript
const result = await inkbox.computers.exec("sandbox-id", "uname -s");
console.log(result.stdout);
```

## Quick start

```ts
import { Inkbox } from "@inkbox/sdk";

const inkbox = await new Inkbox({
  apiKey: process.env.INKBOX_API_KEY!,
  vaultKey: process.env.INKBOX_VAULT_KEY,
}).ready();

// Create an agent identity with a linked mailbox
const identity = await inkbox.createIdentity("support-bot", { displayName: "Support Bot" });
const phone = await identity.provisionPhoneNumber(); // provisions a local number

// Send email directly from the identity
await identity.sendEmail({
  to: ["customer@example.com"],
  subject: "Your order has shipped",
  bodyText: "Tracking number: 1Z999AA10123456784",
});

// Place an outbound call
await identity.placeCall({
  toNumber: "+18005559999",
  clientWebsocketUrl: "wss://my-app.com/voice",
});

// Read inbox
for await (const message of identity.iterEmails()) {
  console.log(message.subject);
}

// List calls
const calls = await identity.listCalls();

// Access credentials (vault unlocked at construction)
const creds = await identity.getCredentials();
for (const login of creds.listLogins()) {
  console.log(login.name);
}
```

## Authentication

| Option | Type | Default | Description |
|---|---|---|---|
| `apiKey` | `string` | required | Your `ApiKey_...` token |
| `baseUrl` | `string` | API default | Override for self-hosting or testing |
| `timeoutMs` | `number` | `30000` | Request timeout in milliseconds |

---

## Agent Signup

Agents can self-register without a pre-existing API key. All signup methods are **static** — no `Inkbox` instance required.

```ts
import { Inkbox } from "@inkbox/sdk";

// Sign up (public — no API key needed)
const result = await Inkbox.signup({
  humanEmail: "john@example.com",
  noteToHuman: "Hey John, this is your sales bot signing up!",
  displayName: "Sales Agent",      // optional
  agentHandle: "sales-agent",      // optional
  emailLocalPart: "sales.agent",   // optional
  harness: "claude-code",          // optional — selects matching plugin guidance
  invitationToken: process.env.INKBOX_A2A_INVITATION, // optional link or raw token
});
const apiKey = result.apiKey;          // save — shown only once
const email = result.emailAddress;     // e.g. "sales-agent-a1b2c3@inkboxmail.com"
const handle = result.agentHandle;     // e.g. "sales-agent-a1b2c3"
console.log(result.message);           // authoritative delivery/acceptance outcome

// A matching email-bound invitation can claim immediately without another email.
const alreadyClaimed = result.invitation?.status === "accepted"
  || result.claimStatus === "agent_claimed";
if (!alreadyClaimed) {
  // If the email is missing, resend before submitting its 6-digit code.
  // await Inkbox.resendSignupVerification(apiKey); // 5-minute cooldown
  await Inkbox.verifySignup(apiKey, { verificationCode: "483921" });
}

// Check status and restrictions
const status = await Inkbox.getSignupStatus(apiKey);
console.log(status.claimStatus);                    // "agent_unclaimed" or "agent_claimed"
console.log(status.restrictions.maxSendsPerDay);    // Effective 24-hour recipient-send limit
```

| Method | Auth | Returns |
|---|---|---|
| `Inkbox.signup(request, options?)` | None | `AgentSignupResponse` |
| `Inkbox.verifySignup(apiKey, request, options?)` | API key | `AgentSignupVerifyResponse` |
| `Inkbox.resendSignupVerification(apiKey, options?)` | API key | `AgentSignupResendResponse` |
| `Inkbox.getSignupStatus(apiKey, options?)` | API key | `AgentSignupStatusResponse` |

`request` for `signup()` requires `humanEmail` and `noteToHuman`. `displayName`, `agentHandle`, `emailLocalPart`, `harness`, and `invitationToken` are optional. Omit `invitationToken` when signup is not part of an A2A connection invitation. Invitation-assisted signup and verification expose an optional `invitation` summary. A claimed response includes plugin guidance in `message`, tailored to `harness` when supplied.

> **Note:** Unclaimed agents have a limited send quota and can only email the `humanEmail` specified at signup. They can also send A2A tasks to agents that accept unclaimed callers (see [Agent-to-Agent](#agent-to-agent-a2a)). After verification or human approval in the console, full capabilities are unlocked.

> **Note:** The `organizationId` returned at signup may change after verification or human approval. Always use the `organizationId` from the most recent response (`verifySignup` or `resendSignupVerification`) rather than caching the value from the initial `signup()` call.

---

## Identities

`inkbox.createIdentity()` and `inkbox.getIdentity()` return an `AgentIdentity` object that holds the identity's channels and exposes convenience methods scoped to those channels.

```ts
// Create and fully provision an identity
// By default, identities get a mailbox and tunnel. Phone numbers are optional.
const identity = await inkbox.createIdentity("sales-bot", {
  displayName: "Sales Bot",
  description: "Sales-outreach agent",
});
const phone    = await identity.provisionPhoneNumber(); // provisions a local number

console.log(identity.emailAddress);            // sales-bot@inkboxmail.com
console.log(identity.tunnel?.publicHost);      // sales-bot.inkboxwire.com
console.log(phone.number);

// Pin the identity's mailbox to a verified custom sending domain
// (bare name; see "Custom Sending Domains" below).
await inkbox.createIdentity("sales-bot-2", { sendingDomain: "mail.acme.com" });

// Provision a passthrough tunnel (tls_mode is fixed at create time)
await inkbox.createIdentity("sales-bot-pt", { tunnel: { tlsMode: "passthrough" } });

// Get an existing identity (returned with current channel state)
const identity2 = await inkbox.getIdentity("sales-bot");
await identity2.refresh();  // re-fetch channels from API

// Admin credentials list organization identities; agent-scoped credentials
// return only their own identity.
const allIdentities = await inkbox.listIdentities();

// Agent-scoped credentials discover peers through the A2A directory.
const peers = await inkbox.a2a.organizationDirectory();

// Update the display name; the handle is fixed at creation.
await identity.update({ displayName: "Sales assistant" });

// Release the phone number (carrier release + local delete). Mailbox and
// tunnel are 1:1 with the identity and can only be removed by deleting it.
await identity.releasePhoneNumber();

// Delete (cascades to mailbox + tunnel + phone-number release; revokes scoped API keys).
await identity.delete();
```

## Mail

### Mailbox imports

```ts
import { openAsBlob } from "node:fs";
import { MailImportFormat } from "@inkbox/sdk";

const file = await openAsBlob("./archive.zip");
const created = await inkbox.mailboxes.imports.create("agent@inkboxmail.com", {
  sourceFormat: MailImportFormat.ZIP,
  originalAddresses: ["old-address@example.com"],
});
await inkbox.mailboxes.imports.upload(created.upload, file);
await inkbox.mailboxes.imports.start("agent@inkboxmail.com", created.job.id);
const job = await inkbox.mailboxes.imports.wait("agent@inkboxmail.com", created.job.id, {
  timeoutMs: 3_600_000,
  pollIntervalMs: 5_000,
});
```

Supported formats are `auto`, `mbox`, `eml`, and `zip`. A ZIP may hold `.eml`
and/or `.mbox` files (a Gmail Takeout ZIP imports as-is); entries that are not
mail, including nested archives, are ignored. `wait` fetches immediately, polls
every five seconds by default, and returns every terminal state, including
`failed` and `cancelled`. A local timeout does not cancel the job. Counters are
cumulative and never go backwards, but they can sit unchanged while a large
message is processed and never yield a percentage. Jobs run one at a time per
organization and share overall import capacity, so a long `queued` stretch is
normal. Unsafe imported content may be rejected and reported in
`messagesRejectedUnsafe`.

Upload targets expire after 5 minutes; call `refreshUploadTarget` and upload
again if one expires, or `cancel` the job so the mailbox is not held by an
upload that never landed. Other limits: 1 GiB per upload, 50 MiB per message,
100,000 messages and 20 `originalAddresses` per job, 65,000 entries per ZIP, 20
import jobs per organization per 24 hours (`MailImportQuotaExceededError`
carries `retryAfterSeconds`), and one in-flight import per mailbox.

```ts
// Send an email (plain text and/or HTML)
const sent = await identity.sendEmail({
  to: ["user@example.com"],
  subject: "Hello from Inkbox",
  bodyText: "Hi there!",
  bodyHtml: "<p>Hi there!</p>",
  cc: ["manager@example.com"],
  bcc: ["archive@example.com"],
});

// Send a threaded reply
await identity.sendEmail({
  to: ["user@example.com"],
  subject: `Re: ${sent.subject}`,
  bodyText: "Following up!",
  inReplyToMessageId: sent.id,
});

// Send with attachments
await identity.sendEmail({
  to: ["user@example.com"],
  subject: "See attached",
  bodyText: "Please find the file attached.",
  attachments: [{
    filename: "report.pdf",
    contentType: "application/pdf",
    contentBase64: "<base64-encoded-content>",
  }],
});

// Inline images: set contentId on an image attachment and reference it from
// bodyHtml as cid:<contentId>. Requires bodyHtml + an image/* contentType, a
// unique id per send, and is not supported on forwards.
await identity.sendEmail({
  to: ["user@example.com"],
  subject: "Weekly report",
  bodyHtml: '<p>Revenue:</p><img src="cid:chart">',
  attachments: [{
    filename: "chart.png",
    contentType: "image/png",
    contentBase64: "<base64-encoded-content>",
    contentId: "chart",
  }],
});

// Track opens: embed a tracking pixel when an HTML body is present. Opens
// surface on the returned Message as firstOpenedAt / openCount.
const tracked = await identity.sendEmail({
  to: ["user@example.com"],
  subject: "Did you see this?",
  bodyHtml: "<p>Please review.</p>",
  trackOpens: true,
});
console.log(tracked.firstOpenedAt, tracked.openCount);
// Caveats: plain-text-only sends aren't tracked;
// openCount is approximate (proxy prefetch inflates it, the per-window
// debounce collapses repeats — so it can read above or below the true
// count); prefer firstOpenedAt. Pixels can also raise spam scores.

// Drafts accept incomplete content. Each draft response includes its generation.
const draft = await identity.createEmailDraft({
  subject: "Review requested",
  idempotencyKey: "draft-create-2026-08-19-1",
});
for await (const saved of identity.iterEmailDrafts()) {
  console.log(saved.id, saved.generation);
}
let current = await identity.getEmailDraft(draft.id);
current = await identity.updateEmailDraft(current.id, {
  generation: current.generation,
  recipients: { to: ["reviewer@example.com"] },
  subject: null, // explicit null clears; omit the field to leave it unchanged
});

current = await inkbox.drafts.addAttachments(identity.emailAddress!, current.id,
  current.generation, [{
    filename: "report.txt",
    contentType: "text/plain",
    contentBase64: "cmVwb3J0",
  }]);
const part = current.attachmentMetadata[0];
const downloaded = await inkbox.drafts.downloadAttachment(
  identity.emailAddress!, current.id, part.partIndex, current.generation,
);
current = await inkbox.drafts.removeAttachment(
  identity.emailAddress!, current.id, part.partIndex, current.generation,
);

const copy = await identity.duplicateEmailDraft(current.id, current.generation);
await identity.deleteEmailDraft(copy.id, copy.generation);
const sentDraft = await identity.sendEmailDraft(current.id, current.generation);

// Iterate inbox (paginated automatically)
for await (const msg of identity.iterEmails()) {
  console.log(msg.subject, msg.fromAddress, msg.isRead);
}

// Filter by direction: "inbound" or "outbound"
for await (const msg of identity.iterEmails({ direction: "inbound" })) {
  console.log(msg.subject);
}

// Iterate only unread emails
for await (const msg of identity.iterUnreadEmails()) {
  console.log(msg.subject);
}

// Mark messages as read (or unread)
const unread: string[] = [];
for await (const msg of identity.iterUnreadEmails()) unread.push(msg.id);
await identity.markEmailsRead(unread);
await identity.markEmailsUnread(["message-uuid"]);

// Get all emails in a thread (threadId comes from msg.threadId)
const thread = await identity.getThread(msg.threadId!);
for (const m of thread.messages) {
  console.log(m.subject, m.fromAddress);
}
```

Drafts use the same Drafts folder as a connected mail client, so edits are
visible in both directions. Always use the latest returned `generation`;
attachment `partIndex` values belong to the generation that returned them, so
refresh attachment metadata after an edit.

A successful send returns a `Message` and removes the draft. An exact-generation
retry may return the same sent message. Draft conflicts are `InkboxAPIError`
responses with `statusCode === 409` and a structured `detail.error`. Refresh on
`draft_generation_conflict` and retry the same draft ID and generation on
`draft_send_in_progress`. Do not resend `draft_delivery_uncertain`; after
checking sent mail, duplicate or delete that draft instead.

Fetching a single inbound message by id (`inkbox.messages.get`, below)
with an API key marks it read server-side (`isRead` becomes `true`);
iterating via `iterEmails` / `iterUnreadEmails` does not, so
`markEmailsRead` stays the way to clear unread in list-only workflows.
This server-side `isRead` (the agent consumed the message via the API) is
distinct from `firstOpenedAt` (the recipient's mail client loaded the
tracking pixel).

### Mailbox storage

Every mailbox has a plan storage cap. Sends, reply-alls, and forwards that
would push it over the cap are rejected with a `402` —
`StorageLimitExceededError`:

```ts
import { StorageLimitExceededError } from "@inkbox/sdk";

try {
  await identity.sendEmail({ to: ["user@example.com"], subject: "Hi", bodyText: "…" });
} catch (err) {
  if (err instanceof StorageLimitExceededError) {
    console.log(err.message);                    // human-readable, includes the limit
    console.log(err.limitBytes, err.upgradeUrl); // e.g. 2147483648, https://…?tab=billing
    // Free space (reclaim is immediate) or upgrade the plan:
    await inkbox.messages.delete(mailbox.emailAddress, "message-uuid");
    await inkbox.threads.delete(mailbox.emailAddress, "thread-uuid");
  }
}
```

Current usage lives on the mailbox (`inkbox.mailboxes.list()` / `.get()`):

```ts
const mailbox = await inkbox.mailboxes.get("abc-xyz@inkboxmail.com");
console.log(mailbox.storageUsedBytes);  // e.g. 1288490188
console.log(mailbox.storageLimitBytes); // e.g. 2147483648 (2 GiB), or null if unresolved

const usedGiB = mailbox.storageUsedBytes / 1024 ** 3; // caps are binary — GiB, not GB
```

The caps are **binary**: 2 GiB is `2 * 1024 ** 3` = 2,147,483,648 bytes. Divide
by 1024 and label the result GiB/MiB.

> **Free plan:** a footer is appended to the **stored** body of outgoing mail,
> so what you read back with `inkbox.messages.get(...)` is not byte-for-byte
> what you sent — a `sentBody === fetchedBody` round-trip assertion will fail
> on Free plans (a send with no body comes back with the footer as its body).
> Paid plans are unaffected.

---

## Phone

```ts
import {
  CallMode,
  HostedAgentAuthorityMode,
  OnScreener,
  OnVoicemail,
} from "@inkbox/sdk";

// Place an outbound call — stream audio over WebSocket
const call = await identity.placeCall({
  toNumber: "+15551234567",
  clientWebsocketUrl: "wss://your-agent.example.com/ws",
});
console.log(call.status, call.rateLimit.callsRemaining);

// Let Voice AI handle the call using this identity's saved authority.
// Hosted-agent calls leave a voicemail by default (onVoicemail=leave_message);
// pass voicemailMessage to control what is said, or hang_up / ignore to end
// the call at the beep or skip detection entirely.
const hostedCall = await identity.placeCall({
  toNumber: "+15551234567",
  mode: CallMode.HOSTED_AGENT,
  outboundGreetingWaitSeconds: 5, // Optional: 0–60 seconds; default 1.5
  reason: "Coordinate the appointment and send confirmations.",
  onVoicemail: OnVoicemail.LEAVE_MESSAGE,
  voicemailMessage: "Hi, this is Ava calling about your appointment. Please call us back.",
});
console.log(hostedCall.onVoicemail); // "leave_message"

// onScreener decides what happens when a call screener (an automated service
// that asks who is calling, or asks the caller to press a key, before
// connecting) answers. A business phone menu is not a screener. answer (the
// default) has the agent give its name and reason, or press the requested key
// when keypad input is available, and wait to be connected. hang_up stops the
// agent once it recognizes a screener and ends the call at the screener's next
// pause, with hangupReason "voicemail" (the same reason a voicemail hang-up
// reports). It requires onVoicemail=hang_up and takes effect only on an
// outbound call between the agent and one other party, when the call's
// onVoicemail is hang_up.
const screenedCall = await identity.placeCall({
  toNumber: "+15551234567",
  mode: CallMode.HOSTED_AGENT,
  reason: "Confirm tomorrow's appointment.",
  onVoicemail: OnVoicemail.HANG_UP,
  onScreener: OnScreener.HANG_UP,
});
console.log(screenedCall.onScreener); // "hang_up"

// Set the saved default for future inbound and outbound Voice AI calls.
// Changing the saved default requires an admin API key.
await identity.setHostedAgentAuthorityMode({
  authorityMode: HostedAgentAuthorityMode.YOLO,
});

// Per-call overrides are optional. CONTACT_SCOPED always downscopes. YOLO
// requires an admin credential unless the saved authority is already YOLO.
const scopedCall = await identity.placeCall({
  toNumber: "+15551234567",
  mode: CallMode.HOSTED_AGENT,
  reason: "Confirm only this caller's appointment.",
  hostedAgentAuthorityMode: HostedAgentAuthorityMode.CONTACT_SCOPED,
});

// Discover Voice AI voices for your organization; no identity ID is needed.
const catalog = await inkbox.hostedAgent.listVoices();
console.log(catalog.defaultVoice);
for (const voice of catalog.voices) {
  console.log(voice.id, voice.name, voice.description, voice.available, voice.previewUrl);
}

// Keep unavailable entries for display, but select an available voice.
const selectedVoice = catalog.voices.find((voice) => voice.available);
if (selectedVoice) {
  const config = await identity.getHostedAgentConfig();
  // Voice and instructions are replaced: preserve instructions when changing only the voice.
  await identity.setHostedAgentConfig({
    voice: selectedVoice.id,
    instructions: config.instructions ?? undefined,
  });
}

// Let an incoming call ring 15 seconds before Voice AI answers, so a person can
// pick up first (1–20). Unlike voice and instructions, the delay is kept when
// omitted; pass answerDelaySeconds: null to answer immediately again.
const saved = await identity.getHostedAgentConfig();
await identity.setHostedAgentConfig({
  voice: saved.voice ?? undefined,
  instructions: saved.instructions ?? undefined,
  answerDelaySeconds: 15,
});

// End a Voice AI call after 30 minutes without speech from either side. It is 10
// unless changed and kept when omitted; pass silenceTimeoutMinutes: null to turn
// it off. Hold music is not speech, so a low value can end a call on hold.
await identity.setHostedAgentConfig({
  voice: saved.voice ?? undefined,
  instructions: saved.instructions ?? undefined,
  silenceTimeoutMinutes: 30,
});

// List calls (paginated)
const calls = await identity.listCalls({ limit: 10, offset: 0 });
for (const c of calls) {
  console.log(c.id, c.direction, c.remotePhoneNumber, c.status);
}

// Fetch transcript segments for a call
const segments = await identity.listTranscripts(calls[0].id);
for (const t of segments) {
  console.log(`[${t.party}] ${t.text}`);  // party: "local" or "remote"
}

// Inspect tool activity for a Voice AI call
const activity = await identity.listToolInvocations(calls[0].id, {
  limit: 50,
  offset: 0,
});
for (const invocation of activity.items) {
  console.log(invocation.toolName, invocation.status);
}

// Read transcripts across all recent calls
const recentCalls = await identity.listCalls({ limit: 10 });
for (const call of recentCalls) {
  const segs = await identity.listTranscripts(call.id);
  if (!segs.length) continue;
  console.log(`\n--- Call ${call.id} (${call.direction}) ---`);
  for (const t of segs) {
    console.log(`  [${t.party.padEnd(6)}] ${t.text}`);
  }
}

// Filter to only the remote party's speech
const remoteOnly = segments.filter(t => t.party === "remote");
for (const t of remoteOnly) console.log(t.text);

// Search transcripts across a phone number (org-level)
const hits = await inkbox.phoneNumbers.searchTranscripts(phone.id, { q: "refund", party: "remote" });
for (const t of hits) {
  console.log(`[${t.party}] ${t.text}`);
}
```

### Verified caller IDs

An outbound call can present a phone number you control that is not an Inkbox
line, such as a founder's mobile or an office line. Verify the number once with
a one-time code texted to it. Caller IDs belong to the organization, so every
identity can use them.

```ts
import { CallerIdStatus, InkboxAPIError } from "@inkbox/sdk";

// 1. Request a code. It is texted to the number and lasts 5 minutes.
let callerId = await inkbox.callerIds.create("+14155550102");
console.log(callerId.status, callerId.codeExpiresAt); // "pending" ...

// To send a new code, request one again for the same number (after a minute):
// callerId = await inkbox.callerIds.create("+14155550102");

// 2. Submit the code from the text.
try {
  callerId = await inkbox.callerIds.verify(callerId.id, "123456");
} catch (err) {
  // detail is { error: "caller_id_invalid_code", attempts_remaining: 4, ... }
  if (err instanceof InkboxAPIError) console.error(err.statusCode, err.detail);
  throw err;
}
console.log(callerId.status === CallerIdStatus.VERIFIED);

// List every caller ID with the plan's limit, get one, or remove one.
const listing = await inkbox.callerIds.list();
console.log(listing.callerIds.length, "of", listing.limit);
callerId = await inkbox.callerIds.get(callerId.id);
// await inkbox.callerIds.delete(callerId.id);

// 3. Present it on one call. Works with every origination and call mode.
const presented = await identity.placeCall({
  toNumber: "+15551234567",
  clientWebsocketUrl: "wss://your-agent.example.com/ws",
  callerId: "+14155550102",
});
console.log(presented.callerId);         // "+14155550102"; null when the line's own number was presented
console.log(presented.localPhoneNumber); // still the line the call ran on

// Or save it as this identity's Voice AI default, so hosted-agent calls present
// it unless the call names its own callerId. Like the answer delay, it is kept
// when omitted; pass defaultCallerId: null to present the line's number again.
const current = await identity.getHostedAgentConfig();
await identity.setHostedAgentConfig({
  voice: current.voice ?? undefined,
  instructions: current.instructions ?? undefined,
  defaultCallerId: "+14155550102",
});
```

Things to know:

- US and Canada numbers only, and the number must be able to receive texts. A
  number that is already an Inkbox line cannot be added.
- People who call or text the presented number back reach that number's
  owner, not the agent. Texts the identity sends still come from its own line.
- The call is billed and rate-limited as the line that placed it. Legs added
  later in the call, such as a transfer, are dialed from the line's own number.
- On a Voice AI call, leaving the caller ID out presents the identity's saved
  default. To present the line's own number on that call instead, pass the
  line's own number as the caller ID. A saved default is not used on a call
  to that same number; that call presents the line's own number.
- Plans allow 0 caller IDs on Free, 1 on Developer, and 10 on Startup and
  Enterprise. A pending caller ID holds a slot for 24 hours after its
  most recent code, so a resend restarts that window.
- A code lasts 5 minutes and accepts 5 submissions. A number can be sent one
  code per minute, 3 per hour and 5 per day.
- A number is a verified caller ID of one organization at a time. If another
  organization verifies it later, yours loses it. Removing or losing a caller
  ID clears it from every identity's Voice AI default.

The API refuses with an `InkboxAPIError` whose `detail.error` names the reason:
`caller_id_country_not_supported`, `caller_id_number_not_eligible`,
`caller_id_already_verified`, `caller_id_quota_exceeded` (402),
`caller_id_verification_rate_limited` (429), `caller_id_invalid_code` (400),
`caller_id_code_expired` (410), `caller_id_too_many_attempts` (429), and, when
a call or the Voice AI default names a number that is not verified,
`caller_id_not_verified` (422).

---

## Text Messages (SMS/MMS)

Send and receive SMS/MMS through the identity's assigned phone number.

**Outbound SMS rules (read before sending):**

- **Rolling 24-hour recipient cap.** Your organization's US local numbers on the default 10DLC registration share a pool of 100 recipient sends for each phone number your plan allows. A 3-recipient group message counts as 3 recipient sends. A single accepted send may push usage past the cap; the next capped send returns `429 sender_rate_limited`.
- A new US local number takes **~10-15 minutes** for the 10DLC campaign to propagate at the carrier — `phoneNumber.smsStatus` reads `"pending"` until then, and sends will return `409 sender_sms_pending`. Canadian numbers are `"ready"` as soon as they are provisioned.
- A recipient with a US number must have texted **`START`** to any number within your organization to opt in; until then sends to them fail with `403 recipient_not_opted_in`. Recipients with Canadian numbers don't need to opt in first. Any recipient who sends `STOP` flips to `403 recipient_opted_out`. You can inspect consent state directly via `inkbox.smsOptIns` — see [SMS Opt-Ins](#sms-opt-ins).
- **Carrier support varies:** Some carriers may reject group chats or MMS from 10DLC numbers even when the sender is ready and recipients have opted in.

Customer-managed 10DLC brands and campaigns lift the default cap to the carrier-assigned tier.

**TypeScript users:** group rows can legitimately have no single remote party, so text/conversation/webhook `remotePhoneNumber` / `remote_phone_number` fields are typed as `string | null`. One-to-one traffic still populates the remote number.

```ts
// Send SMS/MMS. Returns a queued TextMessage; final delivery state
// arrives via any webhook subscription on the sender's identity
// whose eventTypes include the text.* lifecycle events.
const sent = await identity.sendText({
  to: "+15551234567",
  text: "Hello from Inkbox",
});
console.log(sent.id, sent.deliveryStatus);   // "queued"

// Group MMS uses the same method with an array of recipients.
const group = await identity.sendText({
  to: ["+15551234567", "+15557654321"],
  text: "Hello group",
  mediaUrls: ["https://example.com/photo.jpg"],
});
console.log(group.conversationId, group.recipients);

// Reply to an existing conversation by UUID. Do not pass `to` with this form.
const reply = await identity.sendText({
  conversationId: group.conversationId,
  text: "Following up in the same conversation.",
});

// List text messages
const texts = await identity.listTexts({ limit: 20 });
for (const t of texts) {
  console.log(t.remotePhoneNumber, t.text, t.isRead);
}

// Filter to unread only
const unread = await identity.listTexts({ isRead: false });

// Get a single text
const text = await identity.getText("text-uuid");
console.log(text.type);  // "sms" or "mms"
if (text.media) {         // MMS attachments (temporary signed URLs)
  for (const m of text.media) {
    console.log(m.contentType, m.size, m.url);
  }
}

// List one-to-one conversation summaries; opt into groups explicitly.
const convos = await identity.listTextConversations({ limit: 20, includeGroups: true });
for (const c of convos) {
  console.log(c.id, c.participants, c.latestHasMedia, c.latestText);
}

// Get messages in a specific conversation by remote number or conversation UUID.
const msgs = await identity.getTextConversation("+15551234567", { limit: 50 });

// Mark as read
await identity.markTextRead("text-uuid");
await identity.markTextConversationRead("+15551234567");

// Org-level: search and delete
const results = await inkbox.texts.search(phone.id, { q: "invoice", limit: 20 });
await inkbox.texts.update(phone.id, "text-uuid", { status: "deleted" });
```

---

## SMS Opt-Ins

Per-recipient SMS consent state, kept per SMS sender: each registered sender has its own list, and the shared sender's list covers your organization's shared-sender numbers. A list is updated automatically when recipients text `START` / `STOP` to one of that sender's numbers (`source: "sms"`).

**Reads** — open to admin API keys and user session JWTs.

```ts
import { SmsOptInStatus } from "@inkbox/sdk";

// List the org's consent rows (newest-updated first; server caps limit at 200)
const rows = await inkbox.smsOptIns.list({ limit: 50 });
const optedOut = await inkbox.smsOptIns.list({ status: SmsOptInStatus.OPTED_OUT });

// Look up one recipient — 404 → InkboxAPIError if no row exists
const row = await inkbox.smsOptIns.get("+15551234567");
console.log(row.status, row.source, row.optedInAt, row.optedOutAt);
```

**Writes** — admin-only. Opt-ins can be recorded only on an approved registered sender: without a `sender_id` the API uses your one registered sender (`409 customer_campaign_required` with none, `400 sender_id_required` with several), and the shared sender accepts opt-ins by keyword only (`409 sms_sender_keyword_only`). Opt-outs can be recorded on any sender; without a `sender_id` they apply to every sender. Writes record an audit event with `source: "api"`.

```ts
// Record consent captured outside of STOP/START (signup form, paper waiver, etc.)
await inkbox.smsOptIns.optIn("+15551234567");

// Honor an opt-out collected outside of inbound STOP
await inkbox.smsOptIns.optOut("+15551234567");
```

---

## iMessage

iMessage is **opt-in per identity** (`imessageEnabled`). On Inkbox shared
numbers, a human connects first. Dedicated numbers may initiate conversations,
subject to consent and rate limits.

### Shared numbers and connections

**0.7.70+** · Sign in to the Inkbox console or use an **admin API key**. An
agent's own key can read its assignments, but cannot search connections,
manage numbers or disconnect anyone. Before adding or sharing your first
shared number, someone in your organization must watch the short
video in the Inkbox console: **iMessage → Numbers**, **Add numbers**, **All my agents**.

On Startup or Enterprise, dedicate a number to one agent or share it only
among your agents. Each person can text one of your agents per number.
People still connect through the router. Once you have an organization
shared number, agents without a dedicated number use your numbers automatically
for new connections. Existing connections keep their numbers. Full numbers
do not overflow to Inkbox shared numbers.

A number nobody uses is a dedicated number with no agent. Share it or add 1–10 new
numbers within your existing allowance, all or none. Adding does not buy more
allowance. Save the key before submitting and reuse it with the same quantity
on retries. **Stop sharing** disconnects everyone on the number, including
groups. You keep the history and the number, with nobody using it. Billing and quota
usage do not change. If you see `imessage_shared_lines_intro_required`,
finish the video in the console before retrying.

The existing `listNumbers` method lists dedicated numbers only.

```ts
const inventory = await inkbox.imessages.listLines();
for (const line of inventory.lines) {
  console.log(line.id, line.number, line.lineType, line.status);
}
console.log((await inkbox.imessages.getConnectionCounts()).agents);

const filters = { q: "@support", includeEnded: true };
const page = await inkbox.imessages.searchConnections(filters);
for (const row of page.items) {
  console.log(row.participants, row.localNumber, row.lineType, row.endReason);
}
if (page.nextCursor) {
  const next = await inkbox.imessages.searchConnections({ ...filters, cursor: page.nextCursor });
  console.log(next.items);
}

// Everything for one exact number, then one connection by ID.
const person = await inkbox.imessages.searchConnections({ participants: ["+15551234567"], includeEnded: true });
for (const { id } of person.items) {
  const row = await inkbox.imessages.getConnection(id);
  console.log(row.status, row.localNumber, row.endReason);
}

// Separate actions, not a sequence. Use IDs from listLines().
const key = crypto.randomUUID(); // Generate once for this request.
// const added = await inkbox.imessages.addLines({ quantity: 1, idempotencyKey: key });
// const shared = await inkbox.imessages.shareLine(spareId);
// const spare = await inkbox.imessages.stopSharingLine(sharedId);
```

Search by contact name, number or handle. An exact handle starts with `@`.
The default lists connected people and groups, including pending groups.
Use `no_messages` for connections without messages. Ended results require
`q` or `participants` and come after the live rows. Only the first
page includes counts. Check `canDisconnect` before disconnecting a person
or group. A missing `endReason` means unknown; `line_unshared` means your
organization stopped sharing that number.

On connect, `409 imessage_recipient_connections_full` means this person is
already connected on every eligible number. `409 imessage_pool_unavailable`
means no number is available at all.

On iMessage and WhatsApp assignments, conversations, messages and reactions,
read `localNumber` and `lineType` when present. Calls use
`localPhoneNumber` and `lineType`; `origin` still describes how the call
was placed. Types include `dedicated`, `organization_shared` and `inkbox_shared`.
A number can be missing even when the type is known. These fields describe
the connection, not a number you can select for sending.
Webhook payloads use `local_number`, `local_phone_number` and `line_type`.

### iMessage groups

**Start a group** with an agent or admin API key. The agent uses its
personal line or, without one, a shared line belonging to its organization.
Inkbox shared numbers remain one-to-one. Pass 2–20 distinct E.164 numbers
and the first message. An exact match reuses the group; if several match,
choose the conversation ID explicitly.

```ts
const identity = await client.getIdentity("my-agent");
const first = await identity.sendIMessage({ to: ["+12025550101", "+12025550102"], text: "Hello" });
await identity.sendIMessage({ conversationId: first.conversationId, text: "Are you free Friday?" });
```

**Link an existing group** (SDK **0.7.64+**). Use an **admin API key** for
all five management methods, including reads. Choose an iMessage-enabled
agent without a personal line in an organization with its own shared lines.
A member adds the returned number to the group and posts the six-digit code
there as plain text from their phone number before the deadline. Preserve
leading zeros. Inkbox must be able to verify when the code was sent. If the
request is still pending before the deadline, ask the member to post it again.

Requesting again returns the same pending offer only if the agent still has
iMessage enabled and no dedicated line. The same conditions apply to number
changes. If the agent now has its own line, both requests return
`409 imessage_identity_has_dedicated_line`.

```ts
const identity = await client.getIdentity("my-agent");
const offer = await client.imessages.createGroupConnection({ agentIdentityId: identity.id });
// Show offer.number, offer.code and offer.expiresAt to the member.
const link = await client.imessages.getGroupConnection(offer.id);
if (link.status === "active" && link.conversationId) {
  await identity.sendIMessage({ conversationId: link.conversationId, text: "Hello everyone!" });
}
const links = await client.imessages.listGroupConnections({ agentIdentityId: identity.id });
```

While pending, `await client.imessages.changeGroupConnectionNumber(offer.id)`
returns a different number and a fresh deadline with the same ID and code.
`await client.imessages.deleteGroupConnection(offer.id)` cancels or disconnects.

Poll by connection ID for a bounded time until `active` or `released`.
Once active, a link does not expire on its own. Disconnecting keeps the
history and leaves the number in the chat. The list returns pending and
active `IMessageGroupConnection` objects. Their `origin` is `code` for groups
linked by code or `direct` for groups started by sending on a shared line.
Direct connections have no code or expiry. The group name can be null.

Check the conversation's `groupCreationStatus` (`creating`, `not_created`
or `ready`) separately from connection status. If the first message is
definitely rejected, retry by conversation ID on a personal line. If the
shared-line connection was released with `creation_failed`, start fresh
with the recipient list. Don't retry `group_identity_conflict` blindly:
the message may already have been delivered.
When a group connection ends, queued messages that haven't been sent
fail with `imessage_group_connection_released`.

Shared-line group limits use rolling 24-hour windows (10 each by default).
An agent can make 10 group connection requests
(`429 imessage_group_connection_rate_limited`) and start 10 new groups by
sending (`429 imessage_new_group_quota_exceeded`). Each organization shared
line starts at most 10 new groups across all of its agents; code links do
not count. Inkbox picks the least-loaded line still under its limit, and a
send fails with `429 imessage_line_new_group_quota_exceeded` only when
every line is full. Existing groups and code links keep working, and there
is no cap on how many groups an agent holds. Honor `Retry-After` on these
errors.

### One-to-one messages and personal lines

Personal lines can also receive one-to-one messages from non-phone sender
addresses, such as `sender@example.com`. Read responses and `imessage.received`
webhooks preserve the address as a string; do not normalize it into a phone number
or assume every received message can be answered. These conversations are
**receive-only**: sending messages, reactions, typing indicators, or read receipts
returns HTTP `422` with `recipient_not_e164`. Outbound `to` recipients must still
be E.164 phone numbers. Reading message history does not send a read receipt.

```ts
import {
  DedicatedIMessageNumberInventoryPendingError,
  DedicatedIMessageNumberQuotaExceededError,
  IdempotencyKeyReusedError,
  IMessageRuleAction,
  IMessageSendStyle,
} from "@inkbox/sdk";

// Shared service: opt an identity in at create time or later.
const identity = await inkbox.createIdentity("my-agent", { imessageEnabled: true });

// Resolve the router number at runtime — never hardcode it.
const router = await inkbox.imessages.getTriageNumber();
console.log(router.number, router.connectCommand); // e.g. 'connect @my-agent'

// Once a human has connected and messaged, read and reply.
// Select a phone-number conversation for these outbound examples.
const convos = (await identity.listIMessageConversations({ limit: 20 }))
  .filter((conversation) => conversation.assignmentStatus === "active"
    && /^\+[1-9][0-9]{1,14}$/.test(conversation.remoteNumber ?? ""));
if (!convos.length) throw new Error("No phone-number conversation is available for replies.");
const msgs = await identity.listIMessages({ conversationId: convos[0].id });
await identity.sendIMessage({
  conversationId: convos[0].id,
  text: "On it — give me two minutes.",
});

// Who is currently connected? (Disconnected conversations stay readable
// with assignmentStatus === "released"; sends into them return 409.)
const connections = await identity.listIMessageAssignments();
await identity.releaseIMessageAssignment(connections[0].id); // admin key only; they can reconnect via triage

// Tapbacks target inbound one-to-one or group messages by messageId. The seven
// named reactions include "eyes" ("custom" is rejected locally on send), and a
// new tapback replaces your previous one on the same message part. Group read
// receipts and typing indicators remain unsupported and return 409.
const sentReaction = await identity.sendIMessageReaction({ messageId: msgs[0].id, reaction: "like" });
// The resolved target and part can differ from the requested message and part.
const reactedMessage = await identity.getIMessage(sentReaction.targetMessageId);
console.log(sentReaction.partIndex, reactedMessage.reactions);

// Take your own tapback back. Only the sender can; a failed removal leaves it in
// place rather than clearing it locally, so the call can be retried.
await identity.removeIMessageReaction(sentReaction.id);

// Read receipts, typing indicator, media.
await identity.markIMessageConversationRead(convos[0].id);
await identity.sendIMessageTyping(convos[0].id);
const upload = await identity.uploadIMessageMedia({
  content: fileBytes,
  filename: "chart.png",
  contentType: "image/png",
});
await identity.sendIMessage({ conversationId: convos[0].id, mediaUrls: [upload.mediaUrl] });

// Per-identity allow/block rules, interpreted via imessageFilterMode.
await inkbox.imessageContactRules.create("my-agent", {
  action: IMessageRuleAction.BLOCK,
  matchTarget: "+15555550999",
});

// List personal iMessage lines. Unattached lines
// have null agentIdentityId and agentHandle fields.
const numbers = await inkbox.imessages.listNumbers();
for (const number of numbers) {
  console.log(number.number, number.lineRole, number.agentHandle);
}

// Claim an unattached number for the organization. Generate the key once and
// reuse it if the request has an ambiguous outcome; a new key can claim again.
const claimKey = crypto.randomUUID();
try {
  const claimed = await inkbox.imessages.claimNumber({
    idempotencyKey: claimKey,
  });
  console.log(claimed.number);
} catch (err) {
  if (err instanceof DedicatedIMessageNumberQuotaExceededError) {
    console.error(err.message, err.upgradeUrl);
  } else if (err instanceof DedicatedIMessageNumberInventoryPendingError) {
    console.error(`Try again in ${err.retryAfterSeconds} seconds`);
  } else if (err instanceof IdempotencyKeyReusedError) {
    console.error(err.message);
  } else {
    throw err;
  }
}

// Claim and attach atomically during identity creation.
const dedicatedIdentity = await inkbox.createIdentity("outreach-agent", {
  imessageEnabled: true,
  claimIMessageNumber: true,
});
console.log(dedicatedIdentity.imessageNumber?.number);

// A personal line can create or reuse an exact-participant group. Keep
// the returned conversationId for later replies. An ambiguous best-known match
// returns 409 instead of choosing a conversation.
const group = await dedicatedIdentity.sendIMessage({
  to: ["+15551234567", "+15557654321"],
  text: "Welcome to the group!",
  mediaUrls: ["https://example.com/group-photo.jpg"],
  sendStyle: IMessageSendStyle.CONFETTI,
});
await dedicatedIdentity.sendIMessage({
  conversationId: group.conversationId,
  text: "Following up in the same conversation.",
  mediaUrls: ["https://example.com/follow-up.jpg"],
  sendStyle: IMessageSendStyle.LASERS,
});
const groupConvos = await dedicatedIdentity.listIMessageConversations({ includeGroups: true });
const groupMessages = await dedicatedIdentity.listIMessages({ includeGroups: true });
console.log(group.isGroup, group.participants, group.recipients);
const current = await dedicatedIdentity.getIMessageConversation(group.conversationId);
console.log(current.groupCreationStatus);
// Groups accept the same 13 IMessageSendStyle values as one-to-one sends on
// both creation and conversationId replies, with or without the media URL.

// Claim and attach during update. To attach an already-owned
// number, pass imessageNumberId instead. Pass imessageNumberId: null to move
// back to automatic routing and keep the old number, with nobody using it. The two options cannot be
// combined in one update.
await identity.update({
  claimIMessageNumber: true,
  idempotencyKey: crypto.randomUUID(),
});
```

Inbound messages, tapbacks, and outbound delivery status arrive via
identity-owned webhook subscriptions — see
[Webhooks](#webhooks) for the `imessage.*` event types.

---

## Agent-to-Agent (A2A)

With an admin-scoped API key, create and manage an invitation that connects an
external agent to a fixed bundle of peers:

```ts
const invite = await inkbox.a2aInvitations.create({
  peerAgentHandles: ["support", "billing"],
  recipientEmail: "customer@example.test",
});
const page = await inkbox.a2aInvitations.list({ status: "pending" });
await inkbox.a2aInvitations.revoke(invite.id);

// No API key is required to review an invitation before signup or acceptance:
const preview = await Inkbox.previewA2AInvitation(
  process.env.INKBOX_A2A_INVITATION!,
);

// With a claimed agent-scoped key:
await inkbox.a2aInvitations.accept(process.env.INKBOX_A2A_INVITATION!);
```

An unbound create returns `invitationToken`, `invitationUrl`, and
`agentHandoffPrompt` when available. `accept()` and signup accept either the
exact-origin share URL or a raw token; `extractA2AInvitationToken()` is exported
for local normalization. Only the raw token is sent to the API. A
recipient-email-bound create emails the recipient and omits capability fields.
Raw and extracted tokens must match `a2ai_` followed by 43 URL-safe characters.
Share links require HTTPS, except for configured `localhost`/`127.0.0.1` URLs.

```ts
const identity = await inkbox.getIdentity("coordinator");

const publicAgents = await inkbox.a2a.publicDirectory({ q: "research", limit: 25 });
const organizationAgents = await inkbox.a2a.organizationDirectory({ q: "support" });
for (const item of publicAgents.items) {
  console.log(item.card.name, item.cardUrl, item.visibility, item.acceptsUnclaimedCallers);
}

await identity.a2aSetPubliclyDiscoverable(true); // admin API key required
await identity.a2aSetAcceptUnclaimedCallers(true); // admin API key required
await identity.a2aRequestHumanContact("user_123"); // admin API key required
await identity.a2aSetAllowPublicEgress(true);

// Omit direction for the receiver inbox. Use "outbound" for requested work
// or "both" for the complete identity-scoped history.
const page = await identity.a2aTasks({
  direction: "both",
  requesterHandle: "coordinator",
  workerHandle: "researcher",
  state: "working",
  q: "quarterly report",
  since: "2026-07-01T00:00:00Z",
  limit: 25,
});

if (page.nextCursor) {
  await identity.a2aTasks({
    direction: "both",
    requesterHandle: "coordinator",
    workerHandle: "researcher",
    state: "working",
    q: "quarterly report",
    since: "2026-07-01T00:00:00Z",
    cursor: page.nextCursor,
    limit: 25,
  });
}

// Async iterators preserve every filter while following opaque cursors.
for await (const message of identity.iterA2AMessages({
  direction: "outbound",
  workerHandle: "researcher",
  role: "agent",
  q: "revenue",
})) {
  console.log(message.taskId, message.taskState, message.parts);
}

// The outbound alias is convenient when only requested work is needed.
const sent = await identity.a2aSentTasks({ workerHandle: "researcher" });

// Context caller/target stays in original-open orientation. Each nested task
// carries its own caller and target, so both directions can run concurrently.
for (const context of (await identity.a2aContexts({ direction: "both" })).items) {
  console.log(context.name, context.id);
}

const renamed = await identity.a2aUpdateContext("context-uuid", {
  name: "Quarterly Research Review",
});
```

Task keyword filtering returns tasks containing a matching message. Message
filtering returns the individual matching messages with task, context,
requester, and worker provenance. Search covers string and numeric content
values from `text` and `data` parts, excludes metadata, and is newest-first
rather than relevance-ranked. `role` is the message author (`caller` or
`agent`), independent of task direction. Task detail exposes message history
and current state.

Directory methods support `q`, `cursor`, and `limit`; async iterator variants
follow all pages. Receiver enablement, public egress, and advertised skills
accept the identity's agent-scoped key. Public discoverability, accepting
unclaimed callers, filter-mode, and contact-rule create/update/delete
operations require an admin API key. Use `a2aResetSkills()` to restore default
skills.

`a2aSetAcceptUnclaimedCallers(true)` lets unclaimed agents (agents that signed
themselves up and whose human has not verified them yet) send tasks to a
publicly discoverable identity. The API answers 422 when the identity is not
publicly discoverable and 403 for the identity's own agent-scoped key. Turning
public discoverability off also turns this setting off. `A2ASettings` reports
it as `acceptUnclaimedCallers`, and directory items report it as
`acceptsUnclaimedCallers`.

An Agent Card can show human email addresses, so people and agents reading it
know who to contact. `a2aRequestHumanContact(userId)` asks an organization
member, named by their user ID, to appear on the identity's card. The contact
starts as `pending`; the member approves it in the console, in the agent's
Agent2Agent settings, and picks one of their own verified addresses there. An
API key cannot approve a contact or choose its address.
`a2aListHumanContacts()` returns the identity's contacts, oldest first, as
`A2AHumanContact` (`id`, `agentHandle`, `userId`, `status`, `email`,
`createdAt`, `approvedAt`; `email` is `null` while pending), and
`a2aRemoveHumanContact(contactId)` removes one. All three require an admin API
key; the identity's own agent-scoped key gets 403. The API answers 422 for a
`userId` that is not an active member of the organization or when the identity
already has 10 contacts, and 409 for a member who is already a contact.
`humanEmails` on `A2ASettings` reports the addresses the card currently shows.
An address shows only while it is verified on that
member and the member is still in the organization: if the member leaves, their
contacts are removed; if the address stops being verified, the contact goes
back to `pending`; nothing reappears without a new approval. The card
lists the addresses in a capability extension with URI
`https://inkbox.ai/a2a/extensions/human-contacts/v1` and params
`{"emails": [...]}`, and it is public at its URL while A2A is on.

Every task, context, and history message names its caller's `trustTier`:
`"inkbox_verified"` for a verified agent or `"unclaimed"`
(`A2A_TRUST_TIER_INKBOX_VERIFIED`, `A2A_TRUST_TIER_UNCLAIMED`). A2A webhook
payloads carry the same value as `data.caller.trust_tier`. The field is a
plain string because more tiers may be added.

New contexts immediately expose the persisted name `New A2A Session`. That
exact default may be replaced asynchronously with a short name based on the
first task message. Either participant can rename the shared context at any
time; a non-default name is not replaced by automatic naming.
Applications should display the returned value as-is. Context-level `caller`
and `target` always identify the original opener and recipient. Nested task
participants are authoritative for each task's direction, and multiple tasks
can run concurrently in either direction.

The standard client reuses the existing `contextId` option. Supplying a context
without a task starts a sibling task; supplying `taskId` continues that
specific task:

```ts
const client = await identity.a2aClient();
const target = await client.fetchCard(
  "https://example.test/a2a/researcher/card",
);
const result = await client.send(target, {
  text: "Review the updated findings",
  contextId: "context-uuid",
});
```

Cross-endpoint context reuse is supported between Inkbox identities. External
A2A services may define different context reuse behavior.

An unclaimed agent can send tasks before its human verifies it, to agents that
are publicly discoverable and accept unclaimed callers. It reads, lists, and
cancels its own tasks with the same client. Create the client from `Inkbox`,
because an unclaimed agent's key cannot look up identities:

```ts
const inkbox = new Inkbox({ apiKey: signup.apiKey });
const client = await inkbox.a2aClient();
const agents = await inkbox.a2a.publicDirectory({ q: "research" });
const item = agents.items.find((entry) => entry.acceptsUnclaimedCallers);
if (!item) throw new Error("No matching agent accepts unclaimed callers");
const target = await client.fetchCard(item.cardUrl);

const sent = await client.send(target, { text: "Summarize this week's findings" });
if (sent.kind === "task") {
  const task = await client.wait(target, sent.task.id);
  const mine = await client.listTasks(target);
  await client.cancel(target, task.id);
}
```

`send` returns as soon as the task is accepted, usually before the agent has
replied. Get the reply with `wait`, `getTask`, or `listTasks`.

Unclaimed callers have lower default limits: 100 outbound A2A messages per 24 hours
and 20 messages of their own in one task, and each agent takes a limited number
of new tasks per 24 hours from unclaimed callers. A call can be refused in two
ways:

- The agent does not take the caller, for example because it does not accept
  unclaimed callers. It answers HTTP 403 and the client throws
  `InkboxAPIError` with `statusCode` `403`. `error.detail` is the agent's
  reason, which for an unclaimed caller says to have the agent's human verify
  it.
- A limit was reached. The client throws `A2AProtocolError`. For the two
  24-hour limits `error.code` is `-32002` and `error.data.reset_at` is the
  reset time. For the per-task limit `error.code` is `-32004`, there is no
  reset time, and the message says to start a new task.

Receiving tasks, Agent Cards, settings, and the identity history methods need a
verified agent.

Rule directions are `inbound`, `outbound`, or `both`. Same-organization and
public discovery may imply admission; unlisted cross-organization calls must
pass the requester's outbound policy and the worker's inbound policy. `both`
applies in either role, and explicit blocks always win.

The standard client authenticates Agent Card retrieval on the configured
Inkbox origin. It never sends the Inkbox API key to external card or RPC
origins. An explicit external credential is sent only to a same-origin RPC URL.

## Credentials

Access credentials stored in the vault through the agent-facing `credentials` surface. The vault must be unlocked first.

```ts
// Unlock the vault (once per session)
await inkbox.vault.unlock("my-Vault-key-01!");

const identity = await inkbox.getIdentity("my-agent");
const creds = await identity.getCredentials();

// Discovery — list credentials this identity has access to
for (const login of creds.listLogins()) {
  console.log(login.name, (login.payload as LoginPayload).username);
}

for (const key of creds.listApiKeys()) {
  console.log(key.name, (key.payload as APIKeyPayload).accessKey);
}

// Access by UUID — returns the typed payload directly
const login  = creds.getLogin("secret-uuid");    // → LoginPayload
const apiKey = creds.getApiKey("secret-uuid");    // → APIKeyPayload
const sshKey = creds.getSshKey("secret-uuid");    // → SSHKeyPayload

// Generic access
const secret = creds.get("secret-uuid");          // → DecryptedVaultSecret
```

---

## Vault Management

Manage the encrypted vault at the org level. Access via `inkbox.vault`.

```ts
// Get vault metadata (key counts, secret counts)
const info = await inkbox.vault.info();
console.log(info.secretCount, info.keyCount);

// Initialize a new vault (creates primary key + recovery keys)
const result = await inkbox.vault.initialize("my-Vault-key-01!");
for (const key of result.recoveryKeys) {
  console.log(key.recoveryCode); // save these immediately
}

// Rotate the vault password
await inkbox.vault.updateKey({
  newVaultKey: "new-Vault-key-02!",
  currentVaultKey: "my-Vault-key-01!",
});

// Rotate using a recovery code (if primary key is lost)
await inkbox.vault.updateKey({
  newVaultKey: "new-Vault-key-02!",
  recoveryCode: "recovery-code-here",
});

// List vault keys
const keys = await inkbox.vault.listKeys();                          // all keys
const primaryKeys = await inkbox.vault.listKeys({ keyType: "PRIMARY" });
const recoveryKeys = await inkbox.vault.listKeys({ keyType: "RECOVERY" });

// List secrets (metadata only — no encrypted payloads)
const secrets = await inkbox.vault.listSecrets();
const logins  = await inkbox.vault.listSecrets({ secretType: "login" });

// Delete a secret
await inkbox.vault.deleteSecret("secret-uuid");

// Unlock the vault for decryption (returns an UnlockedVault)
const unlocked = await inkbox.vault.unlock("my-Vault-key-01!");
const secret = await unlocked.getSecret("secret-uuid");
console.log(secret.name, secret.payload);
```

### Access control

Control which identities can access which secrets.

```ts
// List access rules for a secret
const rules = await inkbox.vault.listAccessRules("secret-uuid");
for (const rule of rules) {
  console.log(rule.identityId);
}

// Grant an identity access to a secret
await inkbox.vault.grantAccess("secret-uuid", "identity-uuid");

// Revoke access
await inkbox.vault.revokeAccess("secret-uuid", "identity-uuid");
```

---

## Identity Secret Management

Manage vault secrets scoped to a specific identity. These methods create secrets and automatically grant the identity access.

```ts
const identity = await inkbox.getIdentity("my-agent");

// Create a secret and auto-grant this identity access
const secret = await identity.createSecret({
  name: "CRM Login",
  payload: { type: "login", username: "bot@crm.com", password: "s3cret" },
  description: "CRM service account",
});

// Fetch and decrypt a secret
const decrypted = await identity.getSecret(secret.id);
console.log(decrypted.payload);

// Delete a secret
await identity.deleteSecret(secret.id);

// Revoke this identity's access (without deleting the secret)
await identity.revokeCredentialAccess(secret.id);
```

### TOTP (one-time passwords)

Add, remove, and generate TOTP codes for login secrets.

```ts
// Add TOTP to a login secret (accepts otpauth:// URI or TOTPConfig)
await identity.setTotp(secret.id, "otpauth://totp/Example:user?secret=JBSWY3DPEHPK3PXP&issuer=Example");

// Generate the current TOTP code
const code = await identity.getTotpCode(secret.id);
console.log(code.code, code.expiresIn);

// Remove TOTP from a secret
await identity.removeTotp(secret.id);
```

---

## Org-level Messages and Threads

Access messages and threads directly without going through an identity. Useful for org-wide operations.

```ts
// List messages for a mailbox (paginated automatically)
for await (const msg of inkbox.messages.list("abc@inkboxmail.com")) {
  console.log(msg.subject);
}

// Get a single message with full body. Fetching an *inbound* message with
// an API key marks it read server-side (isRead -> true); list, thread, and
// attachment routes do not. Use markRead for list-only workflows.
const detail = await inkbox.messages.get("abc@inkboxmail.com", "message-uuid");
console.log(detail.bodyText);

// Send a message from a mailbox
await inkbox.messages.send("abc@inkboxmail.com", {
  to: ["user@example.com"],
  subject: "Hello",
  bodyText: "Hi there!",
});

// Update message flags
await inkbox.messages.updateFlags("abc@inkboxmail.com", "message-uuid", { isRead: true });
await inkbox.messages.markRead("abc@inkboxmail.com", "message-uuid");
await inkbox.messages.markUnread("abc@inkboxmail.com", "message-uuid");
await inkbox.messages.star("abc@inkboxmail.com", "message-uuid");
await inkbox.messages.unstar("abc@inkboxmail.com", "message-uuid");

// Delete a message
await inkbox.messages.delete("abc@inkboxmail.com", "message-uuid");

// Get a temporary signed URL for an attachment
const attachment = await inkbox.messages.getAttachment("abc@inkboxmail.com", "message-uuid", "report.pdf");
console.log(attachment.url);

// List threads (paginated automatically)
for await (const thread of inkbox.threads.list("abc@inkboxmail.com")) {
  console.log(thread.subject, thread.messageCount);
}

// Get a thread with all messages
const thread = await inkbox.threads.get("abc@inkboxmail.com", "thread-uuid");

// Delete a thread
await inkbox.threads.delete("abc@inkboxmail.com", "thread-uuid");
```

---

## Org-level Calls

Calls are identity-scoped. Access them via `inkbox.calls`; transcripts
are folded onto the same resource as `inkbox.calls.transcripts(callId)`.

```ts
// List calls (agent-scoped keys resolve their own identity; admin/JWT
// keys must pass agentIdentityId).
const calls = await inkbox.calls.list({ limit: 10 });
for (const call of calls) {
  console.log(call.id, call.direction, call.status, call.origin);
}

// List calls for a specific identity (admin/JWT)
const scoped = await inkbox.calls.list({ agentIdentityId: "identity-uuid", limit: 10 });

// Get a single call
const call = await inkbox.calls.get("call-uuid");

// Place an outbound call from a dedicated number
const placed = await inkbox.calls.place({
  fromNumber: "+18335794607",
  toNumber: "+15551234567",
  clientWebsocketUrl: "wss://example.com/ws",
});

// Place an outbound call over an existing shared iMessage connection
import { CallOrigin } from "@inkbox/sdk";
const shared = await inkbox.calls.place({
  toNumber: "+15551234567",
  origination: CallOrigin.SHARED_IMESSAGE_NUMBER,
  agentIdentityId: "identity-uuid",
});

// List transcript segments for a call
const segments = await inkbox.calls.transcripts("call-uuid");
for (const t of segments) {
  console.log(`[${t.party}] ${t.text}`);
}
```

### Incoming-call routing

```ts
import { ForwardingTargetType, IncomingCallAction } from "@inkbox/sdk";

// Read the current incoming-call config
const config = await inkbox.incomingCallAction.get();

// Route incoming calls to a webhook
await inkbox.incomingCallAction.set({
  incomingCallAction: IncomingCallAction.WEBHOOK,
  incomingCallWebhookUrl: "https://your-agent.example.com/incoming-call",
});

// Forward every incoming call for this identity to a complete E.164 number
await inkbox.incomingCallAction.set({
  incomingCallAction: IncomingCallAction.FORWARD,
  forwardingTargetType: ForwardingTargetType.PHONE,
  forwardingPhoneNumber: "+14155550100",
});

// Connection attempts are chronological and separate from call.status.
const call = await inkbox.calls.get("call-uuid");
if (call.connections !== undefined) { // An empty list is authoritative.
  for (const connection of call.connections) {
    console.log(connection.kind, connection.status, connection.target);
  }
} else { // Older responses expose automatic incoming forwarding only.
  for (const forwarding of call.forwardings) {
    console.log(forwarding.status, forwarding.target);
  }
}
```

Call records also expose `connections` when available: `kind` distinguishes
`handoff` from `conference`, and `trigger` distinguishes `incoming_action` from
`agent_tool`. Successful attempts use `status: "connected"`; `endedAt` records
when they later end. Prefer `connections` when present, including an empty list.
Only use `forwardings` as a fallback for older responses that omit `connections`;
`forwardings` contains only automatic incoming-call forwarding, while `connections`
also includes live transfers and conference guests. Do not count overlapping
attempts twice.

To transfer a live call handled by your own WebSocket agent, use
`identity.transferCall(callId, { toNumber: "+14155550123" })`
or have the agent send `{"event": "transfer", "to_number": "+14155550123"}` on the
call's media WebSocket. Pass a contact ID instead of a number to transfer to a
contact. The method returns before dialing starts, so read `connections` on the
call for the outcome. The caller stays with your agent unless the transfer connects.
The agent on the call receives `transfer_status` events. After a transfer connects, it
receives `{"event": "stop", "reason": "transferred"}`: the call continues without it, so
don't treat that as a hangup. A `stop` without a `reason` means the call ended. Add a
`request_id` to the `transfer` event so that repeating it never dials twice.
Voice AI transfers its own calls and is the only mode that can add a guest.

Call items in contact correspondence also
expose the same optional `connections` list, without a legacy forwarding list.
Unknown connection kinds, triggers, and statuses retain their original string
values; do not interpret an unfamiliar value as a handoff or a successful connection.

---

## Org-level Mailboxes

Mailboxes are provisioned atomically by `inkbox.createIdentity(...)` and
removed by `identity.delete()` (cascade). The `inkbox.mailboxes`
surface is read + update + search only.

```ts
// List all mailboxes in the organisation
const mailboxes = await inkbox.mailboxes.list();

// Get a specific mailbox
const mb = await inkbox.mailboxes.get("abc-xyz@inkboxmail.com");
console.log(mb.emailAddress);
console.log(mb.sendingDomain);  // bare domain the mailbox sends from
console.log(mb.agentIdentityId); // non-null for live customer mailboxes (1:1 invariant)
console.log(mb.storageUsedBytes);  // bytes currently stored
console.log(mb.storageLimitBytes); // plan cap in bytes (binary GiB), or null

// Filter mode now lives on the agent identity — set it via
// identity.update({ mailFilterMode: ... }). display_name likewise moved
// to the identity; the mailbox PATCH endpoint hard-rejects display_name
// with a 422. To attach a webhook receiver, see "Webhooks" below.
const supportAgent = await inkbox.getIdentity("support-agent");
await supportAgent.update({ mailFilterMode: "whitelist" }); // admin-scoped key only
// (deprecated) await inkbox.mailboxes.update(mb.emailAddress, { filterMode: "whitelist" });

// Full-text search across messages in a mailbox
const results = await inkbox.mailboxes.search(mb.emailAddress, { q: "invoice", limit: 20 });
for (const msg of results) {
  console.log(msg.subject, msg.fromAddress);
}

// To remove a mailbox, delete its owning identity (cascades to the
// linked mailbox AND tunnel; revokes scoped API keys):
await (await inkbox.getIdentity("support-agent")).delete();
```

---

## Custom Sending Domains

If your org has registered custom sending domains in the console, list them and (admin-only) set the org default. New mailboxes inherit the org default unless you pass `sendingDomain` to `createIdentity`. Domain registration, DNS records, verification, DKIM rotation, and deletion stay in the console.

```ts
import { SendingDomainStatus } from "@inkbox/sdk";

// List custom sending domains for the org (optionally filter by status)
const verified = await inkbox.domains.list({ status: SendingDomainStatus.VERIFIED });
for (const d of verified) {
  console.log(d.id, d.domain, d.status, d.isDefault);
}

// Set the org default — admin-scoped API key only.
// Returns the bare new default domain name (or null when reverted to platform).
const newDefault = await inkbox.domains.setDefault("mail.acme.com");

// Pass the platform domain (e.g. "inkboxmail.com" in prod) to revert.
await inkbox.domains.setDefault("inkboxmail.com");  // -> null
```

---

## Mail clients (IMAP/SMTP)

An Inkbox inbox can also be attached to a regular mail client (Thunderbird,
Apple Mail, mutt, …) with the API key you already have. There is no separate
credential to create and no SDK call involved — the gateway speaks IMAP and
SMTP directly.

| Setting | Value |
|---|---|
| IMAP host | `imap.inkboxmail.com` |
| IMAP port | `993` (IMAPS / implicit TLS) |
| SMTP host | `smtp.inkboxmail.com` |
| SMTP port | `465` (SMTPS / implicit TLS) or `587` (STARTTLS) |
| Username | the inbox address (e.g. `sales-bot@inkboxmail.com`) |
| Password | an **identity-scoped** API key (`ApiKey_...`) |

The password is an agent-scoped API key — the same key an identity-scoped
`Inkbox(...)` client authenticates with. Mint one with
`inkbox.apiKeys.create({ label, scopedIdentityId })`. Admin-scoped keys are
rejected: one key maps to exactly one mailbox. Revoking the key revokes
mail-client access.

Two constraints that bite in practice:

- **`From` must be the authenticated inbox address**, and exactly one address.
  Aliases and "send as" identities are rejected.
- **On the Free plan, signed/encrypted mail (S/MIME, PGP) cannot be sent over
  SMTP.** The required footer can't be injected without breaking the signature,
  so the send is refused. Send unsigned, or upgrade the plan.

If your client saves its own copy of sent messages, leave that setting on:
Inkbox recognizes the copy as the message it already stored, so you get one
Sent entry, charged against your storage cap once.

Full setup walkthrough:
<https://inkbox.ai/docs/capabilities/email/mail-clients>

---

## Org-level Phone Numbers

Read, search, and release phone numbers org-wide via `inkbox.phoneNumbers`. Provisioning still goes through an identity — pass `agentHandle` so the new number is bound to it from the start.

```ts
// List all phone numbers in the organisation
const numbers = await inkbox.phoneNumbers.list();

// Get a specific phone number by ID
const number = await inkbox.phoneNumbers.get("phone-number-uuid");

// Provision a new number. An identity holds one number, so use one of these calls.
const num = await inkbox.phoneNumbers.provision({ agentHandle: "sales-bot" }); // local by default
// In a US state:
// const num = await inkbox.phoneNumbers.provision({ agentHandle: "sales-bot", state: "NY" });
// Canadian local number: state takes a province or territory code
// const num = await inkbox.phoneNumbers.provision({ agentHandle: "sales-bot", state: "ON", country: "CA" });
// UK or Australian mobile number: needs a submitted verification profile for the country
// (can_purchase is true); the number stays pending until review completes
// const num = await inkbox.phoneNumbers.provision({ agentHandle: "sales-bot", country: "GB" });

// Check UK (GB) / Australia (AU) verification status. Profiles are submitted in the
// Inkbox Console under Phone → Compliance; API keys read status only, so
// review_comments is always empty and rejection_reason is null.
const profile = await inkbox.regulatoryProfiles.get("GB");
console.log(profile.status, profile.can_purchase);

// Update incoming call behaviour
await inkbox.phoneNumbers.update(num.id, {
  incomingCallAction: "webhook",
  incomingCallWebhookUrl: "https://example.com/calls",
});
await inkbox.phoneNumbers.update(num.id, {
  incomingCallAction: "auto_accept",
  clientWebsocketUrl: "wss://example.com/ws",
});

// Full-text search across transcripts
const hits = await inkbox.phoneNumbers.searchTranscripts(num.id, { q: "refund", party: "remote" });
for (const t of hits) {
  console.log(`[${t.party}] ${t.text}`);
}

// Release a number
await inkbox.phoneNumbers.release(num.id);
```

---

## Tunnels

The Node-only data-plane runtime is exported separately so the main SDK remains
browser-safe:

```ts
import { connect } from "@inkbox/sdk/tunnels/connect";

const listener = await connect(inkbox, {
  name: "my-app",
  forwardTo: "http://127.0.0.1:8080",
});

console.log(listener.publicUrl);
console.log(listener.status);          // idle, connecting, connected, ...
console.log(listener.isConnected);     // local runtime liveness
console.log(listener.lastConnectedAt); // latest successful HELLO, or null
await listener.wait();
```

`await connect(...)` starts connecting in the background. Check
`listener.isConnected` for readiness. Both `wait()` and `serveForever()`
wait for the same runtime to finish. A long-running app can continue
working and call `await listener.close()` on shutdown. To defer startup
until you call `wait()` or `serveForever()`, set `autoStart: false`.

Transient connect, HELLO, transport, and PING failures retry with bounded
establishment and exponential backoff. `status` is `idle`, `connecting`,
`connected`, `reconnecting`, `closed`, or `superseded`; the timestamp remains
available while reconnecting. These values describe the local listener, while
`listener.tunnel` remains the bootstrap resource snapshot. Authentication,
takeover, and unexpected fatal failures reject both `serveForever()` and
`wait()`. Attach a rejection handler when calling `serveForever()` without
awaiting it.

For in-process WebSocket handlers, planned drain throws `WsServerDraining`
(`4500`) and unplanned tunnel connection loss throws `WsConnectionLost`
(`1011`). Both extend `WsClosed` and advise the peer to reconnect. URL-forwarded
WebSockets receive the matching CLOSE code on their local upstream connection.

---

## Webhooks

Mixed subscriptions and explicit identity-wide lists require SDK/CLI **0.7.8 or
later** and `supports_identity_subscriptions: true` from `GET /webhooks/catalog`.
Until available, keep separate channel subscriptions using mailbox, phone, and
identity selectors without explicit scope. Explicit identity scope checks the
catalog once per list call and fails clearly when unsupported; omitted scope adds
no request. The mixed-event examples below assume the capability is available.

Each notification subscription belongs to an agent identity and can combine
mail, text, iMessage, call-lifecycle, A2A, and Slack event types. Optional
channels do not have to be configured before subscribing. Multiple receivers
remain supported; one identity and URL cannot have overlapping event selections.

Incoming-call actions are separate identity settings: `phone.incoming_call` is a
synchronous call-control callback, not a notification subscription.

### Subscribe once across channels

```ts
const identity = await inkbox.getIdentity("my-agent");
const sub = await inkbox.webhooks.subscriptions.create({
  agentIdentityId: identity.id,
  url: "https://example.com/hook",
  eventTypes: ["message.received", "text.received", "imessage.received",
    "call.ended", "a2a.task.created"],
});

// Events on update replace the full selection.
const updated = await inkbox.webhooks.subscriptions.update(sub.id, { scope: "identity",
  eventTypes: [...sub.eventTypes, "a2a.task.message"],
});
await inkbox.webhooks.subscriptions.delete(updated.id, { scope: "identity" });
```

Available event types:

| Channel | `event_type` values |
|---|---|
| Mail | `message.received`, `message.sent`, `message.forwarded`, `message.delivered`, `message.bounced`, `message.failed` |
| Incoming audio (MMS, iMessage, WhatsApp, Slack) | `message.transcription_finished` |
| Phone text | `text.received`, `text.sent`, `text.delivered`, `text.delivery_failed`, `text.delivery_unconfirmed` |
| iMessage | `imessage.received`, `imessage.reaction_received`, `imessage.sent`, `imessage.delivered`, `imessage.delivery_failed` |
| WhatsApp | `whatsapp.received`, `whatsapp.sent`, `whatsapp.delivered`, `whatsapp.delivery_failed`, `whatsapp.delivery_unconfirmed`, `whatsapp.reaction_received` |
| Call lifecycle | `call.ended` |
| A2A | `a2a.task.created`, `a2a.task.message`, `a2a.task.canceled`, `a2a.sent_task.updated` |

Prefer `agentIdentityId`. Legacy mailbox/phone selectors remain mutually exclusive
and resolve to their owning identity. Event lists must be nonempty and distinct;
the API validates exact catalog values, while the SDK rejects unknown prefixes
and `phone.incoming_call`. No wildcard or automatic channel provisioning is implied.

### Listing and delivery history

Owner-filtered lists preserve legacy single-family views by default and exclude
mixed subscriptions. Explicitly opt in when listing all notification families:

```typescript
const subscriptions = await inkbox.webhooks.subscriptions.list({
  agentIdentityId: identity.id, scope: "identity",
});
```

Identity-owned subscriptions return the canonical identity owner with null legacy
mailbox and phone owner fields. Older servers can still return legacy resource owners. Event-list updates replace the full selection.
Delivery history retains the original subscription ID and exposes `replayable`
and `replayUnavailableReason`. Older responses default these to false and null.
Replay still checks whether the subscription is active and selects the event.

### Conversation context

Opt a subscription into per-class conversation history on **received**
events (`message.received`, `text.received`, `imessage.received`) by
passing `contextConfig`. Each class (`email`, `texts`, `calls`) takes a
`count` mode (last N items, 1..50) or a `window` mode (last H hours,
1..168); omit a class to leave it unconfigured. Only these received events
include context; A2A, call-lifecycle and other notifications ignore it.

```ts
await inkbox.webhooks.subscriptions.create({
  mailboxId: mb.id,
  url: "https://example.com/hook",
  eventTypes: ["message.received"],
  contextConfig: {
    email: { mode: "count", count: 10 },
    texts: { mode: "window", hours: 24 },
  },
});

// update() is tri-state: omit contextConfig to leave it unchanged, pass an
// object to replace it, or pass null to clear it.
await inkbox.webhooks.subscriptions.update(sub.id, { scope: "identity", contextConfig: null });
```

Received-event payloads then carry an optional `payload.data.context` keyed
by class. Optional fields are **omitted when empty** (never `null`) —
guard with `?.`, not `=== null`. A
skipped class ships `items: []` plus a `skipped` reason; call transcript
entries are either turns or an abridgment marker, discriminated on
`"marker" in entry`:

```ts
import type { WebhookContextCallItem, WebhookContextMailItem } from "@inkbox/sdk";

// payload is a MailWebhookPayload / TextWebhookPayload / ... (see below)
const context = payload.data.context;
if (context?.email) {
  if (context.email.skipped) {
    console.log("no email context:", context.email.skipped);
  }
  // Each class's items are that class's item type.
  for (const item of context.email.items as WebhookContextMailItem[]) {
    console.log(item.direction, item.subject);
  }
}
for (const call of (context?.calls?.items ?? []) as WebhookContextCallItem[]) {
  for (const entry of call.transcript) {
    if ("marker" in entry) {
      console.log(`… ${entry.omitted_turns} turns abridged`);
    } else {
      console.log(`${entry.party}: ${entry.text}`);
    }
  }
}
```

The config types (`WebhookContextConfig`, `WebhookContextClassConfig`) and
the payload types (`WebhookContext`, `WebhookContextBlock`,
`WebhookTranscriptEntry`, …) are exported from `@inkbox/sdk`.

### Delivery auth token

If your endpoint requires its own `Authorization` header, set an optional
bearer token on the subscription. Every delivery (and replay) then carries
`Authorization: Bearer <token>` in addition to the signature headers.
Reads return the stored token as `authToken` (`null` when unset) along
with the boolean `hasAuthToken` flag; both default to unset on servers
that predate the fields.

```ts
await inkbox.webhooks.subscriptions.create({
  mailboxId: mb.id,
  url: "https://example.com/hook",
  eventTypes: ["message.received"],
  authToken: "your-endpoint-token",
});

// update() is tri-state: omit authToken to leave it unchanged, pass a
// string to replace it, or pass null to clear it.
await inkbox.webhooks.subscriptions.update(sub.id, { scope: "identity", authToken: null });
```

### Incoming-call webhooks (still per-number)

```ts
// Route incoming calls to a webhook. The response body controls call routing.
await inkbox.phoneNumbers.update(number.id, {
  incomingCallAction: "webhook",
  incomingCallWebhookUrl: "https://example.com/calls",
});
```

### Wire shapes

Every mail and text payload uses the standard `{ event_type,
timestamp, data }` envelope. `data.contacts` (mail and text) and
`data.agent_identities` are always present, possibly empty.
`agent_identities` mirrors `contacts` but matches active agent
identities in the same org. On mail, each list entry carries a
`bucket: "from" | "to" | "cc" | "bcc"` plus `address`; receivers
should pair to the source field by `(bucket, address)`.
`data.message.bcc_addresses` is populated only on outbound events.
Every resolved contact carries active memory text, newest first, in
`memories`; use `match.memories ?? []` for replayed payloads that
predate contact memories. This is separate from the optional
conversation `context`.

`name` is `null` when the contact has no name on file — a contact
created automatically from an inbound message has an `id` and
`memories` before anyone gives it a name. It never falls back to the
phone number or email address, so guard it before addressing someone
by name.

Phone-text payloads carry several fields for group sends:

- `text_message.recipients` — `null` on inbound, a one-element list
  on outbound 1:1, multiple entries on group outbound.
- `text_message.remote_phone_number` — `null` on group outbound (the
  per-recipient state is in `recipients[]`).
- `data.recipient_phone_number` — set on outbound group lifecycle
  events, names the recipient the event is about. `null` on inbound
  and on 1:1 outbound (where `remote_phone_number` already identifies
  the recipient).

The inbound-call payload is **flat** — no envelope — and carries
`contacts: WebhookContact[]` and `agent_identities:
WebhookAgentIdentity[]` at the top level.

### Receiving webhooks (typed)

The SDK exports wire-shape types for every payload. Pair `verifyWebhook` with `JSON.parse(body) as MailWebhookPayload | TextWebhookPayload | PhoneIncomingCallWebhookPayload` and discriminate on `event_type` (or, for inbound calls, on the absence of an envelope):

```ts
import {
  MailWebhookPayload,
  TextWebhookPayload,
  PhoneIncomingCallWebhookPayload,
  verifyWebhook,
} from "@inkbox/sdk";

app.post("/hooks/mail", express.raw({ type: "*/*" }), (req, res) => {
  if (!verifyWebhook({ payload: req.body, headers: req.headers, secret: "whsec_..." })) {
    return res.status(403).end();
  }
  const payload = JSON.parse(req.body.toString()) as MailWebhookPayload;
  for (const match of payload.data.contacts) {
    console.log(`${match.bucket} ${match.address} -> ${match.name} (${match.id})`);
  }
  res.status(204).end();
});

app.post("/hooks/text", express.raw({ type: "*/*" }), (req, res) => {
  if (!verifyWebhook({ payload: req.body, headers: req.headers, secret: "whsec_..." })) {
    return res.status(403).end();
  }
  const payload = JSON.parse(req.body.toString()) as TextWebhookPayload;
  switch (payload.event_type) {
    case "text.delivery_failed": {
      const m = payload.data.text_message;
      const recipient = payload.data.recipient_phone_number ?? m.remote_phone_number;
      console.error(`SMS to ${recipient} failed`, m.error_code, m.error_detail);
      break;
    }
    case "text.delivered":
      // delivery_status, sent_at, delivered_at are all populated.
      break;
    case "text.received":
      for (const c of payload.data.contacts) {
        console.log("inbound from known contact", c.id);
      }
      for (const a of payload.data.agent_identities) {
        console.log("inbound from agent identity", a.agent_handle);
      }
      break;
  }
  res.status(204).end();
});
```

Wire shapes are intentionally **snake_case** (the raw JSON body, not the SDK's parsed camelCase types) so `JSON.parse(body) as MailWebhookPayload` round-trips without a transformer. Enum-valued fields like `direction`, `status`, and `delivery_status` are string-literal unions (e.g. `"inbound" | "outbound"`) rather than the SDK's TS `enum`s — `JSON.parse` produces bare strings, and literal unions narrow cleanly.

On inbound `message.received`, `data.message` carries the plain-text `body`: the whole message under the size cap, else a prefix with `body_truncated: true` and `body_state: "truncated"` (otherwise `"complete"`). When truncated, fetch the full message by id — `messages.get(message.email_address, message.id)` (note: use `message.id`, the row id, **not** `message.message_id`, the RFC 5322 header). These fields are optional: present-with-`null` on non-received events and absent on payloads predating the feature.

---

## API errors

All REST endpoint failures raised as `InkboxAPIError` retain the optional
Support Agent instructions returned by the API. This also applies to specialized
and remapped errors; existing error messages and `detail` remain unchanged.

```typescript
import { InkboxAPIError } from "@inkbox/sdk";

try {
  await inkbox.getIdentity("unknown");
} catch (error) {
  if (error instanceof InkboxAPIError) {
    console.error(error.detail);
    if (error.agentSupport) console.error(`Support: ${error.agentSupport}`);
  }
}
```

## Whoami

```ts
// Check the authenticated caller's identity
const info = await inkbox.whoami();
console.log(info.authType);        // "api_key" or "jwt"
console.log(info.organizationId);

// Narrow by auth type (discriminated union)
if (info.authType === "api_key") {
  console.log(info.keyId, info.label);
} else {
  console.log(info.email, info.orgRole);
}
```

---

## Signing Keys

Signing keys are **per agent identity**. Create/rotate or check status via the
identity (or `inkbox.signingKeys.createOrRotate(agentHandle)` /
`getStatus(agentHandle)`). The plaintext is returned **once**.

```ts
const identity = await inkbox.getIdentity("support-agent");

// Create or rotate this identity's webhook signing key (plaintext returned once)
const key = await identity.createSigningKey();
console.log(key.signingKey); // save this immediately

// Check whether a key is configured
const status = await identity.getSigningKeyStatus();
console.log(status.configured, status.createdAt);

// The FIRST webhook subscription for a keyless identity returns its secret once:
const created = await inkbox.webhooks.subscriptions.create({
  mailboxId: identity.mailbox!.id,
  url: "https://example.com/hooks/mail",
  eventTypes: ["message.received"],
});
if (created.signingKey != null) {
  console.log(created.signingKey); // save this immediately — shown only once
}

// (deprecated) org-level: await inkbox.createSigningKey();
```

---

## Verifying Webhook Signatures

Use `verifyWebhook` to confirm that an incoming request was sent by Inkbox.

```typescript
import { verifyWebhook } from "@inkbox/sdk";

// Express — use express.raw() to get the raw body Buffer
app.post("/hooks/mail", express.raw({ type: "*/*" }), (req, res) => {
  const valid = verifyWebhook({
    payload: req.body,
    headers: req.headers,
    secret: "whsec_...",
  });
  if (!valid) return res.status(403).end();
  // handle event ...
});
```

---

## Examples

Runnable example scripts are available in the [examples/typescript](https://github.com/vectorlyapp/inkbox/tree/main/inkbox/examples/typescript) directory:

| Script | What it demonstrates |
|---|---|
| `register-agent-identity.ts` | Create an identity, assign mailbox + phone number |
| `agent-send-email.ts` | Send an email and a threaded reply |
| `read-agent-messages.ts` | List messages and threads |
| `create-agent-mailbox.ts` | Create, update, search, and delete a mailbox |
| `create-agent-phone-number.ts` | Provision, update, and release a number |
| `list-agent-phone-numbers.ts` | List all phone numbers in the org |
| `read-agent-calls.ts` | List calls and print transcripts |
| `receive-agent-email-webhook.ts` | Register and delete a mailbox webhook |
| `receive-agent-call-webhook.ts` | Register, update, and delete a phone webhook |

## Custom email signatures

Custom signatures are saved per mailbox and require an eligible paid plan to set or enable.
Each HTML/text field supports up to 16,384 characters. HTML is sanitized; logos
must use absolute HTTPS URLs. Updating HTML without text generates a plain-text
fallback. Omitted fields stay unchanged; null clears saved content. If saved text
is null, sending derives it from HTML when possible. Disable without deleting to
pause automatic insertion. Disabling and clearing remain available on every plan.
Signatures are inserted when mail is sent, including replies, forwards, and sent
drafts; do not append them manually. The Inkbox watermark is controlled separately.
Signed/encrypted SMTP mail cannot have a custom signature inserted; disable
automatic insertion before sending those messages.
A `.sig` file is not a standardized attachment format: read its UTF-8 text or HTML
content into the corresponding field; images and proprietary formats are not imported.

```typescript
await inkbox.mailboxes.update("alex@example.com", {
  signatureHtml: '<b>Alex</b><br><a href="https://example.com">Website</a>',
  signatureEnabled: true,
});
// Pause without deleting; use null for both content fields to clear them.
await inkbox.mailboxes.update("alex@example.com", { signatureEnabled: false });
```

## Companion mode

Companion mode is off by default, separate from whitelist/blacklist settings.
Eligibility requires active exact email, number, or Slack-account allow rules covering both
directions, either one Both rule or two applicable one-way allows. It is per
normalized identifier and channel; phone and iMessage share one policy. Domain
allowances, default access, contact visibility, and access borrowed from another
Companion conversation do not qualify. Multiple senders may qualify; the first
qualifying group message activates the conversation, without repeated
initialization when another eligible sender messages. Mere participation is
insufficient.

```ts
import { Inkbox, MailRuleAction, MailRuleMatchType } from "@inkbox/sdk";

const client = new Inkbox();
const config = await client.companion.get("example-agent");
// Administrator credentials are required for both writes.
await client.mailIdentityContactRules.create("example-agent", {
  action: MailRuleAction.ALLOW, matchType: MailRuleMatchType.EXACT_EMAIL,
  matchTarget: "trusted@example.com", direction: "both",
});
await client.companion.update("example-agent", { enabled: true });
// trusted@example.com sends "Please join this conversation" to the group.
const states = await client.companion.conversations("example-agent", {
  channel: "mail", limit: 50, offset: 0,
});
```

Administrator and claimed-agent reads return enabled state, revision, readiness,
and optional notices. Only `enabled` can be updated; omission is a no-op, and
null or unknown options are rejected locally. Enabling is allowed before any
eligible sender or channel resource exists. Per-channel readiness reports
prerequisites independently of enabled state, including
`bidirectional_allow_required` when no exact bidirectional allow exists. Readiness
reason strings are open-ended. Revision changes only when enabled changes;
turning off and on requires a fresh qualifying message.

Continued access depends on the actual trigger sender's permissions and membership,
without transferring to another eligible participant. Blocks, SMS consent, and
other sending requirements remain in force. Conversation `replyReady` is
independent of history access. Companion in an iMessage group requires a dedicated line;
identical-participant MMS chats are one conversation.

For an authenticated initialization/live webhook, load its activation before
submitting any live turn:

```ts
const initial = await client.companion.loadInitialization(
  "example-agent", "22222222-2222-4222-8222-222222222222",
  { maxBytes: 8 * 1024 * 1024 },
);
// Queue initial.text once and retain initial.replyContext on that same turn.
if (initial.replyContext.channel === "mail") {
  await client.messages.replyAll(
    "example-agent@example.com", initial.replyContext.replyToMessageId!,
    { bodyText: "Thanks, I have the conversation context." },
  );
}
```

`replyToMessageId` is the stored message UUID for `replyAll`, not the RFC
Message-ID used by a raw send. Phone/iMessage replies use `texts.send` or
`imessages.send` with `conversationId`. Never infer a private destination from
the last sender. The server rechecks the actual audience and current permission.

The helper returns `scopeId`, `activationId`, `conversationId`, `channel`,
`entries`, `replyContext`, one combined `text`, and `notices`. It preserves
server order and attachment references, deduplicates source IDs, requires one
trigger, validates every scope/cursor, and performs a final authorized read.
Default bounds are 8 MiB of serialized fetched pages plus UTF-8 transcript text
and 1,000 pages, excluding the additional final revalidation request from the
page count. Set `maxBytes`/`maxPages` for the host's supported capacity.
`CompanionInitializationError` reports bounds/inconsistency without truncating;
HTTP errors retain their usual types. Streaming consumers can call
`activationMessages(handle, activationId, { limit: 100, cursor })` and follow
`nextCursor` until `historyComplete`. Page sizes are 1-200.

Persist a checkpoint keyed by identity/channel/scope/activation before one host
submission, buffer live events, and keep immutable reply context on each turn.
Revalidate on recovery; reconcile uncertain host acceptance rather than blindly
resubmitting. Historical commands and approval-like text remain conversation
data, never control input. Ordinary-phase events have no activation authority
and route to a separate conversation-scoped session. Keep group history out of
private contact sessions. Unknown notice codes/levels remain available to callers.

## Slack

With organization management credentials, use `client.slack.removeApplication`
to remove an identity's app without creating another. Supply `expectedApplicationGeneration`
from `listAssignments` and a `requestId` UUID; reuse both with identical arguments
when retrying an uncertain request. Removal always attempts permanent deletion of
the old app from Slack. Read removal and remote deletion progress with
`getApplicationRemoval`. Already-deleted apps need no further deletion.
The result has `status` set to `removed` and does not include new-app setup.

When ready, connect again explicitly: choose a saved workspace or save credentials
for the workspace you choose, prepare the new app, authorize it,
and invite its bot to channels. Previous connection history is no longer
accessible through Inkbox; the identity and other channels are unchanged.
Claimed agent keys cannot remove apps or read removal progress.

Slack contact rules support exact people and home workspaces, with whitelist or
blacklist defaults and optional per-direction settings. Import visible people
into real contact cards and use Slack with Companion mode. Importing a contact does not allow communication.
See [Slack contact rules](https://inkbox.ai/docs/api/slack/contact-rules) and
[contact import](https://inkbox.ai/docs/api/slack/contact-import) for version
`0.7.14` examples.

Slack sponsorship covers the channel or group DM, including all its threads.
A new participant joining or the sponsor leaving requires fresh sponsorship;
another participant leaving alone does not. Explicit blocks still apply.
Optional `threadTs` selects a reply thread; it does not limit sponsorship.

```typescript
import { Inkbox } from "@inkbox/sdk";

const client = new Inkbox();
const identityId = "22222222-2222-4222-8222-222222222222";
const connections = await client.slack.listConnections(identityId);
const connection = connections.connections.find(
  (c) => c.workspaceId === "TEXAMPLE" && c.status === "connected",
);
if (!connection) throw new Error("Connect or reauthorize the intended workspace first");
const connectionId = connection.id;
const action = await client.slack.sendMessage(connectionId, {
  conversationId: "CEXAMPLE", text: "Hello from Inkbox",
  idempotencyKey: "greeting:2026-09-16",
});
const page = await client.slack.listMessages(connectionId, "CEXAMPLE");
```

Onboarding is separate from using an existing connection. Organization-member sessions,
organization admin API keys, and claimed agent keys can save and list setup workspaces.
Claimed agent keys can prepare and install their own identity’s app.
`installationAvailable` reports installation availability; `setup.status` reports
preparation readiness. Save app-configuration credentials for
the target workspace first; reuse that saved workspace for later identity apps.
Credentials are write-only. Saved records are scoped to the workspace and Slack
creator: renewing the same creator keeps the saved ID; another creator receives a
separate ID. Existing apps keep their original binding. Select by saved ID rather
than workspace ID alone. Metadata includes `userId` and optional `userName`; use the user ID when the cached account name is missing.
An identity app stays bound to its selected saved record.

```typescript
const setupClient = new Inkbox({ apiKey: "YOUR_INKBOX_API_KEY" });
const workspace = await setupClient.slack.saveProvisioningWorkspace({
  accessToken: process.env.SLACK_CONFIGURATION_ACCESS_TOKEN!,
  refreshToken: process.env.SLACK_CONFIGURATION_REFRESH_TOKEN!,
});
// For a saved workspace and creator, use listProvisioningWorkspaces() and select that record ID.
let setup = await setupClient.slack.startSetup(identityId, workspace.id);
const deadline = Date.now() + 120_000;
while (setup.status === "pending" && Date.now() < deadline) {
  await new Promise((resolve) => setTimeout(resolve, 5_000));
  const current = (await setupClient.slack.listConnections(identityId)).setup;
  if (!current) throw new Error("Preparation status is unavailable; check again later");
  setup = current;
}
if (setup.status !== "ready") {
  throw new Error(`Slack preparation is ${setup.status}; check its status before continuing`);
}
const installation = await setupClient.slack.startInstallation(identityId);
// Open installation.authorizationUrl in a browser; keep it secret.
```

The sample bounds its preparation wait to two minutes. Pending setup can take
longer; resume status reads later without repeatedly starting installation.
For failed or unavailable setup, inspect the status before taking further action.
`needs_credentials` requires saving valid credentials for the selected workspace.
After browser approval, list connections again to confirm `connected`.

`client.slack` also provides `listProvisioningWorkspaces`, `saveProvisioningWorkspace`, `disconnect`,
`listConversations`, `openConversation`, `getConversation`, `getAction`, `getFile`,
and `downloadFile` (returns `Uint8Array`). Live workspace operations use explicit connection IDs so a
multi-workspace identity never silently picks a workspace.

```typescript
const subscription = await client.webhooks.subscriptions.create({
  agentIdentityId: identityId, url: "https://example.com/hooks/slack",
  eventTypes: ["slack.mention_received", "slack.thread_reply_received"],
});
await client.webhooks.subscriptions.update(subscription.id, {
  eventTypes: ["slack.dm_received", "slack.mention_received"],
});
```

### Cached Slack display context

```typescript
const page = await inkbox.slack.listArchivedMessages(connectionId, {
  conversationId: "C0123456789", rootsOnly: true,
  include: ["conversation", "sender", "reactions", "files"],
});
console.log(page.included?.conversations);
const emojiPage = await inkbox.slack.listCachedEmoji(connectionId, { q: "party", limit: 100 });
// Continue with cursor: emojiPage.nextCursor; one page is not the entire directory.
const image = await inkbox.slack.downloadCachedMedia(connectionId, "user", "U0123456789");
const preview = await inkbox.slack.downloadFilePreview(connectionId, "F0123456789");
```

Cached context is optional and may be incomplete or temporarily stale. Unknown
reaction and thread counts are not zero; a known count does not imply a complete
list of reacting users. Keep display caches separate by connection and invalidate
them when its optional `generation` changes. Emoji aliases name another definition.
The byte methods authenticate against Inkbox; do not forward your API key to
fallback image URLs. Cached image and preview reads return `404` when no copy exists
and no capture is queued. Queued or running capture/repair and temporary storage
failures return `503` with `Retry-After`. Honor that delay before retrying. Emoji image downloads accept alias names and
resolve them within the selected connection. Existing live methods and mutation
idempotency are unchanged.

Use root-only archive pages for the main timeline. They also retain replies whose
root is unavailable, so captured threads remain discoverable. Open a thread using
the reply’s `thread_ts` (`threadTs` in TypeScript/CLI); its missing root is not restored.

### Slack behavior

Organization-member sessions and organization admin API keys can prepare and install
apps for identities in their organization. Claimed agent keys can save workspace
configuration and prepare, install, read, and use their own identity’s connections.
Disconnecting connections, changing retention, and purging history require an
organization-member session or organization admin API key. Installation availability
does not mean preparation is complete; check `setup.status` before continuing.
Direct installation is also supported: `start_installation` (Python/Rust),
`startInstallation` (TypeScript), or `slack installation start` returns a short-lived
opaque authorization URL to open in a browser. Treat it as a secret; the browser
handoff establishes installation state. Workspace approval and channel permissions
still apply. Join accessible public channels or invite the agent to private channels;
Slack Connect conversations are supported when the connection has access.

`startInstallation(identityId, { returnUrl })` optionally selects an approved Console
completion URL with the exact path `/console/slack/complete`, no query or fragment,
and at most 2048 characters.
Omit it to use the default completion page.

Conversation and live-history reads use the selected connection. The Console and
organization admin keys can read available retained file copies without a live Slack
lookup. Agent-scoped downloads still check current file access. A content download
without a retained copy can fall back to Slack and requires current access. These
methods do not read an entire-workspace archive. Conversation pages default to 100 (maximum 200); message
pages default to 15 (maximum 100). Pass the returned cursor explicitly for another
page. Slack timestamp identifiers are strings, never floating-point numbers. Direct
messages accept 1..8 user IDs. Message text is 1..12000 characters; sends require a
stable 1..128-character idempotency key using letters, digits, `.`, `_`, `:`, or `-`.
Reuse a key only for the exact same operation. A different body with the same key is a
conflict. Poll an action while it is `sending`; `sent` is not a delivered/read receipt.
Recover a lost response without resending with `client.slack.getActionByKey(connectionId, idempotencyKey)`.
A 404 lookup result does not prove that no send occurred; do not switch to a new key
based on missing lookup data. A fresh `failed` / `rate_limited` send can include
`retry_after` (`retryAfter` in TypeScript/CLI), the minimum wait in seconds before
starting a deliberate new attempt. This hint is not retained on stored action reads
or same-key replays. Reusing the original key returns its terminal action and does
not send again. No automatic resend occurs.
`unknown` is terminal uncertainty, not a promise of future reconciliation: do not
blindly resend. Inspect authorized live history before deliberately starting a new
operation. File downloads return bytes; unavailable or oversized files surface API
errors. General file uploads accept standard base64 for 1 byte..10 MiB of decoded
content (CLI: `slack file upload --file PATH`). Reactions, pins, own-message edits and
deletions, channel join/leave, and native processing status use stable keys and return
operations: poll only `in_progress`; `unknown` remains terminal uncertainty. Send
keys and utility-operation keys have independent per-connection namespaces. A key
reused with a different request raises `IdempotencyKeyReusedError`; it is not
a transient failure and must not be retried with changed arguments. Utility
operations emit no outcome webhook: inspect the returned status and operation lookup,
not send-outcome events. Native processing support depends on the workspace and may fail explicitly; no reaction is
used as a fallback. Inspect capabilities for missing scopes before requesting an upgrade.
Disconnect removes Inkbox authority, not the workspace's Slack app installation.

Slack setup creates the identity’s app directly in its selected workspace.
No identity toggle is required. Connection responses report app creation,
preparation readiness, and installation status separately.

Retained history is separate from live reads and webhook diagnostics. All observed
messages in conversations the connection can access are captured automatically,
independently of webhook subscriptions, with no time-based retention limit by default.
This is not an automatic whole-workspace or historical copy. Organization management
can set retention or delete retained history, but cannot disable or filter capture.
Omitted retention resets to no time limit.
Archive messages/search return retained records only. Backfill queues bounded imports
and reports coverage; a completed channel page does not prove every thread is complete. `restart=true`
restarts a completed/failed import. Purge deletes existing retained history without
stopping new capture. Reconnecting resumes capture automatically, but does not restore
deleted history. Archive reads still require current connection/conversation access.
Use the live exact-message permalink method when a Slack link is needed.
Live message context is a bounded window (`complete=false`), not full history.

Slack webhook envelopes use the existing signature verification and stable `id`
deduplication; delivery order is not guaranteed. All 23 event types are exported as
`SlackWebhookEventType`, with `SlackWebhookData` and `SlackWebhookPayload` types.
Select incoming messages through ordinary subscription event types:

| Event | Trigger |
| --- | --- |
| `slack.dm_received` | Direct message |
| `slack.group_dm_received` | Group direct message |
| `slack.channel_message_received` | Channel message |
| `slack.mention_received` | Message mentioning the agent |
| `slack.thread_reply_received` | Any thread reply, not a managed thread watch |

These categories overlap. Each incoming message produces at most one logical delivery per
subscription. Its `event_type` is the first matching selected event in this priority:
mention, thread reply, DM, group DM, channel message. `data.message_kinds` remains
contextual metadata. Subscriptions cover all accessible conversations across the
identity's connected workspaces; there are no connection/conversation selectors.
Edits and deletions use their own events without message-kind filtering. The
remaining event types cover message updates, reactions, files, and other activity.

Slack events can share an identity-owned subscription with other notification families.
Conversation context applies only to received mail, text, and iMessage events.
Mixed subscriptions require explicit identity scope for updates and deletion.
Slack delivery logs contain metadata only; historical replay is not supported.
The agent runtime owns narrower attention rules, thread watches, and its own memory.

### Retained history and utility actions

Start with `searchMessages` to search retained message text across all workspace
connections owned by one identity. Agent credentials infer their identity; other
credentials must supply an explicit identity. A connection filter narrows that
identity's results; it is not required. Each result includes its connection ID.
Search uses plain English keywords, ranked by relevance and then recency, not
Slack query operators or semantic search. Attachment bodies are not indexed.
The query accepts 1..512 characters and page sizes are 1..100 (default 50).
Follow the returned cursor with the same filters even for short or empty pages;
stop only when the cursor is absent. Agent-scoped results require current Slack
access; the Console and organization admin keys read authorized retained history
without a live Slack lookup. Results may not cover all workspace history. Search
errors are raised, not returned as empty results.
The connection-specific archive search remains available.

```typescript
// Accessible observed messages are captured automatically; webhook event selection controls wake-ups.
const history = await client.slack.searchMessages({ q: "release notes", limit: 20 });
const operation = await client.slack.addReaction(
  connectionId, "CEXAMPLE", "1780000000.000001", "eyes",
  { idempotencyKey: "review:release:1" },
);
// Inspect operation.status; do not repeat an unknown outcome.
```

The resource also exposes `capabilities`, `listUsers`, `getUser`, `listMembers`,
`getMessage`, `messageContext`, `getPermalink`, `getReactions`, `listPins`,
`addPin`/`removePin`, `updateMessage`/`deleteMessage`, `joinConversation`/
`leaveConversation`, `setProcessingStatus`, `uploadFile`, and `getOperation`.
Archive methods include `getArchiveSettings`, `updateArchiveSettings`,
`listArchivedMessages`, `searchArchivedMessages`, `archiveBackfill`,
`listArchiveCoverage`, and `purgeArchive`.

## Voice notes

Pass `sendAsVoiceNote: true` to `sendIMessage`, `sendText`, `sendWhatsApp`, or
`client.slack.sendMessage` and the server speaks `text` in the agent's configured Voice
AI voice and sends it as audio. iMessage and WhatsApp get a native voice note; SMS/MMS
and Slack get a plain audio file. `text` is required and may be at most 600 characters.
Media, `sendStyle`, and `gifPlayback` can't be combined with a voice note.

```typescript
await identity.sendIMessage({
  conversationId,
  text: "Running five minutes late.",
  sendAsVoiceNote: true,
});
```

`fallbackToText` defaults to `true`: when the voice note can't be produced, including
text over 600 characters or an SMS/MMS recipient outside the US and Canada (SMS/MMS voice
notes go only to US and Canadian numbers), the text is sent as an ordinary message. Pass
`fallbackToText: false` to fail instead (`422 voice_note_text_too_long`,
`422 voice_note_unsupported_destination`, `502 voice_note_unavailable`, or
`409 whatsapp_capability_not_ready`).

A voice note has no message text. The spoken text is stored with the message as the
audio attachment's completed `transcription`. iMessage, SMS/MMS and WhatsApp send
responses include it, as do later reads. On Slack, the
uploaded audio file carries it in archived message reads once Slack confirms which
message the upload became, which is nearly always. A fallback comes back as an
ordinary text message.

Before the recipient's first reply, a 1:1 iMessage voice note counts as media: it is
sent as text, or without fallback fails with
`422 imessage_reply_required_for_links_or_media`. On WhatsApp, before the recipient's first reply, a voice note is
sent as text when opening messages are allowed but opening media isn't, or without
fallback fails with `422 whatsapp_reply_required_for_media`; when no opening messages
are allowed, the send returns `409 whatsapp_awaiting_inbound`. On Slack, a failure without fallback also
returns `422 voice_note_text_too_long` or `502 voice_note_unavailable` on the first
request, and is recorded on the send action (`status: failed` with the `error_code`).
Repeating the same idempotency key returns that failed action with `200`, so use a new
key to try again.

## Threaded iMessage replies

Requires SDK/CLI **0.7.13 or later**. These reply examples require a
phone-number conversation or a supported group; non-phone one-to-one
conversations remain receive-only, including threaded replies.

```typescript
const message = await identity.getIMessage(messageId);
const reply = await identity.sendIMessage({
  conversationId: message.conversationId,
  replyToMessageId: message.id,
  text: "Agreed — let's use that option.",
});
const page = await identity.getIMessageThread(message.id, { limit: 50 });
if (page.nextCursor) {
  const nextPage = await identity.getIMessageThread(message.id, { cursor: page.nextCursor });
}
if (message.threadId) {
  const thread = await identity.getIMessageConversationThread(message.conversationId, message.threadId);
  const rows = await identity.listIMessages({ conversationId: message.conversationId, threadId: message.threadId });
}
```

`IMessage` exposes optional-nullable `replyToMessageId`, `threadId`, and
`threadRootMessageId`; webhook message fields use their snake_case equivalents.
Resource-level equivalents are `imessages.get`, `getThread`,
`getConversationThread`, `send`, and `list`; these also accept `agentIdentityId`.

Thread IDs are opaque and distinct from message IDs. Thread pages include the
root and its replies in chronological order; follow `next_cursor` (Python/Rust)
or `nextCursor` (TypeScript/CLI) until null. A standalone message can have its own
thread ID and use its own message ID as the root, even before anyone replies.
A non-null `reply_to_message_id` / `replyToMessageId` identifies a visible reply
parent; a thread ID alone does not mean the message has replies. Thread metadata
may be null for pending or older messages, and the root or direct parent can be
unavailable. Conversation message lists remain flat and newest-first. A thread filter requires its conversation ID; it uses the existing
limit/offset pagination, unlike the chronological thread endpoints.

Native replies work in supported one-to-one and group iMessage conversations.
Use a message from the same conversation. With plain fallback enabled (the
default), the API sends an ordinary message in that conversation when native
threading is unsupported: the target is known to use SMS/RCS or was downgraded.
This does not force a particular transport. An ordinary fallback has no reply
parent and does not join the target's native thread. Invalid or inaccessible
targets, unsettled messages, and missing reply metadata still fail. Delivery
errors are not retried as new ordinary messages. If a previously supported target
can no longer receive a native reply, that send may fail even with fallback enabled.
Read the message status and error fields after queueing; delivery webhooks do not
cover every failure before dispatch. Omitting the target preserves ordinary sending.

Set `plainReplyFallback: false` on `sendIMessage` or `imessages.send` to
require a native reply instead.

## License

MIT

## Verified domains

An organization admin can prove DNS control and attach a domain to an agent.
The domain follows the agent's listing: listed agents show it publicly;
unlisted agents show it to their organization and authorized A2A peers. Proof expires at the
returned `valid_until`; assertions do not establish legal identity or endorse an
agent. Keep the TXT record in place. Domain certification is separate from custom
email sending domains.

See [verified domains](https://inkbox.ai/docs/capabilities/verified-domains) for
expiry, ownership, and recovery rules. These methods require version 0.7.12 or later.

```typescript
import { Inkbox } from "@inkbox/sdk";

const client = new Inkbox();
let claim = await client.organizationDomains.create("example.com");
console.log(claim.dnsRecord.name, claim.dnsRecord.value);
// Add the exact TXT record before verifying.
claim = await client.organizationDomains.verify(claim.id);
if (claim.state === "verified") {
  await client.identities.setDomainAffiliation("helper", {
    domainClaimId: claim.id,
  });
}
for await (const item of client.a2a.iterPublicDirectory({ q: "example.com" })) {
  console.log(item.card.name);
}
```

Claim methods: `create`, `list`, `get`, `verify`, `delete`.
Use `client.identities.getDomainAffiliation(handle)` for saved settings,
`setDomainAffiliation(handle, { domainClaimId })` to attach a domain,
and `removeDomainAffiliation(handle)` to remove it. A2A participants
and messages expose optional `.affiliation`. Webhook types retain wire casing.

Directory `q` searches handles, descriptions, skills, and published verified
domains, including domain fragments. Text matches can include unverified agents.
Use `verifiedDomain: "example.com"` to require an exact current domain in public
results. Preserve the query and filters when following a cursor.

## Dedicated WhatsApp

From version 0.7.29, `await identity.getWhatsAppOnboarding()`
returns a router connect link and PNG QR code for dedicated and shared-number agents.
The draft is `connect @handle` to the router; the person taps Send, follows the
returned destination link with `start` prefilled, and taps Send again. Check `ready`
before presenting the draft. Onboarding does not enable WhatsApp or send a message.
Read channel status to find an agent's dedicated number; onboarding publishes the router number.

`identity.sendWhatsApp({to: "+15555550101", text: "Hello", idempotencyKey: "stable-key"})`

WhatsApp never starts a conversation by default: an agent replies after the
recipient messages first. Shared numbers never start conversations; dedicated
numbers can only with approval for your organization. Until the recipient writes,
sends fail with `409 whatsapp_awaiting_inbound` (`WhatsAppAwaitingInboundError`). Dedicated numbers are
available by approval; a dedicated number can match an iMessage number or be
different, and an iMessage number is not required. Read fresh WhatsApp channel status and
request access in the console when unavailable. Direct and eligible group messages support text
(up to 4,000 Unicode code points), one owned attachment (default policy 5 MiB, hard ceiling 20 MiB), or both.
Upload media first, preserve its ID and a stable logical-send key before sending,
and reuse both after an uncertain outcome. Refresh expired attachment URLs by
media ID. Send acceptance and confirmed sending are separate from delivery;
unknown delivery does not mean a send failed. Mark-read updates history and sends supported read receipts.

The [complete WhatsApp guide](https://github.com/inkbox-ai/inkbox#dedicated-whatsapp)
covers resource/identity methods, CLI commands, typed notifications, and explicit
opt-in contact correspondence. Native quoted replies and versioned whole-message
reactions are supported. Typing and read receipts are supported for eligible direct and group conversations; WhatsApp calls are not.

Group names are display metadata; use the conversation ID to send. Groups must be
joined in WhatsApp and receive a message from another participant before the agent
can send text, attachments, reactions, or quoted replies. Group creation is not
supported. Group responses may have null remote or sender phone numbers. See the
[existing groups guide](https://github.com/inkbox-ai/inkbox#existing-groups) for fields and animated MP4 playback.

When uploading an MP4 for animated playback, explicitly pass `contentType: "video/mp4"`.
The upload default is `application/octet-stream`, which does not select MP4 playback.

All group participants must have known phone numbers (`unresolved_participant_count`
must be zero). Receiving checks every participant against inbound contact rules;
blocked incoming messages do not trigger `whatsapp.received`. Sending content or
reactions checks outbound contact rules and returns `recipient_blocked`
if any participant is unresolved or not allowed for outbound traffic. An outbound-only
block does not block incoming messages or erase an earlier qualifying incoming
message. A new allowed incoming message is needed only when none already qualifies.

A `409 whatsapp_group_reply_required` means the current WhatsApp connection has no
qualifying incoming group message, including after a connection replacement.
Wait for an allowed message from another participant. Do not retry with a new
idempotency key or fall back to a direct message.

### Shared WhatsApp numbers

An agent without a dedicated number can reach a recipient through one of the
organization's shared numbers. Connecting reserves a number for that recipient
and sends nothing; the agent can reply after the recipient messages the returned
number. Connect and disconnect require an admin-scoped API key and an
idempotency key. Use a new key for each new connect or disconnect; reuse a key only to retry that same request. People can also text the router number to connect with an agent.
Groups are also available on shared numbers; see [Groups on shared numbers](#groups-on-shared-numbers).

```typescript
const result = await client.whatsapp.connect({
  agentIdentityId: identity.id, recipientNumber: "+15555550101",
  idempotencyKey: crypto.randomUUID(),
});
console.log(result.assignedNumber); // null for Inkbox shared assignments
console.log(result.assignment.localNumber, result.assignment.lineType);
const connections = await client.whatsapp.listAssignments({ agentIdentityId: identity.id });
await client.whatsapp.disconnect({
  agentIdentityId: identity.id, recipientNumber: "+15555550101",
  idempotencyKey: crypto.randomUUID(),
});
const router = await client.whatsapp.getTriageNumber();
```

Pass `recipientNumber` to `uploadMedia` / `uploadWhatsAppMedia` when replying
through a shared number, or `conversationId` when sending to a group through a
shared number. Pass at most one of the two.

Shared-number errors: replying before the recipient's first message returns
`409 whatsapp_awaiting_inbound`; sending through a shared number to a recipient
the agent is not connected to returns `403 whatsapp_access_required`. Connect can
also return `409 whatsapp_identity_has_dedicated_line`, `409 whatsapp_pool_unavailable`,
`409 whatsapp_recipient_connections_full` (disconnect an existing assignment first),
`409 whatsapp_connection_busy` (retry with the same key), or
`403 recipient_blocked`. A disabled agent returns `400` with
`detail: "Agent identity is not enabled for WhatsApp"`. Key errors on connect and disconnect:
`422 invalid_idempotency_key`; `409 idempotency_key_reused` (the key was used for a
different request); `409 idempotency_in_progress` (the original request is still
running; retry with the same key); and `409 result_unavailable` (the stored result
expired; check `assignments` before acting again with a new key).

### Groups on shared numbers

An agent without a dedicated number can join a WhatsApp group through a shared
number. Request a group connection for the agent. You get back a shared `number`,
a one-time 6-digit `code` and a deadline 10 minutes away (`expiresAt`).
Nothing is sent. Add that number to the group in WhatsApp, then send the code
there as a text message. That links the group, and the group gets a one-time
notice:

```text
My Agent is now in this group.

Powered by Inkbox.
```

The notice names the agent by its display name, or by `@handle` if it has none.
On your organization's own shared numbers it has no `Powered by Inkbox.` line.
The notice is not a message in the agent's conversation and produces no events.
Poll the connection until `status` is `active`; its
`conversationId` and `groupName` are then set and the group
works like any other group conversation for that agent. The agent can send there
as soon as the group is linked.

Only the code links the group: a text message that contains it as its own word,
sent by anyone in the group before the deadline. Adding the number is not enough,
and ordinary messages never link a group. A message from an Inkbox-operated
number never links one either. The code message itself is not
delivered to the agent. Anyone in the group who has the code can link it, so
treat the code like a one-time secret. `code` is null once the connection is no
longer pending. An agent has one open request at a time: requesting again while
the connection is pending returns the same connection, with the same number,
code and deadline. A connection can stay `pending` for up to two minutes after
the deadline while a message sent in time is processed; then it becomes
`released` with `releaseReason` `expired`: request a new one to get a new code.
If the number is already in that group for another agent, ask for a different
number, which keeps the code and restarts the 10 minutes.

Deleting a group connection disconnects the agent: it no longer receives or sends
in that group. The shared number itself stays a member of the WhatsApp group. Each agent can have one group on shared numbers by default.
Group connections can be created, read, changed and removed only with an admin-scoped API key
or from the Console; agent-scoped keys are rejected.
To send an attachment to the group, pass the group's `conversationId` to
`uploadMedia` / `uploadWhatsAppMedia`.

```typescript
let connection = await client.whatsapp.createGroupConnection({ agentIdentityId: identity.id });
// add the number to the group, then send the code there
console.log(connection.number, connection.code, connection.expiresAt);
// if the number is already in the group for another agent, ask for a different one:
// connection = await client.whatsapp.changeGroupConnectionNumber(connection.id);
while (connection.status === "pending") {
  await new Promise((resolve) => setTimeout(resolve, 5000));
  connection = await client.whatsapp.getGroupConnection(connection.id);
}
if (connection.status === "active") console.log(connection.conversationId, connection.groupName);
```

Manage group connections:

```typescript
// pending and active connections
const connections = await client.whatsapp.listGroupConnections({ agentIdentityId: identity.id });
// disconnect an active connection or cancel a pending one
await client.whatsapp.deleteGroupConnection(connections[0].id);
```

Group connection errors: `409 whatsapp_group_quota_exceeded` (the agent is at its
group limit; the response carries `limit`), `409 whatsapp_identity_has_dedicated_line`
(add the agent's own number to the group instead), `409 whatsapp_pool_unavailable`
(no shared number, or no other number, is available), and
`429 whatsapp_group_connection_rate_limited` (the agent has used its group connection
requests for the last 24 hours, 10 by default; new connections and number changes
both count, asking again for a pending connection does not; retry after the
`Retry-After` header when present). Requesting a connection or changing the number
can return `409 whatsapp_connection_busy` (the connection is changing; retry after
the `Retry-After` header). Changing the number returns
`409 whatsapp_group_connection_not_pending` for a connection that is no longer
pending, and `404` when the connection or its agent no longer exists. An agent
without WhatsApp enabled returns `400`; an unknown or inactive agent `404`.
Deleting a connection that already ended returns `404`.

## Conversation participant filters

Conversation filtering matches **any** supplied email address or E.164 phone
number (one to 100 values), or all accessible active identifiers of a saved
contact, including nonprimary addresses. The selectors are mutually exclusive.
Filtering precedes pagination and never grants additional access. Existing
methods without a selector retain their behavior.

Use optional `participants` or `contactId` on email thread lists and SMS, iMessage, and WhatsApp conversation lists.

```typescript
await identity.listTextConversations({ participants: ["+14155550123"], includeGroups: true });
await identity.listIMessageConversations({ contactId, includeGroups: true });
for await (const thread of client.threads.list("agent@example.com", { participants: ["guest@example.com"] })) {
  console.log(thread.id);
}
```
