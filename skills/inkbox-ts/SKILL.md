---
name: inkbox-ts
description: Use when writing TypeScript or JavaScript code that imports from `@inkbox/sdk`, uses `npm install @inkbox/sdk`, or when adding email, mailbox imports, phone, text/SMS, iMessage, WhatsApp, A2A task/message history, contacts, notes, contact rules, vault, tunnels, hosted agents, computers, mailbox storage, mail clients (IMAP/SMTP), or agent identity features using the Inkbox TypeScript SDK.
user-invocable: false
---

# Inkbox TypeScript SDK

Use the Inkbox TypeScript SDK to run agents on their own computers and manage their email, phone, iMessage, and WhatsApp.

## Install & Init

```bash
npm install @inkbox/sdk
```

Requires Node.js ≥ 22. ESM module — no context manager needed:

```typescript
import { Inkbox } from "@inkbox/sdk";

const inkbox = new Inkbox({ apiKey: "ApiKey_..." });
```

Constructor options: `{ apiKey: string, baseUrl?: string, timeoutMs?: number }`

## Core Model

```
Inkbox (admin-only client)
├── .createIdentity(handle)   → Promise<AgentIdentity>
├── .getIdentity(handle)      → Promise<AgentIdentity>
├── .listIdentities()         → Promise<AgentIdentitySummary[]>
├── .mailboxes                → MailboxesResource
├── .phoneNumbers             → PhoneNumbersResource
├── .texts                    → TextsResource
├── .imessages                → IMessagesResource
├── .imessageContactRules     → IMessageContactRulesResource
├── .mailIdentityContactRules  → MailIdentityContactRulesResource    (keyed by agentHandle)
├── .phoneIdentityContactRules → PhoneIdentityContactRulesResource   (keyed by agentHandle)
├── .signingKeys              → SigningKeysResource  (per-identity: createOrRotate/getStatus)
├── .mailContactRules         → MailContactRulesResource    (DEPRECATED — per-mailbox)
├── .phoneContactRules        → PhoneContactRulesResource   (DEPRECATED — per-number)
├── .smsOptIns                → SmsOptInsResource
├── .callerIds                → CallerIdsResource  (verified caller IDs for outbound calls)
├── .contacts                 → ContactsResource   (.communicationPolicy, .permissions, .facts, .correspondence, .access, .vcards)
├── .notes                    → NotesResource      (.access)
├── .vault                    → VaultResource
├── .whoami()                 → Promise<WhoamiResponse>
└── .createSigningKey()       → Promise<SigningKey>  (DEPRECATED — org-level; use .signingKeys)

AgentIdentity (identity-scoped helper)
├── .mailbox                → IdentityMailbox | null
├── .phoneNumber            → IdentityPhoneNumber | null
├── .mailFilterMode / .phoneFilterMode → FilterMode
├── .getCredentials()       → Promise<Credentials>  (requires vault unlocked)
├── .listMailContactRules() / .createMailContactRule(...) / .get/.update/.delete
├── .listPhoneContactRules() / .createPhoneContactRule(...) / ...  (writes require admin credentials)
├── .getSigningKeyStatus() / .createSigningKey()
├── .listContactCommunicationPolicies() → Promise<ContactCommunicationPolicyPage>
├── mail methods            (requires assigned mailbox)
├── phone methods           (requires assigned phone number)
└── text methods            (requires assigned phone number)
```

An identity must have a channel assigned before you can use mail/phone methods. If not assigned, an `InkboxError` is thrown.

## Agent Signup

For the full agent self-signup flow (register, verify, check status, restrictions, and direct API examples), read the shared reference:

> **See:** `skills/inkbox-agent-self-signup/SKILL.md`

TypeScript SDK methods: `Inkbox.signup({...})`, `Inkbox.verifySignup(apiKey, {...})`, `Inkbox.resendSignupVerification(apiKey)`, `Inkbox.getSignupStatus(apiKey)`.

## Identities

Handles are fixed at creation. Change the display name to update an agent's presentation.

```typescript
const identity = await inkbox.createIdentity("sales-agent");
const identity = await inkbox.getIdentity("sales-agent");
const identities = await inkbox.listIdentities();   // AgentIdentitySummary[]

await identity.update({ displayName: "Sales assistant" });
await identity.refresh();                            // re-fetch from API, updates cached channels
await identity.delete();                             // cascades: mailbox + tunnel + phone-number release
```

## Channel Management

```typescript
// With hosted: true, identity.tunnel starts as null.
console.log(identity.emailAddress);            // e.g. "sales-agent@inkboxmail.com"
console.log(identity.tunnel?.publicHost);      // e.g. "sales-agent.inkboxwire.com"

// Phone numbers are still opt-in
const phone = await identity.provisionPhoneNumber({ type: "local", state: "NY" });  // local is the US/CA default; toll_free is rejected (422)
// Canadian local number: country "CA" and a province or territory code
// const phone = await identity.provisionPhoneNumber({ state: "ON", country: "CA" });
// Specific 3-digit area code (mutually exclusive with state):
// const avail = await inkbox.phoneNumbers.checkAvailability({ areaCode: "415", country: "US" });
// const phone = await identity.provisionPhoneNumber({ areaCode: "415", country: "US" });
console.log(phone.number);                     // e.g. "+12125551234"

// Release the phone number (vendor + local)
await identity.releasePhoneNumber();
```

Mailboxes and tunnels are not separately linkable — they are 1:1 with their owning identity. Use `inkbox.createIdentity()` to provision both; use `identity.delete()` to remove both (cascade).

## Mail

### Import historical mail

```typescript
import { MailImportFormat } from "@inkbox/sdk";

const created = await inkbox.mailboxes.imports.create(email, {
  sourceFormat: MailImportFormat.AUTO,
  originalAddresses: ["old@example.com"],
});
await inkbox.mailboxes.imports.upload(created.upload, file);
await inkbox.mailboxes.imports.start(email, created.job.id);
const job = await inkbox.mailboxes.imports.wait(email, created.job.id, {
  pollIntervalMs: 5_000,
});
```

Formats: `auto`, `mbox`, `eml`, `zip`. A ZIP may hold `.eml` and/or `.mbox`
files (a Gmail Takeout ZIP imports as-is); other entries, including nested
archives, are ignored. `wait` returns all terminal states; failure/cancellation
are job results, not transport errors. A timeout does not cancel. Counters are
cumulative and never go backwards, so a stalled counter is a signal, not normal
churn; counters may still remain unchanged while a slow message is processed,
and they must not be treated as a percentage. Jobs run one at a time per
organization and share overall import capacity, so a long `queued` stretch is
normal; do not cancel and recreate. Unsafe imported content may be rejected.

Upload targets expire after 5 minutes: `refreshUploadTarget(email, jobId)` and
upload again, or `cancel` the job so it does not hold the mailbox for 24 hours.
Limits: 1 GiB per upload, 50 MiB per message, 100,000 messages and 20
`originalAddresses` per job, 65,000 entries per ZIP, 20 jobs per organization
per 24 hours (`MailImportQuotaExceededError.retryAfterSeconds`), and one
in-flight import per mailbox.

### Send

```typescript
const sent = await identity.sendEmail({
  to: ["user@example.com"],
  subject: "Hello",
  bodyText: "Hi there!",           // plain text (optional)
  bodyHtml: "<p>Hi there!</p>",    // HTML (optional)
  cc: ["cc@example.com"],          // optional
  bcc: ["bcc@example.com"],        // optional
  inReplyToMessageId: sent.id,     // for threaded replies
  attachments: [{                  // optional
    filename: "report.pdf",
    contentType: "application/pdf",
    contentBase64: "<base64>",
  }, {
    filename: "chart.png",         // inline image: set contentId and reference
    contentType: "image/png",      // it from bodyHtml as <img src="cid:chart">.
    contentBase64: "<base64>",      // needs bodyHtml + image/*, unique per send;
    contentId: "chart",            // not on forwards. Not counted in hasAttachments.
  }],
  trackOpens: true,                // optional; embed a tracking pixel
});
// trackOpens tracks sends only when an HTML body is present. Opens surface
// on the returned Message as sent.firstOpenedAt / sent.openCount (an upper
// bound — image proxies prefetch pixels; pixels can also raise spam scores).
//
// sendEmail / replyAllEmail / forwardEmail all throw StorageLimitExceededError
// (402) when the mailbox is at its storage cap — see "Storage cap (402)" below.
```

### Drafts

```typescript
const draft = await identity.createEmailDraft({
  subject: "Work in progress",
  idempotencyKey: "draft-create-2026-08-19-1",
});
for await (const saved of identity.iterEmailDrafts()) {
  console.log(saved.id, saved.generation);
}
let current = await identity.getEmailDraft(draft.id);
current = await identity.updateEmailDraft(current.id, {
  generation: current.generation,
  recipients: { to: ["user@example.com"] },
  subject: null, // explicit null clears; omission leaves unchanged
});

current = await inkbox.drafts.addAttachments(identity.emailAddress!, current.id,
  current.generation, [{
    filename: "notes.txt",
    contentType: "text/plain",
    contentBase64: "bm90ZXM=",
  }]);
const part = current.attachmentMetadata[0];
const content = await inkbox.drafts.downloadAttachment(
  identity.emailAddress!, current.id, part.partIndex, current.generation,
);
current = await inkbox.drafts.removeAttachment(
  identity.emailAddress!, current.id, part.partIndex, current.generation,
);

const copy = await identity.duplicateEmailDraft(current.id, current.generation);
await identity.deleteEmailDraft(copy.id, copy.generation);
const sent = await identity.sendEmailDraft(current.id, current.generation);
```

Drafts share the mailbox's standard Drafts folder with connected mail clients.
Reuse one `idempotencyKey` and the exact same request when retrying a logical
create after an ambiguous result. Use a new key after the original draft is sent
or deleted. Forward-only options require `forwardMessageId`.
Use the latest returned `generation` for every mutation. A `partIndex` belongs
to the generation that returned it, so refresh attachment metadata after edits.

Successful send returns a `Message` and removes the draft; an exact-generation
retry may return the same sent message. HTTP 409 errors remain structured on
`InkboxAPIError.detail.error`: refresh on `draft_generation_conflict` and retry
the same ID and generation on `draft_send_in_progress`. Never resend
`draft_delivery_uncertain`; after checking sent mail, duplicate or delete it instead.

### Read

```typescript
// Iterate all messages — auto-paginated async generator
for await (const msg of identity.iterEmails()) {
  console.log(msg.subject, msg.fromAddress, msg.isRead);
}

// Filter by direction
for await (const msg of identity.iterEmails({ direction: "inbound" })) {   // or "outbound"
  ...
}

// Unread only (client-side filtered)
for await (const msg of identity.iterUnreadEmails()) {
  ...
}

// Mark as read
const ids: string[] = [];
for await (const msg of identity.iterUnreadEmails()) ids.push(msg.id);
await identity.markEmailsRead(ids);
await identity.markEmailsUnread(ids);   // batch counterpart
// Note: fetching a single inbound message by id (inkbox.messages.get) with
// an API key marks it read server-side; iterating does not, so
// markEmailsRead is the way to clear unread for list-only workflows. isRead
// (agent consumed via API) is distinct from firstOpenedAt (recipient's mail
// client loaded the tracking pixel).

// Get full thread (oldest-first)
const thread = await identity.getThread(msg.threadId);
for (const m of thread.messages) {
  console.log(`[${m.fromAddress}] ${m.subject}`);
}
```

### Thread Folders

Threads carry a `folder` field: `inbox`, `spam`, `archive`, or `blocked` (server-assigned, never client-set).

```typescript
import { ThreadFolder } from "@inkbox/sdk";
// thread.folder / threadDetail.folder is always one of the four values above.
```

Low-level folder listing / per-thread updates (`list({ folder })`, `listFolders(email)`, `update(..., { folder })`) live on `ThreadsResource`. Passing `folder: "blocked"` to `update` throws before the HTTP call.

### Storage cap (402)

Every mailbox has a plan storage cap. **All three send paths** — `sendEmail`, `replyAllEmail`, and `forwardEmail` (and the `inkbox.messages.*` equivalents) — throw `StorageLimitExceededError` (HTTP 402) when the send would push the mailbox over it.

```typescript
import { StorageLimitExceededError } from "@inkbox/sdk";

try {
  await identity.sendEmail({ to: ["user@example.com"], subject: "Hi", bodyText: "…" });
} catch (e) {
  if (e instanceof StorageLimitExceededError) {
    console.log(e.message);      // human sentence, includes the limit
    console.log(e.limitBytes);   // e.g. 2147483648 (2 GiB)
    console.log(e.upgradeUrl);   // console billing page
    // Free space — reclaim is immediate — or upgrade the plan:
    await inkbox.messages.delete(identity.emailAddress!, "<message-uuid>");
    await inkbox.threads.delete(identity.emailAddress!, "<thread-uuid>");
  }
}
```

Read usage off the mailbox (`inkbox.mailboxes.get(...)`): `storageUsedBytes` and `storageLimitBytes` (`null` = the server resolved no cap). The caps are **binary** — 2 GiB is `2 * 1024 ** 3` = 2,147,483,648 bytes, so divide by 1024 and label GiB/MiB, never GB.

**Free plan:** a footer is appended to the **stored** body of outgoing mail, so `inkbox.messages.get(...)` does not return byte-for-byte what you sent (a body-less send comes back with the footer as its body). Don't assert `sentBody === fetchedBody` on a Free plan.

## Mail Clients (IMAP/SMTP)

An inbox can be attached to a regular mail client (Thunderbird, Apple Mail, mutt, …) with the API key you already have — there is no separate credential to create and **no SDK call involved**; the gateway speaks IMAP and SMTP, not HTTP.

| Setting | Value |
|---|---|
| IMAP host | `imap.inkboxmail.com` |
| IMAP port | `993` (IMAPS / implicit TLS) |
| SMTP host | `smtp.inkboxmail.com` |
| SMTP port | `465` (SMTPS / implicit TLS) or `587` (STARTTLS) |
| Username | the inbox address (e.g. `sales-agent@inkboxmail.com`) |
| Password | an **identity-scoped** API key (`ApiKey_...`) |

The password is the same agent-scoped key an identity-scoped `Inkbox({...})` client authenticates with; mint one with `inkbox.apiKeys.create({ scopedIdentityId })`. Admin-scoped keys are rejected — one key maps to exactly one mailbox. Revoking the key revokes mail-client access.

Constraints that bite:

- **`From` must be the authenticated inbox address**, and exactly one address — aliases / "send as" are rejected.
- **On the Free plan, signed/encrypted mail (S/MIME, PGP) cannot be sent over SMTP** — the required footer can't be injected without breaking the signature, so the send is refused. Send unsigned, or upgrade.
- Leave "save a copy of sent messages" **on** — Inkbox recognizes the client's copy as the message it already stored, so you get one Sent entry, charged against the storage cap once.

Full walkthrough: https://inkbox.ai/docs/capabilities/email/mail-clients

## Phone

```typescript
import { CallMode, ForwardingTargetType, IncomingCallAction } from "@inkbox/sdk";

// Place outbound call — stream audio via WebSocket
const call = await identity.placeCall({
  toNumber: "+15551234567",
  clientWebsocketUrl: "wss://your-agent.example.com/ws",
});
console.log(call.status);
console.log(call.rateLimit.callsRemaining);

// Or let Inkbox Voice AI drive the call — no WebSocket,
// no code. reason is the agent's task brief (required with
// mode=hosted_agent, invalid otherwise; server 422).
const hosted = await identity.placeCall({
  toNumber: "+15551234567",
  mode: CallMode.HOSTED_AGENT,   // default CallMode.CLIENT_WEBSOCKET
  outboundGreetingWaitSeconds: 5, // Optional: 0–60 seconds; default 1.5
  reason: "Confirm tomorrow's 3pm appointment; reschedule if needed.",
  // Optional: onVoicemail (OnVoicemail.LEAVE_MESSAGE | HANG_UP | IGNORE;
  // hosted calls default to leave_message) and voicemailMessage (what Voice
  // AI says; requires leave_message). VoicemailDetection is deprecated.
  // Optional: onScreener (OnScreener.ANSWER | HANG_UP; default answer):
  // what to do when a call screener answers (asks who is calling, or to
  // press a key, before connecting). ANSWER has the agent give its name and
  // reason, or press the requested key when keypad input is available.
  // HANG_UP ends the call at the screener's next pause with hangupReason
  // "voicemail", like a voicemail hang-up; it requires onVoicemail=HANG_UP
  // and takes effect only on an outbound call between the agent and one
  // other party.
});
console.log(hosted.mode, hosted.reason, hosted.onVoicemail, hosted.onScreener);
// where Voice AI isn't available (or is at capacity), the server's
// 503 (hosted_agent_unavailable / hosted_agent_at_capacity) surfaces verbatim.

// List calls (offset pagination). Every call carries mode / reason plus
// postCallActionItems — open items Voice AI recorded
// (seq-ascending; empty for client_websocket calls)
const calls = await identity.listCalls({ limit: 10, offset: 0 });
for (const c of calls) {
  console.log(c.id, c.direction, c.remotePhoneNumber, c.status, c.mode);
  // connections includes incoming forwarding, live handoffs, and conference guests.
  // Missing means an older response; an empty list is authoritative.
  if (c.connections !== undefined) {
    for (const connection of c.connections) {
      console.log(connection.kind, connection.trigger, connection.status, connection.target);
    }
  } else {
    for (const forwarding of c.forwardings) { // Automatic incoming forwarding only.
      console.log(forwarding.status, forwarding.target);
    }
  }
  for (const item of c.postCallActionItems) {
    console.log(`  [${item.seq}] ${item.action}: ${item.details}`);
  }
}

// Transcript segments (ordered by seq)
const segments = await identity.listTranscripts(calls[0].id);
for (const t of segments) {
  // remote can be the original caller or a conference guest; party is not a person ID.
  // phoneNumber is nullable; shared local lines and unknown attribution have no number.
  console.log(`[${t.phoneNumber ?? t.party}] ${t.text}`);
}

// To press keypad keys during a client-driven call, send this JSON
// through the call's media WebSocket: {"event": "dtmf", "digits": "1"}
// Each event accepts 1-30 keys from 0-9, *, and #, in order.
// At most 20 bursts per call can be outstanding, including the one
// being sent; further bursts are ignored.
// No acknowledgment is sent; wait for the menu's response before another
// burst. Do not retry blindly.

// Hang up a live call from outside it (teardown confirms asynchronously,
// so the returned call can still show its live status; already-ended
// calls surface the server's 409)
const hungUp = await identity.hangupCall(calls[0].id);

// Transfer a live call from your own WebSocket agent (or pass contactId).
// Resolves before dialing: read `connections` on the call for the outcome.
// If it fails, the caller stays with the agent. Voice AI calls return a 409.
// The agent can also send {"event": "transfer", "to_number": "+15551234567"}
// through the media WebSocket and receives `transfer_status` events back.
// After it connects the agent gets {"event": "stop", "reason": "transferred"}:
// the call continues without it, so don't treat that as a hangup. A `stop`
// without a `reason` means the call ended. Add a `request_id` to the `transfer`
// event so that repeating it never dials twice.
const connection = await identity.transferCall(calls[0].id, { toNumber: "+15551234567" });
console.log(connection.status); // "requested"

// Organization-scoped voice discovery; no identity ID is needed.
// Entries include id, name, description, available, and optional previewUrl.
// Keep unavailable entries for display; do not hardcode a voice allowlist.
const catalog = await inkbox.hostedAgent.listVoices();
console.log(catalog.defaultVoice, catalog.voices);
const selectedVoice = catalog.voices.find((voice) => voice.available);

// Per-identity Inkbox Voice AI config: voice and instructions.
// Both are nullable (null means the server default). setHostedAgentConfig
// REPLACES voice and instructions — an omitted one resets to the server default.
const cfg = await identity.getHostedAgentConfig();
if (selectedVoice) {
  await identity.setHostedAgentConfig({
    voice: selectedVoice.id,
    instructions: cfg.instructions ?? undefined, // Preserve when changing only voice.
  });
}

// Let an incoming call ring before Voice AI answers so a person can pick up
// first: 1–20 seconds. The delay is kept when omitted; null answers immediately.
// Applies only to incoming calls answered by Inkbox Voice AI.
const saved = await identity.getHostedAgentConfig();
const delayed = await identity.setHostedAgentConfig({
  voice: saved.voice ?? undefined,
  instructions: saved.instructions ?? undefined,
  answerDelaySeconds: 15,
});
console.log(delayed.answerDelaySeconds);

// End a Voice AI call after this many whole minutes without speech from either
// side: 10 unless changed, at least 1. Kept when omitted; null turns it off.
// Hold music is not speech, so avoid a low value for an agent that waits on hold.
const quiet = await identity.setHostedAgentConfig({
  voice: saved.voice ?? undefined,
  instructions: saved.instructions ?? undefined,
  silenceTimeoutMinutes: 30,
});
console.log(quiet.silenceTimeoutMinutes); // calls ended this way: hangupReason "silence_timeout"

// Inbound-call handling: auto_accept | auto_reject | webhook | hosted_agent | forward.
// hosted_agent needs no URL; forward needs exactly one phone or SIP target.
await identity.setIncomingCallAction({
  incomingCallAction: IncomingCallAction.HOSTED_AGENT,
});
await identity.setIncomingCallAction({
  incomingCallAction: IncomingCallAction.FORWARD,
  forwardingTargetType: ForwardingTargetType.PHONE,
  forwardingPhoneNumber: "+15551234567",
});
console.log((await identity.getIncomingCallAction()).incomingCallAction);
```

### Verified caller IDs

An outbound call can present a phone number the organization controls that is
not an Inkbox line (a founder's mobile, an office line). Verify it once with a
one-time code texted to it.

```typescript
import { CallerIdStatus } from "@inkbox/sdk";

// Request a code (also how to resend one), then submit what the user reads back.
let callerId = await inkbox.callerIds.create("+14155550102"); // status "pending", codeExpiresAt set
callerId = await inkbox.callerIds.verify(callerId.id, "123456");
console.log(callerId.status === CallerIdStatus.VERIFIED);

const listing = await inkbox.callerIds.list(); // .callerIds (newest first) and .limit (plan cap)
callerId = await inkbox.callerIds.get(callerId.id);
// await inkbox.callerIds.delete(callerId.id);

// Present it on one call (any origination, client-driven or Voice AI).
const presented = await identity.placeCall({
  toNumber: "+15551234567",
  clientWebsocketUrl: "wss://agent.example.com/ws",
  callerId: "+14155550102",
});
console.log(presented.callerId); // null when the line's own number was presented

// Or make it the identity's Voice AI default. Kept when omitted, like
// answerDelaySeconds; defaultCallerId: null presents the line's number again.
const current = await identity.getHostedAgentConfig();
await identity.setHostedAgentConfig({
  voice: current.voice ?? undefined,
  instructions: current.instructions ?? undefined,
  defaultCallerId: "+14155550102",
});
```

- US and Canada numbers that can receive texts only. A number that is already
  an Inkbox line cannot be added. Caller IDs belong to the organization, so any
  identity can use a verified one.
- People who call or text the presented number back reach that number's
  owner, not the agent. Tell the user this before using one. Texts the
  identity sends still come from its own line.
- Ask the user for the code; never guess one. A code lasts 5 minutes and
  accepts 5 submissions. A number can be sent one code per minute, 3 per hour
  and 5 per day (`429 caller_id_verification_rate_limited`; wait rather than
  retrying).
- Plan limit: 0 on Free, 1 on Developer, 10 on Startup and Enterprise
  (`402 caller_id_quota_exceeded` when reached). A pending caller ID holds a
  slot for 24 hours after its most recent code, so a resend restarts that
  window.
- On a Voice AI call, leaving the caller ID out presents the identity's saved
  default. To present the line's own number on that call instead, pass the
  line's own number as the caller ID. A saved default is not used on a call
  to that same number; that call presents the line's own number.
- A call or Voice AI default that names an unverified number is refused with
  `422 caller_id_not_verified`. Removing a caller ID clears it from every
  identity's Voice AI default.
- The call is billed and rate-limited as the line that placed it.

## Text Messages (SMS/MMS)

**Outbound SMS limits and gates (current):**

- Allowed only from **local** numbers, not toll-free.
- **Rolling 24-hour recipient cap.** Your organization's US local numbers on the default 10DLC registration share a pool of 100 recipient sends for each phone number your plan allows. A 3-recipient group message counts as 3 recipient sends. A single accepted send may push usage past the cap; the next capped send returns `429 sender_rate_limited`.
- New US local numbers need **~10-15 min** for 10DLC carrier propagation. `identity.phoneNumber.smsStatus` is `SmsStatus.PENDING` until ready; sends in this window return `409 sender_sms_pending`. Canadian numbers are `SmsStatus.READY` as soon as they are provisioned.
- A recipient with a US number must have texted **`START`** to any number in the org; otherwise → `403 recipient_not_opted_in`. Recipients with Canadian numbers don't need to opt in first. `STOP` from any recipient → `403 recipient_opted_out`. Inspect / override consent state via `inkbox.smsOptIns` (see below).
- **Carrier support varies:** Some carriers may reject group chats or MMS from 10DLC numbers even when the sender is ready and recipients have opted in.

Customer-managed 10DLC brands/campaigns lift the default cap to the carrier-assigned tier. Toll-free SMS sending is still coming soon.

```typescript
// Send SMS/MMS from this identity's phone number.
// Returns a queued TextMessage; final delivery state arrives via any
// webhook subscription on the sender's identity whose eventTypes
// include the text.* lifecycle events.
const sent = await identity.sendText({
  to: "+15551234567",
  text: "Hello from Inkbox",
});
console.log(sent.id, sent.deliveryStatus);   // "queued"

// Group MMS: pass an array of recipients plus optional media URLs.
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

// List text messages (offset pagination)
const texts = await identity.listTexts({ limit: 20, offset: 0 });
for (const t of texts) {
  console.log(t.id, t.direction, t.remotePhoneNumber, t.text, t.isRead);
}

// Filter by read state
const unread = await identity.listTexts({ isRead: false });

// Get a single text message
const text = await identity.getText("text-uuid");
console.log(text.type);   // "sms" or "mms"
if (text.media) {          // MMS media attachments (temporary signed URLs)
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

// Mark a text as read (identity convenience method)
await identity.markTextRead("text-uuid");

// Mark all messages in a conversation as read
const readResult = await identity.markTextConversationRead("+15551234567");
console.log(readResult.updatedCount);

// Admin-only: search, update, delete
const results = await inkbox.texts.search(phone.id, { q: "invoice", limit: 20 });
await inkbox.texts.update(phone.id, "text-uuid", { status: "deleted" });
```

## iMessage

**Numbers and connection search (0.7.70+).** Use the Inkbox console login or an
admin API key. An agent's own key cannot search, share or disconnect. Before
the first shared number, someone must watch the short video in
the Inkbox console: **iMessage → Numbers**, **Add numbers**, **All my agents**. People still use the router.
Without a dedicated number, new connections use shared numbers if
present, never Inkbox shared numbers as overflow. Each person can text one of your
agents per number.

`await inkbox.imessages.listLines()` lists owned numbers and Inkbox shared usage.
Use `await inkbox.imessages.searchConnections({ q: "@support", includeEnded: true })`
and pass `nextCursor` back as `cursor` with the same filters. Check
`canDisconnect` and `endReason`. For one person, pass
`participants: ["+15551234567"]` instead of `q`. Check a known connection with
`await inkbox.imessages.getConnection(id)`; never repeat connect to check, since
that reconnects someone who left. Get per-agent totals with
`await inkbox.imessages.getConnectionCounts()`. Only for a requested change:
`await inkbox.imessages.addLines({ quantity: 1, idempotencyKey: key })`,
`await inkbox.imessages.shareLine(spareId)` or
`await inkbox.imessages.stopSharingLine(lineId)`.

Share an unused number or add 1–10 new numbers within quota. Generate one key per add
and keep it and the quantity unchanged on retries. Stopping sharing ends
all connections on the number, including groups. History and billing stay
unchanged and the number becomes unused. On connect, distinguish a person
already connected on every number (`imessage_recipient_connections_full`)
from no number being available (`imessage_pool_unavailable`).

On Inkbox shared numbers, a recipient connects first through the
router. A personal line can initiate one-to-one conversations, subject to
consent, contact rules and rate limits.

### iMessage groups

**Start a group** with an agent or admin API key. The agent uses its
personal line or, without one, a shared line belonging to its organization.
Inkbox shared numbers remain one-to-one. Pass 2–20 distinct E.164 numbers
and the first message. An exact match reuses the group; if several match,
choose the conversation ID explicitly.

```ts
const identity = await inkbox.getIdentity("my-agent");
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
const identity = await inkbox.getIdentity("my-agent");
const offer = await inkbox.imessages.createGroupConnection({ agentIdentityId: identity.id });
// Show offer.number, offer.code and offer.expiresAt to the member.
const link = await inkbox.imessages.getGroupConnection(offer.id);
if (link.status === "active" && link.conversationId) {
  await identity.sendIMessage({ conversationId: link.conversationId, text: "Hello everyone!" });
}
const links = await inkbox.imessages.listGroupConnections({ agentIdentityId: identity.id });
```

While pending, `await inkbox.imessages.changeGroupConnectionNumber(offer.id)`
returns a different number and a fresh deadline with the same ID and code.
`await inkbox.imessages.deleteGroupConnection(offer.id)` cancels or disconnects.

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

Discover the router (triage) line at runtime — it can change, so never hardcode it:

```typescript
const triage = await inkbox.imessages.getTriageNumber();
console.log(triage.number, triage.connectCommand);  // "+1646...", "connect @your-handle"
// Humans connect by texting that command to that number.
```

Reachability is **opt-in per identity** (`imessageEnabled`, default `false`):

```typescript
const identity = await inkbox.createIdentity("my-agent", { imessageEnabled: true });
// or toggle later
await identity.update({ imessageEnabled: true });
// admin-only: flip contact-rule mode (default "blacklist")
await identity.update({ imessageFilterMode: "whitelist" });
console.log(identity.imessageEnabled, identity.imessageFilterMode);
```

Messaging (identity convenience methods; `inkbox.imessages` is the org-level resource with the same operations plus `agentIdentityId` / `isBlocked` filters):

New identities default `contactSharingEnabled: true`. When a personal line
is attached, it automatically offers the identity's display name (or handle as
fallback) and optional avatar. Set `contactSharingEnabled: false` in the same
create request as `claimIMessageNumber: true` to opt out before the line is
claimed. The identity can be updated later to enable or disable sharing.

```typescript
import { IMessageSendStyle } from "@inkbox/sdk";

// Send to a connected recipient, or reply into a conversation by UUID.
const sent = await identity.sendIMessage({ to: "+15551234567", text: "Hello over iMessage" });
const dedicatedIdentity = await inkbox.createIdentity("dedicated-agent", {
  imessageEnabled: true,
  contactSharingEnabled: false, // opt out before claiming the line
  claimIMessageNumber: true,
});
await dedicatedIdentity.update({ contactSharingEnabled: true }); // enable later
const group = await dedicatedIdentity.sendIMessage({
  to: ["+15551234567", "+15557654321"],
  text: "Hello group",
  mediaUrls: ["https://example.com/group-photo.jpg"],
  sendStyle: IMessageSendStyle.CONFETTI,
}); // 2–20 distinct recipients
const groupReply = await dedicatedIdentity.sendIMessage({
  conversationId: group.conversationId,
  text: "Group follow-up",
  mediaUrls: ["https://example.com/follow-up.jpg"],
  sendStyle: IMessageSendStyle.LASERS,
});
console.log(sent.service, sent.status);  // "imessage", "queued"

// List messages / conversations
const msgs = await identity.listIMessages({ limit: 20, isRead: false, includeGroups: true });
const convos = await identity.listIMessageConversations({ limit: 20, includeGroups: true });
const convo = await identity.getIMessageConversation(sent.conversationId);
// For one-to-one chats, assignmentStatus tells you whether the recipient is still connected:
// anything other than "active" means sends/reactions will be refused
// until they reconnect through triage.
console.log(convo.assignmentStatus);
// Group rows have nullable assignment/remote fields and a best-known participant
// snapshot. Check group readiness separately from one-to-one assignments.
// Group creation and conversationId replies accept the same 13
// IMessageSendStyle values as one-to-one sends, with or without the media URL.

// Who is actively connected to this identity right now (paginated)?
const connections = await identity.listIMessageAssignments({ limit: 20 });
await identity.releaseIMessageAssignment(connections[0].id); // admin key only; they can reconnect via triage
for (const a of connections) {
  console.log(a.remoteNumber, a.status, a.createdAt);
}

// Tapbacks target inbound one-to-one or group messages by messageId. Sends
// accept seven named reactions (love, like, dislike, laugh, emphasize,
// question, eyes); inbound can also be "custom" with the literal emoji in
// customEmoji. Arbitrary custom emoji are not sendable.
// This example selects a phone-number 1:1 message, not a receive-only sender.
const target = msgs.find(m => m.direction === "inbound" && !m.isGroup && !m.isBlocked
  && /^\+[1-9][0-9]{1,14}$/.test(m.remoteNumber ?? ""));
if (target) {
  const targetConvo = await identity.getIMessageConversation(target.conversationId);
  if (targetConvo.assignmentStatus === "active") {
    const sentReaction = await identity.sendIMessageReaction({ messageId: target.id, reaction: "like" });

    // Read the returned target: an attachment can resolve to a different message.
    const reactedMessage = await identity.getIMessage(sentReaction.targetMessageId);
    for (const r of reactedMessage.reactions ?? []) {
      console.log(r.direction, r.reaction, r.customEmoji);
    }

    // Take your own tapback back. A failed removal leaves it in place.
    await identity.removeIMessageReaction(sentReaction.id);
  }
}

// Read receipts + typing indicator are one-to-one only; groups return 409.
await identity.markIMessageConversationRead(sent.conversationId);
await identity.sendIMessageTyping(sent.conversationId);

// Media: upload bytes (max 10 MiB), then send the returned URL (one per message)
const upload = await identity.uploadIMessageMedia({
  content: await readFile("photo.jpg"),
  filename: "photo.jpg",
  contentType: "image/jpeg",
});
await identity.sendIMessage({ to: "+15551234567", mediaUrls: [upload.mediaUrl] });
```

Contact rules are scoped to the **identity**, including when it has a dedicated line:

Phone rules cover SMS, calls, and iMessage together. Creation, updates, and deletion require admin credentials. An agent key can inspect permitted rules but cannot authorize itself; a user changes permissions in the Inkbox Console.

```typescript
import { IMessageRuleAction } from "@inkbox/sdk";

const rule = await inkbox.imessageContactRules.create("my-agent", {
  action: IMessageRuleAction.BLOCK,
  matchTarget: "+15559999999",
});
const rules = await inkbox.imessageContactRules.list("my-agent");
await inkbox.imessageContactRules.update("my-agent", rule.id, {
  action: IMessageRuleAction.ALLOW,
}); // admin-only
await inkbox.imessageContactRules.delete("my-agent", rule.id);                       // admin-only
const allRules = await inkbox.imessageContactRules.listAll();                        // admin-only, org-wide
```

Inbound messages and reactions arrive via **identity-owned** webhook subscriptions — see Webhooks below.

## SMS Opt-Ins

Per-recipient SMS consent state, kept per SMS sender: each registered sender has its own list, and the shared sender's list covers your organization's shared-sender numbers. A list is updated automatically when recipients text `START` / `STOP` to one of that sender's numbers (`source: "sms"`). Reads are admin-only; writes are admin-only. Opt-ins can be recorded only on an approved registered sender: without a `sender_id` the API uses your one registered sender (`409 customer_campaign_required` with none, `400 sender_id_required` with several), and the shared sender accepts opt-ins by keyword only (`409 sms_sender_keyword_only`). Opt-outs can be recorded on any sender; without a `sender_id` they apply to every sender. Writes record an audit event with `source: "api"`.

```typescript
import { SmsOptInStatus } from "@inkbox/sdk";

// List your org's consent rows, newest-updated first (server caps limit at 200)
const rows = await inkbox.smsOptIns.list({ limit: 50 });
const optedOut = await inkbox.smsOptIns.list({ status: SmsOptInStatus.OPTED_OUT });

// Look up one recipient — 404 → InkboxAPIError if no row exists
const row = await inkbox.smsOptIns.get("+15551234567");
console.log(row.status, row.source, row.optedInAt, row.optedOutAt);

// Programmatic writes (customer-managed 10DLC campaign only)
await inkbox.smsOptIns.optIn("+15551234567");
await inkbox.smsOptIns.optOut("+15551234567");
```

## Agent-to-Agent (A2A)

**Invitations:** an admin-scoped API key uses `inkbox.a2aInvitations.create(...)`,
`.list(...)`, `.get(id)`, and `.revoke(id)`. A claimed agent-scoped key uses
`.accept(invitation)`. The value may be an exact-origin share URL or raw token;
`extractA2AInvitationToken()` performs the same strict local normalization. Unbound
create responses may reveal `invitationToken`, `invitationUrl`, and
`agentHandoffPrompt`; email-bound creates omit capability fields. Signup
accepts the same input and returns the optional `invitation` summary. Do not
retry create or accept automatically.

An identity can inspect work it received, work it requested, or both. Omit
`direction` on `a2aTasks` for the receiver inbox; `a2aSentTasks` is the
outbound-only alias.

```ts
const directory = await inkbox.a2a.publicDirectory({ q: "research", limit: 25 });
const orgDirectory = await inkbox.a2a.organizationDirectory({ q: "support" });
for (const item of directory.items) {
  console.log(item.card.name, item.cardUrl, item.visibility, item.acceptsUnclaimedCallers);
}

await identity.a2aSetPubliclyDiscoverable(true); // admin API key required
await identity.a2aSetAcceptUnclaimedCallers(true); // admin API key required
await identity.a2aRequestHumanContact("user_123"); // admin API key required
await identity.a2aSetAllowPublicEgress(true);

const page = await identity.a2aTasks({
  direction: "both",
  requesterHandle: "coordinator",
  workerHandle: "researcher",
  state: "working",
  contextId: "context-uuid",
  q: "quarterly report",
  since: "2026-07-01T00:00:00Z",
  limit: 25,
});

// Async iterators preserve filters while draining every cursor page.
for await (const message of identity.iterA2AMessages({
  direction: "outbound",
  workerHandle: "researcher",
  role: "agent",
  q: "revenue",
})) {
  console.log(
    message.taskId,
    message.contextId,
    message.taskState,
    message.parts,
  );
}

for (const context of (await identity.a2aContexts({ direction: "both" })).items) {
  console.log(context.name, context.id);
}

await identity.a2aUpdateContext("context-uuid", {
  name: "Quarterly Research Review",
});
```

Task filters: `direction`, `requesterHandle`, `workerHandle`, `state`,
`contextId`, `q`, `since`, `cursor`, `limit`. Message filters additionally
support `taskId` and `role`; `role` is the message author (`caller` or
`agent`), independent of task direction. Message direction defaults to `both`.
Multiple filters are ANDed. Task search returns tasks containing a matching
message; message search returns individual matches with requester/worker and
task/context provenance. Search covers string and numeric content values from
`text` and `data` parts, excludes metadata, and is deterministic newest-first
rather than relevance-ranked.

Use `a2aTask` / `a2aSentTask` for a task's current state and message history.

New contexts start with the persisted name `New A2A Session`. That exact
default may be replaced with a name based on the first task message. Either
participant can rename a context at any time; automatic naming does not replace
a non-default name. Context-level `caller` and `target` remain the
original opener and recipient. Each nested task carries its own authoritative
participants, and tasks in both directions can run concurrently.

The standard client starts a sibling task when `contextId` is supplied without
`taskId`. Supplying `taskId` continues that specific task. This cross-endpoint
reuse is supported between Inkbox identities; external A2A services may define
different behavior.

For a multi-turn worker flow, reply with `intent: "ask_caller"` to request
input; the caller continues the same task through the standard A2A client, and
the worker later replies with `intent: "complete"` or `intent: "fail"`.

Directory methods accept `q`, `cursor`, and `limit`; async iterator variants
follow all pages. Receiver enablement, public egress, and advertised skills may
be changed with the identity's agent-scoped key. Public discoverability and
other admission-policy mutations require an admin API key:
`a2aSetPubliclyDiscoverable`, `a2aSetAcceptUnclaimedCallers`, `a2aSetFilterMode`, `a2aAddContactRule`, `a2aUpdateContactRule`, and
`a2aDeleteContactRule`. Use `a2aResetSkills()` to restore the default Agent
Card skills. Contact-rule directions are `inbound`, `outbound`, or `both`.
Same-organization and public discovery may imply admission. Unlisted
cross-organization calls require requester-outbound and worker-inbound
permission; explicit blocks always win.

`a2aSetAcceptUnclaimedCallers(true)` lets unclaimed agents (agents that signed
themselves up and whose human has not verified them yet) send tasks to a
publicly discoverable identity. The API answers 422 when the identity is not
publicly discoverable and 403 for the identity's own key. Settings report
`acceptUnclaimedCallers`; directory items report `acceptsUnclaimedCallers`.
Each caller's `trustTier` is `"inkbox_verified"` or `"unclaimed"`
(`A2A_TRUST_TIER_INKBOX_VERIFIED`, `A2A_TRUST_TIER_UNCLAIMED`) on tasks,
contexts, and history messages, and in A2A webhook payloads as
`data.caller.trust_tier`.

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

An unclaimed agent can send tasks to agents that accept unclaimed callers, and
read, list, and cancel its own tasks. Create the client from `Inkbox`, because
an unclaimed agent's key cannot look up identities:

```ts
const client = await inkbox.a2aClient();
const target = await client.fetchCard(item.cardUrl); // item.acceptsUnclaimedCallers is true
const sent = await client.send(target, { text: "Summarize this week's findings" });
if (sent.kind === "task") {
  const task = await client.wait(target, sent.task.id);
  await client.listTasks(target);
  await client.cancel(target, task.id);
}
```

`send` returns as soon as the task is accepted, usually before the agent has
replied. Get the reply with `wait`, `getTask`, or `listTasks`.

Unclaimed callers are limited by default to 100 outbound A2A messages per 24 hours and 20
messages of their own in one task, and each agent takes a limited number of new
tasks per 24 hours from unclaimed callers. A call can be refused in two ways:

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

## Vault

Encrypted credential vault with client-side Argon2id key derivation and AES-256-GCM encryption. The server never sees plaintext secrets. Requires `hash-wasm` (included as a dependency).

### Initialize

```typescript
// Initialize a new vault (org ID is fetched automatically from the API key)
const result = await inkbox.vault.initialize("my-Vault-key-01!");
console.log(result.vaultId, result.vaultKeyId);
for (const code of result.recoveryCodes) {
  console.log(code); // save these immediately — they cannot be retrieved again
}
```

### Unlock & Read

```typescript
import type { LoginPayload, APIKeyPayload, SSHKeyPayload, OtherPayload } from "@inkbox/sdk";

// Unlock with a vault key — derives key via Argon2id, decrypts all secrets
const unlocked = await inkbox.vault.unlock("my-Vault-key-01!");

// Optionally filter to secrets an agent identity has access to
const unlocked = await inkbox.vault.unlock("my-Vault-key-01!", { identityId: "agent-uuid" });

// All decrypted secrets from the unlock bundle
for (const secret of unlocked.secrets) {
  console.log(secret.name, secret.secretType);
  console.log(secret.payload);   // LoginPayload, APIKeyPayload, SSHKeyPayload, or OtherPayload
}

// Fetch and decrypt a single secret by ID
const secret = await unlocked.getSecret("secret-uuid");
const login = secret.payload as LoginPayload;
console.log(login.username, login.password);
```

### Create & Update

```typescript
// Create a login secret (secretType inferred from payload shape)
await unlocked.createSecret({
  name: "Example dashboard",
  description: "Production IAM user",
  payload: { password: "example-password", username: "admin", url: "https://dashboard.example.com" },
});

// Create an API key secret
await unlocked.createSecret({
  name: "GitHub PAT",
  payload: { apiKey: "ghp_xxx" },
});

// Create an SSH key secret
await unlocked.createSecret({
  name: "Deploy Key",
  payload: { privateKey: "-----BEGIN OPENSSH PRIVATE KEY-----..." },
});

// Create a freeform secret
await unlocked.createSecret({
  name: "Misc",
  payload: { data: "any freeform content" },
});

// Update name/description and/or re-encrypt payload
await unlocked.updateSecret("secret-uuid", { name: "New Name" });
await unlocked.updateSecret("secret-uuid", {
  payload: { password: "new", username: "new" },
});

// Delete
await unlocked.deleteSecret("secret-uuid");
```

### Metadata (no unlock needed)

```typescript
const info    = await inkbox.vault.info();                                  // VaultInfo
const keys    = await inkbox.vault.listKeys();                              // VaultKey[]
const keys    = await inkbox.vault.listKeys({ keyType: "recovery" });       // filter by type
const secrets = await inkbox.vault.listSecrets();                           // VaultSecret[] (metadata only)
const secrets = await inkbox.vault.listSecrets({ secretType: "login" });    // filter by type
await inkbox.vault.deleteSecret("secret-uuid");                             // delete without unlocking
```

### Payload Types

| Type | Interface | Fields |
|------|-----------|--------|
| `login` | `LoginPayload` | `password`, `username?`, `email?`, `url?`, `notes?` |
| `api_key` | `APIKeyPayload` | `apiKey`, `endpoint?`, `notes?` |
| `key_pair` | `KeyPairPayload` | `accessKey`, `secretKey`, `endpoint?`, `notes?` |
| `ssh_key` | `SSHKeyPayload` | `privateKey`, `publicKey?`, `fingerprint?`, `passphrase?`, `notes?` |
| `other` | `OtherPayload` | `data` |

`secretType` is immutable after creation. To change it, delete and recreate.

### Agent Credentials (identity-scoped)

Agent-facing credential access — typed, identity-scoped. The vault stays as the admin surface; `identity.getCredentials()` is the agent runtime surface.

```typescript
import type { Credentials } from "@inkbox/sdk";

// Unlock the vault first (stores state on the client)
await inkbox.vault.unlock("my-Vault-key-01!");

const identity = await inkbox.getIdentity("support-bot");
const creds = await identity.getCredentials();

// Discovery — returns DecryptedVaultSecret[] with name/metadata
const allCreds = creds.list();
const logins   = creds.listLogins();
const apiKeys  = creds.listApiKeys();
const sshKeys  = creds.listSshKeys();
const keyPairs = creds.listKeyPairs();

// Access by UUID — returns typed payload directly
const login   = creds.getLogin("secret-uuid");    // → LoginPayload
const apiKey  = creds.getApiKey("secret-uuid");    // → APIKeyPayload
const sshKey  = creds.getSshKey("secret-uuid");    // → SSHKeyPayload
const keyPair = creds.getKeyPair("secret-uuid");   // → KeyPairPayload

// Generic access — returns DecryptedVaultSecret
const secret = creds.get("secret-uuid");
```

- Requires `inkbox.vault.unlock()` first — throws `InkboxError` if vault is not unlocked
- Results are filtered to secrets the identity has access to (via access rules)
- Cached after first call; call `identity.refresh()` to clear the cache
- `get*` throws `Error` if not found, `TypeError` if wrong secret type

## One-Time Passwords (TOTP)

TOTP secrets are stored inside `LoginPayload.totp` in the encrypted vault. Codes are generated client-side — no server call needed.

### From an agent identity (recommended)

```typescript
import { parseTotpUri } from "@inkbox/sdk";
import type { LoginPayload } from "@inkbox/sdk";

// Create a login with TOTP
const secret = await identity.createSecret({
  name: "GitHub",
  payload: {
    username: "user@example.com",
    password: "s3cret",
    totp: parseTotpUri("otpauth://totp/GitHub:user@example.com?secret=JBSWY3DPEHPK3PXP&issuer=GitHub"),
  } satisfies LoginPayload,
});

// Generate TOTP code
const code = await identity.getTotpCode(secret.id);
console.log(code.code);              // e.g. "482901"
console.log(code.secondsRemaining);  // e.g. 17

// Add/replace TOTP on existing login
await identity.setTotp(secretId, "otpauth://totp/...?secret=...");

// Remove TOTP
await identity.removeTotp(secretId);
```

### From the unlocked vault (admin-only)

```typescript
const unlocked = await inkbox.vault.unlock("my-Vault-key-01!");

// Same methods available on UnlockedVault
await unlocked.setTotp(secretId, totpConfigOrUri);
await unlocked.removeTotp(secretId);
const code = await unlocked.getTotpCode(secretId);
```

### TOTPCode fields

| Field | Type | Description |
|---|---|---|
| `code` | `string` | The OTP code (e.g. `"482901"`) |
| `periodStart` | `number` | Unix timestamp when the code became valid |
| `periodEnd` | `number` | Unix timestamp when the code expires |
| `secondsRemaining` | `number` | Seconds until expiry |

## Admin-only Resources

### Mailboxes (`inkbox.mailboxes`)

```typescript
const mailboxes = await inkbox.mailboxes.list();
const mailbox   = await inkbox.mailboxes.get("abc@inkboxmail.com");

// To rename, use `identity.update({ displayName: "New Name" })` —
// the mailbox PATCH endpoint hard-rejects `display_name` with a 422.
// To attach a webhook receiver, see "Webhooks" below.

// DEPRECATED channel path — the mail filter mode now lives on the identity.
// Prefer `identity.update({ mailFilterMode: "whitelist" })` (which does NOT
// return a change notice). This legacy mailbox flip still works and returns one:
const updated = await inkbox.mailboxes.update(mailbox.emailAddress, {
  filterMode: "whitelist",   // or "blacklist" — see FilterMode enum
});
if (updated.filterModeChangeNotice) {
  // Populated when filterMode actually changed.
  const n = updated.filterModeChangeNotice;
  console.log(n.redundantRuleCount, n.redundantRuleAction, n.newFilterMode);
}

// Mailbox responses now also carry mailbox.agentIdentityId when linked.
// `mailbox.sendingDomain` is the bare domain the mailbox sends from
// (platform default or a verified custom domain — see "Custom email domains" below).

// Storage (list / get / update all carry these):
console.log(mailbox.storageUsedBytes);   // bytes stored, e.g. 1288490188
console.log(mailbox.storageLimitBytes);  // plan cap, e.g. 2147483648 (2 GiB), or null
const usedGib = mailbox.storageUsedBytes / 1024 ** 3;  // caps are BINARY — GiB, not GB
// Over-cap sends throw StorageLimitExceededError (402) — see "Storage cap (402)".

const results = await inkbox.mailboxes.search(mailbox.emailAddress, { q: "invoice", limit: 20 });
// Mailboxes are deleted via the owning identity's cascade — there is no standalone delete:
//   await identity.delete();  // removes the mailbox + tunnel atomically (cascade)
```

### Custom email domains (`inkbox.domains`)

If your org has registered custom sending domains in the console, list them
and (admin-only) set the org default. New mailboxes inherit the org default
unless you pass `sendingDomainId` (standalone) or `sendingDomain` (identity).

```typescript
import { SendingDomainStatus } from "@inkbox/sdk";

const verified = await inkbox.domains.list({ status: SendingDomainStatus.VERIFIED });

// Admin-scoped API key only — non-admin keys get 403.
// Returns the bare new default domain name (or null when reverted to platform).
const newDefault = await inkbox.domains.setDefault("mail.acme.com");
// Pass the platform domain (e.g. "inkboxmail.com" in prod) to clear the org default.

// Identity create: pick by bare domain name (not id).
await inkbox.createIdentity("sales-bot", { sendingDomain: "mail.acme.com" });
// Force the platform default:
await inkbox.createIdentity("sales-bot-2", { sendingDomain: null });
// Standalone mailbox creation is gone — provision via createIdentity above.
```

### Phone Numbers (`inkbox.phoneNumbers`)

```typescript
const numbers = await inkbox.phoneNumbers.list();
const number  = await inkbox.phoneNumbers.get("phone-number-uuid");
const num     = await inkbox.phoneNumbers.provision({ agentHandle: "my-agent", type: "local", state: "NY" });  // local is the US/CA default; toll_free is rejected (422)
// Canadian local number instead (an identity holds one number); country defaults to "US":
// const num  = await inkbox.phoneNumbers.provision({ agentHandle: "my-agent", state: "ON", country: "CA" });
// UK (GB) or Australian (AU) mobile number. Needs a submitted verification profile, done by a
// signed-in user in the Inkbox Console under Phone → Compliance. The number starts with
// status "pending" and becomes "active" once review completes:
// const num  = await inkbox.phoneNumbers.provision({ agentHandle: "my-agent", country: "GB" });
// Read-only verification status (review_comments is always empty for API keys):
// const profile = await inkbox.regulatoryProfiles.get("GB");   // profile.status, profile.can_purchase

await inkbox.phoneNumbers.update(num.id, {
  incomingCallAction: "webhook",               // also auto_accept, auto_reject, hosted_agent, or forward
  incomingCallWebhookUrl: "https://...",
});
await inkbox.phoneNumbers.update(num.id, {
  incomingCallAction: "auto_accept",
  clientWebsocketUrl: "wss://...",
});
await inkbox.phoneNumbers.update(num.id, {
  incomingCallAction: "hosted_agent",          // no URL — Voice AI answers
});
await inkbox.phoneNumbers.update(num.id, {
  incomingCallAction: "forward",
  forwardingTargetType: "sip",
  forwardingSipUri: "sip:agent@voice.example.com",
});

const hits = await inkbox.phoneNumbers.searchTranscripts(num.id, { q: "refund", party: "remote", limit: 50 });
await inkbox.phoneNumbers.release(num.id);
```

Phone numbers carry the same `filterMode` / `agentIdentityId` / `filterModeChangeNotice` fields as mailboxes; flipping `filterMode` here is the **deprecated** channel path (admin-only; returns a change-notice when the value actually changed). Prefer `identity.update({ phoneFilterMode: "whitelist" })`, which sets the mode on the identity and does not return a change notice.

## Contact Rules

All mutation examples in this section require an admin API key. Exact-address allow/block choices override the email or phone mode. Without an exact choice, matching email domain entries apply in their corresponding mode, then the mode's default applies. Identity-level phone rules do not require a dedicated number. Releasing a number preserves permissions.

Allow/block lists are scoped to the **agent identity** (mirroring iMessage), addressed by `agentHandle`. The identity's `mailFilterMode` / `phoneFilterMode` decides whether each channel's rules act as a whitelist or blacklist. Mail matches by exact email or domain; phone matches by exact E.164 number. Returned rows are `MailIdentityContactRule` / `PhoneIdentityContactRule`, keyed by `rule.agentIdentityId` (not a mailbox/phone-number id).

```typescript
import {
  MailRuleAction, MailRuleMatchType, PhoneRuleAction, PhoneRuleMatchType,
  DuplicateContactRuleError,
} from "@inkbox/sdk";

const identity = await inkbox.getIdentity("sales-agent");

// Mail rules via the identity convenience methods.
const rule = await identity.createMailContactRule({
  action: MailRuleAction.ALLOW,          // or BLOCK
  matchType: MailRuleMatchType.DOMAIN,   // or EXACT_EMAIL
  matchTarget: "example.com",
});
await identity.listMailContactRules();
await identity.getMailContactRule(rule.id);
await identity.updateMailContactRule(rule.id, {
  action: MailRuleAction.ALLOW,
}); // admin-only
await identity.deleteMailContactRule(rule.id);                        // admin-only

// Phone rules — same shape, only matchType: "exact_number" is supported.
// Phone helpers require the identity to have a phone number (else InkboxError).
await identity.createPhoneContactRule({
  action: PhoneRuleAction.BLOCK,
  matchTarget: "+15551234567",
  matchType: PhoneRuleMatchType.EXACT_NUMBER,
});
await identity.listPhoneContactRules();

// Equivalent org-level resources, keyed by agentHandle, with an org-wide listAll:
await inkbox.mailIdentityContactRules.create("sales-agent", {
  action: MailRuleAction.ALLOW,
  matchType: MailRuleMatchType.DOMAIN,
  matchTarget: "example.com",
});
await inkbox.mailIdentityContactRules.list("sales-agent");
await inkbox.mailIdentityContactRules.listAll({ agentIdentityId: identity.id });  // admin-only, org-wide
await inkbox.phoneIdentityContactRules.listAll();                                 // admin-only, org-wide

// Duplicate (matchType, matchTarget) on the same identity throws 409:
try {
  await identity.createMailContactRule({
    action: MailRuleAction.ALLOW,
    matchType: MailRuleMatchType.DOMAIN,
    matchTarget: "example.com",
  });
} catch (e) {
  if (e instanceof DuplicateContactRuleError) {
    console.log(e.existingRuleId);   // id of the rule that already matched
  }
}
```

### Filter mode

The whitelist/blacklist mode lives on the identity. Flip it with `identity.update`
(admin-only). Unlike the deprecated channel update, this does **not** return a
`FilterModeChangeNotice`. `phoneFilterMode` requires the identity to have a phone
number (else a 422).

```typescript
await identity.update({ mailFilterMode: "whitelist", phoneFilterMode: "blacklist" });
console.log(identity.mailFilterMode, identity.phoneFilterMode);
```

### Deprecated: per-mailbox / per-number rules

The legacy per-mailbox `inkbox.mailContactRules` and per-number
`inkbox.phoneContactRules` resources still work but hit deprecated server routes
(Sunset 2026-08-31). Prefer the identity-keyed surface above.

```typescript
import {
  MailRuleAction,
  MailRuleMatchType,
  PhoneRuleAction,
  PhoneRuleMatchType,
} from "@inkbox/sdk";

// Deprecated — per-mailbox mail rule:
await inkbox.mailContactRules.create(mailbox.emailAddress, {
  action: MailRuleAction.ALLOW,
  matchType: MailRuleMatchType.DOMAIN,
  matchTarget: "example.com",
});
await inkbox.mailContactRules.listAll({ mailboxId: mailbox.id });
// Deprecated — per-number phone rule:
await inkbox.phoneContactRules.create(num.id, {
  action: PhoneRuleAction.BLOCK,
  matchType: PhoneRuleMatchType.EXACT_NUMBER,
  matchTarget: "+15551234567",
});
```

## Contacts

Shared address book with whole-group email/phone visibility and separate communication choices for each address. Phone covers SMS, calls, and iMessage. Profile and Memories do not grant communication access. Existing-contact identifier changes and suggestion absorption require admin credentials.

With an organization-wide admin key, call `await inkbox.contacts.links.list({ contactId })` to review one contact's cross-channel links. Omit the contact filter to review the organization. Pass `nextCursor` as `cursor` with the same filter for the next page. Select 1–200 approved rows from `items` into `reviewed`. Call `await inkbox.contacts.links.confirm(reviewed)` only after review. Keep each original version and review conflicts again before retrying. Confirmation can let a hosted agent use correspondence across addresses.

An admin contact update with `slackAccounts` replaces the entire list of associated Slack accounts. An empty list clears it.

With admin credentials, `inkbox.contacts.access.get(handle, contactId)` returns `email`/`phone` objects with `visible` and `contactable`, plus `profile` and `memories`. `.update(handle, contactId, { email: { visible: true, contactable: [] } })` gives View-only email access. A nonempty contactable list allows those current addresses and blocks the rest. Omitted fields are preserved; `profile: false` hides omitted or empty groups and omitted Memories, while explicit choices win. Visibility alone does not grant communication. The roster's optional `access` field has the same effective shape. The legacy `.access.list(contactId)` remains read-only metadata.

For atomic group-access creation, pass `permissions: { identityId, email: { visible: true, contactable: ["ada@example.com"] } }`, with the matching contact email. Use group objects or the older boolean maps, not both.

Use `inkbox.contacts.permissions.get(handle, contactId)` with admin credentials to read effective `emails` and `phones` boolean maps plus `profile` and `memories` booleans. Call `.update(handle, contactId, { emails: { "ada@example.com": true }, profile: true, memories: false })` to save explicit choices. Omitted fields and addresses stay unchanged; no revision is required.

For atomic creation, pass `permissions: { identityId, emails: { "ada@example.com": true }, profile: true, memories: false }` to `inkbox.contacts.create`, along with the matching contact email. All initial choices are saved with the contact.

Advanced policies remain under `inkbox.contacts.communicationPolicy`: `.get(contactId, identityId)` returns `addresses`, `effectiveVisibility`, `visibility`, and `revision`. `.replace(contactId, { expectedRevision, identityId, addresses: [{ kind: "email", value: "ada@example.com", action: "allow", expectedAction: "inherit" }] })` makes guarded edits; omitted `visibility` is preserved. `.preview(contactId, identityId)` and `.listForIdentity(handle)` return filtered saved views. Agent keys can list only their own view.

With admin credentials, `.listManagementForIdentity(handle, { q: "Jane", order: "name", limit: 20 })` includes hidden contacts and returns compact contact summaries, visibility settings, and effective access. Email/Phone results are `all`, `some`, `none`, or `no_identifiers`; Profile/Memories are booleans. Identity-owned communication rules have optional nullable `rule.contact` cards, filtered for the caller and without memories.

Merging requires an admin-scoped API key. Active memories have per-kind and
contact-wide limits. Delete a fact from each kind named by a merge error, or any
active fact when it names `total`, then retry. Untyped memories count toward the
total.

```typescript
import type { CreateContactOptions, ContactEmail, ContactPhone } from "@inkbox/sdk";

// CRUD
const contact = await inkbox.contacts.create({
  givenName: "Ada",
  familyName: "Lovelace",
  emails: [{ label: "work", value: "ada@example.com" }],
  phones: [{ label: "mobile", value: "+15551234567" }],
});
await inkbox.contacts.get(contact.id);
await inkbox.contacts.list({ q: "ada", order: "recent", reviewStatus: ["confirmed"] });
await inkbox.contacts.update(contact.id, { jobTitle: "Analyst" });
await inkbox.contacts.delete(contact.id);
await inkbox.contacts.bulkDelete(["contact-uuid-1", "contact-uuid-2"]);

// Reverse-lookup — exactly one filter required (else thrown before HTTP)
await inkbox.contacts.lookup({ email: "ada@example.com" });
await inkbox.contacts.lookup({ emailDomain: "example.com" });
await inkbox.contacts.lookup({ phone: "+15551234567" });
await inkbox.contacts.lookup({ emailContains: "ada" });
await inkbox.contacts.lookup({ phoneContains: "555" });

// Compatibility access information is read-only
await inkbox.contacts.access.list(contact.id);

// Facts, citations, correspondence, and duplicate merging
// fact.kind is "profile", "preference", or "context"; unlocked extracted
// context facts drop out of list() at fact.expiresAt. Locked facts stay active.
const facts = await inkbox.contacts.facts.list(contact.id);
await inkbox.contacts.facts.list(contact.id, { includeExpired: true });
const sourceUrl = facts[0]?.citations[0]?.sourceUrl;
if (sourceUrl) await inkbox.contacts.facts.resolveCitationUrl(sourceUrl);
// Hand-written facts never expire; create/update/delete are admin only.
// Any update makes a fact user-authored, clears expiry, and revives it. Content
// changes also remove confidence and citations; kind-only changes preserve them.
const fact = await inkbox.contacts.facts.create(contact.id, {
  content: "Prefers email over calls",
  kind: "preference",
});
await inkbox.contacts.facts.update(contact.id, fact.id, { kind: "profile" });
if (facts[0]) await inkbox.contacts.facts.delete(contact.id, facts[0].id);  // admin only
const history = await inkbox.contacts.correspondence.get(contact.id, {
  identityId: "identity-uuid",
  channels: ["email", "sms", "slack"],
});
const survivor = await inkbox.contacts.merge(contact.id, {
  losingContactIds: ["duplicate-contact-uuid"],
});

// vCards
const result = await inkbox.contacts.vcards.import(vcfText);  // bulk, ≤5 MiB, ≤1000 cards
console.log(result.createdIds);
for (const item of result.errors) {
  console.log(item.index, item.error);
}
for (const item of result.conflicts) {
  console.log(item.index, item.conflictingContactId);
}

const vcf = await inkbox.contacts.vcards.export(contact.id);  // vCard 4.0 string
const batch = await inkbox.contacts.vcards.exportMany(["contact-uuid-1", "contact-uuid-2"]);
console.log(batch.vcard);
```

`contacts.create` saves a matching suggested contact instead of failing: when an
email or phone in the request already belongs to an unreviewed contact, that
contact is confirmed and returned with its memories and existing identifiers.
Name fields are replaced; omitted non-name profile fields are preserved, and
supplied non-name fields are applied. This also works with agent-scoped API keys.
When the address belongs to a saved contact, to more than one contact, or is in
conflict, the call still fails with HTTP 409
`duplicate_contact_identifier`.

## Notes

Admin-only free-form notes with per-identity access grants. There is no wildcard for notes — grant identities explicitly.

```typescript
const note = await inkbox.notes.create({ body: "Customer prefers email follow-up.", title: "Ada" });
await inkbox.notes.get(note.id);
await inkbox.notes.list({ q: "email", identityId: "agent-uuid", order: "recent", limit: 50 });
await inkbox.notes.update(note.id, { body: "Updated body" });
await inkbox.notes.update(note.id, { title: null });   // clear title; body cannot be null
await inkbox.notes.delete(note.id);

// Access grants (admin + JWT only)
await inkbox.notes.access.list(note.id);
await inkbox.notes.access.grant(note.id, "agent-uuid");
await inkbox.notes.access.revoke(note.id, "agent-uuid");
```

## Whoami

```typescript
// Check the authenticated caller's identity
const info = await inkbox.whoami();
console.log(info.authType);        // "api_key" or "jwt"
console.log(info.organizationId);

if (info.authType === "api_key") {
  console.log(info.keyId, info.label);
}
```

Returns `WhoamiApiKeyResponse` (with `keyId`, `label`, `creatorType`, `authSubtype`, etc.) or `WhoamiJwtResponse` (with `email`, `orgRole`, etc.) — discriminated on `authType`.

For branching on API-key scope, compare against the exported constants:

```typescript
import {
  AUTH_SUBTYPE_API_KEY_ADMIN_SCOPED,
  AUTH_SUBTYPE_API_KEY_AGENT_SCOPED_CLAIMED,
  AUTH_SUBTYPE_API_KEY_AGENT_SCOPED_UNCLAIMED,
} from "@inkbox/sdk";

if (info.authType === "api_key" && info.authSubtype === AUTH_SUBTYPE_API_KEY_ADMIN_SCOPED) {
  // admin-only operations (filter_mode flips, rule updates/deletes, etc.)
}
```

## Tunnels

Bring a local Node process online at a public `https://{name}.inkboxwire.com` URL. Outbound HTTP/2 only — no inbound port to open. POSIX only; the data-plane runtime lives on a separate package subpath so the main `@inkbox/sdk` entry stays browser-safe.

```typescript
import { connect } from "@inkbox/sdk/tunnels/connect";

// Forward to a local URL (edge mode — Inkbox terminates TLS at the edge)
const listener = await connect(inkbox, {
  name: "my-app",
  forwardTo: "http://127.0.0.1:8080",
});
console.log(listener.publicUrl);    // https://my-app.inkboxwire.com
console.log(listener.status, listener.isConnected, listener.lastConnectedAt);
await listener.wait();              // until SIGINT/SIGTERM

// In-process Fetch-API HTTP handler
import type { InkboxHandler } from "@inkbox/sdk/tunnels/connect";

const handler: InkboxHandler = async (req, ctx) => {
  return new Response("hi", { headers: { "content-type": "text/plain" } });
};
await connect(inkbox, { name: "my-app", handler });

// In-process WebSocket handler (HTTP path still required)
import type { InkboxWsHandler } from "@inkbox/sdk/tunnels/connect";

const wsHandler: InkboxWsHandler = async (ws) => {
  await ws.accept();
  for await (const msg of ws) {
    await ws.send(typeof msg === "string" ? `echo: ${msg}` : msg);
  }
};
await connect(inkbox, { name: "my-app", handler, wsHandler });

// Passthrough TLS (SDK terminates; cert auto-signed via the control plane)
// Set tls_mode when you create the identity — it's fixed at create time.
await inkbox.createIdentity("my-app", { tunnel: { tlsMode: "passthrough" } });
await connect(inkbox, {
  name: "my-app",
  forwardTo: "http://127.0.0.1:8080",
});
```

Tunnels are provisioned atomically by `inkbox.createIdentity(...)`. An identity without one (for example, created with `hosted: true`) gets an edge tunnel from `await inkbox.identities.createTunnel("my-app")`; it returns `409 tunnel_exists` if one is already there. There is no `delete` / `restore` / `rotateSecret` surface.

In SDK 0.7.61 and later, `await connect(inkbox, options)` starts the tunnel
in the background. Check `listener.isConnected` for readiness.
`await listener.wait()` and `await listener.serveForever()` join the running
tunnel. Call `await listener.close()` on shutdown. Set `autoStart: false` to
defer startup until you wait or serve, which is the default on older versions.

`listener.status` is `idle`, `connecting`, `connected`, `reconnecting`,
`closed`, or `superseded`. `listener.isConnected` is local runtime liveness;
`listener.lastConnectedAt` remains set while reconnecting. `listener.tunnel`
remains the bootstrap resource snapshot. `serveForever()` and `wait()` both
reject on terminal failures, so attach a rejection handler to a fire-and-forget
`serveForever()` call.

In-process WebSocket handlers receive `WsServerDraining` (`4500`) for planned
drain and `WsConnectionLost` (`1011`) for cold connection loss. Both extend
`WsClosed` and advise reconnection.

Reads + edit:

```typescript
await inkbox.tunnels.list();
await inkbox.tunnels.get("tunnel-uuid");
await inkbox.tunnels.update("tunnel-uuid", {
  metadata: { team: "gtm" },
});
// Passthrough only:
await inkbox.tunnels.signCsr("tunnel-uuid", { csrPem });
```

Data-plane auth uses the same `apiKey` the `Inkbox` client was constructed with — admin-scoped or identity-scoped (matching the tunnel's identity). Mint a per-agent identity-scoped key via `inkbox.apiKeys.create({ scopedIdentityId })`. Selected `connect()` options: `poolSize` (1–32), `stateDir` (default `~/.inkbox/tunnels/{name}`), `onStatus` callback, `allowRemoteForwarding: false` (loopback-only allowlist), `forwardToVerifyTls: true`, `forwardToCaBundle`. In passthrough mode the state dir holds the per-tunnel private key — treat it like an SSH key dir.

For full options, lifecycle notes, and Python examples, see `skills/inkbox-tunnels/SKILL.md`.

## Webhooks & Signature Verification

**Availability:** Mixed-event identity subscriptions and explicit identity-wide list scope
require SDK/CLI **0.7.8 or later** and `GET /webhooks/catalog` returning
`supports_identity_subscriptions: true`. Until then, use separate mail, text, and
identity-event subscriptions with their existing mailbox, phone, and identity selectors;
omit the scope option. The examples in this section that combine families or create
mail/text subscriptions by identity assume that capability is available. Explicit
identity scope fails clearly when the capability is missing; it does not fall back to
a partial list.


Webhooks are configured directly on the mailbox or phone number — no separate registration.

```typescript
import {
  verifyWebhook,
  MailWebhookPayload, TextWebhookPayload, PhoneIncomingCallWebhookPayload,
} from "@inkbox/sdk";

// Each agent identity has its own webhook signing key. Create/rotate it
// (plaintext returned once — save it), or read its status:
const key = await identity.createSigningKey();                 // → SigningKey
const status = await identity.getSigningKeyStatus();           // → SigningKeyStatus { configured, createdAt }
// Org-level resource, keyed by agentHandle:
const key2 = await inkbox.signingKeys.createOrRotate("sales-agent");
const status2 = await inkbox.signingKeys.getStatus("sales-agent");
// DEPRECATED: org-level inkbox.createSigningKey() — with an agent-scoped key it
// still rotates that identity's key; with an admin key the server returns 409.

// Verify, then parse + discriminate
const valid = verifyWebhook({
  payload: req.body,                                           // Buffer or string
  headers: req.headers as Record<string, string>,
  secret: "whsec_...",
});
if (!valid) return res.status(403).end();
const payload = JSON.parse(req.body.toString()) as TextWebhookPayload;
if (payload.event_type === "text.delivery_failed") {
  console.error(payload.data.text_message.error_code, payload.data.text_message.error_detail);
}
```

Headers checked: `x-inkbox-signature`, `x-inkbox-request-id`, `x-inkbox-timestamp`.
Algorithm: HMAC-SHA256 over `"{requestId}.{timestamp}.{body}"`.

**Event taxonomy:**

Use `inkbox.webhooks.subscriptions.list({ agentIdentityId: identity.id, scope: "identity" })` to list every notification family, including mixed subscriptions. Omitting scope preserves the legacy single-family views.

- **Mail** (envelope, fire-and-forget) — `message.received`, `message.sent`, `message.forwarded`, `message.delivered`, `message.bounced`, `message.failed`. Subscribe via `inkbox.webhooks.subscriptions.create({ agentIdentityId, url, eventTypes })`. On `message.received`, `data.message` includes the plain-text `body` (whole under a size cap, else a prefix with `body_truncated: true` / `body_state: "truncated"`); when truncated, hydrate with `inkbox.messages.get(message.email_address, message.id)` — use `id` (row id), not `message_id` (RFC 5322 header). Present-with-`null` on the other events, absent on pre-feature payloads.
- **Text** (envelope, fire-and-forget) — `text.received`, `text.sent`, `text.delivered`, `text.delivery_failed`, `text.delivery_unconfirmed`. Subscribe via `inkbox.webhooks.subscriptions.create({ agentIdentityId, url, eventTypes })`. The text-message body carries `delivery_status` as an outbound message-level rollup; 1:1 traffic also hoists `error_code`, `error_detail`, `sent_at`, `delivered_at`, and `failed_at`. On group outbound those legacy detail fields are `null` and per-recipient state lives in `recipients[]`.
- **iMessage** (envelope, fire-and-forget) — `imessage.received`, `imessage.reaction_received`, plus the outbound delivery lifecycle `imessage.sent`, `imessage.delivered`, `imessage.delivery_failed` (declined/error; details on the message object). Subscribe via `inkbox.webhooks.subscriptions.create({ agentIdentityId, url, eventTypes })` — owned by the **agent identity**, not the number. `data.message` is populated on `imessage.received` and the three delivery-lifecycle events; `data.reaction` on `imessage.reaction_received`. Fan-out only happens while the identity is active and `imessageEnabled`; contact-rule-blocked traffic is never delivered.
- **Call lifecycle** (envelope, fire-and-forget + replayable) — `call.ended`, owned by the **agent identity** (like iMessage). Subscribe via `inkbox.webhooks.subscriptions.create({ agentIdentityId, url, eventTypes: ["call.ended"] })`. `CallEndedWebhookPayload.data` carries the `call` (`WebhookPhoneCall`, with derived `duration_seconds`), resolved `contacts` / `agent_identities`, an always-present `transcript_url` (authoritative verbatim, fetch with an admin API key), and an inline `transcript` block (`WebhookCallTranscript`, middle-cut/abridged) present when the platform captured a transcript for the call, otherwise `null` — discriminate a turn from the abridgment marker on `"marker" in entry`. Voice AI call fields (all optional so pre-Voice AI payloads parse): `data.call` carries `mode` / `reason`; `data` carries `outcome` (`"completed" | "no_answer" | "declined" | "failed"`, `null` iff `mode` is `client_websocket`) and `post_call_action_items` (open items only, seq-ascending, mirroring `PhoneCall.postCallActionItems`). Voice AI calls fire `call.ended` on **every** terminal state (including never-connected ones like `no_answer`), not just connected calls. These events can share one subscription with mail, text and A2A notifications.
- **Inbound call** (flat, synchronous) — `PhoneIncomingCallWebhookPayload` on a phone number's `incomingCallWebhookUrl`. Not subscribable; the URL stays on the phone-number resource because the response (`action: "answer" | "reject"` + optional `clientWebsocketUrl`) decides the call's fate. Non-200, invalid bodies, and timeouts are treated as "decline routing" by Inkbox. (Contrast `call.ended` above, which is the replayable post-call fan-out.)

**Subscription resource:** `inkbox.webhooks.subscriptions.{list,get,create,update,delete}`. One identity owns each subscription, and its nonempty distinct event selection may combine all notification families even without configured channels. Multiple destinations are supported; overlapping events at the same identity and URL conflict. Use the identity selector; legacy mailbox/phone selectors remain mutually exclusive and resolve to the owning identity. PATCH replaces the full event list. The API validates exact catalog names; the SDK validates event prefixes and excludes `phone.incoming_call`.

`create(...)` returns a `WebhookSubscriptionCreateResponse`. The **first** subscription created for an identity that has no signing key yet carries that identity's `signingKey` **once** (otherwise `null`) — capture it then, it cannot be retrieved again. Every subscription (read or created) also carries `ownerIdentityId`, the resolved owning agent identity.

```typescript
const created = await inkbox.webhooks.subscriptions.create({
  mailboxId: mailbox.id, url: "https://example.com/hook", eventTypes: ["message.received"],
});
console.log(created.ownerIdentityId);
if (created.signingKey) saveSecret(created.signingKey);   // populated once if the identity had no key yet
```

**Conversation context:** opt a mail, text, or iMessage subscription into per-class history on **received** events (`message.received`, `text.received`, `imessage.received`) with `contextConfig` — `email` / `texts` / `calls`, each `{ mode: "count", count: N }` (1..50) or `{ mode: "window", hours: H }` (1..168). Other event types, including A2A, ignore this configuration. On `update` it is tri-state: omit = unchanged, `null` = clear, object = replace. Received-event payloads then carry an optional `payload.data.context` keyed by class; optional fields are absent, not `null`, so guard with `?.`. A skipped class ships `items: []` plus a `skipped` reason; call transcript entries are turns or an abridgment marker, discriminated on `"marker" in entry`. Config types `WebhookContextConfig` / `WebhookContextClassConfig` and payload types `WebhookContext` / `WebhookContextBlock` / `WebhookTranscriptEntry` (and the item types) are exported from `@inkbox/sdk`.

```typescript
await inkbox.webhooks.subscriptions.create({
  mailboxId: mailbox.id, url: "https://example.com/hook",
  eventTypes: ["message.received"],
  contextConfig: { email: { mode: "count", count: 10 } },
});
await inkbox.webhooks.subscriptions.update(created.id, { scope: "identity", contextConfig: null });  // clear
```

**Delivery auth token:** for endpoints that require their own `Authorization` header, pass `authToken` on `create` / `update` — every delivery (and replay) then carries `Authorization: Bearer <token>` alongside the signature headers. Reads return the stored token as `authToken` (`null` when unset) plus the boolean `hasAuthToken` flag; both default to unset on servers that predate the fields. On `update` it is tri-state: omit = unchanged, `null` = clear, string = replace.

**Mail contact / identity resolution:** `data.contacts` and `data.agent_identities` are lists of `{ bucket, address, id, ... }` entries (always present, possibly empty). Inbound events resolve `from` + every `cc`; outbound events resolve every `to` + `cc` + `bcc`. Pair entries to the source field by `(bucket, address)`. Contact entries carry active memory text newest-first in `memories`; use `match.memories ?? []` for older replays. Outbound payloads also carry `data.message.bcc_addresses` (`null` on inbound, since BCC is not visible to recipients).

**Phone/text contact / identity resolution:** `data.contacts` (text) and top-level `contacts` (inbound call) are lists of `{ id, name, memories }` matches; `memories` contains active memory text newest-first. `data.agent_identities` mirrors contacts for matched agent identities but does not carry memories. Scoped to the identity that owns the receiving phone number; both default to `[]` when nothing matches. Group text events carry per-recipient delivery rows in `data.text_message.recipients`; **outbound group lifecycle** events name the event target in `data.recipient_phone_number` (one webhook per recipient leg). Inbound and outbound 1:1 events leave `data.recipient_phone_number` as `null` — the singular peer is already in `data.text_message.remote_phone_number` (inbound) or `data.text_message.recipients[0]` (outbound 1:1).

Exported wire types: `MailWebhookPayload`, `TextWebhookPayload`, `IMessageWebhookPayload`, `PhoneIncomingCallWebhookPayload`, `WebhookContact`, `WebhookAgentIdentity`, `WebhookMailContact`, `WebhookMailAgentIdentity`, `RawTextMessageRecipient`, the conversation-context shapes (`WebhookContext`, `WebhookContextBlock`, `WebhookTranscriptEntry`, and item types), plus event-type string unions (`MailWebhookEventType`, `TextWebhookEventType`, `IMessageWebhookEventType`) and wire enums (`MessageStatus`, `CallStatusWire`, `HangupReasonWire`, `SmsDeliveryStatusWire`, etc.). All fields are snake_case to match the raw JSON body.

## Hosted Agent URL & Inbound Sources

```typescript
const identity = await inkbox.createIdentity("my-agent", { hosted: true }); // no tunnel; identity.tunnel is null
const ids = inkbox.identities;
// Enable hosting, then wait for the machine before using ports or inbound sources.
let hosting = await ids.updateHosting("my-agent", {
  expectedGeneration: (await ids.getHosting("my-agent")).generation, harness: "codex",
});
while (hosting.state === "provisioning") {
  await new Promise((r) => setTimeout(r, 5000));
  hosting = await ids.getHosting("my-agent");
}
if (hosting.state !== "ready") throw new Error(hosting.lastError ?? hosting.state);
hosting.url;                                                   // agent's public URL

const ports = await ids.getHostingPorts("my-agent");           // url, defaultPort, version, ports[{ port, public, url }]
// Pass the version you read; a concurrent edit returns 409 stale_version (re-read and retry).
await ids.updateHostingPorts("my-agent", {
  version: ports.version, defaultPort: 3000, ports: [{ port: 3000, public: false }, { port: 8080, public: true }],
});
await ids.rotateHostingPortToken("my-agent", 3000);            // old tokenUrl stops working
```

Private ports are reachable through `tokenUrl` (treat it as a secret; only `updateHostingPorts` responses that issue a token and `rotateHostingPortToken` include it) or with an Inkbox API key that has access to the agent; an API key reaches any port, listed or not.
Inbound sources give a hosted identity public URLs for third-party webhooks.
Each request is optionally signature-checked, then delivered to the agent as
an `inbound.received` event (`InboundReceivedWebhookPayload`; the body is untrusted).

```typescript
const src = await inkbox.inbound.createSource("my-agent", {
  name: "payments",
  signature: { // Stripe-style: Stripe-Signature: t=<unix>,v1=<hex HMAC of "<t>.<body>">
    secret: signingSecret, header: "Stripe-Signature", format: "list", formatValue: "v1",
    signedContent: "{timestamp}.{body}", timestampFrom: "list", timestampValue: "t", maxAgeSeconds: 300,
  },
  handler: { type: "agent", instructions: "Reconcile the payment." }, // or { type: "script", command: "./handle.sh" }
});
console.log(src.url);                                         // give this to the sender
await inkbox.inbound.updateSource("my-agent", src.id, { signature: null }); // omit = unchanged, null = remove check
await inkbox.inbound.rotateSource("my-agent", src.id);        // new URL; old URL stops accepting
const page = await inkbox.inbound.listEvents("my-agent", src.id, { limit: 20 }); // page.events, page.nextCursor
const event = await inkbox.inbound.getEvent("my-agent", src.id, page.events[0].id); // includes event.request
await inkbox.inbound.replayEvent("my-agent", src.id, event.id);
```

Signature settings are one generic HMAC check: `header` (required), `secretEncoding` (`text`/`base64`; base64 ignores a leading `whsec_`), `format` (`whole`/`prefix`/`list`) with `formatValue` (prefix such as `sha256=` or list key such as `v1`), `algorithm` (`sha256`/`sha1`/`sha512`), `encoding` (`hex`/`base64`), `signedContent` (must include `{body}`; may use `{timestamp}`, `{header:Name}` and fixed text), `timestampFrom` (`none`/`header`/`list`) with `timestampValue`, and `maxAgeSeconds`. Secrets are never returned. Test settings without saving: `inkbox.inbound.checkSignature("my-agent", { signature, headers, body })` or `{ sourceId: src.id, ... }`; returns `verified` and `reason`.

Use the latest `expectedGeneration` and omit unrelated settings. Set `idleStopEnabled` to true and `idleTimeoutSeconds` to 180 for three minutes. API key reads hide selected connections and report `ephemeralAvailable` as false. Verify availability with the owner and compare selected events with `ephemeralTriggerEvents` before requesting `executionMode: "ephemeral"`. Read recent executions with an admin API key using `ids.listHostingExecutions(handle)`.

Keep the existing execution mode unless the owner requests a switch. Review external MCP connections first. Scheduled runs and Inbound webhook handlers always run on the owner's persistent computer with full owner permissions, even in Ephemeral mode. Only accept webhooks from trusted sources. Isolated correspondence cannot create, change or run schedules or webhooks. Third-party tools can provide access beyond Inkbox. Owner files stay on the persistent computer. Temporary files disappear when the session ends, and warm time is billable for up to three idle minutes.

Hosted agents sleep after `idleTimeoutSeconds` of inactivity (60, 180, 300, 900, 1800 or 3600) or stay always on with `idleStopEnabled: false`. An always-on agent still stops when the organization's usage allowance or spending limit runs out.

The identity's `urlManagement` decides who may change its public URLs (ports, their public flag, default port and tokens, on every computer it owns) and its inbound URLs: `"agent"` (default) or `"owner_only"`. Only an admin API key or a console user can set it (`await identity.update({ urlManagement: "owner_only" })`). Agent-key URL changes on an `owner_only` identity throw `UrlManagementOwnerOnlyError` (403).

## Computers

Every computer belongs to one agent identity and counts against the organization's computer limit. An agent API key creates computers for itself; an organization key names the owner with `identityId`. Plain computers run until stopped; they have no idle timer. Mutating calls take an optional idempotency key (a new one is generated when omitted); reuse a key to retry the same request safely. Responses use the API's snake_case fields.

```typescript
const computers = inkbox.computers;
const template = (await computers.templates()).items.find((t) => t.harness === null)!.id;
const shape = (await computers.shapes()).items.find((s) => s.available)!.id;
const { machine } = await computers.create({ name: "build-box", templateId: template, shapeId: shape });
while ((await computers.get(machine.id)).observed !== "stopped") {  // created stopped once allocated
  await new Promise((r) => setTimeout(r, 2000));
}
await computers.start(machine.id);
while ((await computers.get(machine.id)).observed !== "running") {
  await new Promise((r) => setTimeout(r, 2000));
}

const result = await computers.exec(machine.id, "uname -a && ls /", { timeoutSeconds: 60 }); // waits for the command
result.exit_code; result.stdout; result.stderr;                                              // also state, *_truncated
await computers.exec(machine.id, ["/usr/bin/env", "python3", "-V"], { cwd: "/tmp", env: { LANG: "C.UTF-8" } });

await computers.writeFile(machine.id, "/tmp/notes.txt", "hello\n"); // up to 5 MB; waits for the write
const data = await computers.readFile(machine.id, "/tmp/notes.txt"); // Uint8Array

const current = await computers.get(machine.id);
await computers.update(machine.id, { expectedVersion: current.version, name: "renamed" });
await computers.update(machine.id, {
  expectedPortsVersion: current.ports_version, ports: [{ port: 8080, public: false }], defaultPort: 8080,
}); // private ports return a token once
await computers.stop(machine.id);
await computers.start(machine.id);
await computers.list();                                              // an agent key sees only its own computers
await computers.delete(machine.id);
```

A string command runs through `/bin/sh -c`; an array is an argv whose first item is an absolute path. `exec`, `readFile` and `writeFile` need a running computer (409 otherwise). A failed start returns `state === "failed"`; an uncertain dispatch returns `"outcome_unknown"`, since the command may have run. Hosted agents' computers cannot be forked or deleted here (409 `hosted_computer`); remove hosting to delete one.

Fork a stopped computer (owner agent key or organization key). The fork has the same owner, counts against the limit, and starts quarantined until you activate it:

```typescript
const wait = () => new Promise((r) => setTimeout(r, 2000));
const src = await computers.get(machine.id);                       // must be stopped
const snap = await computers.createSnapshot(src.id, { expectedVersion: src.version });
while (["queued", "dispatching"].includes((await computers.operation(snap.operation_id)).state)) await wait();
// then check snapshots(src.id) shows it "ready"
const fork = await computers.fork(src.id, {
  snapshotId: snap.snapshot_id, name: "build-box-copy", expectedVersion: (await computers.get(src.id)).version,
});
let child = await computers.get(fork.machine_id);
while (child.observed !== "quarantined" || !child.activation_generation) {
  await wait();
  child = await computers.get(fork.machine_id);
}
let act;
while (!act) {                                                     // 409 for a few seconds while the copy finishes
  try {
    act = await computers.activate(child.id, { generation: child.activation_generation!, expectedVersion: child.version });
  } catch (e) {
    if (!(e instanceof InkboxAPIError) || e.statusCode !== 409) throw e;
    await new Promise((r) => setTimeout(r, 1000));
  }
}
while (["queued", "dispatching"].includes((await computers.operation(act.operation_id)).state)) await wait();
await computers.start(child.id);                                   // activation leaves it stopped
```

Activation acknowledges that files from the source, including any secrets, were copied as they were.

Lifecycle webhooks (`computer.created`, `started`, `stopped`, `paused`, `resumed`, `failed`, `deleted`) go to the owning agent's subscriptions as `ComputerWebhookPayload`: `{ id, event_type, timestamp, data: { computer_id, identity_id, agent_handle, state } }`. `data.failure_category` is present only on `computer.failed`. Hosted agents can use these as trigger events.

## Error Handling

```typescript
import {
  InkboxAPIError,
  DuplicateContactRuleError,
  RedundantContactAccessGrantError,
  StorageLimitExceededError,
} from "@inkbox/sdk";

try {
  const identity = await inkbox.getIdentity("unknown");
} catch (e) {
  if (e instanceof InkboxAPIError) {
    console.log(e.statusCode);   // HTTP status (e.g. 404)
    console.log(e.detail);       // string for legacy errors, object for structured ones
    console.log(e.agentSupport); // Support Agent instructions, or null
  }
}
```

`InkboxAPIError.detail` is typed as `InkboxAPIErrorDetail` — either a string or a structured object. Catch the narrower subclasses when you need the parsed fields:

- `DuplicateContactRuleError` — 409 when creating a contact rule with an already-taken `(matchType, matchTarget)` on the same resource. Exposes `.existingRuleId: string`.
- `RedundantContactAccessGrantError` — 409 when an identity-viewer grant is redundant (e.g. a specific viewer on top of an active wildcard). Exposes `.error` and `.detailMessage`.
- `UrlManagementOwnerOnlyError`: 403 when an agent key changes a public or inbound URL on an identity whose `urlManagement` is `"owner_only"`.
- `StorageLimitExceededError` — 402 when a send / reply-all / forward would push the mailbox past its plan storage cap. Exposes `.message` (also as `.detailMessage`), `.upgradeUrl`, and `.limitBytes`. Delete messages or threads to free space (immediate), or upgrade. A `402` whose `detail` is a plain string stays a plain `InkboxAPIError`.

## Key Conventions

- All method and property names are **camelCase**
- `iterEmails()` / `iterUnreadEmails()` return `AsyncGenerator<Message>` — use `for await...of`
- `listCalls()` returns `Promise<PhoneCall[]>` — offset pagination, not a generator
- To clear a nullable field (e.g. webhook URL), pass `field: null`
- No context manager needed — `new Inkbox({...})` is all that's required
- All methods are `async` and return Promises — always `await` them

Use `subscriptions.update(sub.id, { scope: "identity", eventTypes })` to replace the selected events and `subscriptions.delete(sub.id, { scope: "identity" })` to remove the subscription. Delivery rows expose `replayable` and `replayUnavailableReason` while retaining their original `webhookSubscriptionId`.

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

## Message retries

Send methods generate a key and preserve it during bounded request retries.
Application workflows spanning calls can supply `idempotencyKey` and reuse the
exact input. A replay returns the original response, while normal message reads
show current delivery status. Request retries do not guarantee delivery retries.
Recover a failed send's key with the public `getMessageRequestKey(error)` helper.
Use `inkbox.messageSends.lookup(...)` or `lookupEmail(...)` to recover a lost ID.
An unavailable result does not mean the original message was never sent.

## Slack

In 0.7.14+, `client.slack.contactRules` manages directional person and workspace rules.
Use `slackFilterMode` or separate `slackInboundFilterMode` /
`slackOutboundFilterMode` identity updates for defaults. `importContacts` reads
one page per call; follow its cursor. Rule writes,
default changes and import require an organization admin key. Claimed
agent keys can read their own rules. Import never grants messaging or Companion access.

See the [Slack API and onboarding guide](https://github.com/inkbox-ai/inkbox/blob/main/sdk/typescript/README.md#slack) for implemented SDK/CLI methods.
Use an existing identity. Select a workspace explicitly for live reads and mutations.
Organization-member sessions, organization admin API keys, and claimed agent keys can
save and list setup workspaces in their organization. Claimed agent keys can prepare
and install only their own identity’s app; organization credentials can select an
identity in their organization. Installation availability does not imply preparation
is ready. Save both app-configuration tokens for the target workspace, then prepare
the identity’s app using that saved provisioning-workspace UUID.
Use `save_provisioning_workspace` / `saveProvisioningWorkspace` or CLI
`slack provisioning-workspace save --credentials-file <path>` (use `-` for stdin).
Reuse safe metadata from `list_provisioning_workspaces` / `listProvisioningWorkspaces`.
Tokens are write-only; never put them in command arguments or output.
Pass the saved ID to `start_setup` (Python/Rust), `startSetup` (TypeScript), or
`slack setup start --provisioning-workspace-id <uuid>`.
Poll connection reads until `setup.status` is `ready`, with a bounded wait and a few
seconds between reads. For `needs_credentials`, select a saved workspace or save valid configuration credentials.
Do not blindly retry an unknown setup outcome. Start installation only when ready.
Open the returned URL in a browser; treat the full URL as a secret. After approval,
list connections again to confirm the expected workspace is connected. The app is
bound to its chosen workspace; no client-invitation workflow is supported.
Join accessible
public channels or invite the agent to selected private channels. Slack Connect is
supported when the selected connection has access.

**App removal (0.7.23+).** For user-requested app removal, use an organization admin API key;
claimed agent keys cannot remove apps or read removal status. Removal is not the
default repair for a reauthorization error. Read the connection list and check
`application_created` / `applicationCreated` before using its application generation.
Generate a fresh request UUID once and save it with that generation before removal;
retry uncertain requests with those same values, not a newly read generation.
The removal operation ID equals its saved request UUID.

Use `adminClient` authenticated with an organization admin key:

```typescript
const current = await adminClient.slack.listConnections(identityId);
if (!current.applicationCreated || current.applicationGeneration == null) {
  throw new Error("No Slack app is available to remove");
}
const generation = current.applicationGeneration;
const requestId = crypto.randomUUID(); // Save both values before removal; reuse them on retries.
const removed = await adminClient.slack.removeApplication(identityId, {
  expectedApplicationGeneration: generation, requestId,
});
const status = await adminClient.slack.getApplicationRemoval(removed.operationId);
```

Poll the saved operation ID every few seconds with a bounded wait while deletion
is `pending`, including when the error is `credentials_busy`. `failed` and `unknown`
are terminal; replay does not retry deletion. Removal always attempts permanent
Slack-side deletion, but credential errors or timeouts do not prove the app is gone.
If needed, check and delete the original app in Slack with its original creator.
Removal never prepares another app. Previous connection history becomes unavailable;
the Inkbox identity, other channels, and memory are unchanged. For a fresh app, select
the intended saved workspace-and-creator record (or save another token pair), start
setup explicitly, wait until ready, authorize installation, and invite the new bot
back to channels. A retained non-null app generation does not mean an app exists.

Use explicit connection IDs and stable caller-provided idempotency keys for sends and
utility mutations (reactions, pins, own-message edits/deletions, join/leave, uploads,
and native processing status). Poll sends only while sending and operations only while
in_progress. Unknown is terminal uncertainty and must not be blindly repeated.
Recover lost send responses with `get_action_by_key` / `getActionByKey` or CLI
`slack action get-by-key --connection-id <uuid> --idempotency-key <key>`.
A 404 does not prove no send occurred; never use missing lookup data to justify a
new key. Fresh failed rate-limited sends may include `retry_after` / `retryAfter`
seconds; honor that delay before a deliberate new attempt. Stored action reads and
same-key replays do not retain this hint. A recorded terminal action is never resent
by replaying its key. Send
and utility keys use independent per-connection namespaces; utilities emit no outcome
webhook, so read their status through operation lookup. Inspect
capabilities for missing scopes; native processing support remains workspace-dependent.
General file uploads accept standard base64 for 1 byte..10 MiB (CLI: a local --file).

Retained history is separate from bounded live reads and webhook diagnostics. Capture
is automatic for observed messages in accessible conversations, with no time-based
retention limit. Organization-member sessions and organization admin API keys can
disconnect connections, set retention, or purge retained history; claimed agent keys
cannot. Purging history does not stop capture. Omitted retention resets to no time limit.
For search, start with `client.slack.searchMessages({ q: "release notes" })` across the identity's workspace connections.
Do not loop over connections or require a connection ID for a general search.
Agent credentials infer the identity; other credentials require an explicit identity.
Use a connection filter only to narrow the search. Results include connection IDs.
Use plain English keywords, ranked by relevance then recency; not Slack query
operators or semantic search. Attachment bodies are not indexed. Follow the returned
cursor with the same filters even for short or empty pages, until no cursor remains.
Search errors are not evidence of no matches.
Use archive listing, bounded backfill/restart, and coverage; do not infer complete workspace/thread history
from one page or a completed channel import. Purge deletes retained history without stopping new capture. Archive reads require current connection/conversation access.
In 0.7.15+, use `listArchivedMessages(connectionId, { rootsOnly: true, include: ["conversation", "sender", "reactions", "files"] })` for a main timeline with cached display context.
Use `listCachedEmoji`, `downloadCachedMedia`, and `downloadFilePreview` for cached media. Follow emoji cursors explicitly and inspect directory status;
missing permissions or pending synchronization can leave an empty incomplete page.
Unknown reaction/thread counts are not zero, and known reaction counts do not imply complete actor lists.
Omit the roots-only option when reading a selected thread. Expansions do not apply to ranked search.
Keep caches separate by connection and invalidate them when its generation changes. Never forward
Inkbox credentials to fallback image URLs. Current message and file access checks still apply.

Slack webhooks select incoming messages with `slack.dm_received`,
`slack.group_dm_received`, `slack.channel_message_received`, `slack.mention_received`,
and `slack.thread_reply_received`. Overlapping selections produce one logical delivery per subscription,
choosing the first selected match in mention, thread, DM, group DM, channel priority.
Subscriptions cover all accessible conversations across connected workspaces.
There are no Slack-specific filters. Context applies only to received mail, text,
and iMessage events; Slack historical delivery replay is unsupported. The runtime owns attention rules,
watched threads, and its own memory. Webhook delivery order is not guaranteed.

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

## WhatsApp dedicated and shared numbers

In 0.7.70+, iMessage and WhatsApp records can show `localNumber` and
`lineType`. These are not send selectors. An assignment on an Inkbox shared number
can show a number even when `assignedNumber` is null. Calls use
`localPhoneNumber` with `lineType`; keep using `origin` for call routing.
Webhook fields use snake_case and may be missing on older deliveries.

WhatsApp never starts a conversation by default: the agent replies after the
recipient messages first. Shared numbers never start conversations; dedicated
numbers can only with approval for your organization. Until the recipient writes,
sends fail with `409 whatsapp_awaiting_inbound`; wait for their message instead
of retrying or switching channels. A dedicated WhatsApp number can match the
agent's iMessage number or be different; an iMessage number is not required.
For an agent without a dedicated number, the WhatsApp resource's `connect` /
`inkbox whatsapp connect` reserves an organization shared number for one
recipient and sends nothing: give the recipient the returned number. Connect and disconnect need a fresh UUID idempotency key per action. Use a new key for each new connect or disconnect; reuse a key only to retry that same request. Sending through a shared number to a recipient the agent is not connected to returns `403 whatsapp_access_required`; key errors are `invalid_idempotency_key`, `idempotency_key_reused`, `idempotency_in_progress` (retry with the same key), and `result_unavailable` (check connections first). Pass the
recipient number when uploading media for a shared-number reply. People can also
text the router number (`get_triage_number` / `getTriageNumber` / `inkbox whatsapp triage-number`).
Read fresh WhatsApp channel status;
do not attempt self-service enablement or substitute SMS/iMessage. If unavailable,
point the user to Request Access in the console. Direct conversations, existing groups, native quotes, and whole-message reactions are
supported; groups work on dedicated numbers and, through a group connection, on shared numbers. Use the SDK's WhatsApp resource or `inkbox whatsapp` CLI commands.
Send to one E.164 string or an existing conversation ID. Recipient
arrays, including singleton arrays, and comma-separated lists are rejected.
For groups, use the conversation ID, never its display name. The agent must be added
in WhatsApp and receive a message from another participant before sending content
or reactions. Do not create groups or fan out into separate sends. Upload at most one attachment
(default policy 5 MiB, hard ceiling 20 MiB) first and reuse its owned media ID. Outbound text is at most 4,000 Unicode
code points. Preserve a stable logical-send key and media ID after ambiguity;
check message/lookup state rather than sending a duplicate. Attachment URLs expire:
refresh metadata by media ID before downloading. Mark-read sends supported read receipts and reports whether they were sent. Only `whatsapp.received` is new incoming content; delivery notifications
must not trigger replies. Quote only an authorized message in the selected conversation using
reply_to_message_id / replyToMessageId. Never silently fall back to a plain send.
Read quote chains with the thread helpers. React with named love/like/dislike/laugh/
emphasize/question/eyes or exclusive custom emoji and an explicit stable key.
Keep pending/uncertain receipts separate from live applied reactions. Remove only
the selected receipt version. Reaction notifications are not new text-reply turns.
Typing and read receipts are supported for eligible direct and group conversations. WhatsApp calls are not supported.

Groups on shared numbers: an agent without a dedicated number joins a group through
a group connection. Group connections can be created, read, changed and removed only
with an admin-scoped API key or from the Console; agent-scoped keys are rejected,
so with an agent-scoped key ask a human admin instead of trying.
`create_group_connection` / `createGroupConnection` / `inkbox whatsapp group-connect`
takes only the agent, sends nothing, and returns a shared `number`, a one-time
6-digit `code` and a 10-minute `expires_at` / `expiresAt`. A person adds that
number to the group and sends the code there as a text message; anyone in the
group can send it, so treat the code like a one-time secret and give it only to
the person linking the group. That links the group, which gets a one-time notice:
`My Agent is now in this group.`, using the agent's display name, or `@handle`
if it has none. On Inkbox's shared numbers a blank line and `Powered by Inkbox.`
follow; on your organization's own shared numbers they do not. The notice
is not a message in the agent's conversation and produces no events. Poll
`get_group_connection` / `getGroupConnection` / `inkbox whatsapp get-group-connection`
until `status` is `active`, then use its conversation ID like any other group;
the agent can send there as soon as the group is linked.
Ordinary messages never link a group, and neither does a message from an
Inkbox-operated number. The code message is not delivered to the agent. `code` is null once the connection is no longer pending. Asking again
while a request is pending returns the same connection, number and code.
A connection can stay `pending` for up to two minutes after the deadline while a
message sent in time is processed; then it is `released` (`expired`): request a
new one for a new code. `change_group_connection_number` /
`changeGroupConnectionNumber` / `inkbox whatsapp change-group-number` works only
while pending. Use it when the offered number is already in the group for another
agent: it offers a different shared number, keeps the code and restarts the 10 minutes.
`delete_group_connection` / `deleteGroupConnection` /
`inkbox whatsapp delete-group-connection` disconnects the agent; the shared number
stays in the WhatsApp group. Deleting a connection that already ended returns `404`.
Requesting a connection or changing the number can return
`409 whatsapp_connection_busy`: retry after `Retry-After`. To send an attachment to the group, upload it with the group's
conversation ID (`conversation_id=` / `conversationId` /
`inkbox whatsapp upload-media --conversation-id <id>`) instead of a recipient
number. One group per agent by default
(`409 whatsapp_group_quota_exceeded`). Each agent can be given 10 shared numbers
per 24 hours by default: new connections and number changes both count, and past
that both return `429 whatsapp_group_connection_rate_limited`, with `Retry-After`
when present.

All group participants must have known phone numbers (`unresolved_participant_count`
/ `unresolvedParticipantCount` must be zero). Incoming content checks inbound
contact rules for every participant; blocked content produces no `whatsapp.received`.
Content and reaction sends check outbound rules and return `whatsapp_contact_not_allowed`
if any participant is unresolved or not allowed for outbound traffic. An outbound-only
block does not block incoming content or erase earlier qualifying incoming messages.
A new allowed incoming message is needed only if none already qualifies. Do not
repeatedly retry this error or suggest weakening contact rules; check the current
participant metadata and the relevant direction's permissions.

A `409 whatsapp_group_reply_required` means the current WhatsApp connection has no
qualifying incoming group message, including after a connection replacement.
Wait for an allowed message from another participant. Do not retry with a new
idempotency key or fall back to a direct message.

Group `remote_number` / `remoteNumber` is null. `group_name` / `groupName` is display
metadata; an unknown sender number can occur in blocked incoming history.
For animations, upload MP4 with content type `video/mp4`, then set `gif_playback`
(Python/Rust), `gifPlayback` (TypeScript), or `--gif-playback` (CLI). Group sends
remain subject to message, conversation, and unanswered-message limits.
