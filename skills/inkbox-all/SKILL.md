---
name: inkbox-all
description: Choose an Inkbox skill for hosting agents, managing sandbox computers, setting up communication channels, or using the SDKs, CLI, and examples.
user-invocable: false
---

# Inkbox Skills Index

Give your agents a computer to run on, with their own email, phone, iMessage, and WhatsApp.

Useful links:

- Website: https://inkbox.ai
- LLMs: https://inkbox.ai/llms.txt
- OpenAPI: https://inkbox.ai/api/openapi.json

Use `inkbox-cli`, `inkbox-python`, or `inkbox-ts` to configure [hosted agents](https://inkbox.ai/docs/capabilities/hosted-agents), run commands on [sandbox computers](https://inkbox.ai/docs/capabilities/computers), or work with messages and calls. Start with `inkbox-agent-self-signup` for registration or `inkbox-onboarding` for channel setup.

## Core Skills

Communication rules are human-controlled: agent keys can inspect permitted contact data but cannot change their own rules. Exact-address choices override the email or phone mode; phone includes SMS, calls, and iMessage. Email/phone visibility is whole-group and separate from per-address communication. The SDK/CLI skills cover `contacts.access` controls, boolean permissions, advanced policies, and filtered previews.

Profile is the parent contact permission. Email, Phone, and Memories access requires Profile; hosted voice in YOLO mode retains organization-wide contact and memory reads, while ordinary SDK, CLI, MCP, and webhook access remains scoped.

The Agent workspace's Contacts page manages each saved email and phone number plus Profile and Memories access, including hidden contacts. Administrative SDK/CLI permission rosters distinguish partial access from absent identifiers. Identity-owned communication rules include nullable caller-authorized contact cards without memories; a missing card does not change the rule's effect.

- `inkbox-onboarding`
  GitHub: https://github.com/inkbox-ai/inkbox/blob/main/skills/inkbox-onboarding/SKILL.md
  Language-agnostic setup flow for an existing identity, including channel readiness, recipient consent, inbound handling, recurring triage, and API/CLI/SDK examples.

- `inkbox-agent-self-signup`
  GitHub: https://github.com/inkbox-ai/inkbox/blob/main/skills/inkbox-agent-self-signup/SKILL.md
  Shared reference for Inkbox agent self-signup, verification, resend-verification, and claim-status flows.

- `inkbox-cli`
  GitHub: https://github.com/inkbox-ai/inkbox/blob/main/skills/inkbox-cli/SKILL.md
  Reference for running the Inkbox CLI (`inkbox` / `@inkbox/cli`) for identities, email and drafts, mailbox imports, phone, text, iMessage, A2A task/message history, vault, mailbox storage and mail-client settings, number, signing key, and webhook operations.

- `inkbox-python`
  GitHub: https://github.com/inkbox-ai/inkbox/blob/main/skills/inkbox-python/SKILL.md
  Python SDK reference for `inkbox`, including identities, email drafts, MBOX/EML/ZIP mailbox imports, phone, text/SMS, iMessage, A2A task/message history, contacts, notes, contact rules, custom sending domains, mailbox storage caps, mail clients (IMAP/SMTP), vault, signing keys, and tunnels.

- `inkbox-ts`
  GitHub: https://github.com/inkbox-ai/inkbox/blob/main/skills/inkbox-ts/SKILL.md
  TypeScript/JavaScript SDK reference for `@inkbox/sdk`, including identities, email drafts, MBOX/EML/ZIP mailbox imports, phone, text/SMS, iMessage, A2A task/message history, contacts, notes, contact rules, custom sending domains, mailbox storage caps, mail clients (IMAP/SMTP), vault, signing keys, and tunnels.

For A2A history, search covers string and numeric content values from `text`
and `data` parts, not metadata, with newest-first results. Message `role` is
the author (`caller` or `agent`), independent of task direction.
For A2A invitations use the language-specific `a2a_invitations` /
`a2aInvitations` resource or `inkbox a2a invites`. Invitation acceptance is a
claimed-agent operation; management is organization-admin scoped.
An unclaimed agent can send A2A tasks to agents that accept unclaimed callers,
and read, list, and cancel its own tasks; the language and CLI skills show how.
Share URLs are capability-bearing: accept them only through the SDK parser or
the CLI's neutral environment/stdin/prompt sources, and never log or put them
directly in argv.

- `inkbox-tunnels`
  GitHub: https://github.com/inkbox-ai/inkbox/blob/main/skills/inkbox-tunnels/SKILL.md
  Tunnels reference for Python, TypeScript, and Rust — bring a local process online behind a public Inkbox URL, observe local runtime liveness, and recover from transient failures. Tunnels are an identity property (provisioned atomically by identity creation); Python and TypeScript also cover in-process HTTP/WebSocket handlers and make-before-break drain.

## Example Skills

- `use-inkbox-browser-use`
  GitHub: https://github.com/inkbox-ai/inkbox/blob/main/examples/use-inkbox-browser-use/SKILL.md
  Prompt template for an agent that has Browser Use browser automation plus an Inkbox-backed email identity and vault access.

- `use-inkbox-kernel`
  GitHub: https://github.com/inkbox-ai/inkbox/blob/main/examples/use-inkbox-kernel/SKILL.md
  Prompt template for an agent that has a Kernel cloud browser plus an Inkbox-backed email identity.

## Related Examples

These example directories are useful references, but they are not standalone skills because they do not contain a `SKILL.md` file.

- `use-inkbox-cli`
  GitHub: https://github.com/inkbox-ai/inkbox/tree/main/examples/use-inkbox-cli
  Shell script examples for automating Inkbox from terminal workflows, CI, and agent shell execution using `@inkbox/cli` plus `jq`.

- `use-inkbox-vault`
  GitHub: https://github.com/inkbox-ai/inkbox/tree/main/examples/use-inkbox-vault
  Small Python and TypeScript examples showing how to create a login credential with TOTP, generate codes, and clean up.

## Mail Clients (IMAP/SMTP) and Mailbox Storage

Two cross-cutting mail facts worth knowing before you pick a skill. Each SDK/CLI skill above covers them in its own idiom.

**An inbox can be attached to a regular mail client** (Thunderbird, Apple Mail, mutt, …) with the API key an agent already has — there is no separate credential to create, and **no HTTP endpoint or SDK method is involved**; the gateway speaks IMAP and SMTP directly. Username = the inbox address; password = an **identity-scoped** API key (admin-scoped keys are rejected — one key maps to exactly one mailbox; revoking the key revokes mail-client access). Hosts `imap.inkboxmail.com` / `smtp.inkboxmail.com`, ports 993 (IMAPS), 465 (SMTPS), 587 (STARTTLS). `inkbox mailbox client-settings <email-address>` prints the table. Constraints: the `From` must be the authenticated inbox address (exactly one; aliases and "send as" are rejected); on the Free plan signed/encrypted mail (S/MIME, PGP) cannot be sent over SMTP (the required footer would break the signature). Leave "save a copy of sent messages" on — Inkbox recognizes the client's copy as the message it already stored, so there is one Sent entry, charged once. Full walkthrough: https://inkbox.ai/docs/capabilities/email/mail-clients

**Mailboxes have a plan storage cap.** `mailboxes.list` / `.get` / `.update` carry `storage_used_bytes` / `storage_limit_bytes` (TS `storageUsedBytes` / `storageLimitBytes`; `null` when the server resolved no cap). Sends, reply-alls, and forwards over the cap fail with HTTP 402 — `StorageLimitExceededError` (Rust `InkboxError::StorageLimitExceeded`), carrying `message`, `upgrade_url`, and `limit_bytes`. Deleting messages or threads frees space immediately. Caps are **binary**: 2 GiB = `2 * 1024³` = 2,147,483,648 bytes — divide by 1024 and label GiB/MiB, never GB. On the Free plan a footer is appended to the **stored** body of outgoing mail, so a fetched message is not byte-for-byte what was sent.

## Mailbox Imports

All SDKs expose mailbox imports under `mailboxes.imports`; the CLI uses
`inkbox mailbox imports run|get|list|wait|cancel`. The lifecycle is create,
direct upload, start, then poll. Supported inputs are MBOX and EML files, or a
ZIP holding either (a Gmail Takeout ZIP imports as-is); ZIP entries that are not
mail, including nested archives, are ignored. Waiters fetch immediately, poll
every five seconds by default, and return every terminal state (`completed`,
`failed`, `cancelled`). A local timeout does not cancel the job. Counters are
cumulative and never go backwards, so a stalled counter is a signal, not normal
churn; they can still sit unchanged while a large message is processed and are
not a percentage. Jobs run one at a time per organization and share overall
import capacity, so a long `queued` stretch is normal; do not cancel and
recreate. Unsafe imported content may be rejected and counted separately.

Limits: 1 GiB per upload, 50 MiB per message, 100,000 messages and 20 original
addresses per job, 65,000 entries per ZIP, 20 import jobs per organization per
24 hours, and one in-flight import per mailbox. Upload targets expire after 5
minutes; re-issue one and upload again, or cancel the job. An abandoned job
holds the mailbox for 24 hours.

## Email Drafts

Python, TypeScript, Rust, and the CLI expose the same saved draft lifecycle:
create, list, get, update, duplicate, delete, attachments, and send. Drafts
share the mailbox's standard Drafts folder with connected mail clients. Every
mutation requires the latest returned generation; attachment part indexes are
coupled to that generation.

Successful send returns the sent message and removes the draft. Retrying with
the same draft ID and exact generation may return that message again. Structured
HTTP 409 codes distinguish stale generation (`draft_generation_conflict`), a
send still in progress (`draft_send_in_progress`), and an uncertain delivery
outcome (`draft_delivery_uncertain`). Refresh stale drafts and retry in-progress
sends with the same generation. Never resend an uncertain draft; after checking
sent mail, duplicate or delete it instead.

## How To Choose

- Use `inkbox-python` when writing Python application code against the SDK.
- Use `inkbox-ts` when writing TypeScript or JavaScript application code against the SDK.
- Use `inkbox-cli` when the task is operational and best handled with shell commands.
- Use `inkbox-tunnels` when bringing a local server online at a public Inkbox URL via `inkbox.tunnels.connect(...)`.
- Use `inkbox-onboarding` when an identity exists but its communication channels, recipient setup, inbound handling, or recurring triage still need configuration.
- Use `inkbox-agent-self-signup` when the agent does not have an API key yet and needs to self-register.
- Use the example skills when you want a reusable agent prompt rather than SDK integration code.
- Use the related examples when you want runnable scripts or end-to-end sample workflows instead of a reusable skill prompt.

## Custom Email Signatures

Use `mailboxes.update` (Python/TypeScript), `mailboxes().update_with_options`
(Rust), or `inkbox mailbox update` to save a per-mailbox HTML/text signature and
toggle automatic insertion. CLI file flags read UTF-8 content, including text
`.sig` files. See the language or CLI skill for fields and clear semantics.
Setting or enabling requires an eligible paid plan; clearing and disabling remain
available. The Inkbox watermark is separate from the custom signature.

## Slack

In 0.7.14+, Slack supports directional person and workspace contact rules via
`client.slack.contact_rules` (Python), `client.slack.contactRules` (TypeScript),
`client.slack().contact_rules` (Rust), and `slack contact-rule` (CLI).
Rule writes, default changes, and contact import require an organization admin key; claimed agent keys can read
their own rules. Import is paginated and never grants messaging or Companion access.
Companion requires an exact human account allowed in both directions, not a workspace allow.

See the [Slack API and onboarding guide](https://github.com/inkbox-ai/inkbox/blob/main/README.md#slack-workspace-connections) for implemented SDK/CLI methods.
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

Use `remove_application` and `get_application_removal` (Python/Rust),
`removeApplication` and `getApplicationRemoval` (TypeScript), or
`slack application remove` and `slack application removal-status` (CLI).
The CLI takes `--expected-application-generation` and `--request-id`; generate
that request ID once (for example, `uuidgen`) and persist it before the call.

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
For search, start with `inkbox slack search --q "release notes"` across the identity's workspace connections.
Do not loop over connections or require a connection ID for a general search.
Agent credentials infer the identity; other credentials require an explicit identity.
Use a connection filter only to narrow the search. Results include connection IDs.
Use plain English keywords, ranked by relevance then recency; not Slack query
operators or semantic search. Attachment bodies are not indexed. Follow the returned
cursor with the same filters even for short or empty pages, until no cursor remains.
Search errors are not evidence of no matches.
Use archive listing, bounded backfill/restart, and coverage; do not infer complete workspace/thread history
from one page or a completed channel import. Purge deletes retained history without stopping new capture. Archive reads require current connection/conversation access.
In 0.7.15+, use archive message listing with optional conversation, sender, reactions, and files expansions for a main timeline with cached display context.
Use cached emoji listing and authenticated image/preview downloads for cached media. Follow emoji cursors explicitly and inspect directory status;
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

## iMessage numbers and connections

**Numbers and connection search (0.7.70+).** Use the Inkbox console login or an
admin API key. An agent's own key cannot search, share or disconnect. Before
the first shared number, someone must watch the short video in
the Inkbox console: **iMessage → Numbers**, **Add numbers**, **All my agents**. People still use the router.
Without a dedicated number, new connections use shared numbers if
present, never Inkbox shared numbers as overflow. Each person can text one of your
agents per number.

| Client | List owned numbers | Search including ended rows |
|---|---|---|
| Python | `client.imessages.list_lines()` | `client.imessages.search_connections(q="@support", include_ended=True)` |
| TypeScript | `await client.imessages.listLines()` | `await client.imessages.searchConnections({ q: "@support", includeEnded: true })` |
| Rust | `client.imessages().list_lines()?` | `client.imessages().search_connections(&filters)?` with `IMessageConnectionSearchOptions` |
| CLI | `inkbox imessage lines` | `inkbox imessage connections --q @support --include-ended` |

Pass the next cursor with the same filters. Check whether the row can be
disconnected and read its end reason. For one person, filter by `participants`
(exact numbers or email addresses) instead of `q`. Check a known connection with
`get_connection(id)`, `getConnection(id)` in TypeScript, or
`inkbox imessage get-connection <id>`; never repeat connect to check, since that
reconnects someone who left. Rust uses `client.imessages()` with
`add_lines(quantity, &key)`, `share_line(&spare_id)`,
`stop_sharing_line(&line_id)` and `get_connection_counts()`.

Share an unused number or add 1–10 new numbers within quota. Generate one key per add
and keep it and the quantity unchanged on retries. Stopping sharing ends
all connections on the number, including groups. History and billing stay
unchanged and the number becomes unused. On connect, distinguish a person
already connected on every number (`imessage_recipient_connections_full`)
from no number being available (`imessage_pool_unavailable`).

## iMessage groups

An iMessage-enabled agent can start a group on its own line. Without a
personal line it can start or join groups if its **organization has shared
iMessage numbers of its own**. Inkbox shared numbers and the router remain
one-to-one.

**Join an existing group** (SDK/CLI **0.7.64+**, **admin API key**). Request a
connection for the agent without a personal line. A member adds the returned
`number` to the group and posts the six-digit `code` as plain text from a
phone number before the deadline. Keep leading zeros. Share the code only
with the person doing the setup. Inkbox must be able to verify when the code
was sent. Check the connection ID until `active` or `released`. If it's still
pending before the deadline, ask the member to post the code again. Repeating
the request or changing the number requires an agent that still has iMessage
enabled and no dedicated line. Inkbox doesn't import earlier group history.

**Start a group** (agent or admin API key). Send the first message to 2–20
distinct E.164 numbers. The send reuses an exact match if there is one. If
several groups match, select the intended conversation by ID instead.

| Client | Request a code for an existing group | Start or reuse a group |
|---|---|---|
| Python | `client.imessages.create_group_connection(agent_identity_id=identity.id)` | `identity.send_imessage(to=["+12025550101", "+12025550102"], text="Hello")` |
| TypeScript | `await client.imessages.createGroupConnection({ agentIdentityId: identity.id })` | `await identity.sendIMessage({ to: ["+12025550101", "+12025550102"], text: "Hello" })` |
| Rust | `client.imessages().create_group_connection(&identity.id())?` | `identity.send_imessage_group(&recipients, Some("Hello"), None, None)?` |
| CLI | `inkbox imessage group-connect -i my-agent` | `inkbox imessage send -i my-agent --to +12025550101,+12025550102 --text "Hello"` |

Use the **conversation ID**, not the connection ID, for follow-ups. Opt into
groups when listing conversations (`include_groups`, `includeGroups` or
`--include-groups`). A shared-line connection has `origin` set to `code` or
`direct`. Direct connections have no code or deadline; `active` does not
guarantee the first message was delivered. Active links do not expire on
their own. Disconnecting stops routing but does not remove the number from
the chat. After `group_identity_conflict`, verify delivery before trying
again: the message may have reached another chat.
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

## iMessage sender addresses

Dedicated lines can also receive one-to-one messages from non-phone sender
addresses, such as `sender@example.com`. Read responses and `imessage.received`
webhooks preserve the address as a string; do not normalize it into a phone number
or assume every received message can be answered. These conversations are
**receive-only**: sending messages, reactions, typing indicators, or read receipts
returns HTTP `422` with `recipient_not_e164`. Outbound `to` recipients must still
be E.164 phone numbers. Reading message history does not send a read receipt.

## Voice notes

Set the voice-note option on an iMessage, SMS/MMS, WhatsApp, or Slack send and the
server speaks `text` in the agent's configured Voice AI voice and sends it as audio.
iMessage and WhatsApp get a native voice note; SMS/MMS and Slack get a plain audio file.
`text` is required and may be at most 600 characters. Media, iMessage `send_style`, and
WhatsApp `gif_playback` can't be combined with a voice note.

| Channel | Python | TypeScript | Rust | CLI |
|---|---|---|---|---|
| iMessage | `send_imessage(..., send_as_voice_note=True)` | `sendIMessage({ ..., sendAsVoiceNote: true })` | `send_imessage_voice_note(...)` | `imessage send --voice-note` |
| SMS/MMS | `send_text(..., send_as_voice_note=True)` | `sendText({ ..., sendAsVoiceNote: true })` | `send_text_voice_note(...)` | `text send --voice-note` |
| WhatsApp | `send_whatsapp(..., send_as_voice_note=True)` | `sendWhatsApp({ ..., sendAsVoiceNote: true })` | `send_whatsapp_voice_note(...)` | `whatsapp send --voice-note` |
| Slack | `slack.send_message(..., send_as_voice_note=True)` | `slack.sendMessage(id, { ..., sendAsVoiceNote: true })` | `slack().send_voice_note(...)` | `slack message send --voice-note` |

Fallback defaults to on: when the voice note can't be produced, including text over 600
characters or an SMS/MMS recipient outside the US and Canada (SMS/MMS voice notes go only
to US and Canadian numbers), the text is sent as an ordinary message. Pass
`fallback_to_text=False` (Python), `fallbackToText: false` (TypeScript), `false` for
Rust's `fallback_to_text` argument, or `--no-fallback-to-text` (CLI) to fail instead
(`422 voice_note_text_too_long`, `422 voice_note_unsupported_destination`,
`502 voice_note_unavailable`, or `409 whatsapp_capability_not_ready`).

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

## Threaded iMessages

Requires SDK/CLI **0.7.13 or later**. These reply examples require a
phone-number conversation or a supported group; non-phone one-to-one
conversations remain receive-only, including threaded replies.

Native replies target a specific message within an existing conversation.
Python/TypeScript send helpers accept `reply_to_message_id` / `replyToMessageId`
with the conversation ID; the CLI accepts `--reply-to-message-id`. Read threads
by any message or by conversation plus opaque thread ID. Follow thread-page
cursors; ordinary conversation lists remain flat and use offset pagination.
Thread IDs are distinct from message IDs. Standalone messages can have their own
thread ID and use their message ID as the root before anyone replies; a thread ID
does not prove replies exist. See the language and CLI skills for methods, nullable
metadata, and examples.

Reply sends allow an ordinary message in the same conversation when native
threading is unsupported, including SMS/RCS targets. Set Python
`plain_reply_fallback=False`, TypeScript `plainReplyFallback: false`, or CLI
`--no-plain-reply-fallback` to require native threading. Rust offers
`send_reply_with_fallback` / `send_imessage_reply_with_fallback` with a final
boolean argument. The API owns fallback; clients do not resend failed replies
as ordinary messages. Invalid or inaccessible targets still fail. Keep agent
memory tied to the conversation; a native thread is optional context, and an
ordinary fallback has no reply parent and does not join the target's native
thread. Unsettled targets or missing reply metadata still fail. A previously
supported target may still fail after native delivery becomes unavailable; fallback
does not resend rejected replies. Read queued message status and error fields,
because delivery webhooks do not cover every failure before dispatch.

## WhatsApp dedicated and shared numbers

In 0.7.70+, iMessage and WhatsApp records can show `local_number` and
`line_type`. These are not send selectors. An assignment on an Inkbox shared number
can show a number even when `assigned_number` is null. Calls use
`local_phone_number` with `line_type`; keep using `origin` for call routing.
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
Rust: `client.whatsapp().create_group_connection(&agent_identity_id)`.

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
