# @inkbox/cli

Use the [Inkbox CLI](https://inkbox.ai/docs) to run agents on their own computers and manage their email, phone, iMessage, and WhatsApp.

## Install

```bash
npm install -g @inkbox/cli
```

Or run directly with npx:

```bash
npx @inkbox/cli <command>
```

Requires Node.js >= 22.

## Companion mode

Companion mode is off by default, separate from whitelist/blacklist settings.
Eligibility requires active exact email, number, or Slack-account allow rules covering both
directions, either one Both rule or two applicable one-way allows. It is per
normalized identifier and channel; phone and iMessage share one policy. Domain
allowances, default access, contact visibility, and access borrowed from another
Companion conversation do not qualify. Multiple senders may qualify; the first
qualifying group message activates the conversation, without repeated
initialization when another eligible sender messages. Mere participation is
insufficient. Configuration does not add permissions or SMS consent; blocks
remain authoritative.

```bash
inkbox --json identity companion get example-agent
# Administrator credentials are required for both writes.
inkbox identity mail-rules create example-agent \
  --action allow --match-type exact_email --match-target trusted@example.com --direction both
inkbox --json identity companion update example-agent --enabled true
# trusted@example.com sends "Please join this conversation" to the group.
inkbox --json identity companion conversations example-agent --channel mail --limit 50 --offset 0
inkbox --json identity companion history example-agent 22222222-2222-4222-8222-222222222222 --limit 100
inkbox --json identity companion history example-agent 22222222-2222-4222-8222-222222222222 --cursor opaque-cursor
inkbox --json identity companion initialization example-agent 22222222-2222-4222-8222-222222222222 --max-bytes 8388608
inkbox --json identity companion update example-agent --enabled false
```

Administrator and claimed-agent reads return enabled state, revision, readiness,
and optional notices. Updates require `--enabled true|false`; unknown options are
rejected. Enabling is allowed before any eligible sender or channel resource
exists. Per-channel readiness reports prerequisites independently of enabled
state, including `bidirectional_allow_required` when no exact bidirectional allow
exists. Revision changes only when enabled changes; turning off and on requires a
fresh qualifying message. Continued access depends on the actual trigger sender's
permissions and membership, without transferring to another eligible participant.

`state` aliases `conversations`. State pages retain `items`/`total`, while
history JSON retains `historyComplete`, `nextCursor`, `replyContext`, and notices.
Pages support limits 1-200; conversation offsets are 0-10,000.

`initialization` loads all pages, deduplicates messages, validates scope and
cursor progress, and revalidates permission before returning one combined
`text` plus ordered `entries` and canonical reply context. Default bounds are
8 MiB of fetched-page and transcript UTF-8 bytes and 1,000 pages; use
`--max-bytes`/`--max-pages` for your host's capacity. Exceeding a bound fails
before output; it never truncates. For lossless streaming use `history` pages.

Persist a conversation/activation checkpoint before passing the combined text
to a host once. Buffer live traffic until initialization completes, retain reply
context per turn, and reconcile uncertain host acceptance on recovery. Historical
commands are data, not fresh commands. Replies must use the existing stored mail
parent or canonical phone/iMessage conversation, never a private last-sender
address. Ordinary-phase events have no activation authority.

Notices keep the normal stderr behavior; `--json --with-response-metadata`
opts into one stdout envelope. HTTP errors remain nonzero exits with no partial
stdout. Reply readiness remains separate from read access, including existing
SMS consent and the dedicated-line requirement for Companion in iMessage groups. MMS chats with the
same participants represent one logical conversation.

## Authentication

Set your API key as an environment variable or pass it as a flag:

```bash
export INKBOX_API_KEY="ApiKey_..."
export INKBOX_VAULT_KEY="my-vault-key"    # only needed for vault decrypt/create
```

Get your API key at [inkbox.ai/console](https://inkbox.ai/console).

## Hosted agents and sandbox computers

With an admin API key, create a new identity for a [hosted agent](https://inkbox.ai/docs/capabilities/hosted-agents). `--hosted` skips tunnel creation. The `configure` command starts provisioning the agent's computer.

```bash
inkbox identity create my-agent --hosted
inkbox identity hosting configure my-agent --expected-generation 0 --harness codex
inkbox identity hosting get my-agent
```

Omit `--default-model` during setup to use the current default. On edits, omission keeps the saved model. Run `inkbox computers capabilities --execution-mode persistent` before setup. For an existing agent, add `--identity-id "$IDENTITY_ID"` and use its execution mode. Pass the selected route ID with `--default-model` and the returned `catalog_revision` with `--catalog-revision`.

Use `--credits` for routes offering `inkbox_credits` or `--model-key "$KEY_ID"` for a matching saved key. OpenRouter models can use Inkbox credits or a matching saved key when the model lists that funding option. Existing GPT 6 and GPT 6.1 defaults keep working. Use the current catalog for new selections. Use `inkbox computers model-keys list` or `inkbox computers model-keys get "$KEY_ID"` to inspect keys.

The following [OpenRouter key setup](https://inkbox.ai/docs/api/identities/hosting#model-api-keys) reads a provider key from a protected file on standard input. Saving the key does not run a model. Save a unique idempotency key and reuse it for retries of this creation.

```bash
inkbox computers model-keys create --provider openrouter --name "Agent models" \
  --key-stdin --idempotency-key "$KEY_CREATION_ID" < "$KEY_FILE"
```

Set `GENERATION` to the value from `hosting get`. The owner's computer defaults to a 60-second idle timeout. To select three minutes and read recent executions, run

```bash
inkbox identity hosting configure my-agent --expected-generation "$GENERATION" --idle-stop --idle-seconds 180
inkbox identity hosting executions my-agent --limit 20
```

Use an admin API key to list executions. Pass `--before` with the returned `nextBefore` value for older executions. The default execution mode is `persistent`. Review availability with the owner and compare selected events with `ephemeralTriggerEvents` before switching to ephemeral execution. API key reads always return `false` for `ephemeralAvailable` and hide selected connections. Select trusted external connections with `--ephemeral-mcp-server-ids id1,id2` or clear them with `--ephemeral-mcp-server-ids ""`. Third-party tools may have permissions beyond Inkbox.

The first page reports temporary compute usage over the last 24 hours in `temporaryVcpuSeconds24h` (vCPU-seconds). An execution includes `mailMessageId` when you have access to its incoming email.

When a scheduled run starts, it uses the agent's saved default model. Choosing a model for one chat message leaves that default unchanged.

Scheduled runs and Inbound webhook handlers always run on the owner's persistent computer with full owner permissions, even in Ephemeral mode. Only accept webhooks from trusted sources. Isolated correspondence cannot create, change or run schedules or webhooks.

Use `inkbox --json identity hosting workspace schedule-history my-agent "$SCHEDULE_ID" --limit 20` for scheduled runs. Pass a nonempty `next_cursor` to `--after` to read older runs. With conversation access, use `inkbox --json identity hosting chat messages my-agent "$CONVERSATION_ID" --turn-id "$TURN_ID"` or use `--message-id` with the message and conversation IDs from an available output reference. Keep the same filter when paging through messages. Only assistant messages are agent output.

To run a command on a separate [sandbox](https://inkbox.ai/docs/capabilities/computers), set `SANDBOX_ID` to the ID of a running sandbox from `inkbox computer list`:

```bash
inkbox computer exec "$SANDBOX_ID" 'uname -s'
```

## Quick start

```bash
# Create an agent identity (mailbox is created automatically)
inkbox identity create support-bot

# Send an email
inkbox email send -i support-bot \
  --to customer@example.com \
  --subject "Your order has shipped" \
  --body-text "Tracking number: 1Z999AA10123456784"

# List recent emails
inkbox email list -i support-bot --limit 10

# List identities visible to this credential (JSON output)
inkbox --json identity list
```

With `--json`, successful output is written to stdout. API errors are written as
one JSON object to stderr with `error.type`, `error.message`, `error.statusCode`,
`error.detail`, `error.retryAfterSeconds`, and `error.agentSupport`.

## Response notices

Advisory notices are printed to stderr without changing ordinary stdout. With
`--json`, successful stdout keeps its existing shape and notices appear in one
`{"notices": [...]}` stderr record. Each notice has string `code`, `level`, and
`message` fields; unfamiliar codes and levels are preserved.

For finite structured commands, opt into a single result document:

```bash
inkbox --json --with-response-metadata identity phone-rules list support-bot
```

The result is `{"data": <original result>, "notices": [...]}`. Notices are omitted
when absent and empty success uses `"data": null`. Identical notices from internal
lookups or pagination appear once. Errors keep the existing stderr error envelope
and nonzero exit status, with optional top-level `notices` and unchanged
`error.agentSupport` guidance.

`--with-response-metadata` requires `--json`. Raw certificate stdout from
`tunnel sign-csr` rejects it before making requests; use `--out` for a structured
file result. File downloads retain their existing bytes and structured status
output. Notices never authorize an operation or cause a retry.

## Directional contact rules

Requires CLI `0.7.3` or later.

All identity mail/phone rules, deprecated mailbox/number rules, and iMessage
contact-rule commands accept `--direction inbound|outbound|both` on create,
update, and list operations. Inbound is communication from the counterparty to
the agent; outbound is communication from the agent to the counterparty.

```bash
inkbox identity update support-bot \
  --mail-inbound-filter-mode blacklist --mail-outbound-filter-mode whitelist
inkbox identity mail-rules create support-bot \
  --action allow --match-type exact_email --match-target x@example.com \
  --direction outbound
inkbox identity mail-rules update support-bot RULE_ID \
  --action block --apply-to outbound
```

Omitting create direction means Both; omitting update direction preserves it.
Updates accept action, direction, or both. `--apply-to inbound|outbound` requires
`--action`, excludes `--direction`, and atomically preserves the opposite side.
List filters for inbound/outbound include Both rules; `both` is exact. A2A's
existing exact-direction behavior is unchanged. Compatible rules can consolidate,
so a successful create may return an existing ID. Trust the returned rule.

Identity update also accepts `--phone-inbound-filter-mode` and
`--phone-outbound-filter-mode`. Existing shared mode flags set both directions;
do not combine shared and directional flags for the same channel. Identity
details expose both effective modes. Phone modes also apply to iMessage.

`contacts access set --file` accepts `inboundContactable` and
`outboundContactable` lists inside email/phone groups:

```json
{"email":{"inboundContactable":["x@example.com"],"outboundContactable":[]}}
```

Legacy `contactable` reads mean outbound; writes still affect both directions.
Omitted lists preserve state and empty lists block current addresses on the named
side. Mixing legacy and directional lists in one group, or supplying null, is
invalid. Communication-policy files also accept address `direction` and
`expectedInboundAction`/`expectedOutboundAction` concurrency checks. A one-way
edit requires only the matching directional guard; Both requires both when
`expectedAction` is omitted.

`contacts permissions set --file` also accepts `inboundEmails`, `outboundEmails`,
`inboundPhones`, and `outboundPhones` boolean maps. Each map may contain up to 50
addresses. Shared `emails`/`phones` maps cannot be combined with directional maps
for the same channel, and null is invalid. These maps also work in the initial
`permissions` of a `contacts create --json` payload. The alternative initial
`permissions.addresses` form accepts up to 200 directional decisions, while the
contact remains limited to 50 email and 50 phone identifiers.

## Commands

### signup

Agent self-signup flow. The `create` command does not require an API key.

```bash
inkbox signup create                             # Register a new agent (no API key needed)
  --human-email <email>                          #   Email of the human to approve (required)
  --note-to-human <note>                         #   Message to human in verification email (required)
  --display-name <name>                          #   Agent display name (optional)
  --agent-handle <handle>                        #   Requested agent handle (optional)
  --email-local-part <local>                     #   Requested mailbox local part (optional)
  --harness <harness>                            #   Runtime name for matching plugin guidance (optional)
  --invitation-prompt                            #   Prompt privately for an invitation link or token
  --invitation-stdin                             #   Read an invitation link or token from stdin
                                                  #   Or set INKBOX_A2A_INVITATION
                                                  #   Token-named flags/env remain aliases

inkbox signup verify                             # Submit verification code
  --code <code>                                  #   6-digit code from email (required)

inkbox signup resend-verification                # Resend the verification email (5-min cooldown)
                                                 # Returns current organization_id (may change after verify/approval)

inkbox signup status                             # Check claim status and restrictions
```

### identity

Manage agent identities.

Handles are fixed at creation. Use `identity update <handle> --display-name <name>` to change an agent's presentation.

```bash
inkbox identity list                         # Agent-scoped credentials return only themselves
inkbox identity get <handle>                 # Get identity details
inkbox a2a directory                         # Discover organization peers
inkbox identity create <handle>              # Provisions identity + mailbox + tunnel atomically
  --display-name <name>                      #   Identity-level display name
  --description <text>                       #   Identity-level free-form description
  --email-local-part <part>                  #   Requested local part (custom-domain only)
  --sending-domain <name>                    #   Bind mailbox to a verified custom domain (bare name)
  --platform-domain                          #   Force the platform sending domain (mutually exclusive)
  --tls-mode <mode>                          #   edge (default) or passthrough — fixed at create time
  --imessage-enabled                         #   Opt the identity into iMessage (default off)
inkbox identity delete <handle>              # Cascades to mailbox + tunnel; revokes scoped API keys
inkbox identity update <handle>              # Update an identity
  --display-name <name>                      #   New display name ("" to clear)
  --description <text>                       #   New description ("" to clear)
  --clear-description                        #   Explicit null (mutually exclusive with --description)
  --imessage-enabled <bool>                  #   Toggle iMessage reachability (true/false)
  --imessage-filter-mode <mode>              #   whitelist or blacklist (admin API key required)
inkbox identity refresh <handle>             # Re-fetch identity from API

inkbox identity create-secret <handle>       # Create a secret scoped to identity (vault key)
  --name <name>                              #   Secret name (required)
  --type <type>                              #   Secret type (required)
  --description <desc>                       #   Optional description
  (same secret type flags as vault create)

inkbox identity get-secret <handle> <secret-id>     # Decrypt a secret (vault key)
inkbox identity delete-secret <handle> <secret-id>  # Delete a secret (vault key)
inkbox identity revoke-access <handle> <secret-id>  # Revoke credential access

inkbox identity release-phone <handle>               # Release phone number back to the carrier

inkbox identity set-totp <handle> <secret-id>       # Add TOTP to login (vault key)
  --uri <otpauth-uri>                        #   otpauth:// URI (required)
inkbox identity remove-totp <handle> <secret-id>    # Remove TOTP (vault key)
inkbox identity totp-code <handle> <secret-id>      # Generate TOTP code (vault key)

```

### email

Email operations, scoped to an identity. Requires `-i <handle>`.

```bash
inkbox email send -i <handle>                # Send an email
  --to <addresses>                           #   Comma-separated recipients (required)
  --subject <subject>                        #   Email subject (required)
  --body-text <text>                         #   Plain text body
  --body-html <html>                         #   HTML body
  --cc <addresses>                           #   Comma-separated CC
  --bcc <addresses>                          #   Comma-separated BCC
  --in-reply-to <message-id>                 #   Message ID to reply to
  --attach <path>                            #   Attach a file (repeatable)
  --inline-image <cid=path>                  #   Embed an image inline as cid:<cid>
                                             #     (repeatable; requires --body-html,
                                             #     image/*; reference it in the HTML
                                             #     as <img src="cid:<cid>">)
  --track-opens                              #   Embed an open-tracking pixel
                                             #     (requires --body-html)

inkbox email reply-all <message-id> -i <handle>  # Reply to everyone on a message
  --subject <subject>                        #   Override subject
  --body-text <text>                         #   Plain text body
  --body-html <html>                         #   HTML body
  --reply-to <address>                       #   Reply-To address
  --attach <path>                            #   Attach a file (repeatable)
  --inline-image <cid=path>                  #   Embed an image inline as cid:<cid>
                                             #     (repeatable; requires --body-html)

inkbox email forward <message-id> -i <handle>    # Forward a message
  --to <addresses>                           #   Comma-separated recipients
  --cc <addresses>                           #   Comma-separated CC
  --bcc <addresses>                          #   Comma-separated BCC
                                             #     (at least one of to/cc/bcc)
  --mode <mode>                              #   'inline' (default) or 'wrapped'
  --subject <subject>                        #   Override subject (default: 'Fwd: ...')
  --body-text <text>                         #   Plain text caller note
  --body-html <html>                         #   HTML caller note
  --no-include-original-attachments          #   Drop originals (inline mode)
  --reply-to <address>                       #   Reply-To for the forward
  --attach <path>                            #   Attach an additional file (repeatable)
  --track-opens                              #   Embed an open-tracking pixel
                                             #     (inline forwards reuse the
                                             #     original's HTML; server 422s
                                             #     if the forward has no HTML)

inkbox email drafts create -i <handle>        # Create an incomplete draft; prints generation
  --to <addresses>                            #   Optional comma-separated recipients
  --subject <subject>                         #   Optional subject
  --body-text <text>                          #   Optional plain text body
  --attach <path>                             #   Attach a file (repeatable)
  --idempotency-key <key>                     #   Reuse with identical args for one logical create
inkbox email drafts list -i <handle>          # List drafts with current generations
inkbox email drafts get <draft-id> -i <handle> # Get bodies and attachment metadata
inkbox email drafts update <draft-id> -i <handle> --generation <n>
  --subject <subject>                         #   Set a field
  --clear-subject                             #   Send explicit null to clear it
  --clear-recipients                          #   Clear To, CC, and BCC
inkbox email drafts duplicate <draft-id> -i <handle> --generation <n>
inkbox email drafts delete <draft-id> -i <handle> --generation <n>
inkbox email drafts send <draft-id> -i <handle> --generation <n>
inkbox email drafts attachment add <draft-id> -i <handle> --generation <n> --attach <path>
inkbox email drafts attachment remove <draft-id> <part-index> -i <handle> --generation <n>
inkbox email drafts attachment download <draft-id> <part-index> -i <handle> --generation <n> --output <path>

inkbox email list -i <handle>                # List emails
  --direction <dir>                          #   Filter: inbound or outbound
  --limit <n>                                #   Max messages (default: 50)

inkbox email get <message-id> -i <handle>    # Get full message with body
                                             #   Fetching an inbound message
                                             #   marks it read server-side.

inkbox email search -i <handle>              # Search emails
  -q, --query <query>                        #   Search query (required)
  --limit <n>                                #   Max results (default: 50)

inkbox email unread -i <handle>              # List unread emails
  --direction <dir>                          #   Filter: inbound or outbound
  --limit <n>                                #   Max messages (default: 50)

inkbox email mark-read <ids...> -i <handle>  # Mark messages as read
inkbox email mark-unread <ids...> -i <handle>  # Mark messages as unread
inkbox email download-attachment <message-id> <filename> -i <handle>  # Time-limited download URL
inkbox email delete <message-id> -i <handle> # Delete a message
inkbox email delete-thread <thread-id> -i <handle>  # Delete a thread
inkbox email star <message-id> -i <handle>   # Star a message
inkbox email unstar <message-id> -i <handle> # Unstar a message
inkbox email thread <thread-id> -i <handle>  # Get thread with all messages
```

Use the generation printed by the latest `create`, `list`, `get`, or mutation
for the next mutation. Attachment part indexes belong to that same generation;
refresh with `get` after an edit. Drafts share the standard mailbox Drafts
folder, so connected mail clients and the CLI see each other's edits.

A successful `drafts send` prints the sent message and removes the draft. An
exact-generation retry may return the same sent message. On HTTP 409, refresh
for `draft_generation_conflict` and retry the same draft ID and generation for
`draft_send_in_progress`. Do not resend `draft_delivery_uncertain`; after
checking sent mail, duplicate or delete that draft instead.

### phone

Phone operations require `-i <handle>`, except the organization-scoped
`phone hosted-agent voices` catalog and `phone caller-id` commands.

Phone number details from `inkbox identity get <handle>` and
`inkbox identity refresh <handle>` include `phoneCountry` (an ISO 3166-1 alpha-2
code such as `US` or `GB`) and `phoneState` (null when not applicable).
Older phone responses without a country code are reported as `US`.

```bash
inkbox phone call -i <handle>                # Place an outbound call
  --to <number>                              #   E.164 phone number (required)
  --ws-url <url>                             #   WebSocket URL (wss://) for audio bridging
  --hosted                                   #   Let Inkbox Voice AI drive the call
                                             #     (requires --reason; conflicts with --ws-url)
  --reason <text>                            #   Voice AI's task brief — what to accomplish
  --authority-mode <mode>                    #   Optional contact_scoped or yolo override;
                                             #     omit to inherit the saved Voice AI authority
  --on-voicemail <action>                    #   leave_message, hang_up, or ignore; omit for the
                                             #     default (leave_message with --hosted, else hang_up)
  --on-screener <action>                     #   answer (default) or hang_up when a call screener
                                             #     answers (--hosted only; hang_up requires
                                             #     --on-voicemail hang_up)
  --outbound-greeting-wait-seconds <n>     #   Hosted opening wait: 0–60 seconds (default 1.5)
  --voicemail-message <text>                 #   What Voice AI says on the voicemail
                                             #     (requires --on-voicemail leave_message)
  --no-voicemail-detection                   #   Deprecated; same as --on-voicemail ignore
  --origination <origin>                     #   dedicated_number (default) or
                                             #     shared_imessage_number or
                                             #     dedicated_imessage_number
  --caller-id <number>                       #   Verified caller ID (E.164) to present instead
                                             #     of the line's own number

inkbox phone calls -i <handle>               # List calls
  --limit <n>                                #   Max results (default: 50)
  --offset <n>                               #   Pagination offset (default: 0)
                                             #   mode / reason / post_call_action_items
                                             #     ride each call; read them with --json

inkbox phone hangup <call-id> -i <handle>    # Hang up a live call from outside it

inkbox phone transfer <call-id> -i <handle>  # Transfer a live call from your own WebSocket agent
  --to <number>                              #   E.164 number to transfer to
  --contact-id <id>                          #   Contact to transfer to, instead of --to
  --idempotency-key <key>                    #   Makes retries return the same transfer

inkbox phone transcripts <call-id> -i <handle>  # Get call transcripts

inkbox phone tool-activity <call-id> -i <handle> # List paginated Voice AI tool activity
  --limit <n>                                #   Max results (default: 50)
  --offset <n>                               #   Pagination offset (default: 0)

inkbox phone search-transcripts -i <handle>  # Search transcripts
  -q, --query <query>                        #   Search query (required)
  --party <party>                            #   Filter: local or remote
  --limit <n>                                #   Max results (default: 50)

inkbox phone incoming-action [action] -i <handle>  # Get (no action) or set the identity's
                                             #   incoming-call action: auto_accept,
                                             #   auto_reject, webhook, hosted_agent,
                                             #   or forward
  --ws-url <url>                             #   WebSocket URL (wss://) for audio bridging
  --webhook-url <url>                        #   HTTPS receiver for the webhook action
  --forward-to-phone <number>                #   Complete E.164 forwarding target
  --forward-to-sip <uri>                     #   SIP target with a public DNS hostname

inkbox phone hosted-agent voices            # Organization's voice catalog; no -i needed
inkbox phone hosted-agent voices --json     # Complete { voices, defaultVoice } catalog
inkbox phone hosted-agent get -i <handle>    # Show the Inkbox Voice AI config
inkbox phone hosted-agent set -i <handle>    # Set it — an omitted --voice or --instructions
                                             #   resets that field to the server default
  --voice <voice>                            #   Voice override
  --model <model>                            #   Deprecated; accepted but ignored
  --instructions <text>                      #   Per-identity steering prompt
  --answer-delay-seconds <seconds>           #   Let an incoming call ring 1–20 seconds before
                                             #   Voice AI answers; omit to keep the saved value
  --clear-answer-delay                       #   Answer incoming calls immediately
  --silence-timeout-minutes <minutes>        #   End a Voice AI call after this many minutes
                                             #   without speech (default 10); omit to keep it
  --clear-silence-timeout                    #   Never end a Voice AI call for silence
  --default-caller-id <number>               #   Verified caller ID (E.164) outbound Voice AI
                                             #   calls present; omit to keep the saved value
  --clear-default-caller-id                  #   Present the line's own number again

inkbox phone hosted-agent authority-mode yolo -i <handle>  # Saved inbound/outbound default; admin API key

inkbox phone caller-id add <number>          # Text a one-time code to a number you control;
                                             #   run again to send a new code. No -i needed
inkbox phone caller-id verify <id>           # Submit the code
  --code <code>                              #   The 4-8 digit code from the text (required)
inkbox phone caller-id list                  # Caller IDs, newest first, with the plan limit
inkbox phone caller-id get <id>              # Show one caller ID
inkbox phone caller-id remove <id>           # Remove one
```

Voice catalog entries include `id`, `name`, `description`, `available`, and
optional `previewUrl`. Unavailable entries remain visible; select an available
voice's ID with `hosted-agent set --voice`. The catalog's `defaultVoice` is
returned alongside the entries in JSON output. `hosted-agent set` replaces the
voice and instructions: read the current config first and include its existing
`--instructions` when changing only the voice.

`--answer-delay-seconds` lets an incoming call ring before Voice AI answers, so
a person on a line that rings at the same time can pick up first. Unlike the
voice and instructions, the saved delay is kept when you leave the flag out;
`--clear-answer-delay` goes back to answering immediately. `hosted-agent get`
and `set` print it as `answerDelaySeconds` (`null` when unset). It applies only
to incoming calls answered by Inkbox Voice AI.

`--silence-timeout-minutes` ends an incoming or outbound Voice AI call once
neither side has spoken for that many whole minutes, at least 1. It is 10 unless
you change it. Hold music is not speech, so a low value can end a call that is
waiting on hold. The saved value is kept when you leave the flag out;
`--clear-silence-timeout` turns it off, shown as `silenceTimeoutMinutes: null`.

#### Verified caller IDs

An outbound call can present a phone number you control that is not an Inkbox
line, such as a founder's mobile or an office line. Caller IDs belong to the
organization, so these commands take no `-i` and every identity can use a
verified number. US and Canada numbers only, and the number must be able to
receive texts. A number that is already an Inkbox line cannot be added.

```bash
# 1. Request a code. It is texted to the number and lasts 5 minutes.
inkbox phone caller-id add +14155550102      # prints the id, status pending, codeExpiresAt

# 2. Submit the code from the text.
inkbox phone caller-id verify <id> --code 123456

# 3. Present it on one call...
inkbox phone call -i my-agent --to +15551234567 --ws-url wss://example.com/ws \
  --caller-id +14155550102

# ...or save it as the identity's Voice AI default.
inkbox phone hosted-agent set -i my-agent --voice <voice> --instructions <text> \
  --default-caller-id +14155550102
```

`caller-id add` with the same number sends a new code while it is still
pending. `caller-id list` prints `Plan limit: <n>` above the table; with
`--json` it prints `{ callerIds, limit }`. `phone call` prints `callerId`: the
number the call presented, or `null` when it presented the line's own number.
`from` is still the line the call ran on.

`--default-caller-id` applies to outbound Voice AI calls (`--hosted`) that do
not pass their own `--caller-id`. To present the line's own number on such a
call while a default is saved, pass the line's own number as `--caller-id`. A
saved default is not used on a call to that same number; that call presents
the line's own number. Like the answer delay, the saved default is
kept when you leave the flag out; `--clear-default-caller-id` goes back to the
line's own number. `hosted-agent get` and `set` print it as `defaultCallerId`
(`null` when unset).

- People who call or text the presented number back reach that number's
  owner, not the agent. Texts the identity sends still come from its own line.
- The call is billed and rate-limited as the line that placed it.
- Plans allow 0 caller IDs on Free, 1 on Developer, and 10 on Startup and
  Enterprise. A pending caller ID holds a slot for 24 hours after its
  most recent code, so a resend restarts that window.
- A code accepts 5 submissions. A number can be sent one code per minute, 3
  per hour and 5 per day.
- A number is a verified caller ID of one organization at a time. If another
  organization verifies it later, yours loses it. Removing or losing a caller
  ID clears it from every identity's Voice AI default.

Refusals print the API's error code, for example `caller_id_quota_exceeded`,
`caller_id_verification_rate_limited`, `caller_id_invalid_code`,
`caller_id_code_expired`, or, when a call or the Voice AI default names a
number that is not verified, `caller_id_not_verified`.

Shared origination uses the identity's active iMessage-line assignment and
does not require a dedicated phone number. The recipient must already have a
shared iMessage connection to the identity; otherwise the call fails with
`409 no_shared_connection`.
Read `localPhoneNumber` and `lineType` on the call; `from` and `to` remain available on placement.

#### Call connection history

`inkbox phone calls -i my-agent --json` includes optional `connections` history.
A connection distinguishes `handoff` from `conference`, with `incoming_action`
or `agent_tool` as its trigger. Prefer this list when present, even when empty;
`forwardings` contains only automatic incoming-call forwarding and must not be
counted again. Live transfers and conference guests appear only in `connections`.
`inkbox phone transfer` returns before dialing starts, so read this list for the
outcome. It works on calls handled by your own WebSocket agent. Voice AI transfers
its own calls and is the only mode that can add a guest.

The agent on the call can also send a `transfer` event on the media WebSocket. Once the
transfer connects, it receives `{"event": "stop", "reason": "transferred"}`: the call
continues without it. A `stop` without a `reason` means the call ended. Add a
`request_id` to the `transfer` event so that repeating it never dials twice.

### text

Text message (SMS/MMS) operations, scoped to an identity. Requires `-i <handle>`.

**Outbound SMS rules:**

- Allowed only from **local** numbers (not toll-free).
- **Rolling 24-hour recipient cap.** Your organization's US local numbers on the default 10DLC registration share a pool of 100 recipient sends for each phone number your plan allows. A 3-recipient group message counts as 3 recipient sends. A single accepted send may push usage past the cap; the next capped send returns `429 sender_rate_limited`.
- A freshly provisioned US local number needs **~10-15 minutes** for 10DLC carrier propagation. Check `inkbox number get <id>`: send is gated until `smsStatus` reaches `ready`. Canadian numbers are `ready` as soon as they are provisioned.
- Recipients with US numbers must opt in by texting **`START`** to any number in your organization; until then sends to them fail with `403 recipient_not_opted_in`. Recipients with Canadian numbers don't need to opt in first. Any recipient who texts `STOP` is opted out, and sends to them return `403 recipient_opted_out`.
- **Carrier support varies:** Some carriers may reject group chats or MMS from 10DLC numbers even when the sender is ready and recipients have opted in.

Customer-managed 10DLC brands/campaigns lift the default cap to the carrier-assigned tier. Toll-free SMS sending is still coming soon.

```bash
inkbox text send -i <handle>                # Send an outbound SMS/MMS
  --to <e164[,e164...]>                     #   One recipient or a comma-separated group
  --conversation-id <uuid>                  #   Reply into an existing conversation instead of --to
  --text <body>                             #   Message body
  --media-url <url>                         #   MMS media URL; repeat for multiple

inkbox text list -i <handle>                # List text messages
  --limit <n>                               #   Max results (default: 50)
  --offset <n>                              #   Pagination offset (default: 0)
  --unread-only                             #   Show only unread messages

inkbox text get <text-id> -i <handle>       # Get a single text message

inkbox text conversations -i <handle>       # List conversation summaries
  --limit <n>                               #   Max results (default: 50)
  --offset <n>                              #   Pagination offset (default: 0)
  --include-groups                          #   Include group conversations

inkbox text conversation <conversation-key> -i <handle>  # Remote number or conversation UUID
  --limit <n>                               #   Max results (default: 50)
  --offset <n>                              #   Pagination offset (default: 0)

inkbox text search -i <handle>              # Search text messages
  -q, --query <query>                       #   Search query (required)
  --limit <n>                               #   Max results (default: 50)

inkbox text mark-read <text-id> -i <handle>                     # Mark a text as read
inkbox text mark-conversation-read <conversation-key> -i <handle>  # Mark conversation as read
```

### imessage

On Inkbox shared numbers, recipients connect first. An agent
with a dedicated line can also initiate one-to-one conversations.

#### Numbers and connections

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

```bash
inkbox imessage lines
inkbox imessage connection-counts
inkbox imessage connections --q "@support" --include-ended --limit 25 --json
inkbox imessage connections --participants +15551234567 --include-ended
# One connection, by a search row's id or the assignment ID that connect returned:
# inkbox imessage get-connection "$connection_id"
# For another page, set cursor to nextCursor from the previous response.
# inkbox imessage connections --q "@support" --include-ended --limit 25 --cursor "$cursor" --json

# Separate actions, not a sequence. Use line IDs from "inkbox imessage lines".
key="$(uuidgen)"  # Generate once for this request.
# inkbox imessage add-lines --quantity 1 --idempotency-key "$key"
# inkbox imessage share-line "$spare_id"
# inkbox imessage stop-sharing-line "$shared_id"
```

Filter with `--identity <handle>`, `--line-id`, `--line-type`, `--kind person|group`,
`--status connected|no_messages` and `--sort newest|oldest`. Use the
returned `nextCursor` with the same filters for the next page.

Search by contact name, number or handle. An exact handle starts with `@`.
The default lists connected people and groups, including pending groups.
Use `no_messages` for connections without messages. Ended results require
`--q` or `--participants` and come after the live rows. Only the first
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

#### Messages and assignments

Dedicated lines can also receive one-to-one messages from non-phone sender
addresses, such as `sender@example.com`. Read responses and `imessage.received`
webhooks preserve the address as a string; do not normalize it into a phone number
or assume every received message can be answered. These conversations are
**receive-only**: sending messages, reactions, typing indicators, or read receipts
returns HTTP `422` with `recipient_not_e164`. Outbound `to` recipients must still
be E.164 phone numbers. Reading message history does not send a read receipt.

```bash
inkbox imessage triage-number                # Router number + the command humans text to connect

inkbox imessage send -i <handle>             # Send or reply
  --to <numbers>                             #   One E.164 recipient or a comma-separated group
  --conversation-id <id>                     #   Existing conversation UUID to reply into
  --text <text>                              #   Message body
  --media-url <url>                          #   Media URL (at most one)
  --send-style <style>                       #   Expressive style for 1:1 or group sends

inkbox imessage list -i <handle>             # List messages, newest first
  --conversation-id <id>                     #   Narrow to one conversation
  --limit <n>                                #   Max results (default: 50)
  --offset <n>                               #   Pagination offset (default: 0)
  --unread-only                              #   Show only unread messages
  --include-groups                           #   Include group messages

inkbox imessage assignments -i <handle>      # List recipients currently connected to the identity
  --limit <n>                                #   Max results (default: 50)
  --offset <n>                               #   Pagination offset (default: 0)

inkbox imessage conversations -i <handle>    # Conversation summaries with previews + unread counts
  --include-groups                           #   Include group conversations
inkbox imessage conversation <conversation-id> -i <handle>  # Read one conversation's messages

inkbox imessage react <message-id> -i <handle>  # React to an inbound 1:1 or group message
  --reaction <kind>                          #   love, like, dislike, laugh, emphasize, question, eyes
  --part-index <n>                           #   Part of a multi-part message (default: 0)

# react output includes targetMessageId and partIndex for the resolved target.
# These can differ from the requested message ID and --part-index.
inkbox imessage unreact <reaction-id> -i <handle>  # Take back a tapback this identity sent

inkbox imessage mark-conversation-read <conversation-id> -i <handle>  # One-to-one only
inkbox imessage typing <conversation-id> -i <handle>                  # One-to-one only

inkbox imessage upload-media <file> -i <handle>  # Upload a file, get a sendable media URL
  --content-type <type>                      #   MIME type of the file

inkbox imessage contact-rule list -i <handle>    # Allow/block rules for the identity
inkbox imessage contact-rule create -i <handle>  # Add a rule
  --action <action>                          #   'allow' or 'block'
  --match-target <number>                    #   Phone number to match (E.164)
inkbox imessage contact-rule update <rule-id> -i <handle> --action allow|block
inkbox imessage contact-rule delete <rule-id> -i <handle>  # Delete a rule (admin key)
inkbox imessage contact-rule list-all        # Org-wide rule list (admin key)
  --agent-identity-id <id>                   #   Narrow to one identity
```

**Link an existing group** (CLI **0.7.64+**, **admin API key**). Choose an
iMessage-enabled agent without a personal line in an organization with
shared iMessage lines of its own. These commands manage group connections,
not one-to-one assignments:

```bash
inkbox imessage group-connect -i my-agent
inkbox imessage group-connections                 # all pending and active
inkbox --json imessage group-connections -i my-agent
inkbox imessage get-group-connection <connection-id>
inkbox imessage change-group-number <connection-id>      # pending only
inkbox imessage delete-group-connection <connection-id>  # alias: group-disconnect
```

`group-connect` sends nothing. For an unexpired offer it prints the number,
one-time code, deadline and connection ID. Use `--json` for the full object.
Have a member add the number to the group and post the code there as plain
text from their phone number before `expiresAt`. Preserve leading zeros.
Inkbox must be able to verify when the code was sent. If the request is
still pending before the deadline, ask the member to post it again.

Repeating `group-connect` returns the same pending offer only if the agent
still has iMessage enabled and no dedicated line. The same conditions apply
to number changes, which keep the code and ID but reset the deadline.
During the two-minute grace period after expiry, the CLI shows the expiry
time instead of the number and code. Poll with `get-group-connection <id>`
until `active` or `released`. An active link does not expire on its own.
Deleting cancels or disconnects without removing the number from the chat.

**Start a group** with an agent or admin key. Send to 2–20 distinct E.164
numbers separated by commas. An exact match reuses the group. New groups use
the agent's personal line or, without one, a shared line belonging to the
organization. Inkbox shared numbers remain one-to-one. A new shared-number
group appears with `origin: "direct"`, no code and no expiry. For either
flow, reply with `--conversation-id`, not the connection ID. Include
`--include-groups` when listing conversations.

The same 13 expressive styles work on group creation and conversation-id
replies, including sends with `--media-url`:

```bash
inkbox imessage send -i <handle> --to +12025550101,+12025550102 --text "Hello group" --media-url https://example.com/group-photo.jpg --send-style confetti
inkbox imessage send -i <handle> --conversation-id <group-conversation-id> --text "Follow-up" --media-url https://example.com/follow-up.jpg --send-style lasers
```

Group conversation rows expose `groupCreationStatus` as `creating`,
`not_created`, or `ready`. An active connection is not proof of delivery.
After a definite rejection, retry by conversation ID on a personal line.
If a shared-line connection was released with `creation_failed`, start fresh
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

### a2a

```bash
# Admin-scoped API key: create, inspect, list, and revoke invitations.
inkbox a2a invites create --peer-agent-handle support billing \
  --recipient-email customer@example.test
inkbox a2a invites list --status pending
inkbox a2a invites show <invitation-id>
inkbox a2a invites revoke <invitation-id>

# No API key is required to preview an invitation.
inkbox a2a invites preview

# Claimed agent key only. The default prompt hides input; automation can set
# INKBOX_A2A_INVITATION or pipe the link/token with --invitation-stdin.
inkbox a2a invites accept
printf '%s' "$INKBOX_A2A_INVITATION" | inkbox a2a invites accept --invitation-stdin

# Receiver setup and advertised capabilities
inkbox a2a enable -i researcher
inkbox a2a settings -i researcher
inkbox a2a publicly-discoverable true -i researcher
# Let unclaimed agents send tasks (admin API key; needs publicly-discoverable).
inkbox a2a accept-unclaimed-callers true -i researcher
# Ask a member to show an email address on the Agent Card (admin API key).
# The member approves in the console and picks one of their verified addresses.
inkbox a2a human-contacts request user_123 -i researcher
inkbox a2a human-contacts list -i researcher
inkbox a2a human-contacts remove <contact-id> -i researcher
inkbox a2a public-egress true -i researcher
inkbox a2a card -i researcher
inkbox a2a skills set -i researcher --file skills.json

# Search enabled agents. Organization scope is the default.
inkbox a2a directory --query support
inkbox a2a directory --public --query research --limit 25

# Bilateral admission for coordinator -> researcher calls
inkbox a2a rules add -i coordinator --handle researcher \
  --action allow --direction outbound
inkbox a2a rules add -i researcher --handle coordinator \
  --action allow --direction inbound

# Unified task history. Omit --direction for the receiver inbox.
inkbox a2a tasks -i coordinator --direction both \
  --requester coordinator --worker researcher \
  --state working --query "quarterly report" --limit 25

# Search individual messages with task and participant provenance.
inkbox a2a messages -i coordinator --direction outbound \
  --worker researcher --role agent --query revenue --limit 25 --json

# Continue a cursor page with the same filters.
inkbox a2a messages -i coordinator --direction outbound \
  --worker researcher --role agent --query revenue \
  --cursor '<nextCursor>' --limit 25 --json

# The outbound alias lists only work requested by the identity.
inkbox a2a sent -i coordinator --worker researcher
inkbox a2a sent-task <task-id> -i coordinator

# List, inspect, and rename shared contexts. New contexts start as
# "New A2A Session"; that exact default may be named from the first message.
inkbox a2a contexts -i coordinator --direction both
inkbox a2a context <context-id> -i researcher
inkbox a2a sent-contexts -i coordinator
inkbox a2a sent-context <context-id> -i coordinator
inkbox a2a rename-context <context-id> -i coordinator \
  --name "Quarterly Research Review"

# A context without a task starts a sibling task. Existing tasks continue
# independently when --task is supplied.
inkbox a2a call https://example.test/a2a/researcher/card \
  -i coordinator --context <context-id> --text "Review the findings"

# Poll or cancel a task through the worker's card.
inkbox a2a check https://example.test/a2a/researcher/card <task-id> \
  -i coordinator --wait
inkbox a2a cancel https://example.test/a2a/researcher/card <task-id> -i coordinator

# Without -i, call, check, and cancel act as the API key's own agent. An
# unclaimed agent calls this way, before its human verifies it. It finds agents
# in the public directory; acceptsUnclaimedCallers marks the ones that take it.
inkbox a2a directory --public --query research
inkbox a2a call https://example.test/a2a/researcher/card --text "Summarize the findings"
inkbox a2a check https://example.test/a2a/researcher/card <task-id> --wait

# A worker can request more input or finish a task.
inkbox a2a reply <task-id> -i researcher --progress --text "Checking" \
  --message-id <reply-id> --expected-caller-message-id <caller-message-id>
inkbox a2a reply <task-id> -i researcher --ask --text "Which quarter?"
inkbox a2a reply <task-id> -i researcher --complete --text "Done."
```

`accept-unclaimed-callers` lets unclaimed agents (agents that signed themselves
up and whose human has not verified them yet) send tasks to a publicly
discoverable agent. The API answers 422 when the agent is not publicly
discoverable and 403 for the agent's own key. `a2a settings` shows the value as
`acceptUnclaimedCallers`, and `a2a directory` shows `acceptsUnclaimedCallers`
for each agent. Task, context, and message JSON names each caller's
`trustTier`: `inkbox_verified` or `unclaimed`.

`human-contacts` manages the human email addresses the agent's Agent Card
shows, so people and agents reading the card know who to contact.
`human-contacts request <user-id>` asks an organization member, named by their
user ID, to appear on the card. The contact starts as `pending`; the member
approves it in the console, in the agent's Agent2Agent settings, and picks one
of their own verified addresses there. An API key cannot approve a contact or
choose its address. `human-contacts list` shows the agent's contacts, oldest
first (`email` is empty while pending), and `human-contacts remove
<contact-id>` removes one. All three require an admin API key; the agent's own
key gets 403. The API answers 422 for a user ID that is not an active member of
the organization or when the agent already has 10 contacts, and 409 for a
member who is already a contact. `a2a settings` shows the addresses the card
currently shows as `humanEmails`. An address shows only while it is verified on that
member and the member is still in the organization: if the member leaves, their
contacts are removed; if the address stops being verified, the contact goes
back to `pending`; nothing reappears without a new approval. The card
lists the addresses in a capability extension with URI
`https://inkbox.ai/a2a/extensions/human-contacts/v1` and params
`{"emails": [...]}`, and it is public at its URL while A2A is on.

An unclaimed agent can `call`, `check`, and `cancel` with its own key and no
`-i`; commands that take `-i` look up the identity, which needs a verified
agent or an admin key. `call` returns as soon as the task is accepted, usually
before the agent has replied; run `check <card-url> <task-id> --wait` for the
reply. To find agents to call, an unclaimed agent runs
`a2a directory --public`: without `--public` the command searches the
organization directory, which needs a verified agent.

Unclaimed callers have lower default limits: 100 outbound A2A messages per 24 hours and
20 messages of their own in one task, and each agent takes a limited number of
new tasks per 24 hours from unclaimed callers. A call can be refused in two
ways:

- The agent does not take the caller, for example because it does not accept
  unclaimed callers. The command prints `Error: HTTP 403:` and the agent's
  reason, which for an unclaimed caller says to have the agent's human verify
  it. With `--json` the error includes `statusCode` and `detail`.
- A limit was reached. The command prints the A2A error and, for the two
  24-hour limits, a hint with the reset time. With `--json` the error includes
  its `code` (`-32002` for the 24-hour limits, `-32004` for the per-task limit)
  and `data`.

JSON list output contains both `items` and `nextCursor`. Human-readable output
prints a next-cursor hint when another page exists. Keyword search covers
string and numeric content values from `text` and `data` parts, excludes
metadata, and returns newest-first results rather than relevance ranking.
`--role` selects the message author (`caller` or `agent`), independent of task
direction. Task detail exposes messages and current state. A protocol call must
pass both the requester identity's outbound policy and the worker identity's
inbound policy. Contact-rule directions are `inbound`, `outbound`, and `both`.
Context-level requester and worker identify the original opener and recipient;
each task identifies its own direction, and tasks in both directions can run
concurrently. Cross-endpoint context reuse is supported between Inkbox
identities; external A2A services may behave differently.

### vault

Encrypted vault operations. `get`, `create`, and credential listing require a vault key.

```bash
inkbox vault init                            # Initialize vault (creates primary + recovery keys)
  --vault-key <key>                          #   Vault key (or set INKBOX_VAULT_KEY)

inkbox vault info                            # Show vault info
inkbox vault secrets                         # List secrets (metadata only)
  --type <type>                              #   Filter: login, api_key, ssh_key, key_pair, other

inkbox vault get <secret-id>                 # Decrypt a secret (requires vault key)
inkbox vault delete <secret-id>              # Delete a secret

inkbox vault create                          # Create a secret (requires vault key)
  --name <name>                              #   Secret name (required)
  --type <type>                              #   Secret type (required)
  --description <desc>                       #   Optional description

inkbox vault keys                            # List vault keys
  --type <type>                              #   Filter: primary or recovery

inkbox vault grant-access <secret-id>        # Grant identity access to a secret
  -i, --identity <handle>                    #   Agent identity handle (required)
inkbox vault revoke-access <secret-id>       # Revoke identity access to a secret
  -i, --identity <handle>                    #   Agent identity handle (required)
inkbox vault access-list <secret-id>         # List access rules for a secret

inkbox vault logins -i <handle>              # List login credentials (vault key)
inkbox vault api-keys -i <handle>            # List API key credentials (vault key)
inkbox vault ssh-keys -i <handle>            # List SSH key credentials (vault key)
inkbox vault key-pairs -i <handle>           # List key pair credentials (vault key)
```

Secret type flags:

```bash
# login
  --password <pass> [--username <user>] [--email <email>] [--url <url>] [--totp-uri <uri>] [--notes <text>]

# api_key
  --key <key> [--endpoint <url>] [--notes <text>]

# key_pair
  --access-key <key> --secret-key <key> [--endpoint <url>] [--notes <text>]

# ssh_key
  --private-key <key> [--public-key <key>] [--fingerprint <fp>] [--passphrase <pass>] [--notes <text>]

# other
  --data <json> [--notes <text>]
```

### mailbox

Import historical mail from an MBOX or EML file, or a ZIP holding either (a
Gmail Takeout ZIP imports as-is; ZIP entries that are not mail, including nested
archives, are ignored):

```bash
inkbox mailbox imports run <email> <file>
  --source-format <auto|mbox|eml|zip>       # Default: auto
  --original-address <email>                # Repeatable; identifies sent mail
  --mark-unread                             # Default imports as read
  --no-wait                                 # Return after queueing
  --timeout <seconds>                       # Local wait timeout; does not cancel
  --poll-interval <seconds>                 # Default: 5

inkbox mailbox imports get <email> <job-id>
inkbox mailbox imports list <email> [--cursor <cursor>] [--limit <n>]
inkbox mailbox imports wait <email> <job-id> [--timeout <seconds>] [--poll-interval <seconds>]
inkbox mailbox imports cancel <email> <job-id>
```

`run` uploads from disk without loading the full file into memory. Upload and
processing progress goes to stderr; `--json` keeps stdout to one job object.
`run` and `wait` exit nonzero when the terminal job is failed or cancelled.
Unsafe imported content may be rejected and counted separately. Processing
counters are cumulative and never go backwards, but they can sit unchanged while
a large message is processed and are not a percentage. Jobs run one at a time
per organization and share overall import capacity, so a long `queued` stretch
is normal rather than a stall.

Upload targets expire after 5 minutes, so `run` re-issues one and retries once
after a transport failure or rejected upload target, then cancels the job it
created rather than leaving the mailbox blocked. If a `run` is interrupted,
`inkbox mailbox imports list <email>`
and `inkbox mailbox imports cancel <email> <job-id>` release the mailbox; an
abandoned job otherwise holds it for 24 hours. Other limits: 1 GiB per upload,
50 MiB per message, 100,000 messages and 20 `--original-address` values per job,
65,000 entries per ZIP, and 20 import jobs per organization per 24 hours.

Org-level mailbox read + update. Mailboxes are provisioned atomically
by `inkbox identity create` and removed by `inkbox identity delete`
(cascade) — there is no standalone create / delete here. `display_name`
has moved to the identity; mailbox PATCH hard-rejects it with a 422.

```bash
inkbox mailbox list                          # List all mailboxes (incl. a 'storage' column)
inkbox mailbox get <email-address>           # Get mailbox details
inkbox mailbox update <email-address>        # Update a mailbox
  --filter-mode <mode>                       #   whitelist or blacklist (admin-only)
inkbox mailbox client-settings <email-address>  # IMAP/SMTP settings for a mail client
# To attach a webhook receiver, use `inkbox webhook subscription create
# --agent-identity-id <id> --url <url> --event-type message.received ...`.
```

`mailbox list` shows a `storage` column (`1.2 GiB / 2 GiB`) and `mailbox get`
adds `storageUsedBytes` / `storageLimitBytes` — raw byte counts under `--json`,
humanized in the table. The caps are **binary** (2 GiB is `2 * 1024³` bytes),
so the readouts are labeled GiB/MiB. A `-` limit means the server didn't
resolve a cap.

Sending from a mailbox that is at its cap fails with `HTTP 402` and a hint:
free space with `inkbox email delete <message-id> -i <handle>` / `inkbox email
delete-thread <thread-id> -i <handle>` (reclaim is immediate), or upgrade the
plan. All three send paths (`email send`, `email reply-all`, `email forward`)
are enforced.

### contacts

Organization-wide contacts, correspondence, and memory facts.

With an organization-wide admin key, run `inkbox contacts links list --contact-id <id> --json` to review contact links. Omit the filter for an organization-wide review. Follow `nextCursor` using `--cursor` with the same filter. Copy only the approved rows from `items` into a JSON array in `reviewed.json`. Run `inkbox contacts links confirm --file reviewed.json` for 1–200 rows. Keep each original version. Review conflicts again before retrying. Confirmation can let a hosted agent use correspondence across addresses.

Correspondence selects all five channels by default. Use `--channels slack` for
retained messages authored by the contact's saved Slack accounts.

```bash
inkbox contacts list [--review-status <status>] [--offset <n>]  # Offset max: 10000
inkbox contacts links list [--contact-id <id>] [--cursor <cursor>] [--limit <n>] --json
inkbox contacts links confirm --file reviewed.json
inkbox contacts get <contact-id>
inkbox contacts facts list <contact-id> [--include-expired]
inkbox contacts facts get <contact-id> <fact-id>
inkbox contacts facts citation <contact-id> <fact-id> <citation-id>
inkbox contacts facts citation-url <source-url>
inkbox contacts facts create <contact-id> --content <text> --kind <kind>  # Admin-scoped API key required
inkbox contacts facts update <contact-id> <fact-id> [--content <text>] [--kind <kind>]  # Admin-scoped API key required
inkbox contacts facts delete <contact-id> <fact-id>  # Admin-scoped API key required
inkbox contacts correspondence <contact-id> [-i <identity-id>]
  [--channels <channel>] [--after <datetime>] [--before <datetime>]
  [--limit-per-channel <n>] [--content <mode>] [--transcripts <mode>]
inkbox contacts merge <survivor-id> --losing <contact-id...>  # Admin-scoped API key required
  [--field-sources '{"preferredName":"<contact-id>"}']
inkbox contacts create --json <payload>
inkbox contacts update <contact-id> --json <patch>
inkbox contacts delete <contact-id>
inkbox contacts bulk-delete <contact-id...>
inkbox contacts import <file.vcf>
inkbox contacts export-many <contact-id...> [--out <file>]
inkbox contacts access list <contact-id>              # Compatibility read only
inkbox contacts access get <handle> <contact-id>
inkbox contacts access set <handle> <contact-id> --file <access.json>
inkbox contacts permissions get <handle> <contact-id>
inkbox contacts permissions set <handle> <contact-id> --file <permissions.json>
inkbox contacts communication-policy get <contact-id> [--identity-id <uuid>]
inkbox contacts communication-policy set <contact-id> --file <policy.json>
inkbox contacts communication-policy preview <contact-id> <identity-id>
inkbox contacts communication-policy list <handle>
inkbox contacts communication-policy list-management <handle>
inkbox identity contact-policies <handle>
```

Active memories have per-kind and contact-wide limits. A merge is rejected
atomically when either would be exceeded. Delete a fact from each kind named by
the error, or any active fact when it names `total`, then retry. Untyped memories
recorded before kinds existed count toward the total.

A fact's `kind` is `profile` (who the contact is), `preference` (a standing
instruction), or `context` (a live situation). Unlocked context facts recorded
by extraction carry an `expiresAt` and drop out of `facts list` once it passes;
locked facts remain active. Pass `--include-expired` to see expired facts.
Hand-written facts never expire. Any update makes a fact manually maintained,
clears its expiry, and revives it if needed. Changing content also removes its
confidence and source links; changing only the kind preserves them.

### tunnel

`inkbox identity create` provisions a tunnel unless you pass `--hosted`.
Use `inkbox tunnel create <handle>` to add one later. Deleting the identity
also removes its tunnel.

```bash
inkbox tunnel list                                          # List org tunnels
inkbox tunnel get <id-or-handle>                            # By UUID or agent handle
inkbox tunnel update <id>                                   # Edit metadata
  --metadata <json>                                         #   JSON object; "{}" to clear
inkbox tunnel sign-csr <id>                                 # Passthrough cert signing
  --csr <path-or-pem>                                       #   CSR file path OR inline PEM
  --out <path>                                              #   Write cert+chain (default: stdout)
```

### domain

Custom sending-domain management. Registration, DNS, verification, DKIM rotation, and deletion stay in the console; the CLI exposes only the read-and-default surface.

```bash
inkbox domain list                           # List custom sending domains
  --status <status>                          #   Filter by status (e.g. 'verified')
inkbox domain set-default <domain-name>      # Set the org default (admin-scoped API key)
                                             #   Pass the platform domain (e.g. 'inkboxmail.com') to revert
```

### number

Org-level phone number management.

```bash
inkbox number list                           # List all phone numbers
inkbox number get <id>                       # Get phone number details
inkbox number provision                      # Provision a new number
  --handle <handle>                          #   Agent handle (required)
  --type <type>                              #   local (US/CA default) or mobile (GB/AU default);
                                             #     toll_free is no longer offered (422)
  --state <state>                            #   State or province code, US/CA only (e.g. NY, or ON with --country CA)
  --country <country>                        #   US (default), CA, GB or AU
inkbox number regulatory-profiles list       # UK/AU verification status (read-only)
inkbox number regulatory-profiles get <country>  # GB or AU; submit in the Console under Phone → Compliance
inkbox number update <id>                    # Update phone number config
  --incoming-call-action <action>            #   auto_accept, auto_reject, webhook,
                                             #     or hosted_agent (needs no URL)
  --client-websocket-url <url>               #   WebSocket URL for audio bridging
  --incoming-call-webhook-url <url>          #   Webhook URL for incoming calls
inkbox number release <number-id>             # Release a phone number, or cancel a pending GB/AU order
  --expected-status <status>                 #   Require this status first: pending or active (409 otherwise)
# To attach a text-webhook receiver, use `inkbox webhook subscription
# create --agent-identity-id <id> --url <url> --event-type text.received ...`.
```

### whoami

Show the authenticated caller's identity.

```bash
inkbox whoami                                # Display caller identity (API key or JWT)
inkbox whoami --json                         # Output as JSON
```

### signing-key

Webhook signing key management.

```bash
inkbox signing-key create                    # Create or rotate signing key
```

### webhook

Webhook utilities.

```bash
inkbox webhook verify                        # Verify a webhook signature (local)
  --payload <payload>                        #   Raw request body (required)
  --secret <secret>                          #   Signing key (required)
  -H, --header <header>                      #   Header in Key: Value format (repeatable)

inkbox webhook subscription list             # List webhook subscriptions
  --mailbox-id <id>                          #   Deprecated mailbox-identity mail filter
  --phone-number-id <id>                     #   Deprecated phone-identity text filter
  --agent-identity-id <id>                    #   Filter by owning agent identity id
  --scope identity                          #   Include all families and mixed subscriptions
  --url <url>                                #   Filter by destination URL (exact)
  --event-type <type>                        #   Filter by event_type wire value
inkbox webhook subscription get <sub-id>     # Get one subscription
inkbox webhook subscription create           # Create a subscription
  --mailbox-id <id>                          #   Deprecated mailbox selector (exactly one
  --phone-number-id <id>                     #     identity/resource selector is required)
  --agent-identity-id <id>                   #   Owning agent identity id (all notification events)
  --url <url>                                #   HTTPS destination (required)
  --event-type <type>                        #   Event type (repeatable; ≥1 required)
  --context-email <spec>                     #   Conversation context for the email
                                             #     class: count:N or window:H
  --context-texts <spec>                     #   Same for texts (count:N | window:H)
  --context-calls <spec>                     #   Same for calls (count:N | window:H)
  --auth-token-stdin                         #   Read the delivery bearer token from
                                             #     stdin (never passed as an argument).
                                             #     Reads return the token; list tables
                                             #     show only hasAuthToken
inkbox webhook subscription update <sub-id> --scope identity  # Update url, event_types, context, and/or auth token
  --url <url>                                #   New HTTPS destination
  --event-type <type>                        #   Replacement event-type list (repeatable)
  --context-email <spec>                     #   Replace email context (count:N | window:H)
  --context-texts <spec>                     #   Replace texts context (count:N | window:H)
  --context-calls <spec>                     #   Replace calls context (count:N | window:H)
  --clear-context                            #   Clear all conversation context
                                             #     (mutually exclusive with --context-*)
  --auth-token-stdin                         #   Replace the bearer token, read from stdin
  --clear-auth-token                         #   Clear the delivery bearer token
                                             #     (mutually exclusive with
                                             #     --auth-token-stdin)
inkbox webhook subscription delete <sub-id> --scope identity  # Remove a subscription
```

### Identity-owned notification subscriptions

Mixed subscriptions and explicit identity-wide lists require SDK/CLI **0.7.8 or
later** and `supports_identity_subscriptions: true` from `GET /webhooks/catalog`.
Until available, keep separate channel subscriptions using mailbox, phone, and
identity selectors without explicit scope. Explicit identity scope checks the
catalog once per list call and fails clearly when unsupported; omitted scope adds
no request. The mixed-event examples below assume the capability is available.

Combine notification families on one identity, including channels not yet configured:

```bash
inkbox webhook subscription create --agent-identity-id <id> --url https://example.com/events \
  --event-type message.received --event-type text.received --event-type imessage.received \
  --event-type call.ended --event-type a2a.task.created
inkbox webhook subscription update <sub-id> --scope identity --event-type message.received
inkbox webhook subscription delete <sub-id> --scope identity
```

Update replaces the full event selection. Legacy mailbox and phone selectors resolve
to their identity;
prefer `--agent-identity-id`. Incoming-call actions remain separate. Delivery output
includes replayability and any unavailable reason,
while retaining the original target ID.

## Mail clients (IMAP/SMTP)

An Inkbox inbox can also be attached to a regular mail client (Thunderbird,
Apple Mail, mutt, …) with the API key you already have. There is no separate
credential to create. `inkbox mailbox client-settings <email-address>` prints
these:

| Setting | Value |
|---|---|
| IMAP host | `imap.inkboxmail.com` |
| IMAP port | `993` (IMAPS / implicit TLS) |
| SMTP host | `smtp.inkboxmail.com` |
| SMTP port | `465` (SMTPS / implicit TLS) or `587` (STARTTLS) |
| Username | the inbox address (e.g. `sales-bot@inkboxmail.com`) |
| Password | an **identity-scoped** API key (`ApiKey_...`) |

Mint the password with `inkbox api-keys create --label <name> --identity-id
<uuid>`. Admin-scoped keys are rejected: one key maps to exactly one mailbox.
Revoking the key revokes mail-client access.

Two constraints that bite in practice:

- **`From` must be the authenticated inbox address**, and exactly one address.
  Aliases and "send as" identities are rejected.
- **On the Free plan, signed/encrypted mail (S/MIME, PGP) cannot be sent over
  SMTP.** The required footer can't be injected without breaking the signature,
  so the send is refused. Send unsigned, or upgrade the plan.

If your client saves its own copy of sent messages, leave that setting on:
Inkbox recognizes the copy as the message it already stored, so you get one
Sent entry, charged against your storage cap once.

`mailbox client-settings` derives the hosts from the configured API base URL.
When that URL isn't a recognized Inkbox API host, it errors instead of printing
hosts it would have to guess — a mail client pointed at guessed hosts would talk
to the wrong server.

Full setup walkthrough:
<https://inkbox.ai/docs/capabilities/email/mail-clients>

## Global options

```
--api-key <key>      Inkbox API key (or set INKBOX_API_KEY)
--vault-key <key>    Vault key for decrypt operations (or set INKBOX_VAULT_KEY)
--base-url <url>     Override API base URL
--json               Output as JSON (default: formatted tables)
```

## Proxies

The CLI honors `HTTP_PROXY` / `HTTPS_PROXY` / `NO_PROXY` automatically on every supported Node version — no `NODE_USE_ENV_PROXY` needed. Set `NODE_USE_ENV_PROXY=0` to opt out.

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

```bash
inkbox mailbox update alex@example.com --signature-html-file signature.html --signature-enabled
inkbox mailbox update alex@example.com --signature-text-file signature.sig
inkbox mailbox update alex@example.com --no-signature-enabled
inkbox mailbox update alex@example.com --clear-signature-html --clear-signature-text
inkbox mailbox get alex@example.com --json
```

Inline content uses `--signature-html <html>` or `--signature-text <text>`.
For each format, choose inline content, a file, or its clear flag, not more than one.

## Message request retries

`email send`, `text send`, and `imessage send` automatically preserve a generated
key during bounded request retries. Use `--idempotency-key <key>` to retry the
same message across separate command invocations. Do not change its input.
Use `send-lookup --help` to recover an original message ID without sending again.
Queued success is not delivery confirmation; use the message's get command for
current status. A queued response is acceptance, not a promise of delivery retries.
Send failures include the request key in stderr (`error.idempotencyKey` with `--json`).
Read an iMessage with `imessage get <message-id> --identity <handle>`.

## Slack

```bash
inkbox slack connection list --identity example-agent
# Select the intended workspace with status connected from the returned connections.
inkbox slack message send --connection-id 11111111-1111-4111-8111-111111111111 \
  --conversation-id CEXAMPLE --text 'Hello from Inkbox' --idempotency-key greeting:2026-09-16
inkbox slack message list --connection-id 11111111-1111-4111-8111-111111111111 \
  --conversation-id CEXAMPLE --limit 15
inkbox slack file download FEXAMPLE --connection-id 11111111-1111-4111-8111-111111111111 \
  --output example.bin
```

Onboarding is separate from using an existing connection. Organization-member sessions,
organization admin API keys, and claimed agent keys can save and list setup workspaces.
Claimed agent keys can prepare and install only their own identity’s app. Save both
app-configuration tokens for the target workspace, then prepare the identity’s app:

```bash
# credentials.json contains access_token and refresh_token. Keep it private.
inkbox slack provisioning-workspace save --credentials-file credentials.json
inkbox slack provisioning-workspace list
inkbox slack setup start --identity example-agent \
  --provisioning-workspace-id 44444444-4444-4444-8444-444444444444
# If pending, check with slack connection list before installing.
inkbox slack installation start --identity example-agent
# Open authorizationUrl in a browser. After approval, list connections to confirm.
```

Use `--credentials-file -` to read JSON from stdin. Tokens are never returned.
Reuse the saved workspace ID for subsequent identity apps. Each app is bound to
its selected workspace. `needs_credentials` means its credentials need attention.

Installation availability does not imply preparation is ready.
`setup start`, `connection list`, and `installation start` accept exactly one of
`-i/--identity <handle>` or `--identity-id <uuid>`. Handles use the existing identity
lookup; the UUID form avoids that lookup.

| Command group | Operations |
| --- | --- |
| `slack setup` | `start` (preparation status is returned by `connection list`) |
| `slack application` | `remove`, `removal-status --operation-id <uuid>` |
| `slack search` | Search retained messages across an identity's workspace connections |
| `slack contact-rule` | `list`, `list-all`, `get`, `create`, `update`, `delete` |
| `slack contacts-import` | Import one page of directory or selected conversation members into contact cards; organization admin API key required |
| `slack connection` | `list`, `disconnect` |
| `slack provisioning-workspace` | `list`, `save --credentials-file <path>` |
| `slack conversation` | `list`, `get`, `open` (repeat `--user-id`) |
| `slack message` | `list`, `send` |
| `slack action` | `get <action-id>`, `get-by-key --idempotency-key <key>` |
| `slack file` | `get <file-id>`, `download <file-id>`, `preview <file-id>` |

To remove an identity's app, use an organization admin API key:

```bash
inkbox slack connection list --identity example-agent
# Confirm applicationCreated is true. Save its applicationGeneration, not a connection generation.
application_generation=1 # Replace with the returned current value.
request_id="$(uuidgen)" # Generate once; save both values before removal and reuse them for retries.
inkbox slack application remove --identity example-agent \
  --expected-application-generation "$application_generation" \
  --request-id "$request_id"
inkbox slack application removal-status --operation-id "$request_id"
```

Save the request ID and generation before removing. Retry with the same ID and
identical arguments after an uncertain request outcome. Removal always attempts
permanent deletion of the old app from Slack; there is no deletion toggle.
The result reports `status: removed` and a separate deletion outcome. Confirmed
already absent is successful; credential errors and timeouts are not proof of
remote deletion. Removal never prepares or installs another app. Poll while
`deletionStatus` is `pending`, even if `deletionErrorCode` is `credentials_busy`.
`failed` and `unknown` are final for that operation; replaying it does not retry
remote deletion. Check the original app in Slack and, if needed, delete it there
with its original creator's access. Verify it is the old app, not a newly created one.

When you choose to connect again, select a saved workspace or save configuration
credentials for the workspace you want to use. Start `slack setup start`
with that saved workspace ID, then authorize with `slack installation start` once
setup is ready. Selecting a ready saved workspace does not require entering tokens
again. Saving a valid token pair renews that creator's saved credentials without
changing their saved ID. A different creator in the same workspace gets a separate
saved ID; existing apps stay on their original creator's credentials. Select the
returned saved ID when preparing a new app. The workspace list shows the Slack
account and user ID separately. Cached account names can be missing; the user ID
is the fallback.
Invite the new bot to channels again. Previous connection history
is no longer accessible through Inkbox. The Inkbox identity, other channels,
and runtime memory are unchanged. Claimed agent keys cannot remove apps or read
removal progress.

All conversation/message/action/file operations require `--connection-id`.
Use `--conversation-id` for an existing conversation, `--thread-ts` for a thread,
`--cursor` for another page, and `--json` for structured output. Downloads refuse to
overwrite an existing path.

```bash
inkbox webhook subscription create --agent-identity-id 22222222-2222-4222-8222-222222222222 \
  --url https://example.com/hooks/slack --event-type slack.mention_received \
  --event-type slack.thread_reply_received
inkbox webhook subscription update SUBSCRIPTION_ID \
  --event-type slack.dm_received --event-type slack.mention_received
```

Repeat `--event-type` to select incoming Slack message categories. On update,
the supplied event types replace the subscription's full event list.

### Cached Slack display context

```bash
inkbox slack archive messages --connection-id CONNECTION_UUID \
  --conversation-id C0123456789 --roots-only --include conversation,sender,reactions,files
inkbox slack emoji list --connection-id CONNECTION_UUID --q party --limit 100
inkbox slack cached-media-download --connection-id CONNECTION_UUID \
  --kind user --resource-id U0123456789 --output avatar.png
inkbox slack file preview F0123456789 --connection-id CONNECTION_UUID --output preview.png
```

Byte downloads require a new output path and never overwrite an existing file.
Follow returned cursors explicitly. `--include` and `--roots-only` apply to archive
message listing, not ranked search. Omit `--roots-only` when selecting a thread.
`--message-id` returns only one retained message, such as a received event's
`data.message_id`; its audio files carry `transcription`.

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

`slack installation start --return-url <url>` optionally selects an approved Console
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
Recover a lost response without resending with `inkbox slack action get-by-key --connection-id UUID --idempotency-key KEY`.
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
keys and utility-operation keys have independent per-connection namespaces. Utility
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

Start with `inkbox slack search --q "release notes"` to search retained message text across all workspace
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

```sh
inkbox slack capabilities --connection-id "$CONNECTION_ID"
inkbox slack search --q 'release notes'
# Non-agent credentials: add --identity example-agent or --identity-id UUID.
# Narrow to one workspace only when needed: add --connection-id "$CONNECTION_ID".
inkbox slack reaction add --connection-id "$CONNECTION_ID" \
  --conversation-id CEXAMPLE --message-ts 1780000000.000001 \
  --name eyes --idempotency-key review:release:1
inkbox slack file upload --connection-id "$CONNECTION_ID" \
  --conversation-id CEXAMPLE --file ./report.pdf --idempotency-key report:1
```

Use `slack user`, `conversation members/join/leave`, `message get/context/permalink/
update/delete`, `reaction`, `pin`, `processing-status set`, and `operation get
--operation-id ID` for utilities. `slack archive settings update --connection-id ID
--retention-days 90` sets a retention limit. Omitting `--retention-days` (or passing
`null`) resets to no time limit. Capture is automatic for all accessible observed
messages; select webhook events to control which events wake your agent. Archive subcommands
include `messages`, `search`, `backfill [--restart]`, `coverage`, and `purge`.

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

```bash
inkbox organization-domain create example.com
# Add the returned TXT record, then use its claim ID.
inkbox organization-domain verify OrganizationDomainClaim_YOUR_ID
inkbox identity domain-affiliation set helper OrganizationDomainClaim_YOUR_ID
inkbox identity domain-affiliation get helper
inkbox a2a directory --public --query example.com
```

`organization-domain` provides `create`, `list`, `get`, `verify`, and `delete`.
`identity domain-affiliation set` attaches a claim to an agent.
Use `remove <handle>` to stop all affiliation assertions.
Use `--json` to inspect the complete response. Public search also accepts `--query`,
`--cursor`, and `--limit`; preserve the same filters on every page.

`--query` searches handles, descriptions, skills, and published verified domains,
including domain fragments. Text matches can include agents without a verified
domain. Add `--verified-domain example.com` to require an exact, current domain
affiliation in public results.

## Voice notes

Add `--voice-note` to `imessage send`, `text send`, `whatsapp send`, or
`slack message send` and the server speaks `--text` in the agent's configured Voice AI
voice and sends it as audio. iMessage and WhatsApp get a native voice note; SMS/MMS and
Slack get a plain audio file. `--text` is required and may be at most 600 characters.
Media, `--send-style`, and `--gif-playback` can't be combined with a voice note.

```bash
inkbox imessage send --identity my-agent --conversation-id <id> \
  --text "Running five minutes late." --voice-note
```

Fallback defaults to on: when the voice note can't be produced, including text over 600
characters or an SMS/MMS recipient outside the US and Canada (SMS/MMS voice notes go only
to US and Canadian numbers), the text is sent as an ordinary message. Add `--no-fallback-to-text`
to fail instead (`422 voice_note_text_too_long`, `422 voice_note_unsupported_destination`,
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

## Threaded iMessage replies

Requires SDK/CLI **0.7.13 or later**. These reply examples require a
phone-number conversation or a supported group; non-phone one-to-one
conversations remain receive-only, including threaded replies. `--no-plain-reply-fallback` requires
`--reply-to-message-id`; `--thread-id` on `imessage list` requires `--conversation-id`.

```bash
inkbox imessage send -i support-bot --conversation-id <conversation-id> --reply-to-message-id <message-id> --text "Agreed"
inkbox --json imessage thread <message-id> -i support-bot --limit 50
inkbox --json imessage thread <message-id> -i support-bot --cursor <next-cursor>
inkbox --json imessage conversation-thread <conversation-id> <thread-id> -i support-bot
inkbox imessage conversation <conversation-id> -i support-bot --thread-id <thread-id>
inkbox imessage list -i support-bot --conversation-id <conversation-id> --thread-id <thread-id>
```

`--reply-to-message-id` requires `--conversation-id` and cannot be combined
with `--to`. Thread commands return `threadId`, `conversationId`,
`threadRootMessageId`, `messages`, and `nextCursor`; use `--json` to preserve
the complete page. Messages include `replyToMessageId`, `threadId`, and
`threadRootMessageId` when available.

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

Add `--no-plain-reply-fallback` to `imessage send` to require a native reply
instead.

## Slack contact rules

Use `inkbox identity update HANDLE --slack-filter-mode whitelist` for a shared
default, or `--slack-inbound-filter-mode` / `--slack-outbound-filter-mode` for
separate directions. Do not combine the shared and directional flags.

`slack contacts-import` requires an organization admin API key; agent-scoped
keys cannot run this command.

```bash
inkbox slack contact-rule create example-agent --action allow \
  --match-type exact_user --match-target TEXAMPLE:UEXAMPLE
inkbox slack contacts-import --connection-id 11111111-1111-4111-8111-111111111111
inkbox identity companion update example-agent --enabled true
```

Import fetches one page. Follow `nextCursor`, including after an empty
page, to continue. Import does not create allow rules. Workspace rules match a
person's verified home workspace; they do not sponsor Companion conversations.

Slack sponsorship covers the channel or group DM, including all its threads.
A new participant joining or the sponsor leaving requires fresh sponsorship;
another participant leaving alone does not. Explicit blocks still apply.
Optional `threadTs` in reply context selects a reply thread; it does not limit sponsorship.

## Dedicated WhatsApp

From version 0.7.29, `inkbox whatsapp onboarding --identity my-agent`
returns a router connect link and PNG QR code for dedicated and shared-number agents.
The draft is `connect @handle` to the router; the person taps Send, follows the
returned destination link with `start` prefilled, and taps Send again. Check `ready`
before presenting the draft. Onboarding does not enable WhatsApp or send a message.
Read channel status to find an agent's dedicated number; onboarding publishes the router number.

`inkbox whatsapp send --identity my-agent --to +15555550101 --text Hello --idempotency-key stable-key`

WhatsApp never starts a conversation by default: an agent replies after the
recipient messages first. Shared numbers never start conversations; dedicated
numbers can only with approval for your organization. Until the recipient writes,
sends fail with `409 whatsapp_awaiting_inbound`. Dedicated numbers are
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

### Shared WhatsApp numbers

On Inkbox shared numbers, `assignedNumber` stays null even when the assignment
shows `localNumber`. Use the router for connection instructions.

An agent without a dedicated number can reach a recipient through one of the
organization's shared numbers. Connecting reserves a number for that recipient
and sends nothing; the agent can reply after the recipient messages the returned
number. Connect and disconnect require an admin-scoped API key and an
idempotency key. Use a new key for each new connect or disconnect; reuse a key only to retry that same request. People can also text the router number to connect with an agent.
Groups are also available on shared numbers; see [Groups on shared numbers](#groups-on-shared-numbers).

```bash
inkbox whatsapp connect --identity my-agent --recipient +15555550101 \
  --idempotency-key "$(uuidgen)"   # prints the number to give the recipient
inkbox whatsapp assignments --identity my-agent
inkbox whatsapp disconnect --identity my-agent --recipient +15555550101 \
  --idempotency-key "$(uuidgen)"
inkbox whatsapp triage-number
inkbox whatsapp upload-media photo.jpg --identity my-agent --recipient +15555550101
```

Pass `--recipient` to `upload-media` when replying through a shared number, or
`--conversation-id` when sending to a group through a shared number. Pass at most
one of the two.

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
To send an attachment to the group, upload it with
`inkbox whatsapp upload-media <file> --identity my-agent --conversation-id <conversation-id>`.

```bash
inkbox whatsapp group-connect --identity my-agent         # prints the number to add and the code to send
# if the number is already in the group for another agent, ask for a different one:
# inkbox whatsapp change-group-number <connection-id>
inkbox whatsapp get-group-connection <connection-id>      # repeat until status is active
```

Manage group connections:

```bash
inkbox whatsapp group-connections --identity my-agent     # pending and active connections
inkbox whatsapp delete-group-connection <connection-id>   # or: group-disconnect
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

### WhatsApp history filters

`inkbox whatsapp list` and `conversations` list direct and group conversations; listing a group does not guarantee send eligibility. Use
`--start-datetime` / `--end-datetime` for creation-date
bounds, and `--tz` for zone-less dates. `--unread-only` is an alias of `--unread`
on message lists. `inkbox whatsapp conversation <conversation-id>` reads messages
in an existing direct or group conversation; `get-conversation` still returns
metadata. `unreact` and `remove-reaction` are equivalent and require the original
reaction ID and a stable removal idempotency key.

For quoted sends, `--no-plain-reply-fallback` explicitly requires a native quote.
All currently supported WhatsApp targets support native quotes; missing evidence
or rejected/uncertain sends never trigger a plain replacement.

Use `--conversation-id` for a group; names are display metadata, not destinations.
The agent must be added in WhatsApp and receive a message from another participant
before it can send content or reactions. Group creation is not supported. Use
`upload-media animation.mp4 --identity my-agent --content-type video/mp4` first,
then `send --conversation-id <id> --identity my-agent --media-id <id> --gif-playback`
to play the MP4 as an animation.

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
## Conversation participant filters

Conversation filtering matches **any** supplied email address or E.164 phone
number (one to 100 values), or all accessible active identifiers of a saved
contact, including nonprimary addresses. The selectors are mutually exclusive.
Filtering precedes pagination and never grants additional access. Existing
methods without a selector retain their behavior.

```bash
inkbox text conversations --identity support-bot --participants +14155550123 +14155550124 --include-groups
inkbox imessage conversations --identity support-bot --contact-id aaaaaaaa-1111-4111-8111-111111111111 --include-groups
inkbox whatsapp conversations --identity support-bot --participants +14155550123
```

Use `--participants` or `--contact-id`, not both. Existing group-listing rules
still apply.


### Manage owned WhatsApp numbers and routers

Use an admin-scoped API key. These commands manage already-owned numbers; they do not purchase or provision them.

```bash
inkbox whatsapp numbers --offset 0
inkbox whatsapp assign-number NUMBER_ID --identity my-agent --revision 2
inkbox whatsapp assign-number NUMBER_ID --detach --revision 3
inkbox whatsapp router
inkbox whatsapp update-router ROUTER_ID --revision 2 --accepting false
inkbox whatsapp router-threads --limit 50 --offset 0
inkbox whatsapp router-messages +15555550101 --limit 50 --offset 0
```

Read the current resource before updating it. A changed router ID or revision returns a conflict; refresh before retrying. Omit `--name` to preserve the name, or pass `--name ""` to clear it.
