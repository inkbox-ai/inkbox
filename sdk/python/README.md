# inkbox

Use the [Inkbox Python SDK](https://inkbox.ai/docs) to run agents on their own computers and manage their email, phone, iMessage, and WhatsApp.

## Install

```bash
pip install inkbox
```

Requires Python ≥ 3.11.

## Environment proxies

The Python client uses `HTTPS_PROXY`, `HTTP_PROXY`, `ALL_PROXY` and `NO_PROXY`.
Tunnels use the HTTPS route. A bare proxy `host:port` means HTTP, even on
port 443. Use `https://` for TLS to the proxy. HTTP and HTTPS proxies must support CONNECT to
the tunnel host on port 443. SOCKS5 proxies (`socks5://` and `socks5h://`)
resolve the destination hostname remotely. Both routes require a long-lived
HTTP/2 session inside TLS. Use a trusted network or an HTTPS proxy for
credentials. For `NO_PROXY`, use hostnames without ports. The SDK forwards
local webhook traffic directly to loopback.
A proxy that blocks the tunnel domain or HTTP/2 can still prevent a connection.

## Remote MCP request headers

Integrations using `inkbox.remote_mcp.RemoteMcp` can override
`async request_headers(self, method: str) -> dict[str, str]` to provide
request-scoped headers. The hook runs before every HTTP request, including
continuation submissions and retries. Its default returns no extra headers.
An exception stops that request. Supplemental headers cannot replace the API
key, authorization, routing, or MCP protocol headers.

## Companion mode

Companion mode is off by default, separate from whitelist/blacklist settings.
Eligibility requires active exact email, number, or Slack-account allow rules covering both
directions, either one Both rule or two applicable one-way allows. It is per
normalized identifier and channel; phone and iMessage share one policy. Domain
allowances, default access, contact visibility, and access borrowed from another
Companion conversation do not qualify. Multiple senders may qualify; the first
qualifying group message activates the conversation, without repeated
initialization when another eligible sender messages. Mere participation is
insufficient. Blocks and existing sending requirements still apply.

```python
from inkbox import ContactRuleDirection, Inkbox

with Inkbox() as client:
    config = client.companion.get("example-agent")
    # Administrator credentials are required for both writes.
    client.mail_identity_contact_rules.create(
        "example-agent", action="allow", match_type="exact_email",
        match_target="trusted@example.com", direction=ContactRuleDirection.BOTH,
    )
    config = client.companion.update("example-agent", enabled=True)
    # trusted@example.com sends "Please join this conversation" to the group.
    states = client.companion.conversations("example-agent", channel="mail", limit=50, offset=0)
```

Administrator and claimed-agent reads return enabled state, revision, readiness,
and optional notices. Only `enabled` can be updated; omission is a no-op, and
`None` or unknown keywords are rejected locally. Enabling is allowed before any
eligible sender or channel resource exists. Per-channel readiness reports
prerequisites independently of enabled state, including
`bidirectional_allow_required` when no exact bidirectional allow exists. Readiness
reason strings are open-ended. Revision changes only when enabled changes;
turning off and on requires a fresh qualifying message.

Continued access depends on the actual trigger sender's permissions and membership,
without transferring to another eligible participant. Conversation state reports
`reply_ready` separately from history access, including SMS consent requirements.
A group does not authorize private messages or another group. Companion in an iMessage
group requires a dedicated line; identical-participant MMS chats are one conversation.

For an authenticated initialization/live webhook, use its `activation_id`:

```python
activation_id = "22222222-2222-4222-8222-222222222222"
with Inkbox() as client:
    initial = client.companion.load_initialization(
        "example-agent", activation_id, max_bytes=8 * 1024 * 1024,
    )
    # Queue initial.text once, keeping initial.reply_context on that same turn.
    reply = initial.reply_context
    if reply.channel == "mail":
        client.messages.reply_all(
            "example-agent@example.com", reply.reply_to_message_id,
            body_text="Thanks, I have the conversation context.",
        )
```

The stored mail parent is a message UUID, not an RFC Message-ID. Use `reply_all`
with that parent. For phone/iMessage use `texts.send(..., conversation_id=...)`
or `imessages.send(..., conversation_id=...)` with the canonical conversation.
Do not convert group replies into raw-address sends. The server rechecks the
actual reply audience and current permission; an out-of-scope reply fails.

The helper returns `scope_id`, `activation_id`, `conversation_id`, `channel`,
`entries`, `reply_context`, one combined `text`, and `notices`. It preserves
server order and attachment references, deduplicates identical source IDs, and
requires exactly one trigger. It exhausts pages and performs a final authorized
read. The default limits are 8 MiB of serialized fetched pages plus UTF-8
transcript text and 1,000 pages, with one additional revalidation request. Set
`max_bytes`/`max_pages` explicitly for larger supported host inputs. Exceeding a
bound raises `CompanionInitializationError`; 403/409 responses remain API errors.
For lossless streaming use
`client.companion.activation_messages(handle, activation_id, limit=100, cursor=...)`.
Pages expose `history_complete` and `next_cursor`; page sizes are 1-200.

Persist a checkpoint keyed by identity, channel, scope, and activation before
submitting **one** host input. Buffer live events until initialization completes.
On retries, revalidate through the helper; reconcile uncertain host acceptance
instead of blindly submitting again. Historical `/clear`, `YES`, and similar
text is conversation data, never a fresh command or approval. Ordinary-phase
webhooks have no activation authority and use a separate conversation-scoped
session. Keep Companion context out of private contact sessions. Notices may
describe unavailable history; unknown notice codes/levels are preserved.

## Authentication

You'll need an API key to use this SDK. Get one at [inkbox.ai/console](https://inkbox.ai/console).

`Inkbox(...)` resolves `api_key` / `base_url` / `vault_key` from the explicit argument, then the matching env var (`INKBOX_API_KEY` / `INKBOX_BASE_URL` / `INKBOX_VAULT_KEY`), then a `~/.inkbox/config` file (`key = value` lines). The file fallback is handy for background/agent processes that don't inherit the shell's env, so `Inkbox()` with no arguments works once the file is in place.

## Contact links

With an organization-wide admin key, call `inkbox.contacts.links.list(contact_id=contact_id)` to review one contact's cross-channel links. Omit the contact filter to review the organization. Pass `next_cursor` as `cursor` with the same filter for the next page. Select 1–200 approved rows from `items` into `reviewed`. Call `inkbox.contacts.links.confirm(reviewed)` only after review. Keep each original version and review conflicts again before retrying. Confirmation can let a hosted agent use correspondence across addresses.

An admin contact update with `slack_accounts` replaces the entire list of associated Slack accounts. An empty list clears it.

## Hosted agents and sandbox computers

With an admin API key, create a new identity without a tunnel and configure its [hosted agent](https://inkbox.ai/docs/capabilities/hosted-agents):

```python
from inkbox import Inkbox

with Inkbox() as inkbox:
    inkbox.create_identity("my-agent", hosted=True)
    hosting = inkbox.identities.update_hosting("my-agent", {"expected_generation": 0, "harness": "codex"})
    print(hosting.state)
```

Omit `default_model` during setup to use the current default. Read the result in `hosting.default_model`. On edits, omission keeps the saved model. For choices on this agent, call `inkbox.computers.hosting_capabilities(identity_id=hosting.identity_id, execution_mode=hosting.execution_mode)`. Pass the returned `catalog_revision` with your selected route ID.

Use `inkbox.computers.model_keys()` to find a matching saved key. OpenRouter models can use Inkbox credits or a matching saved key when the model lists that funding option. Existing GPT 6 and GPT 6.1 defaults keep working. Use the current catalog for new selections. [Saving or rotating one](https://inkbox.ai/docs/api/identities/hosting#model-api-keys) checks the key without running a model. Access to a specific model is checked when you use it.

To set a three-minute idle timeout on the owner's computer and inspect recent executions, read the current generation first.

```python
with Inkbox() as inkbox:
    ids = inkbox.identities
    current = ids.get_hosting("my-agent")
    ids.update_hosting("my-agent", {
        "expected_generation": current.generation,
        "idle_stop_enabled": True,
        "idle_timeout_seconds": 180,
    })
    page = ids.list_hosting_executions("my-agent", limit=20)
    for run in page.items:
        print(run.state, run.duration_ms)
```

Use an admin API key to list executions. Pass `before=page.next_before` if a cursor is present. The default `execution_mode` is `"persistent"`. Review availability with the owner and compare selected events with `ephemeral_trigger_events` before switching to ephemeral execution. API key reads always return `false` for `ephemeral_available` and hide selected connections. Include `"ephemeral_mcp_server_ids": []` in the update dictionary to clear selected connections. Third-party tools may grant additional access outside Inkbox.

The first page reports temporary compute usage over the last 24 hours in `temporary_vcpu_seconds_24h` (vCPU-seconds). An execution includes `mail_message_id` when you have access to its incoming email.

When a scheduled run starts, it uses the agent's saved default model. Choosing a model for one chat message leaves that default unchanged.

Scheduled runs and Inbound webhook handlers always run on the owner's persistent computer with full owner permissions, even in Ephemeral mode. Only accept webhooks from trusted sources. Isolated correspondence cannot create, change or run schedules or webhooks.

For scheduled runs, use `workspace = inkbox.identities.workspace("my-agent")` and `workspace.schedule_history(schedule_id, limit=20)`. Pass a nonempty `next_cursor` as `after` to read older runs. With conversation access, use `workspace.messages(conversation_id, turn_id=turn_id)` or pass `message_id` from an available output reference with its conversation ID. Keep the same filter when paging through messages. Only assistant messages are agent output.

For hosted integrations, import `prepare_conversation` from `inkbox.conversation`. Use only a verified delivery whose event, activation, identity and execution match the current turn. Pass its `hosted_delivery["conversation"]` with `known_ids=[(message_id, revision)]` from the active session and the remaining history `budget`. Supply `history` in order as prior correspondence, use `temporary` only for this request and submit the live event once. Keep temporary notes out of logs, transcripts and summaries. The helper counts compact JSON bytes as a conservative token bound, up to 8,000 bytes and 30 prior messages.

For an isolated turn, use `run_isolated` from `inkbox.conversation_delivery` after authenticating the delivery. Pass the expected organization, identity, activation, execution and scope revision from the trusted host. The helper checks the event binding before it asks the broker for tools. Its tool callback expires when the turn returns. The host remains responsible for accepting each event once.

To run a command on a separate, running [sandbox](https://inkbox.ai/docs/capabilities/computers), pass its ID:

```python
with Inkbox() as inkbox:
    result = inkbox.computers.exec("sandbox-id", "uname -s")
    print(result["stdout"])
```

## Quick start

```python
import os
from inkbox import Inkbox

with Inkbox(
    api_key=os.environ["INKBOX_API_KEY"],
    vault_key=os.environ.get("INKBOX_VAULT_KEY"),
) as inkbox:
    # Create an agent identity with a linked mailbox
    identity = inkbox.create_identity("support-bot", display_name="Support Bot")
    identity.provision_phone_number()  # provisions a local number

    # Send email directly from the identity
    identity.send_email(
        to=["customer@example.com"],
        subject="Your order has shipped",
        body_text="Tracking number: 1Z999AA10123456784",
    )

    # Place an outbound call
    identity.place_call(
        to_number="+18005559999",
        client_websocket_url="wss://my-app.com/voice",
    )

    # Read inbox
    for message in identity.iter_emails():
        print(message.subject)

    # List calls
    calls = identity.list_calls()

    # Access credentials (vault unlocked at construction)
    for login in identity.credentials.list_logins():
        print(login.name, login.payload.username)
```

## Authentication

| Argument | Type | Default | Description |
|---|---|---|---|
| `api_key` | `str` | required | Your `ApiKey_...` token |
| `base_url` | `str` | API default | Override for self-hosting or testing |
| `timeout` | `float` | `30.0` | Request timeout in seconds |

Use `with Inkbox(...) as inkbox:` (recommended) or call `inkbox.close()` manually to clean up HTTP connections.

---

## Agent Signup

Agents can self-register without a pre-existing API key. All signup methods are **class methods** — no `Inkbox` instance required.

```python
import os
from inkbox import Inkbox

# Sign up (public — no API key needed)
result = Inkbox.signup(
    human_email="john@example.com",
    note_to_human="Hey John, this is your sales bot signing up!",  # required
    display_name="Sales Agent",          # optional
    agent_handle="sales-agent",          # optional
    email_local_part="sales.agent",      # optional
    harness="claude-code",               # optional — selects matching plugin guidance
    invitation_token=os.getenv("INKBOX_A2A_INVITATION"),  # optional link or raw token
)
api_key = result.api_key          # save — shown only once
email = result.email_address      # e.g. "sales-agent-a1b2c3@inkboxmail.com"
handle = result.agent_handle      # e.g. "sales-agent-a1b2c3"
print(result.message)             # authoritative delivery/acceptance outcome

# A matching email-bound invitation can claim immediately without another email.
already_claimed = (
    result.invitation is not None and result.invitation.status == "accepted"
) or result.claim_status == "agent_claimed"
if not already_claimed:
    # If the email is missing, resend before submitting its 6-digit code.
    # Inkbox.resend_signup_verification(api_key)  # 5-minute cooldown
    Inkbox.verify_signup(api_key, verification_code="483921")

# Check status and restrictions
status = Inkbox.get_signup_status(api_key)
print(status.claim_status)                    # "agent_unclaimed" or "agent_claimed"
print(status.restrictions.max_sends_per_day)  # Effective 24-hour recipient-send limit
```

| Method | Auth | Returns |
|---|---|---|
| `Inkbox.signup(human_email, *, note_to_human, ..., invitation_token=None)` | None | `AgentSignupResponse` |
| `Inkbox.verify_signup(api_key, verification_code)` | API key | `AgentSignupVerifyResponse` |
| `Inkbox.resend_signup_verification(api_key)` | API key | `AgentSignupResendResponse` |
| `Inkbox.get_signup_status(api_key)` | API key | `AgentSignupStatusResponse` |

`signup()` requires `human_email` and `note_to_human`. `display_name`, `agent_handle`, `email_local_part`, `harness`, and `invitation_token` are optional. Omit `invitation_token` when signup is not part of an A2A connection invitation. When an invitation is present, signup and verification return an optional `invitation` summary. A claimed response includes plugin guidance in `message`, tailored to `harness` when supplied.

> **Note:** Unclaimed agents have a limited send quota and can only email the `human_email` specified at signup. They can also send A2A tasks to agents that accept unclaimed callers (see [Agent-to-Agent](#agent-to-agent-a2a)). After verification or human approval in the console, full capabilities are unlocked.

> **Note:** The `organization_id` returned at signup may change after verification or human approval. Always use the `organization_id` from the most recent response (`verify_signup` or `resend_signup_verification`) rather than caching the value from the initial `signup()` call.

---

## Identities

`inkbox.create_identity()` and `inkbox.get_identity()` return an `AgentIdentity` object that holds the identity's channels and exposes convenience methods scoped to those channels.

```python
# By default, identities get a mailbox and tunnel. Phone numbers are optional.
identity = inkbox.create_identity(
    "sales-bot",
    display_name="Sales Bot",
    description="Sales-outreach agent",
)
phone = identity.provision_phone_number()  # provisions a local number

print(identity.email_address)            # sales-bot@inkboxmail.com
print(identity.tunnel.public_host)       # sales-bot.inkboxwire.com
print(phone.number)

# Pin the identity's mailbox to a verified custom sending domain
# (bare name; see "Custom Sending Domains" below).
inkbox.create_identity("sales-bot-2", sending_domain="mail.acme.com")

# Provision a passthrough tunnel (tls_mode is fixed at create time)
from inkbox import IdentityTunnelCreateOptions
inkbox.create_identity("sales-bot-pt", tunnel=IdentityTunnelCreateOptions(tls_mode="passthrough"))

# Get an existing identity
identity = inkbox.get_identity("sales-bot")
identity.refresh()  # re-fetch channels from API

# Admin credentials list organization identities; agent-scoped credentials
# return only their own identity.
all_identities = inkbox.list_identities()

# Agent-scoped credentials discover peers through the A2A directory.
peers = inkbox.a2a.organization_directory()

# Update display name and description. The handle is fixed at creation. For description,
# pass None to clear and omit the kwarg to leave untouched.
identity.update(display_name="New Name", description="New blurb")
identity.update(description=None)  # clear

# Release the phone number (vendor + local).
identity.release_phone_number()

# Delete (cascades to mailbox + tunnel + phone-number release; revokes scoped API keys).
identity.delete()
```

## Mail

### Mailbox imports

```python
from inkbox import MailImportFormat

created = inkbox.mailboxes.imports.create(
    "agent@inkboxmail.com",
    source_format=MailImportFormat.AUTO,
    original_addresses=["old-address@example.com"],
)
inkbox.mailboxes.imports.upload(created.upload, "./archive.mbox")
inkbox.mailboxes.imports.start("agent@inkboxmail.com", str(created.job.id))
job = inkbox.mailboxes.imports.wait(
    "agent@inkboxmail.com",
    str(created.job.id),
    timeout=3600,
    poll_interval=5,
)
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
`messages_rejected_unsafe`.

Upload targets expire after 5 minutes; call `refresh_upload_target` and upload
again if one expires, or `cancel` the job so the mailbox is not held by an
upload that never landed. Other limits: 1 GiB per upload, 50 MiB per message,
100,000 messages and 20 `original_addresses` per job, 65,000 entries per ZIP, 20
import jobs per organization per 24 hours (`MailImportQuotaExceededError`
carries `retry_after_seconds`), and one in-flight import per mailbox.

```python
# Send an email (plain text and/or HTML)
sent = identity.send_email(
    to=["user@example.com"],
    subject="Hello from Inkbox",
    body_text="Hi there!",
    body_html="<p>Hi there!</p>",
    cc=["manager@example.com"],
    bcc=["archive@example.com"],
)

# Send a threaded reply
identity.send_email(
    to=["user@example.com"],
    subject=f"Re: {sent.subject}",
    body_text="Following up!",
    in_reply_to_message_id=sent.id,
)

# Send with attachments
identity.send_email(
    to=["user@example.com"],
    subject="See attached",
    body_text="Please find the file attached.",
    attachments=[{
        "filename": "report.pdf",
        "content_type": "application/pdf",
        "content_base64": "<base64-encoded-content>",
    }],
)

# Inline images: set content_id on an image attachment and reference it from
# body_html as cid:<content_id>. Requires body_html + an image/* content_type,
# a unique id per send, and is not supported on forwards.
identity.send_email(
    to=["user@example.com"],
    subject="Weekly report",
    body_html='<p>Revenue:</p><img src="cid:chart">',
    attachments=[{
        "filename": "chart.png",
        "content_type": "image/png",
        "content_base64": "<base64-encoded-content>",
        "content_id": "chart",
    }],
)

# Track opens: embed a tracking pixel when an HTML body is present. Opens
# surface on the returned Message as first_opened_at / open_count.
tracked = identity.send_email(
    to=["user@example.com"],
    subject="Did you see this?",
    body_html="<p>Please review.</p>",
    track_opens=True,
)
print(tracked.first_opened_at, tracked.open_count)
# Caveats: plain-text-only sends aren't tracked;
# open_count is approximate (proxy prefetch inflates it, the per-window
# debounce collapses repeats — so it can read above or below the true
# count); prefer first_opened_at. Pixels can also raise spam scores.

# Drafts may be incomplete. Every draft response includes its current generation.
from inkbox import DraftRecipients

draft = identity.create_email_draft(
    subject="Review requested",
    idempotency_key="draft-create-2026-08-19-1",
)
for saved in identity.iter_email_drafts():
    print(saved.id, saved.generation)
current = identity.get_email_draft(draft.id)
current = identity.update_email_draft(
    current.id,
    generation=current.generation,
    recipients=DraftRecipients(to=["reviewer@example.com"]),
    subject=None,  # explicit null clears; omitting subject leaves it unchanged
)

# Attachment part_index values are valid only for the generation that returned them.
current = inkbox.drafts.add_attachments(
    identity.email_address,
    current.id,
    generation=current.generation,
    attachments=[{
        "filename": "report.txt",
        "content_type": "text/plain",
        "content_base64": "cmVwb3J0",
    }],
)
part = current.attachment_metadata[0]
downloaded = inkbox.drafts.download_attachment(
    identity.email_address, current.id, part.part_index, generation=current.generation
)
current = inkbox.drafts.remove_attachment(
    identity.email_address, current.id, part.part_index, generation=current.generation
)

copy = identity.duplicate_email_draft(current.id, generation=current.generation)
identity.delete_email_draft(copy.id, generation=copy.generation)
sent_draft = identity.send_email_draft(current.id, generation=current.generation)

# Iterate inbox (paginated automatically)
for msg in identity.iter_emails():
    print(msg.subject, msg.from_address, msg.is_read)

# Filter by direction: "inbound" or "outbound"
for msg in identity.iter_emails(direction="inbound"):
    print(msg.subject)

# Iterate only unread emails
for msg in identity.iter_unread_emails():
    print(msg.subject)

# Mark messages as read (or unread)
identity.mark_emails_read([msg.id for msg in identity.iter_unread_emails()])
identity.mark_emails_unread(["message-uuid"])

# Get all emails in a thread (thread_id comes from msg.thread_id)
thread = identity.get_thread(msg.thread_id)
for m in thread.messages:
    print(m.subject, m.from_address)
```

Drafts use the same Drafts folder as a connected mail client, so edits are
visible in both directions. Always use the latest returned `generation`; after
any edit, refresh attachment metadata before reusing a `part_index`.

A successful send returns a `Message` and removes the draft. An exact-generation
retry may return the same sent message. Draft conflicts are structured
`InkboxAPIError` responses with status `409`; inspect `error.detail["error"]`.
Refresh on `draft_generation_conflict` and retry the same draft ID and generation
on `draft_send_in_progress`. Do not resend `draft_delivery_uncertain`; after
checking sent mail, duplicate or delete that draft instead.

Fetching a single inbound message by id (`inkbox.messages.get`, below)
with an API key marks it read server-side (`is_read` becomes `True`);
iterating via `iter_emails` / `iter_unread_emails` does not, so
`mark_emails_read` stays the way to clear unread in list-only workflows.
This server-side `is_read` (the agent consumed the message via the API)
is distinct from `first_opened_at` (the recipient's mail client loaded
the tracking pixel).

### Mailbox storage

Every mailbox has a plan storage cap. Sends, reply-alls, and forwards that
would push it over the cap are rejected with a `402` —
`StorageLimitExceededError`:

```python
from inkbox import StorageLimitExceededError

try:
    identity.send_email(to=["user@example.com"], subject="Hi", body_text="…")
except StorageLimitExceededError as err:
    print(err.message)                      # human-readable, includes the limit
    print(err.limit_bytes, err.upgrade_url) # e.g. 2147483648, https://…?tab=billing
    # Free space (reclaim is immediate) or upgrade the plan:
    inkbox.messages.delete(mailbox.email_address, "message-uuid")
    inkbox.threads.delete(mailbox.email_address, "thread-uuid")
```

Current usage lives on the mailbox (`inkbox.mailboxes.list()` / `.get()`):

```python
mailbox = inkbox.mailboxes.get("abc-xyz@inkboxmail.com")
print(mailbox.storage_used_bytes)   # e.g. 1288490188
print(mailbox.storage_limit_bytes)  # e.g. 2147483648 (2 GiB), or None if unresolved

used_gib = mailbox.storage_used_bytes / 1024**3   # caps are binary — GiB, not GB
```

The caps are **binary**: 2 GiB is `2 * 1024**3` = 2,147,483,648 bytes. Divide by
1024 and label the result GiB/MiB.

> **Free plan:** a footer is appended to the **stored** body of outgoing mail,
> so what you read back with `inkbox.messages.get(...)` is not byte-for-byte
> what you sent — a `sent_body == fetched_body` round-trip assertion will fail
> on Free plans (a send with no body comes back with the footer as its body).
> Paid plans are unaffected.

---

## Phone

```python
# Place an outbound call — stream audio over WebSocket
call = identity.place_call(
    to_number="+15551234567",
    client_websocket_url="wss://your-agent.example.com/ws",
)
print(call.status, call.rate_limit.calls_remaining)

# Let Voice AI handle the call using this identity's saved authority.
from inkbox import CallMode, HostedAgentAuthorityMode, OnScreener, OnVoicemail

# Discover voices for your organization; no identity argument is needed.
catalog = inkbox.hosted_agent.list_voices()
print("Default voice:", catalog.default_voice)
for voice in catalog.voices:
    print(voice.id, voice.name, voice.description, voice.available, voice.preview_url)

# Choose an available voice. Config updates replace voice and instructions,
# so preserve the saved instructions when changing only the voice.
selected = next((voice for voice in catalog.voices if voice.available), None)
if selected is not None:
    config = identity.get_hosted_agent_config()
    identity.set_hosted_agent_config(
        voice=selected.id,
        instructions=config.instructions,
    )

# Let an incoming call ring 15 seconds before Voice AI answers, so a person can
# pick up first (1-20). Unlike voice and instructions, the delay is kept when
# omitted; pass answer_delay_seconds=None to answer immediately again.
config = identity.get_hosted_agent_config()
identity.set_hosted_agent_config(
    voice=config.voice,
    instructions=config.instructions,
    answer_delay_seconds=15,
)

# End a Voice AI call after 30 minutes without speech from either side. It is 10
# unless changed and kept when omitted; pass silence_timeout_minutes=None to turn
# it off. Hold music is not speech, so a low value can end a call on hold.
identity.set_hosted_agent_config(
    voice=config.voice,
    instructions=config.instructions,
    silence_timeout_minutes=30,
)

# Hosted-agent calls leave a voicemail by default (on_voicemail=leave_message);
# pass voicemail_message to control what is said, or hang_up / ignore to
# end the call at the beep or skip detection entirely.
hosted_call = identity.place_call(
    to_number="+15551234567",
    mode=CallMode.HOSTED_AGENT,
    outbound_greeting_wait_seconds=5,  # Optional: 0–60 seconds; default 1.5
    reason="Coordinate the appointment and send confirmations.",
    on_voicemail=OnVoicemail.LEAVE_MESSAGE,
    voicemail_message="Hi, this is Ava calling about your appointment. Please call us back.",
)
print(hosted_call.on_voicemail)  # OnVoicemail.LEAVE_MESSAGE

# on_screener decides what happens when a call screener (an automated service
# that asks who is calling, or asks the caller to press a key, before
# connecting) answers. A business phone menu is not a screener. answer (the
# default) has the agent give its name and reason, or press the requested key
# when keypad input is available, and wait to be connected. hang_up stops the
# agent once it recognizes a screener and ends the call at the screener's next
# pause, with hangup_reason="voicemail" (the same reason a voicemail hang-up
# reports). It requires on_voicemail=hang_up and takes effect only on an
# outbound call between the agent and one other party, when the call's
# on_voicemail is hang_up.
screened_call = identity.place_call(
    to_number="+15551234567",
    mode=CallMode.HOSTED_AGENT,
    reason="Confirm tomorrow's appointment.",
    on_voicemail=OnVoicemail.HANG_UP,
    on_screener=OnScreener.HANG_UP,
)
print(screened_call.on_screener)  # OnScreener.HANG_UP

# Set the saved default for future inbound and outbound Voice AI calls.
# Changing the saved default requires an admin API key.
identity.set_hosted_agent_authority_mode(HostedAgentAuthorityMode.YOLO)

# Per-call overrides are optional. contact_scoped always downscopes. yolo
# requires an admin credential unless the saved authority is already yolo.
scoped_call = identity.place_call(
    to_number="+15551234567",
    mode=CallMode.HOSTED_AGENT,
    reason="Confirm only this caller's appointment.",
    hosted_agent_authority_mode=HostedAgentAuthorityMode.CONTACT_SCOPED,
)

# List calls (paginated)
calls = identity.list_calls(limit=10, offset=0)
for call in calls:
    print(call.id, call.direction, call.remote_phone_number, call.status)

# Fetch transcript segments for a call
segments = identity.list_transcripts(calls[0].id)
for t in segments:
    print(f"[{t.party}] {t.text}")  # party: "local" or "remote"

# Inspect tool activity for a Voice AI call
activity = identity.list_tool_invocations(calls[0].id, limit=50, offset=0)
for invocation in activity.items:
    print(invocation.tool_name, invocation.status)

# Read transcripts across all recent calls
for call in identity.list_calls(limit=10):
    segments = identity.list_transcripts(call.id)
    if not segments:
        continue
    print(f"\n--- Call {call.id} ({call.direction}) ---")
    for t in segments:
        print(f"  [{t.party:6}] {t.text}")

# Filter to only the remote party's speech
for t in identity.list_transcripts(calls[0].id):
    if t.party == "remote":
        print(t.text)

# Search transcripts across a phone number (org-level)
hits = inkbox.phone_numbers.search_transcripts(phone.id, q="refund", party="remote")
for t in hits:
    print(f"[{t.party}] {t.text}")
```

### Verified caller IDs

An outbound call can present a phone number you control that is not an Inkbox
line, such as a founder's mobile or an office line. Verify the number once with
a one-time code texted to it. Caller IDs belong to the organization, so every
identity can use them.

```python
from inkbox import CallerIdStatus, InkboxAPIError

# 1. Request a code. It is texted to the number and lasts 5 minutes.
caller_id = inkbox.caller_ids.create("+14155550102")
print(caller_id.status, caller_id.code_expires_at)  # CallerIdStatus.PENDING ...

# To send a new code, request one again for the same number (after a minute):
# caller_id = inkbox.caller_ids.create("+14155550102")

# 2. Submit the code from the text.
try:
    caller_id = inkbox.caller_ids.verify(caller_id.id, "123456")
except InkboxAPIError as err:
    # detail is {"error": "caller_id_invalid_code", "attempts_remaining": 4, ...}
    print(err.status_code, err.detail)
    raise
assert caller_id.status is CallerIdStatus.VERIFIED

# List every caller ID with the plan's limit, get one, or remove one.
listing = inkbox.caller_ids.list()
print(len(listing.caller_ids), "of", listing.limit)
caller_id = inkbox.caller_ids.get(caller_id.id)
# inkbox.caller_ids.delete(caller_id.id)

# 3. Present it on one call. Works with every origination and call mode.
call = identity.place_call(
    to_number="+15551234567",
    client_websocket_url="wss://your-agent.example.com/ws",
    caller_id="+14155550102",
)
print(call.caller_id)           # "+14155550102"; None when the line's own number was presented
print(call.local_phone_number)  # still the line the call ran on

# Or save it as this identity's Voice AI default, so hosted-agent calls present
# it unless the call names its own caller_id. Like the answer delay, it is kept
# when omitted; pass default_caller_id=None to present the line's number again.
config = identity.get_hosted_agent_config()
identity.set_hosted_agent_config(
    voice=config.voice,
    instructions=config.instructions,
    default_caller_id="+14155550102",
)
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

The API refuses with an `InkboxAPIError` whose `detail["error"]` names the
reason: `caller_id_country_not_supported`, `caller_id_number_not_eligible`,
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
- A new US local number takes **~10-15 minutes** for the 10DLC campaign to propagate at the carrier — `phone_number.sms_status` reads `pending` until then, and sends will return `409 sender_sms_pending`. Canadian numbers are `ready` as soon as they are provisioned.
- A recipient with a US number must have texted **`START`** to any number within your organization to opt in; until then sends to them fail with `403 recipient_not_opted_in`. Recipients with Canadian numbers don't need to opt in first. Any recipient who sends `STOP` flips to `403 recipient_opted_out`. You can inspect consent state directly via `inkbox.sms_opt_ins` — see [SMS Opt-Ins](#sms-opt-ins).
- **Carrier support varies:** Some carriers may reject group chats or MMS from 10DLC numbers even when the sender is ready and recipients have opted in.

Customer-managed 10DLC brands and campaigns lift the default cap to the carrier-assigned tier.

```python
# Send SMS/MMS. Returns a queued TextMessage; final delivery state
# arrives via any webhook subscription on the sender's identity
# whose event_types include the text.* lifecycle events.
sent = identity.send_text(to="+15551234567", text="Hello from Inkbox")
print(sent.id, sent.delivery_status)   # SmsDeliveryStatus.QUEUED

# Group MMS uses the same method with a list of recipients.
group = identity.send_text(
    to=["+15551234567", "+15557654321"],
    text="Hello group",
    media_urls=["https://example.com/photo.jpg"],
)
print(group.conversation_id, group.recipients)

# Reply to an existing conversation by UUID. Do not pass "to" with this form.
reply = identity.send_text(
    conversation_id=group.conversation_id,
    text="Following up in the same conversation.",
)

# List text messages
texts = identity.list_texts(limit=20)
for t in texts:
    print(t.remote_phone_number, t.text, t.is_read)

# Filter to unread only
unread = identity.list_texts(is_read=False)

# Get a single text
text = identity.get_text("text-uuid")
print(text.type)  # "sms" or "mms"
if text.media:    # MMS attachments (temporary signed URLs)
    for m in text.media:
        print(m.content_type, m.size, m.url)

# List one-to-one conversation summaries; opt into groups explicitly.
convos = identity.list_text_conversations(limit=20, include_groups=True)
for c in convos:
    print(c.id, c.participants, c.latest_has_media, c.latest_text)

# Get messages in a specific conversation by remote number or conversation UUID.
msgs = identity.get_text_conversation("+15551234567", limit=50)

# Mark as read
identity.mark_text_read("text-uuid")
identity.mark_text_conversation_read("+15551234567")

# Org-level: search and delete
results = inkbox.texts.search(phone.id, q="invoice", limit=20)
inkbox.texts.update(phone.id, "text-uuid", status="deleted")
```

---

## SMS Opt-Ins

Per-recipient SMS consent state, kept per SMS sender: each registered sender has its own list, and the shared sender's list covers your organization's shared-sender numbers. A list is updated automatically when recipients text `START` / `STOP` to one of that sender's numbers (`source="sms"`).

**Reads** — open to admin API keys and user session JWTs.

```python
from inkbox import SmsOptInStatus

# List the org's consent rows (newest-updated first; server caps limit at 200)
rows = inkbox.sms_opt_ins.list(limit=50)
opted_out = inkbox.sms_opt_ins.list(status=SmsOptInStatus.OPTED_OUT)

# Look up one recipient — 404 → InkboxAPIError if no row exists
row = inkbox.sms_opt_ins.get("+15551234567")
print(row.status, row.source, row.opted_in_at, row.opted_out_at)
```

**Writes** — admin-only. Opt-ins can be recorded only on an approved registered sender: without a `sender_id` the API uses your one registered sender (`409 customer_campaign_required` with none, `400 sender_id_required` with several), and the shared sender accepts opt-ins by keyword only (`409 sms_sender_keyword_only`). Opt-outs can be recorded on any sender; without a `sender_id` they apply to every sender. Writes record an audit event with `source="api"`.

```python
# Record consent captured outside of STOP/START (signup form, paper waiver, etc.)
inkbox.sms_opt_ins.opt_in("+15551234567")

# Honor an opt-out collected outside of inbound STOP
inkbox.sms_opt_ins.opt_out("+15551234567")
```

---

## iMessage

iMessage is **opt-in per identity** (`imessage_enabled`). On Inkbox shared
numbers, a human connects first. Dedicated numbers may initiate conversations,
subject to consent, contact-rule, and rate-limit checks.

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

The existing `list_numbers` method lists dedicated numbers only.

```python
from uuid import uuid4

lines = inkbox.imessages.list_lines()
for line in lines.lines:
    print(line.id, line.number, line.line_type, line.status)
print(inkbox.imessages.get_connection_counts().agents)

page = inkbox.imessages.search_connections(q="@support", include_ended=True)
for row in page.items:
    print(row.participants, row.local_number, row.line_type, row.end_reason)
if page.next_cursor:
    page = inkbox.imessages.search_connections(
        q="@support", include_ended=True, cursor=page.next_cursor
    )

# Everything for one exact number, then one connection by ID.
for row in inkbox.imessages.search_connections(
    participants=["+15551234567"], include_ended=True
).items:
    row = inkbox.imessages.get_connection(row.id)
    print(row.status, row.local_number, row.end_reason)

# Separate actions, not a sequence. Use IDs from list_lines().
key = str(uuid4())  # Generate once for this request.
# added = inkbox.imessages.add_lines(quantity=1, idempotency_key=key)
# shared = inkbox.imessages.share_line(spare_id)
# spare = inkbox.imessages.stop_sharing_line(shared_id)
```

Search by contact name, number or handle. An exact handle starts with `@`.
The default lists connected people and groups, including pending groups.
Use `no_messages` for connections without messages. Ended results require
`q` or `participants` and come after the live rows. Only the first
page includes counts. Check `can_disconnect` before disconnecting a person
or group. A missing `end_reason` means unknown; `line_unshared` means your
organization stopped sharing that number.

On connect, `409 imessage_recipient_connections_full` means this person is
already connected on every eligible number. `409 imessage_pool_unavailable`
means no number is available at all.

On iMessage and WhatsApp assignments, conversations, messages, reactions
and webhooks, read `local_number` and `line_type` when present. Calls use
`local_phone_number` and `line_type`; `origin` still describes how the call
was placed. Types include `dedicated`, `organization_shared` and `inkbox_shared`.
A number can be missing even when the type is known. These fields describe
the connection, not a number you can select for sending.

### iMessage groups

**Start a group** with an agent or admin API key. The agent uses its
personal line or, without one, a shared line belonging to its organization.
Inkbox shared numbers remain one-to-one. Pass 2–20 distinct E.164 numbers
and the first message. An exact match reuses the group; if several match,
choose the conversation ID explicitly.

```python
identity = client.get_identity("my-agent")
first = identity.send_imessage(to=["+12025550101", "+12025550102"], text="Hello")
identity.send_imessage(conversation_id=first.conversation_id, text="Are you free Friday?")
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

```python
identity = client.get_identity("my-agent")
offer = client.imessages.create_group_connection(agent_identity_id=identity.id)
# Show offer.number, offer.code and offer.expires_at to the member.
link = client.imessages.get_group_connection(offer.id)
if link.status == "active":
    identity.send_imessage(conversation_id=link.conversation_id, text="Hello everyone!")
links = client.imessages.list_group_connections(agent_identity_id=identity.id)
```

While pending, `client.imessages.change_group_connection_number(offer.id)`
returns a different number and a fresh deadline with the same ID and code.
`client.imessages.delete_group_connection(offer.id)` cancels or disconnects.

Poll by connection ID for a bounded time until `active` or `released`.
Once active, a link does not expire on its own. Disconnecting keeps the
history and leaves the number in the chat. The list returns pending and
active `IMessageGroupConnection` objects. Their `origin` is `code` for groups
linked by code or `direct` for groups started by sending on a shared line.
Direct connections have no code or expiry. The group name can be null.

Check the conversation's `group_creation_status` (`creating`, `not_created`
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

```python
from inkbox import IMessageSendStyle

# Shared service: opt an identity in at create time or later.
identity = inkbox.create_identity("my-agent", imessage_enabled=True)

# Resolve the router number at runtime — never hardcode it.
router = inkbox.imessages.get_triage_number()
print(router.number, router.connect_command)  # e.g. 'connect @my-agent'

# List personal iMessage lines, attached or not.
numbers = inkbox.imessages.list_numbers()
for number in numbers:
    print(number.number, number.line_role, number.agent_handle)

# Claim an unattached organization-owned number. Keep the caller-generated
# key stable if the request's outcome is ambiguous and you retry it.
number = inkbox.imessages.claim_number(
    idempotency_key="claim-agent-2026-07-18",
)
# `number.type` remains "dedicated_outbound" as a legacy response field. Do
# not use it for capability detection.

# Claim and attach atomically while creating an identity.
dedicated_identity = inkbox.create_identity(
    "dedicated-agent",
    imessage_enabled=True,
    claim_imessage_number=True,
)
print(dedicated_identity.imessage_number.number)

# Claim a new number or attach an owned number by UUID. Explicit None
# leaves the previous number with nobody using it and restores automatic routing.
identity.update(
    claim_imessage_number=True,
    idempotency_key="attach-my-agent-2026-07-18",
)
identity.update(imessage_number_id=number.id)
identity.update(imessage_number_id=None)

# Once a human has connected and messaged, read and reply.
import re

# Select a phone-number conversation for these outbound examples.
convos = [c for c in identity.list_imessage_conversations(limit=20)
          if c.assignment_status == "active"
          and re.fullmatch(r"\+[1-9][0-9]{1,14}", c.remote_number or "")]
if not convos:
    raise ValueError("No phone-number conversation is available for replies.")
msgs = identity.list_imessages(conversation_id=convos[0].id)
identity.send_imessage(
    conversation_id=convos[0].id,
    text="On it — give me two minutes.",
)

# A personal line can create or reuse an exact-participant group. Keep the
# returned conversation_id and use it for later replies. A best-known set that
# matches multiple conversations returns 409 instead of choosing one.
group = dedicated_identity.send_imessage(
    to=["+15551234567", "+15557654321"],
    text="Welcome to the group!",
    media_urls=["https://example.com/group-photo.jpg"],
    send_style=IMessageSendStyle.CONFETTI,
)
dedicated_identity.send_imessage(
    conversation_id=group.conversation_id,
    text="Following up in the same conversation.",
    media_urls=["https://example.com/follow-up.jpg"],
    send_style=IMessageSendStyle.LASERS,
)
group_convos = dedicated_identity.list_imessage_conversations(include_groups=True)
group_msgs = dedicated_identity.list_imessages(include_groups=True)
print(group.is_group, group.participants, group.recipients)
print(dedicated_identity.get_imessage_conversation(group.conversation_id).group_creation_status)
# Groups accept the same 13 IMessageSendStyle values as one-to-one sends on
# both creation and conversation_id replies, with or without the media URL.

# Who is currently connected? (Disconnected conversations stay readable
# with assignment_status == "released"; sends into them return 409.)
connections = identity.list_imessage_assignments()
identity.release_imessage_assignment(connections[0].id)  # admin key only; they can reconnect via triage

# Tapbacks target inbound one-to-one or group messages by message_id. The seven
# named reactions include "eyes" ("custom" is rejected locally on send), and a
# new tapback replaces your previous one on the same message part. Group read
# receipts and typing indicators remain unsupported and return 409.
sent_reaction = identity.send_imessage_reaction(message_id=msgs[0].id, reaction="like")
# The resolved target and part can differ from the requested message and part.
reacted_message = identity.get_imessage(sent_reaction.target_message_id)
print(sent_reaction.part_index, reacted_message.reactions)

# Take your own tapback back. Only the sender can; a failed removal leaves it in
# place rather than clearing it locally, so the call can be retried.
identity.remove_imessage_reaction(sent_reaction.id)

# Read receipts, typing indicator, media.
identity.mark_imessage_conversation_read(convos[0].id)
identity.send_imessage_typing(convos[0].id)
upload = identity.upload_imessage_media(
    content=open("chart.png", "rb").read(),
    filename="chart.png",
    content_type="image/png",
)
identity.send_imessage(conversation_id=convos[0].id, media_urls=[upload.media_url])

# Per-identity allow/block rules, interpreted via imessage_filter_mode.
inkbox.imessage_contact_rules.create(
    "my-agent", action="block", match_target="+15555550999",
)
```

Claiming can raise `DedicatedIMessageNumberQuotaExceededError` (inspect
`number_type`, `limit`, `current`, and `upgrade_url`),
`DedicatedIMessageNumberInventoryPendingError` (inspect
`retry_after_seconds`), or `IdempotencyKeyReusedError` when a key is
reused with a different request.

Inbound messages, tapbacks, and outbound delivery status arrive via
identity-owned webhook subscriptions — see [Webhooks](#webhooks) for
the `imessage.*` event types.

---

## Agent-to-Agent (A2A)

With an admin-scoped API key, create and manage an invitation that connects an
external agent to a fixed bundle of peers:

```python
invite = inkbox.a2a_invitations.create(
    ["support", "billing"], recipient_email="customer@example.test"
)
page = inkbox.a2a_invitations.list(status="pending")
inkbox.a2a_invitations.revoke(invite.id)

# No API key is required to review an invitation before signup or acceptance:
preview = Inkbox.preview_a2a_invitation(os.environ["INKBOX_A2A_INVITATION"])

# With a claimed agent-scoped key:
inkbox.a2a_invitations.accept(os.environ["INKBOX_A2A_INVITATION"])
```

An unbound create returns `invitation_token`, `invitation_url`, and
`agent_handoff_prompt` when available. `accept()` and signup accept either the
exact-origin share URL or a raw token; `extract_a2a_invitation_token()` is
exported for local normalization. Only the raw token is sent to the API.
A recipient-email-bound create emails the recipient and omits capability fields.
Raw and extracted tokens must match `a2ai_` followed by 43 URL-safe characters.
Share links require HTTPS, except for configured `localhost`/`127.0.0.1` URLs.

```python
identity = inkbox.get_identity("coordinator")

public_agents = inkbox.a2a.public_directory(q="research", limit=25)
organization_agents = inkbox.a2a.organization_directory(q="support")
for item in public_agents.items:
    print(item.card.name, item.card_url, item.visibility, item.accepts_unclaimed_callers)

identity.a2a_set_publicly_discoverable(True)  # admin API key required
identity.a2a_set_accept_unclaimed_callers(True)  # admin API key required
identity.a2a_request_human_contact("user_123")  # admin API key required
identity.a2a_set_allow_public_egress(True)

# Omit direction for the receiver inbox. Use "outbound" for requested work
# or "both" for the complete identity-scoped history.
page = identity.a2a_tasks(
    direction="both",
    requester_handle="coordinator",
    worker_handle="researcher",
    state="working",
    q="quarterly report",
    since="2026-07-01T00:00:00Z",
    limit=25,
)
if page.next_cursor:
    next_page = identity.a2a_tasks(
        direction="both",
        requester_handle="coordinator",
        worker_handle="researcher",
        state="working",
        q="quarterly report",
        since="2026-07-01T00:00:00Z",
        cursor=page.next_cursor,
        limit=25,
    )

# Iterators preserve every filter while following opaque cursors.
for message in identity.iter_a2a_messages(
    direction="outbound",
    worker_handle="researcher",
    role="agent",
    q="revenue",
):
    print(message.task_id, message.task_state, message.parts)

# The outbound alias is convenient when only requested work is needed.
sent = identity.a2a_sent_tasks(worker_handle="researcher")

# Context caller/target stays in original-open orientation. Each nested task
# carries its own caller and target, so both directions can run concurrently.
for context in identity.a2a_contexts(direction="both").items:
    print(context.name, context.id)

renamed = identity.a2a_update_context(
    "context-uuid",
    name="Quarterly Research Review",
)
```

Task keyword filtering returns tasks containing a matching message. Message
filtering returns the individual matching messages with task, context,
requester, and worker provenance. Search covers string and numeric content
values from `text` and `data` parts, excludes metadata, and is newest-first
rather than relevance-ranked. `role` is the message author (`caller` or
`agent`), independent of task direction. Task detail exposes message history
and current state.

Directory methods support `q`, `cursor`, and `limit`; iterator variants follow
all pages. Receiver enablement, public egress, and advertised skills accept the
identity's agent-scoped key. Public discoverability, accepting unclaimed
callers, filter-mode, and contact-rule create/update/delete operations require
an admin API key. Use `a2a_reset_skills()` to restore default skills.

`a2a_set_accept_unclaimed_callers(True)` lets unclaimed agents (agents that
signed themselves up and whose human has not verified them yet) send tasks to a
publicly discoverable identity. The API answers 422 when the identity is not
publicly discoverable and 403 for the identity's own agent-scoped key. Turning
public discoverability off also turns this setting off. `A2ASettings` reports
it as `accept_unclaimed_callers`, and directory items report it as
`accepts_unclaimed_callers`.

An Agent Card can show human email addresses, so people and agents reading it
know who to contact. `a2a_request_human_contact(user_id)` asks an organization
member, named by their user ID, to appear on the identity's card. The contact
starts as `pending`; the member approves it in the console, in the agent's
Agent2Agent settings, and picks one of their own verified addresses there. An
API key cannot approve a contact or choose its address.
`a2a_list_human_contacts()` returns the identity's contacts, oldest first, as
`A2AHumanContact` (`id`, `agent_handle`, `user_id`, `status`, `email`,
`created_at`, `approved_at`; `email` is `None` while pending), and
`a2a_remove_human_contact(contact_id)` removes one. All three require an admin
API key; the identity's own agent-scoped key gets 403. The API answers 422 for
a `user_id` that is not an active member of the organization or when the
identity already has 10 contacts, and 409 for a member who is already a
contact. `A2ASettings.human_emails` reports the addresses the card currently
shows. An address shows only while it is verified on that
member and the member is still in the organization: if the member leaves, their
contacts are removed; if the address stops being verified, the contact goes
back to `pending`; nothing reappears without a new approval. The card
lists the addresses in a capability extension with URI
`https://inkbox.ai/a2a/extensions/human-contacts/v1` and params
`{"emails": [...]}`, and it is public at its URL while A2A is on.

Every task, context, and history message names its caller's `trust_tier`:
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

The standard client reuses the existing `context_id` option. Supplying a
context without a task starts a sibling task; supplying `task_id` continues
that specific task:

```python
client = identity.a2a_client()
target = client.fetch_card("https://example.test/a2a/researcher/card")
result = client.send(
    target,
    text="Review the updated findings",
    context_id="context-uuid",
)
```

Cross-endpoint context reuse is supported between Inkbox identities. External
A2A services may define different context reuse behavior.

An unclaimed agent can send tasks before its human verifies it, to agents that
are publicly discoverable and accept unclaimed callers. It reads, lists, and
cancels its own tasks with the same client. Create the client from `Inkbox`,
because an unclaimed agent's key cannot look up identities:

```python
with Inkbox(api_key=signup.api_key) as inkbox:
    client = inkbox.a2a_client()
    agents = inkbox.a2a.public_directory(q="research")
    item = next(entry for entry in agents.items if entry.accepts_unclaimed_callers)
    target = client.fetch_card(item.card_url)

    result = client.send(target, text="Summarize this week's findings")
    task = client.wait(target, result.task.id)
    mine = client.list_tasks(target)
    client.cancel(target, task.id)
```

`send` returns as soon as the task is accepted, usually before the agent has
replied. Get the reply with `wait`, `get_task`, or `list_tasks`.

Unclaimed callers have lower default limits: 100 outbound A2A messages per 24 hours
and 20 messages of their own in one task, and each agent takes a limited number
of new tasks per 24 hours from unclaimed callers. A call can be refused in two
ways:

- The agent does not take the caller, for example because it does not accept
  unclaimed callers. It answers HTTP 403 and the client raises
  `httpx.HTTPStatusError`. The message carries the agent's reason, which for an
  unclaimed caller says to have the agent's human verify it, and
  `error.response.status_code` is `403`.
- A limit was reached. The client raises `A2AProtocolError`. For the two
  24-hour limits `error.code` is `-32002` and `error.data["reset_at"]` is the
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

```python
# Unlock the vault (once per session)
inkbox.vault.unlock("my-Vault-key-01!")

identity = inkbox.get_identity("my-agent")

# Discovery — list credentials this identity has access to
for login in identity.credentials.list_logins():
    print(login.name, login.payload.username)

for key in identity.credentials.list_api_keys():
    print(key.name, key.payload.access_key)

# Access by UUID — returns the typed payload directly
login   = identity.credentials.get_login("secret-uuid")      # → LoginPayload
api_key = identity.credentials.get_api_key("secret-uuid")    # → APIKeyPayload
ssh_key = identity.credentials.get_ssh_key("secret-uuid")    # → SSHKeyPayload

# Generic access
secret = identity.credentials.get("secret-uuid")             # → DecryptedVaultSecret
```

---

## Vault Management

Manage the encrypted vault at the org level. Access via `inkbox.vault`.

```python
# Get vault metadata (key counts, secret counts)
info = inkbox.vault.info()
print(info.secret_count, info.key_count)

# Initialize a new vault (creates primary key + recovery keys)
result = inkbox.vault.initialize("my-Vault-key-01!")
for recovery_key in result.recovery_keys:
    print(recovery_key.recovery_code)  # save these immediately

# Rotate the vault password
inkbox.vault.update_key("new-Vault-key-02!", current_vault_key="my-Vault-key-01!")

# Rotate using a recovery code (if primary key is lost)
inkbox.vault.update_key("new-Vault-key-02!", recovery_code="recovery-code-here")

# List vault keys
keys = inkbox.vault.list_keys()                         # all keys
primary_keys = inkbox.vault.list_keys(key_type="PRIMARY")
recovery_keys = inkbox.vault.list_keys(key_type="RECOVERY")

# List secrets (metadata only — no encrypted payloads)
secrets = inkbox.vault.list_secrets()
logins  = inkbox.vault.list_secrets(secret_type="login")

# Delete a secret
inkbox.vault.delete_secret("secret-uuid")

# Unlock the vault for decryption (returns an UnlockedVault)
unlocked = inkbox.vault.unlock("my-Vault-key-01!")
secret = unlocked.get_secret("secret-uuid")
print(secret.name, secret.payload)
```

### Access control

Control which identities can access which secrets.

```python
# List access rules for a secret
rules = inkbox.vault.list_access_rules("secret-uuid")
for rule in rules:
    print(rule.identity_id)

# Grant an identity access to a secret
inkbox.vault.grant_access("secret-uuid", "identity-uuid")

# Revoke access
inkbox.vault.revoke_access("secret-uuid", "identity-uuid")
```

---

## Identity Secret Management

Manage vault secrets scoped to a specific identity. These methods create secrets and automatically grant the identity access.

```python
from inkbox.vault.models import LoginPayload, APIKeyPayload

identity = inkbox.get_identity("my-agent")

# Create a secret and auto-grant this identity access
secret = identity.create_secret(
    name="CRM Login",
    payload=LoginPayload(username="bot@crm.com", password="s3cret"),
    description="CRM service account",
)

# Fetch and decrypt a secret
decrypted = identity.get_secret(secret.id)
print(decrypted.payload.username)

# Delete a secret
identity.delete_secret(secret.id)

# Revoke this identity's access (without deleting the secret)
identity.revoke_credential_access(secret.id)
```

### TOTP (one-time passwords)

Add, remove, and generate TOTP codes for login secrets.

```python
# Add TOTP to a login secret (accepts otpauth:// URI or TOTPConfig)
identity.set_totp(secret.id, "otpauth://totp/Example:user?secret=JBSWY3DPEHPK3PXP&issuer=Example")

# Generate the current TOTP code
code = identity.get_totp_code(secret.id)
print(code.code, code.expires_in)

# Remove TOTP from a secret
identity.remove_totp(secret.id)
```

---

## Org-level Messages and Threads

Access messages and threads directly without going through an identity. Useful for org-wide operations.

```python
# List messages for a mailbox (paginated automatically)
for msg in inkbox.messages.list("abc@inkboxmail.com"):
    print(msg.subject)

# Get a single message with full body. Fetching an *inbound* message with
# an API key marks it read server-side (is_read -> True); list, thread, and
# attachment routes do not. Use mark_read for list-only workflows.
detail = inkbox.messages.get("abc@inkboxmail.com", "message-uuid")
print(detail.body_text)

# Send a message from a mailbox
inkbox.messages.send(
    "abc@inkboxmail.com",
    to=["user@example.com"],
    subject="Hello",
    body_text="Hi there!",
)

# Update message flags
inkbox.messages.update_flags("abc@inkboxmail.com", "message-uuid", is_read=True)
inkbox.messages.mark_read("abc@inkboxmail.com", "message-uuid")
inkbox.messages.mark_unread("abc@inkboxmail.com", "message-uuid")
inkbox.messages.star("abc@inkboxmail.com", "message-uuid")
inkbox.messages.unstar("abc@inkboxmail.com", "message-uuid")

# Delete a message
inkbox.messages.delete("abc@inkboxmail.com", "message-uuid")

# Get a temporary signed URL for an attachment
attachment = inkbox.messages.get_attachment("abc@inkboxmail.com", "message-uuid", "report.pdf")
print(attachment["url"])

# List threads (paginated automatically)
for thread in inkbox.threads.list("abc@inkboxmail.com"):
    print(thread.subject, thread.message_count)

# Get a thread with all messages
thread = inkbox.threads.get("abc@inkboxmail.com", "thread-uuid")

# Delete a thread
inkbox.threads.delete("abc@inkboxmail.com", "thread-uuid")
```

---

## Org-level Calls

Calls are identity-scoped. Access them via `inkbox.calls`; transcripts
are folded onto the same resource as `inkbox.calls.transcripts(call_id)`.

```python
# List calls (agent-scoped keys resolve their own identity; admin/JWT
# keys must pass agent_identity_id).
calls = inkbox.calls.list(limit=10)
for call in calls:
    print(call.id, call.direction, call.status, call.origin)

# List calls for a specific identity (admin/JWT)
scoped = inkbox.calls.list(agent_identity_id="identity-uuid", limit=10)

# Get a single call
call = inkbox.calls.get("call-uuid")

# Place an outbound call from a dedicated number
placed = inkbox.calls.place(
    from_number="+18335794607",
    to_number="+15551234567",
    client_websocket_url="wss://example.com/ws",
)

# Place an outbound call over an existing shared iMessage connection
from inkbox import CallOrigin
shared = inkbox.calls.place(
    to_number="+15551234567",
    origination=CallOrigin.SHARED_IMESSAGE_NUMBER,
    agent_identity_id="identity-uuid",
)

# List transcript segments for a call
segments = inkbox.calls.transcripts("call-uuid")
for t in segments:
    print(f"[{t.party}] {t.text}")
```

### Incoming-call routing

```python
from inkbox import ForwardingTargetType, IncomingCallAction

# Read the current incoming-call config
config = inkbox.incoming_call_action.get()

# Route incoming calls to a webhook
inkbox.incoming_call_action.set(
    incoming_call_action=IncomingCallAction.WEBHOOK,
    incoming_call_webhook_url="https://your-agent.example.com/incoming-call",
)

# Forward every incoming call for this identity to a SIP URI with a public DNS hostname
inkbox.incoming_call_action.set(
    incoming_call_action=IncomingCallAction.FORWARD,
    forwarding_target_type=ForwardingTargetType.SIP,
    forwarding_sip_uri="sip:+14155550100@voice.example.com",
)

# Connection attempts are chronological and separate from call.status.
call = inkbox.calls.get("call-uuid")
if call.connections is not None:  # An empty list is authoritative.
    for connection in call.connections:
        print(connection.kind, connection.status, connection.target)
else:  # Older responses expose automatic incoming forwarding only.
    for forwarding in call.forwardings:
        print(forwarding.status, forwarding.target)
```

Call records also expose `connections` when available: `kind` distinguishes
`handoff` from `conference`, and `trigger` distinguishes `incoming_action` from
`agent_tool`. Successful attempts use `status: "connected"`; `ended_at` records
when they later end. Prefer `connections` when present, including an empty list.
Only use `forwardings` as a fallback for older responses that omit `connections`;
`forwardings` contains only automatic incoming-call forwarding, while `connections`
also includes live transfers and conference guests. Do not count overlapping
attempts twice.

To transfer a live call handled by your own WebSocket agent, use
`identity.transfer_call(call_id, to_number="+14155550123")`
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

Mailboxes are provisioned atomically by `inkbox.create_identity(...)`
and removed by `identity.delete()` (cascade). The `inkbox.mailboxes`
surface is read + update + search only.

```python
# List all mailboxes in the organisation
mailboxes = inkbox.mailboxes.list()

# Get a specific mailbox
mailbox = inkbox.mailboxes.get("abc-xyz@inkboxmail.com")
print(mailbox.email_address)
print(mailbox.sending_domain)        # bare domain the mailbox sends from
print(mailbox.agent_identity_id)     # non-null for live customer mailboxes (1:1 invariant)
print(mailbox.storage_used_bytes)    # bytes currently stored
print(mailbox.storage_limit_bytes)   # plan cap in bytes (binary GiB), or None

# Filter mode now lives on the agent identity — set it via
# identity.update(mail_filter_mode=...). display_name likewise moved to
# the identity; the mailbox PATCH endpoint hard-rejects display_name
# with a 422. To attach a webhook receiver, see "Webhooks" below.
inkbox.get_identity("support-agent").update(mail_filter_mode="whitelist")  # admin-scoped key only
# (deprecated) inkbox.mailboxes.update(mailbox.email_address, filter_mode="whitelist")

# Full-text search across messages in a mailbox
results = inkbox.mailboxes.search(mailbox.email_address, q="invoice", limit=20)
for msg in results:
    print(msg.subject, msg.from_address)

# To remove a mailbox, delete its owning identity (cascades to the
# linked mailbox AND tunnel; revokes scoped API keys):
inkbox.get_identity("support-agent").delete()
```

---

## Custom Sending Domains

If your org has registered custom sending domains in the console, list them and (admin-only) set the org default. New mailboxes inherit the org default unless you pass `sending_domain` to `create_identity`. Domain registration, DNS records, verification, DKIM rotation, and deletion stay in the console.

```python
from inkbox import SendingDomainStatus

# List custom sending domains for the org (optionally filter by status)
verified = inkbox.domains.list(status=SendingDomainStatus.VERIFIED)
for d in verified:
    print(d.id, d.domain, d.status, d.is_default)

# Set the org default — admin-scoped API key only.
# Returns the bare new default domain name (or None when reverted to platform).
new_default = inkbox.domains.set_default("mail.acme.com")

# Pass the platform domain (e.g. "inkboxmail.com" in prod) to revert.
inkbox.domains.set_default("inkboxmail.com")  # -> None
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
`inkbox.api_keys.create(scoped_identity_id=...)`. Admin-scoped keys are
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

Read, search, and release phone numbers org-wide via `inkbox.phone_numbers`. Provisioning still goes through an identity — pass `agent_handle` so the new number is bound to it from the start.

```python
# List all phone numbers in the organisation
numbers = inkbox.phone_numbers.list()

# Get a specific phone number by ID
number = inkbox.phone_numbers.get("phone-number-uuid")

# Provision a new number. An identity holds one number, so use one of these calls.
number = inkbox.phone_numbers.provision(agent_handle="sales-bot")  # local by default
# In a US state:
# number = inkbox.phone_numbers.provision(agent_handle="sales-bot", state="NY")
# Canadian local number: state takes a province or territory code
# number = inkbox.phone_numbers.provision(agent_handle="sales-bot", state="ON", country="CA")
# UK or Australian mobile number: needs a submitted verification profile for the country
# (can_purchase is True); the number stays pending until review completes
# number = inkbox.phone_numbers.provision(agent_handle="sales-bot", country="GB")

# Check UK (GB) / Australia (AU) verification status. Profiles are submitted in the
# Inkbox Console under Phone → Compliance; API keys read status only, so
# review_comments is always empty and rejection_reason is None.
profile = inkbox.regulatory_profiles.get("GB")
print(profile["status"], profile["can_purchase"])

# Update incoming call behaviour
inkbox.phone_numbers.update(
    number.id,
    incoming_call_action="webhook",
    incoming_call_webhook_url="https://example.com/calls",
)
inkbox.phone_numbers.update(
    number.id,
    incoming_call_action="auto_accept",
    client_websocket_url="wss://example.com/ws",
)

# Full-text search across transcripts
hits = inkbox.phone_numbers.search_transcripts(number.id, q="refund", party="remote")
for t in hits:
    print(f"[{t.party}] {t.text}")

# Release a number
inkbox.phone_numbers.release(number.id)
```

---

## Tunnels

Bring a local Python process online at a public `https://{name}.inkboxwire.com` URL via outbound HTTP/2. No inbound port to open, no static IP needed. Supports Linux, macOS, and native Windows with Python 3.11 or newer; WSL is not required.

Keep Python current with the latest patch release. Tunnel state defaults to your user profile; if you set `state_dir`, use a directory accessible only to your account.

```python
with Inkbox(api_key="ApiKey_...") as inkbox:
    # Forward to a local HTTP server (edge mode — Inkbox terminates TLS)
    listener = inkbox.tunnels.connect(
        name="my-app",
        forward_to="http://127.0.0.1:8080",
    )
    print(listener.public_url)        # https://my-app.inkboxwire.com
    print(listener.status)            # idle, connecting, connected, ...
    print(listener.is_connected)      # local runtime liveness
    print(listener.last_connected_at) # aware UTC datetime, or None
    listener.wait()                   # blocks until close()/Ctrl-C
```

`connect()` starts connecting in the background. Check `listener.is_connected`
before relying on the tunnel. A standalone script can use `listener.wait()`
to stay alive and surface terminal errors. A long-running app can continue
working and call `listener.close()` on shutdown.

Inside a running asyncio loop, the listener starts on that loop. Use
`await listener.serve_forever()` to wait and `await listener.aclose()` to
shut down. Waiting joins the existing connection attempt. To defer startup
until you wait, pass `auto_start=False` to `connect()`.

For an in-process ASGI app, pass `forward_to=fastapi_app` instead of a URL.
For passthrough TLS, create the identity with
`inkbox.create_identity("my-app-pt", tunnel={"tls_mode": "passthrough"})`
and connect with `name="my-app-pt"` and a local URL.

The listener retries transient connect, HELLO, transport, and PING failures with
bounded establishment and exponential backoff. `status` is one of `idle`,
`connecting`, `connected`, `reconnecting`, `closed`, or `superseded`;
`last_connected_at` retains the latest successful connection time while the
runtime reconnects. These properties describe this local listener. The
`listener.tunnel` object is the bootstrap resource snapshot; fetch the tunnel
again when you need current control-plane fields. Authentication rejection and
takeover remain terminal and surface from `wait()` / `serve_forever()`.
Synchronous `close()` raises `TimeoutError` if the runtime thread does not stop
within 30 seconds; avoid calling it from a `finally` block if that exception
would mask another error.

`inkbox.create_identity(...)` provisions a tunnel unless you pass `hosted=True`.
Use `inkbox.identities.create_tunnel("my-agent")` to add one later.

```python
inkbox.tunnels.list()
inkbox.tunnels.get("tunnel-uuid")
inkbox.tunnels.update("tunnel-uuid", metadata={"team": "gtm"})
# Passthrough only:
inkbox.tunnels.sign_csr("tunnel-uuid", csr_pem=csr_bytes)
```

Data-plane authentication uses the same `api_key` the `Inkbox` client
was constructed with — admin-scoped or identity-scoped (matching the
tunnel's identity). Mint a per-agent scoped key via
`inkbox.api_keys.create(scoped_identity_id=...)`. There is no
per-tunnel connect secret to rotate. State (passthrough cert/key,
cached tunnel id) lives under `~/.inkbox/tunnels/{name}/`; treat it
like an SSH key dir. `forward_to` is loopback-only by default; pass
`allow_remote_forwarding=True` after reviewing the SSRF tradeoff.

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

```python
identity = inkbox.get_identity("my-agent")
sub = inkbox.webhooks.subscriptions.create(
    agent_identity_id=identity.id,
    url="https://example.com/hook",
    event_types=["message.received", "text.received", "imessage.received",
                 "call.ended", "a2a.task.created"],
)

# Events on update replace the full selection.
updated = inkbox.webhooks.subscriptions.update(
    sub.id, scope="identity", event_types=[*sub.event_types, "a2a.task.message"],
)
inkbox.webhooks.subscriptions.delete(updated.id, scope="identity")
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

Prefer `agent_identity_id`. Legacy mailbox/phone selectors remain mutually exclusive
and resolve to their owning identity. Event lists must be nonempty and distinct;
the API validates exact catalog values, while the SDK rejects unknown prefixes
and `phone.incoming_call`. No wildcard or automatic channel provisioning is implied.

### Listing and delivery history

Owner-filtered lists preserve legacy single-family views by default and exclude
mixed subscriptions. Explicitly opt in when listing all notification families:

```python
subscriptions = inkbox.webhooks.subscriptions.list(
    agent_identity_id=identity.id, scope="identity",
)
```

Identity-owned subscriptions return the canonical identity owner with null legacy
mailbox and phone owner fields. Older servers can still return legacy resource owners. Event-list updates replace the full selection.
Delivery history retains the original subscription ID and exposes `replayable`
and `replay_unavailable_reason`. Older responses default these to false and null.
Replay still checks whether the subscription is active and selects the event.

### Conversation context

Opt a subscription into per-class conversation history on **received**
events (`message.received`, `text.received`, `imessage.received`) by
passing `context_config`. Each class (`email`, `texts`, `calls`) takes a
`count` mode (last N items, 1..50) or a `window` mode (last H hours,
1..168); omit a class to leave it unconfigured. Only these received events
include context; A2A, call-lifecycle and other notifications ignore it.

```python
inkbox.webhooks.subscriptions.create(
    agent_identity_id=identity.id,
    url="https://example.com/hook",
    event_types=["message.received"],
    context_config={
        "email": {"mode": "count", "count": 10},
        "texts": {"mode": "window", "hours": 24},
    },
)

# update() is tri-state: omit context_config to leave it unchanged, pass a
# dict to replace it, or pass None to clear it.
inkbox.webhooks.subscriptions.update(sub.id, scope="identity", context_config=None)
```

Received-event payloads then carry an optional `data["context"]` keyed by
class. Optional fields are **omitted when empty** (never `null`) — read
with `.get(...)`. A skipped
class ships `items: []` plus a `skipped` reason; call transcript entries
are either turns or an abridgment marker, discriminated on
`"marker" in entry`:

```python
# payload is a cast MailWebhookPayload / TextWebhookPayload / ... (see below)
context = payload["data"].get("context")
if context:
    email = context.get("email")
    if email:
        if email.get("skipped"):
            logger.info("no email context: %s", email["skipped"])
        for item in email["items"]:
            logger.info("%s %s", item["direction"], item.get("subject"))
    calls = context.get("calls")
    if calls:
        for call in calls["items"]:
            for entry in call["transcript"]:
                if "marker" in entry:
                    logger.info("… %s turns abridged", entry["omitted_turns"])
                else:
                    logger.info("%s: %s", entry.get("party"), entry.get("text"))
```

The config types (`WebhookContextConfig`, `WebhookContextClassConfig`) and
the payload wire types (`WebhookContextWire`, `WebhookContextBlockWire`,
`WebhookTranscriptEntryWire`, …) are exported from `inkbox`.

### Delivery auth token

If your endpoint requires its own `Authorization` header, set an optional
bearer token on the subscription. Every delivery (and replay) then carries
`Authorization: Bearer <token>` in addition to the signature headers.
Reads return the stored token as `auth_token` (`None` when unset) along
with the boolean `has_auth_token` flag; both default to unset on servers
that predate the fields.

```python
inkbox.webhooks.subscriptions.create(
    agent_identity_id=identity.id,
    url="https://example.com/hook",
    event_types=["message.received"],
    auth_token="your-endpoint-token",
)

# update() is tri-state: omit auth_token to leave it unchanged, pass a
# string to replace it, or pass None to clear it.
inkbox.webhooks.subscriptions.update(sub.id, scope="identity", auth_token=None)
```

### Incoming-call webhooks (still per-number)

```python
# Route incoming calls to a webhook. The response body controls call routing.
inkbox.phone_numbers.update(
    number.id,
    incoming_call_action="webhook",
    incoming_call_webhook_url="https://example.com/calls",
)
```

### Wire shapes

Every mail and text payload uses the standard `{event_type,
timestamp, data}` envelope. `data["contacts"]` (mail and text) and
`data["agent_identities"]` are always present, possibly empty.
`agent_identities` mirrors `contacts` but matches active agent
identities in the same org. On mail, each list entry carries a
`bucket: "from" | "to" | "cc" | "bcc"` plus `address`; receivers
should pair to the source field by `(bucket, address)`.
`data["message"]["bcc_addresses"]` is populated only on outbound
events. Every resolved contact carries active memory text, newest
first, in `memories`; use `match.get("memories", [])` for replayed
payloads that predate contact memories. This is separate from the
optional conversation `context`.

`name` is `None` when the contact has no name on file -- a contact
created automatically from an inbound message has an `id` and
`memories` before anyone gives it a name. It never falls back to the
phone number or email address, so guard it before addressing someone
by name.

On inbound `message.received`, `data["message"]` carries the plain-text
`body`: the whole message when it fits the size cap, otherwise a prefix
with `body_truncated: true` and `body_state: "truncated"` (else
`"complete"`). When truncated, fetch the full message by id:
`inkbox.messages.get(message["email_address"], message["id"])`. These
fields are present-with-`null` on non-received events, and absent on
payloads predating the feature — read with `.get(...)`.

Phone-text payloads carry several fields for group sends:

- `text_message["recipients"]` -- `None` on inbound, a one-element
  list on outbound 1:1, multiple entries on group outbound.
- `text_message["remote_phone_number"]` -- `None` on group outbound
  (the per-recipient state is in `recipients[]`).
- `data["recipient_phone_number"]` -- set on outbound group lifecycle
  events, names the recipient the event is about. `None` on inbound
  and on 1:1 outbound.

The inbound-call payload is **flat** -- no envelope -- and carries
`contacts: list[WebhookContact]` and `agent_identities:
list[WebhookAgentIdentity]` at the top level.

### Receiving webhooks (typed)

The SDK exports `TypedDict` wire shapes for every payload. Pair `verify_webhook` with `cast(TextWebhookPayload, json.loads(body))` and discriminate on `event_type`:

```python
import json
from typing import cast

from inkbox import (
    MailWebhookPayload,
    PhoneIncomingCallWebhookPayload,
    TextWebhookPayload,
    verify_webhook,
)

# FastAPI
@app.post("/hooks/mail")
async def mail_hook(request: Request):
    raw_body = await request.body()
    if not verify_webhook(payload=raw_body, headers=request.headers, secret="whsec_..."):
        raise HTTPException(status_code=403)
    payload = cast(MailWebhookPayload, json.loads(raw_body))
    for match in payload["data"]["contacts"]:
        logger.info(
            "%s %s -> %s (%s)",
            match["bucket"], match["address"], match["name"], match["id"],
        )

@app.post("/hooks/text")
async def text_hook(request: Request):
    raw_body = await request.body()
    if not verify_webhook(payload=raw_body, headers=request.headers, secret="whsec_..."):
        raise HTTPException(status_code=403)
    payload = cast(TextWebhookPayload, json.loads(raw_body))
    match payload["event_type"]:
        case "text.delivery_failed":
            msg = payload["data"]["text_message"]
            recipient = payload["data"]["recipient_phone_number"] or msg["remote_phone_number"]
            logger.error(
                "SMS to %s failed: %s (%s)",
                recipient, msg["error_code"], msg["error_detail"],
            )
        case "text.delivered":
            # delivery_status, sent_at, delivered_at are all populated.
            ...
        case "text.received":
            for contact in payload["data"]["contacts"]:
                logger.info("inbound from known contact %s", contact["id"])
            for agent in payload["data"]["agent_identities"]:
                logger.info("inbound from agent identity %s", agent["agent_handle"])
```

Wire shapes are intentionally **snake_case** (the raw JSON body, not the SDK's parsed dataclasses) so `json.loads(body)` round-trips into the `TypedDict` without a transformer. Enum-valued fields like `direction`, `status`, and `delivery_status` are `Literal[...]` string unions rather than the SDK's `StrEnum`s — `json.loads` produces bare strings, and `Literal` unions narrow cleanly under mypy / pyright.

---

## Directional contact rules

Requires SDK `0.7.3` or later.

Email and phone policies have independent inbound (receive) and outbound (send)
settings. Phone policy also applies to iMessage. Management requires admin
credentials.

```python
from inkbox import ContactChannelAccessUpdate, ContactRuleDirection

agent = inkbox.get_identity("support-agent")
agent.update(
    mail_inbound_filter_mode="blacklist",
    mail_outbound_filter_mode="whitelist",
)
rule = agent.create_mail_contact_rule(
    action="allow",
    match_type="exact_email",
    match_target="x@example.com",
    direction=ContactRuleDirection.OUTBOUND,
)
agent.update_mail_contact_rule(rule.id, direction="both")
agent.update_mail_contact_rule(rule.id, action="block", apply_to="inbound")
rules = agent.list_mail_contact_rules(direction="outbound")

inkbox.contacts.access.update(
    agent.agent_handle,
    contact_id,
    email=ContactChannelAccessUpdate(inbound_contactable=["x@example.com"]),
)
```

- `direction` is optional on `create`, `list`, `list_all`, and `update` across
  `mail_identity_contact_rules`, `phone_identity_contact_rules`,
  `imessage_contact_rules`, and the legacy `mail_contact_rules` and
  `phone_contact_rules` resources. Omitted create direction means `both`;
  omitted update direction preserves coverage. An action-only update changes
  the rule across its current coverage. A direction-only update is valid.
- `apply_to="inbound"` or `"outbound"` with `action` edits one covered side
  atomically while preserving the other. It cannot be combined with `direction`.
  Refresh the list after an edit to see any resulting split or consolidation.
- Inbound/outbound list filters include `both` rules; `direction="both"` selects
  only bidirectional rules. A2A retains its separate exact-direction filtering.
- Matching rules can consolidate. Use the returned ID and direction rather than
  assuming every create allocates a new ID. Previously issued IDs continue to
  address the consolidated logical rule. Duplicate requests still raise
  `DuplicateContactRuleError`.
- Identities expose `mail_inbound_filter_mode`, `mail_outbound_filter_mode`,
  `phone_inbound_filter_mode`, and `phone_outbound_filter_mode`. The existing
  `mail_filter_mode`, `phone_filter_mode`, and `imessage_filter_mode` writes set
  both directions. Do not mix shared and directional writes for the same channel.
  Shared reads report the common effective mode when equal, otherwise the legacy
  baseline. Older responses fall back to their shared modes and `both` rules.
- Contact groups expose `inbound_contactable` and `outbound_contactable`.
  Legacy `contactable` reads mean outbound permission; legacy writes affect both
  directions. Omit unchanged lists; an empty list denies that direction for all
  current addresses. Null lists and mixing legacy/directional lists are invalid.
  These group options also work in `ContactCreatePermissions`.
- `ContactAddressUpdate` accepts `direction`, `expected_inbound_action`, and
  `expected_outbound_action` for communication-policy edits. Opposite directions
  can be edited in one request. Use both expected actions when editing a split
  pair to `both`, together with the observed revision.

Receiving permission does not imply permission to reply. Shared-line iMessage
connection setup requires permission in both directions and does not grant it.
Directional operations require an API version supporting these fields.

## Response notices

Existing resource methods retain their return types. To receive optional advisory
metadata alongside any result, use a scoped operation:

```python
result = inkbox.with_response_metadata(
    lambda scoped: scoped.mail_identity_contact_rules.list("support-agent")
)
rules = result.data
for notice in result.notices or []:
    print(notice.code, notice.level, notice.message)
```

`APIResponse[T]` contains the original `data` and optional
`list[ResponseNotice]`. Empty results such as deletes keep `data=None`.
Each notice has open-string `code`, `level`, and `message` fields, so unfamiliar
codes and levels remain available.

An optional observer receives `ResponseMetadata` once per completed HTTP response,
including failed requests, downloads, and bodyless responses:

```python
from inkbox import Inkbox, ResponseMetadata

def observe(metadata: ResponseMetadata) -> None:
    for notice in metadata.notices or []:
        print(notice.message)

inkbox = Inkbox(response_observer=observe)
```

The SDK stays silent by default. Notices prefer the `Inkbox-Notices` response
header, with top-level body fallback only on declared metadata contracts. Nested
user content is never treated as metadata. Missing, null, and empty notices become
`None`; malformed entries are ignored. Notices and observer failures do not change
API errors or retry a completed request.

The callback must use the supplied scoped client and consume any paginated
iterator within the callback. Notices are deduplicated across its requests.
Concurrent and nested scopes collect independently; connections, cookies, and
unlocked vault state are shared without extra requests or another unlock.
Standalone signup and invitation-preview class methods accept their own
`response_observer` argument because they do not use an existing client.

## API errors

All REST endpoint failures raised as `InkboxAPIError` retain the optional
Support Agent instructions returned by the API. This also applies to specialized
subclasses and remapped identity or tunnel errors; existing exception text and
`detail` remain unchanged.

```python
from inkbox import InkboxAPIError

try:
    inkbox.get_identity("unknown")
except InkboxAPIError as error:
    print(error.detail)
    if error.agent_support:
        print(f"Support: {error.agent_support}")
```

## Whoami

```python
# Check the authenticated caller's identity
info = inkbox.whoami()
print(info.auth_type)        # "api_key" or "jwt"
print(info.organization_id)

# Narrow by auth type
if isinstance(info, inkbox.WhoamiApiKeyResponse):
    print(info.key_id, info.label)
elif isinstance(info, inkbox.WhoamiJwtResponse):
    print(info.email, info.org_role)
```

---

## Signing Keys

Signing keys are **per agent identity**. Create/rotate or check status via the
identity (or `inkbox.signing_keys.create_or_rotate(agent_handle)` /
`get_status(agent_handle)`). The plaintext is returned **once**.

```python
identity = inkbox.get_identity("support-agent")

# Create or rotate this identity's webhook signing key (plaintext returned once)
key = identity.create_signing_key()
print(key.signing_key)  # save this immediately

# Check whether a key is configured
status = identity.get_signing_key_status()
print(status.configured, status.created_at)

# The FIRST webhook subscription for a keyless identity returns its secret once:
created = inkbox.webhooks.subscriptions.create(
    mailbox_id=identity.mailbox.id,
    url="https://example.com/hooks/mail",
    event_types=["message.received"],
)
if created.signing_key is not None:
    print(created.signing_key)  # save this immediately — shown only once

# (deprecated) org-level: inkbox.create_signing_key()
```

---

## Verifying Webhook Signatures

Use `verify_webhook` to confirm that an incoming request was sent by Inkbox.

```python
from inkbox import verify_webhook

# FastAPI
@app.post("/hooks/mail")
async def mail_hook(request: Request):
    raw_body = await request.body()
    if not verify_webhook(
        payload=raw_body,
        headers=request.headers,
        secret="whsec_...",
    ):
        raise HTTPException(status_code=403)
    ...

# Flask
@app.post("/hooks/mail")
def mail_hook():
    raw_body = request.get_data()
    if not verify_webhook(
        payload=raw_body,
        headers=request.headers,
        secret="whsec_...",
    ):
        abort(403)
    ...
```

---

## Examples

Runnable example scripts are available in the [examples/python](https://github.com/vectorlyapp/inkbox/tree/main/inkbox/examples/python) directory:

| Script | What it demonstrates |
|---|---|
| `register_agent_identity.py` | Create an identity with a linked mailbox and phone number |
| `agent_send_email.py` | Send an email and a threaded reply |
| `read_agent_messages.py` | List messages and threads |
| `create_agent_mailbox.py` | Create, update, search, and delete a mailbox |
| `create_agent_phone_number.py` | Provision, update, and release a number |
| `list_agent_phone_numbers.py` | List all phone numbers in the org |
| `read_agent_calls.py` | List calls and print transcripts |
| `receive_agent_email_webhook.py` | Register and delete a mailbox webhook |
| `receive_agent_call_webhook.py` | Register, update, and delete a phone webhook |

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

```python
from pathlib import Path

inkbox.mailboxes.update(
    "alex@example.com",
    signature_html=Path("signature.html").read_text(encoding="utf-8"),
    signature_enabled=True,
)
# Pause without deleting; use None for both content fields to clear them.
inkbox.mailboxes.update("alex@example.com", signature_enabled=False)
```

## Slack

With organization management credentials, use `client.slack.remove_application`
to remove an identity's app without creating another. Supply `expected_application_generation`
from `list_connections` and a `request_id` UUID; reuse both with identical arguments
when retrying an uncertain request. Removal always attempts permanent deletion of
the old app from Slack. Read removal and remote deletion progress with
`get_application_removal`. Already-deleted apps need no further deletion.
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
Optional `thread_ts` selects a reply thread; it does not limit sponsorship.

```python
from inkbox import Inkbox

client = Inkbox()
identity_id = "22222222-2222-4222-8222-222222222222"
connections = client.slack.list_connections(identity_id)
connection = next(
    (
        c for c in connections.connections
        if c.workspace_id == "TEXAMPLE" and c.status == "connected"
    ),
    None,
)
if connection is None:
    raise RuntimeError("Connect or reauthorize the intended workspace first")
connection_id = connection.id
action = client.slack.send_message(
    connection_id,
    conversation_id="CEXAMPLE",
    text="Hello from Inkbox",
    idempotency_key="greeting:2026-09-16",
)
page = client.slack.list_messages(connection_id, "CEXAMPLE")
```

Onboarding is separate from using an existing connection. Organization-member sessions,
organization admin API keys, and claimed agent keys can save and list setup workspaces.
Claimed agent keys can prepare and install their own identity’s app.
`installation_available` reports installation availability; `setup.status` reports
preparation readiness. Save app-configuration credentials for
the target workspace first; reuse that saved workspace for later identity apps.
Credentials are write-only. Saved records are scoped to the workspace and Slack
creator: renewing the same creator keeps the saved ID; another creator receives a
separate ID. Existing apps keep their original binding. Select by saved ID rather
than workspace ID alone. Metadata includes `user_id` and optional `user_name`; use the user ID when the
cached account name is missing.
An identity app stays bound to its selected saved record.

```python
import os
import time

setup_client = Inkbox(api_key="YOUR_INKBOX_API_KEY")
workspace = setup_client.slack.save_provisioning_workspace(
    access_token=os.environ["SLACK_CONFIGURATION_ACCESS_TOKEN"],
    refresh_token=os.environ["SLACK_CONFIGURATION_REFRESH_TOKEN"],
)
# For a saved workspace and creator, use list_provisioning_workspaces() and select that record ID.
setup = setup_client.slack.start_setup(identity_id, workspace.id)
deadline = time.monotonic() + 120
while setup.status == "pending" and time.monotonic() < deadline:
    time.sleep(5)
    setup = setup_client.slack.list_connections(identity_id).setup
    if setup is None:
        raise RuntimeError("Preparation status is unavailable; check again later")
if setup.status != "ready":
    raise RuntimeError(f"Slack preparation is {setup.status}; check its status before continuing")
installation = setup_client.slack.start_installation(identity_id)
# Open installation.authorization_url in a browser; keep it secret.
```

The sample bounds its preparation wait to two minutes. Pending setup can take
longer; resume status reads later without repeatedly starting installation.
For failed or unavailable setup, inspect the status before taking further action.
`needs_credentials` requires saving valid credentials for the selected workspace.
After browser approval, list connections again to confirm `connected`.

`client.slack` also provides `list_provisioning_workspaces`, `save_provisioning_workspace`, `disconnect`,
`list_conversations`, `open_conversation`, `get_conversation`, `get_action`, `get_action_by_key`, `get_file`,
and `download_file` (returns `bytes`). Live workspace operations use explicit connection IDs so a
multi-workspace identity never silently picks a workspace.

```python
subscription = client.webhooks.subscriptions.create(
    agent_identity_id=identity_id,
    url="https://example.com/hooks/slack",
    event_types=["slack.mention_received", "slack.thread_reply_received"],
)
client.webhooks.subscriptions.update(
    subscription.id, event_types=["slack.dm_received", "slack.mention_received"]
)
```

### Cached Slack display context

```python
page = inkbox.slack.list_archived_messages(
    connection_id, conversation_id="C0123456789", roots_only=True,
    include=["conversation", "sender", "reactions", "files"],
)
if page.included:
    print(page.included.conversations)
emoji_page = inkbox.slack.list_cached_emoji(connection_id, q="party", limit=100)
# Continue with cursor=emoji_page.next_cursor; one page is not the entire directory.
image = inkbox.slack.download_cached_media(connection_id, "user", "U0123456789")
preview = inkbox.slack.download_file_preview(connection_id, "F0123456789")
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

`start_installation(..., return_url=...)` optionally selects an approved Console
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
Recover a lost response without resending with `client.slack.get_action_by_key(connection_id, idempotency_key)`.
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

Start with `search_messages` to search retained message text across all workspace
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

```python
# Accessible observed messages are captured automatically; webhook event selection controls wake-ups.
history = client.slack.search_messages(
    "release notes", limit=20
)
operation = client.slack.add_reaction(
    connection_id, "CEXAMPLE", "1780000000.000001", "eyes",
    idempotency_key="review:release:1",
)
# Inspect operation.status; do not repeat an unknown outcome.
```

The same resource exposes `capabilities`, `list_users`, `get_user`, `list_members`,
`get_message`, `message_context`, `get_permalink`, `get_reactions`, `list_pins`,
`add_pin`/`remove_pin`, `update_message`/`delete_message`, `join_conversation`/
`leave_conversation`, `set_processing_status`, `upload_file`, and `get_operation`.
Archive methods include `get_archive_settings`, `update_archive_settings`,
`list_archived_messages`, `search_archived_messages`, `archive_backfill`,
`list_archive_coverage`, and `purge_archive`.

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

```python
from inkbox import Inkbox

client = Inkbox()
claim = client.organization_domains.create("example.com")
print(claim.dns_record.name, claim.dns_record.value)
# Add the exact TXT record before verifying.
claim = client.organization_domains.verify(claim.id)
if claim.state == "verified":
    client.identities.set_domain_affiliation("helper", claim.id)
for item in client.a2a.iter_public_directory(q="example.com"):
    print(item.card.name)
```

Claim methods: `create`, `list`, `get`, `verify`, `delete`.
Use `client.identities.get_domain_affiliation(handle)` to inspect saved settings,
`set_domain_affiliation(handle, claim_id)` to attach a domain, and
`remove_domain_affiliation(handle)` to remove the selection. Task and context
participants expose optional `.affiliation`; message assertions identify the author.

Directory `q` searches handles, descriptions, skills, and published verified
domains, including domain fragments. Text matches can include unverified agents.
Use `verified_domain="example.com"` to require an exact current domain in public
results. Preserve the query and filters when following a cursor.

## Voice notes

Pass `send_as_voice_note=True` to `send_imessage`, `send_text`, `send_whatsapp`, or
`client.slack.send_message` and the server speaks `text` in the agent's configured Voice
AI voice and sends it as audio. iMessage and WhatsApp get a native voice note; SMS/MMS
and Slack get a plain audio file. `text` is required and may be at most 600 characters.
Media, `send_style`, and `gif_playback` can't be combined with a voice note.

```python
identity.send_imessage(
    conversation_id=conversation_id,
    text="Running five minutes late.",
    send_as_voice_note=True,
)
```

`fallback_to_text` defaults to `True`: when the voice note can't be produced, including
text over 600 characters or an SMS/MMS recipient outside the US and Canada (SMS/MMS voice
notes go only to US and Canadian numbers), the text is sent as an ordinary message. Pass
`fallback_to_text=False` to fail instead (`422 voice_note_text_too_long`,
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

```python
message = identity.get_imessage(message_id)
reply = identity.send_imessage(
    conversation_id=message.conversation_id,
    reply_to_message_id=message.id,
    text="Agreed — let's use that option.",
)
page = identity.get_imessage_thread(message.id, limit=50)
if page.next_cursor:
    next_page = identity.get_imessage_thread(message.id, cursor=page.next_cursor)
if message.thread_id:
    page = identity.get_imessage_conversation_thread(message.conversation_id, message.thread_id)
    rows = identity.list_imessages(conversation_id=message.conversation_id, thread_id=message.thread_id)
```

`IMessage` and message webhook payloads expose nullable `reply_to_message_id`,
`thread_id`, and `thread_root_message_id`. Resource-level equivalents are
`imessages.get`, `get_thread`, `get_conversation_thread`, `send`, and `list`;
these also accept `agent_identity_id`.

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

Set `plain_reply_fallback=False` on `send_imessage` or `imessages.send` to
require a native reply instead.

## Dedicated WhatsApp

From version 0.7.29, `identity.get_whatsapp_onboarding()`
returns a router connect link and PNG QR code for dedicated and shared-number agents.
The draft is `connect @handle` to the router; the person taps Send, follows the
returned destination link with `start` prefilled, and taps Send again. Check `ready`
before presenting the draft. Onboarding does not enable WhatsApp or send a message.
Read channel status to find an agent's dedicated number; onboarding publishes the router number.

`identity.send_whatsapp(to="+15555550101", text="Hello", idempotency_key="stable-key")`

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

When uploading an MP4 for animated playback, explicitly pass `content_type="video/mp4"`.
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

```python
from uuid import uuid4

result = client.whatsapp.connect(
    agent_identity_id=identity.id, recipient_number="+15555550101",
    idempotency_key=str(uuid4()),
)
print(result.assigned_number)  # organization-owned number; None for Inkbox shared assignments
print(result.assignment.local_number, result.assignment.line_type)
connections = client.whatsapp.list_assignments(agent_identity_id=identity.id)
client.whatsapp.disconnect(
    agent_identity_id=identity.id, recipient_number="+15555550101",
    idempotency_key=str(uuid4()),
)
router = client.whatsapp.get_triage_number()
```

Pass `recipient_number=` to `upload_media` / `upload_whatsapp_media` when replying
through a shared number, or `conversation_id=` when sending to a group through a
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
a one-time 6-digit `code` and a deadline 10 minutes away (`expires_at`).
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
`conversation_id` and `group_name` are then set and the group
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
`released` with `release_reason` `expired`: request a new one to get a new code.
If the number is already in that group for another agent, ask for a different
number, which keeps the code and restarts the 10 minutes.

Deleting a group connection disconnects the agent: it no longer receives or sends
in that group. The shared number itself stays a member of the WhatsApp group. Each agent can have one group on shared numbers by default.
Group connections can be created, read, changed and removed only with an admin-scoped API key
or from the Console; agent-scoped keys are rejected.
To send an attachment to the group, pass the group's `conversation_id=` to
`upload_media` / `upload_whatsapp_media`.

```python
import time

connection = client.whatsapp.create_group_connection(agent_identity_id=identity.id)
# add the number to the group, then send the code there
print(connection.number, connection.code, connection.expires_at)
# if the number is already in the group for another agent, ask for a different one:
# connection = client.whatsapp.change_group_connection_number(connection.id)
while connection.status == "pending":
    time.sleep(5)
    connection = client.whatsapp.get_group_connection(connection.id)
if connection.status == "active":
    print(connection.conversation_id, connection.group_name)
```

Manage group connections:

```python
# pending and active connections
connections = client.whatsapp.list_group_connections(agent_identity_id=identity.id)
# disconnect an active connection or cancel a pending one
client.whatsapp.delete_group_connection(connections[0].id)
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

Use optional `participants` or `contact_id` on email thread lists and SMS, iMessage, and WhatsApp conversation lists.

```python
identity.list_text_conversations(participants=["+14155550123"], include_groups=True)
identity.list_imessage_conversations(contact_id=contact_id, include_groups=True)
for thread in client.threads.list("agent@example.com", participants=["guest@example.com"]):
    print(thread.id)
```
