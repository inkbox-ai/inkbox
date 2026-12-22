# inkbox — Rust SDK

Use the [Inkbox Rust SDK](https://inkbox.ai/docs) to run agents on their own computers and manage their email, phone, iMessage, and WhatsApp.

This crate is a faithful port of the [Python](https://github.com/inkbox-ai/inkbox/tree/main/sdk/python) (`inkbox` on PyPI) and
[TypeScript](https://github.com/inkbox-ai/inkbox/tree/main/sdk/typescript) (`@inkbox/sdk` on npm) SDKs. The public surface is
**blocking** (built on `reqwest::blocking`), matching the synchronous Python/TS
APIs. JSON field names, enum values, request bodies, query params, and paths
match the other SDKs exactly — they all speak to the same server.

## Install

```toml
[dependencies]
inkbox = "0.7.72"
```

The tunnels data-plane runtime is behind an optional feature:

```toml
[dependencies]
inkbox = { version = "0.7.72", features = ["tunnels-runtime"] }
```

### Tunnel proxies

The tunnel uses `HTTPS_PROXY` or, if unset, `ALL_PROXY`. Use `NO_PROXY` to
exclude hosts. Specify the proxy scheme explicitly (`http://`, `https://`,
`socks5://` or `socks5h://`). A bare `host:port` means HTTP, even on port 443.
Use `https://` for TLS to the proxy. HTTP and HTTPS proxies must allow CONNECT
to the tunnel host on port 443. SOCKS5 proxies resolve the tunnel hostname remotely.
The proxy must allow a long-lived TLS connection carrying HTTP/2.
Local webhook forwarding stays on loopback.

Enable the `tunnels-runtime` feature to include SOCKS5 support for the API calls that set up the tunnel.

## Contact links

With an organization-wide admin key, set `contact_id` in `inkbox::contacts::ListContactLinksParams`, then call `inkbox.contacts().links().list(&params)?` to review one contact's cross-channel links. Omit the contact filter to review the organization. Pass `next_cursor` as `cursor` with the same filter for the next page. Select 1–200 approved rows from `items` and collect their `link` fields into `reviewed`. Call `inkbox.contacts().links().confirm(&reviewed)?` only after review. Keep each original version and review conflicts again before retrying. Confirmation can let a hosted agent use correspondence across addresses.

An admin contact update with `slack_accounts` replaces the entire list of associated Slack accounts. An empty list clears it.

## Hosted agents and sandbox computers

With an admin API key, create a new identity without a tunnel and configure its [hosted agent](https://inkbox.ai/docs/capabilities/hosted-agents):

```rust
use inkbox::{identities::HostingUpdate, Inkbox};

let inkbox = Inkbox::new(std::env::var("INKBOX_API_KEY").expect("Set INKBOX_API_KEY"))?;
inkbox.create_hosted_identity("my-agent")?;
let hosting = inkbox.identities().update_hosting("my-agent", &HostingUpdate {
    expected_generation: 0,
    harness: Some("codex".into()),
    ..Default::default()
})?;
println!("{}", hosting.state);
```

Leave `default_model` as `None` during setup to use the current default. Read the result in `hosting.default_model`. On edits, omission keeps the saved model. For choices on this agent, call `inkbox.computers().hosting_capabilities_for(hosting.execution_mode, Some(inkbox::computers::HostingTarget::Identity(&hosting.identity_id)))?`. Pass the returned `catalog_revision` with your selected route ID.

Use `inkbox.computers().model_keys()?` to find a matching saved key. OpenRouter models can use Inkbox credits or a matching saved key when the model lists that funding option. Existing GPT 6 and GPT 6.1 defaults keep working. Use the current catalog for new selections. [Saving or rotating one](https://inkbox.ai/docs/api/identities/hosting#model-api-keys) checks the key without running a model. Access to a specific model is checked when you use it.

The owner's computer defaults to a 60-second idle timeout. Use the current generation and set `idle_stop_enabled: Some(true)` and `idle_timeout_seconds: Some(180)` in `HostingUpdate` for three minutes.

Execution defaults to `ExecutionMode::Persistent`. Review availability with the owner and compare selected events with `ephemeral_trigger_events` before switching to ephemeral execution. API key reads always return `false` for `ephemeral_available` and hide selected connections. Set `ephemeral_mcp_server_ids: Some(vec![])` to clear the selected MCP connections. Third-party tools may have permissions beyond Inkbox. With an admin API key, use `inkbox.identities().list_hosting_executions("my-agent", 20, None)?` to read recent executions and pass `page.next_before.as_deref()` to continue.

The first page reports temporary compute usage over the last 24 hours in `temporary_vcpu_seconds_24h` (vCPU-seconds). An execution includes `mail_message_id` when you have access to its incoming email.

When a scheduled run starts, it uses the agent's saved default model. Choosing a model for one chat message leaves that default unchanged.

Scheduled runs and Inbound webhook handlers always run on the owner's persistent computer with full owner permissions, even in Ephemeral mode. Only accept webhooks from trusted sources. Isolated correspondence cannot create, change or run schedules or webhooks.

For scheduled runs, use `let workspace = inkbox.identities().workspace("my-agent");` and `workspace.schedule_history_page(schedule_id, None, 20)?`. Pass a nonempty `next_cursor` as the second argument to read older runs. With conversation access, use `workspace.messages_filtered(conversation_id, None, None, 50, None, Some(turn_id))?` or pass `Some(message_id), None` as the last two arguments with the conversation ID from an available output reference. Keep the same filter when paging through messages. Only assistant messages are agent output.

To run a command on a separate, running [sandbox](https://inkbox.ai/docs/capabilities/computers), pass its ID:

```rust
use inkbox::computers::ComputerExec;

let result = inkbox.computers().exec("sandbox-id", &ComputerExec::shell("uname -s"), None)?;
print!("{}", result.stdout);
```

## Quickstart

For sponsored group conversations, see [Companion mode](#companion-mode).

```rust
use inkbox::Inkbox;

fn main() -> inkbox::Result<()> {
    // The client is handed out as an `Arc<Inkbox>` (the per-identity facade
    // and the tunnels resource hold a back-reference to it).
    let inkbox = Inkbox::new("ApiKey_...")?;

    // Create an agent identity (atomically provisions a mailbox + tunnel).
    let identity = inkbox.create_identity("support-bot")?;

    // Send an email from the identity's mailbox.
    identity.send_email(
        &["customer@example.com".into()],
        "Hello!",
        Some("Hi there"),
        None, None, None, None, None, false,
    )?;

    // Read the inbox.
    for msg in identity.iter_emails(None, None)? {
        println!("{:?}", msg.subject);
    }
    Ok(())
}
```

### Directional contact rules

Requires SDK `0.7.3` or later.

Existing positional methods and response structs remain supported. Use the
additive `*_with_options` rule methods to read and configure inbound, outbound,
or both directions. Mail, phone, and iMessage resources all support
`create_with_options`, `get_with_options`, `list_with_options`,
`list_all_with_options`, and `update_with_options`.

```rust
use inkbox::{ContactRuleCreateOptions, ContactRuleDirection, ContactRuleApplyTo,
             ContactRuleUpdateOptions, Inkbox};
use inkbox::mail::types::{MailRuleAction, MailRuleMatchType};
use inkbox::identities::IdentityFilterModeOptions;
use inkbox::mail::types::FilterMode;

fn configure(client: &Inkbox) -> inkbox::Result<()> {
    client.identities().update_filter_modes("support-bot", &IdentityFilterModeOptions {
        mail_inbound_filter_mode: Some(FilterMode::Blacklist),
        mail_outbound_filter_mode: Some(FilterMode::Whitelist),
        ..Default::default()
    })?;
    let rules = client.mail_identity_contact_rules();
    let saved = rules.create_with_options("support-bot", &ContactRuleCreateOptions {
        action: MailRuleAction::Allow,
        match_type: MailRuleMatchType::ExactEmail,
        match_target: "x@example.com".into(),
        direction: Some(ContactRuleDirection::Outbound),
    })?;
    rules.update_with_options("support-bot", &saved.id.to_string(), &ContactRuleUpdateOptions {
        action: Some(MailRuleAction::Block),
        apply_to: Some(ContactRuleApplyTo::Outbound),
        ..Default::default()
    })?;
    Ok(())
}
```

Omitted create direction means Both; omitted PATCH direction preserves coverage.
A direction-only PATCH changes coverage. `apply_to` instead edits one covered side
atomically, requires an action, and cannot be combined with `direction`. Refresh
the list after a one-sided edit to see the preserved opposite side. Create may
widen an existing rule and return its existing ID. Inbound/outbound list filters
include Both rules; the Both filter selects only bidirectional rules.

`DirectionalContactRule<T>` retains the old fields in `rule` and adds `direction`.
Identity `get_with_options` and `list_with_options` return effective mail and phone
mode pairs. Missing directional fields in older responses fall back to the shared
mode; missing rule direction falls back to Both. Directional writes require a
direction-capable API. Phone settings also govern iMessage.

Shared mode writes set both directions. Shared reads report the common mode when
the two sides agree, otherwise the last explicitly written shared baseline. Do
not combine shared and directional mode writes for the same channel.

Contact `access().get_with_options` and `access().update_with_options` expose
`DirectionalContactAccessSettings` and accept `UpdateDirectionalContactAccess`.
Each group can specify `inbound_contactable` and `outbound_contactable` independently.
Omission preserves a side; an empty list denies all current addresses on that side.
Legacy `contactable` reads describe outbound permission and writes affect both
sides. Do not combine legacy and directional lists in one group.
`create_with_access_options` applies initial directional contact access atomically.
Communication policy `get_with_options`, `replace_with_options`, and preview/roster
`*_with_options` methods preserve per-address action and permission pairs.

### Optional response notices

Resource return types and `InkboxError` variants are unchanged. Register a
`response_observer` to receive advisory metadata for each completed HTTP response,
including errors and empty responses. The SDK is silent without an observer.
Notice codes and levels are open strings; unfamiliar values remain available.

```rust
use inkbox::Inkbox;

fn read(client: &Inkbox) -> inkbox::Result<()> {
    let response = client.with_response_metadata(|scoped| scoped.identities().list())?;
    for identity in response.data {
        println!("{}", identity.agent_handle);
    }
    for notice in response.notices.unwrap_or_default() {
        eprintln!("{}: {}", notice.level, notice.message);
    }
    Ok(())
}

fn observed_client(api_key: &str) -> inkbox::Result<std::sync::Arc<Inkbox>> {
    Inkbox::builder(api_key).response_observer(|metadata| {
        for notice in metadata.notices.iter().flatten() {
            eprintln!("{}: {}", notice.code, notice.message);
        }
    }).build()
}
```

`with_response_metadata` returns `Result<APIResponse<T>, InkboxError>`, with the
original result in `data` and optional notices deduplicated by code, level, and
message. Use the supplied scoped client for all calls in the callback. Nested and
concurrent scopes collect independently. Connections, authentication, cookies, and
vault state are reused without setup requests. Identity facades also provide
`with_response_metadata`.

The `Inkbox-Notices` response header takes precedence over a declared top-level
metadata field. Arbitrary user content is never interpreted as notice metadata.
Malformed entries are ignored, and observer panics do not change the result or
retry a request. Errors remain errors, with metadata available to the observer.
Binary and 204 responses retain their original return types; wrapped unit success
serializes as `"data": null`.

### Voice AI authority

Voice AI calls inherit the identity's saved authority when no per-call override
is supplied. An explicit `ContactScoped` override always downscopes the call.
An explicit `Yolo` override requires an admin credential unless the saved
authority is already `Yolo`. Changing the saved default requires an admin API
key:

```rust
use inkbox::phone::{CallOrigin, HostedAgentAuthorityMode};

let call = identity.place_hosted_call(
    "+15551234567",
    CallOrigin::DedicatedNumber,
    "Coordinate the appointment and send confirmations.",
)?;

identity.set_hosted_agent_authority_mode(
    HostedAgentAuthorityMode::Yolo,
)?;

let scoped_call = identity.place_hosted_call_with_authority(
    "+15551234567",
    CallOrigin::DedicatedNumber,
    "Confirm only this caller's appointment.",
    HostedAgentAuthorityMode::ContactScoped,
)?;
```

### Voicemail handling

`on_voicemail` selects what happens when voicemail answers: `LeaveMessage`
(the hosted-agent default; Voice AI waits for the beep and leaves a message),
`HangUp` (the client-driven default), or `Ignore` (no detection).
`voicemail_message` sets what Voice AI says and requires `LeaveMessage`. Both
are omitted from the request when `None`. `VoicemailDetection` is deprecated.

`on_screener` decides what a Voice AI call does when a call screener (an
automated service that asks who is calling, or asks the caller to press a key,
before connecting) answers. A business phone menu is not a screener. `Answer`
(the default) has the agent give its name and reason, or press the requested
key when keypad input is available, and wait to be connected. `HangUp` stops
the agent once it recognizes a screener and ends the call at the screener's
next pause, with `hangup_reason` `"voicemail"` (the same reason a voicemail
hang-up reports). `HangUp` requires the call's resolved voicemail action to be
`HangUp`, or the server answers 422; set
`on_voicemail: Some(OnVoicemail::HangUp)`. The setting takes effect only on an
outbound call between the agent and one other party, when the call's
`on_voicemail` is `HangUp`. It is omitted from the request when `None`.

```rust
use inkbox::phone::{CallOrigin, HostedCallPlacementOptions, OnVoicemail};

let call = identity.place_hosted_call_with_options(
    "+15551234567",
    CallOrigin::DedicatedNumber,
    "Coordinate the appointment and send confirmations.",
    &HostedCallPlacementOptions {
        outbound_greeting_wait_seconds: Some(5.0),
        on_voicemail: Some(OnVoicemail::LeaveMessage),
        voicemail_message: Some("Hi, this is Ava about your appointment. Please call us back.".into()),
        ..Default::default()
    },
)?;
println!("{}", call.call.on_voicemail.as_str());

use inkbox::phone::OnScreener;

let screened = identity.place_hosted_call_with_options(
    "+15551234567",
    CallOrigin::DedicatedNumber,
    "Confirm tomorrow's appointment.",
    &HostedCallPlacementOptions {
        on_voicemail: Some(OnVoicemail::HangUp),
        on_screener: Some(OnScreener::HangUp),
        ..Default::default()
    },
)?;
println!("{}", screened.call.on_screener.as_str());
```

### Discover Voice AI voices

```rust
use inkbox::phone::HostedAgentVoiceCatalog;

let catalog: HostedAgentVoiceCatalog = inkbox.hosted_agent().list_voices()?;
println!("Default voice: {}", catalog.default_voice);
for voice in &catalog.voices {
    println!("{}: {} (available: {})", voice.id, voice.name, voice.available);
    if let Some(preview_url) = &voice.preview_url {
        println!("Preview: {preview_url}");
    }
}
```

The catalog is organization-wide and needs no identity selector. It includes
unavailable voices; choose an entry with `available: true` and pass its `id` to
`hosted_agent().set_config(...)`. Voice IDs are strings, and previews may be
absent. Setting the config replaces both voice and instructions, so include
the current instructions when changing only the voice.

To let an incoming call ring before Voice AI answers, so a person can pick up
first, use `set_config_with_options` (or the identity's
`set_hosted_agent_config_with_options`) with `HostedAgentConfigSetOptions`:

```rust
use inkbox::phone::HostedAgentConfigSetOptions;

let saved = identity.hosted_agent_config()?;
identity.set_hosted_agent_config_with_options(HostedAgentConfigSetOptions {
    voice: saved.voice,
    instructions: saved.instructions,
    answer_delay_seconds: Some(Some(15)), // 1–20 seconds
    ..Default::default()
})?;
```

Unlike voice and instructions, the delay is kept when `answer_delay_seconds` is
`None`; `Some(None)` goes back to answering immediately. The positional
`set_config` and `set_hosted_agent_config` never change it. It applies only to
incoming calls answered by Inkbox Voice AI.

`silence_timeout_minutes` works the same way. It ends an incoming or outbound
Voice AI call once neither side has spoken for that many whole minutes, at least
1, and is 10 unless you change it. `Some(Some(30))` sets it, `Some(None)` turns
it off and `None` keeps the saved value. Hold music is not speech, so a low value
can end a call that is waiting on hold.

### Verified caller IDs

An outbound call can present a phone number you control that is not an Inkbox
line, such as a founder's mobile or an office line. Verify the number once with
a one-time code texted to it. Caller IDs belong to the organization, so every
identity can use them.

```rust
use inkbox::phone::{
    CallOrigin, CallPlacementOptions, CallerIdStatus, HostedAgentConfigSetOptions,
};

// 1. Request a code. It is texted to the number and lasts 5 minutes.
// To send a new code, call `create` again with the same number.
let caller_id = inkbox.caller_ids().create("+14155550102")?;
assert_eq!(caller_id.status, CallerIdStatus::Pending);

// 2. Submit the code from the text.
let id = caller_id.id.to_string();
let caller_id = inkbox.caller_ids().verify(&id, "123456")?;
assert_eq!(caller_id.status, CallerIdStatus::Verified);

// List every caller ID with the plan's limit, get one, or remove one.
let listing = inkbox.caller_ids().list()?;
println!("{} of {}", listing.caller_ids.len(), listing.limit);
let caller_id = inkbox.caller_ids().get(&id)?;
// inkbox.caller_ids().delete(&id)?;

// 3. Present it on one call. `HostedCallPlacementOptions` has the same field
// for Voice AI calls.
let call = identity.place_call_with_options(
    "+15551234567",
    CallOrigin::DedicatedNumber,
    Some("wss://your-agent.example.com/ws"),
    &CallPlacementOptions {
        caller_id: Some(caller_id.phone_number.clone()),
        ..Default::default()
    },
)?;
// `None` when the line's own number was presented.
println!("{:?} on {:?}", call.call.caller_id, call.call.local_phone_number);

// Or save it as this identity's Voice AI default, so hosted-agent calls present
// it unless the call names its own caller ID.
let saved = identity.hosted_agent_config()?;
identity.set_hosted_agent_config_with_options(HostedAgentConfigSetOptions {
    voice: saved.voice,
    instructions: saved.instructions,
    default_caller_id: Some(Some("+14155550102".into())),
    ..Default::default()
})?;
```

Like the answer delay, the saved default is kept when `default_caller_id` is
`None`; `Some(None)` goes back to presenting the line's own number. The
positional `set_config` and `set_hosted_agent_config` never change it.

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

The API refuses with `InkboxError::Api` whose detail object's `error` names the
reason: `caller_id_country_not_supported`, `caller_id_number_not_eligible`,
`caller_id_already_verified`, `caller_id_quota_exceeded` (402),
`caller_id_verification_rate_limited` (429), `caller_id_invalid_code` (400),
`caller_id_code_expired` (410), `caller_id_too_many_attempts` (429), and, when
a call or the Voice AI default names a number that is not verified,
`caller_id_not_verified` (422).

### Advanced construction

```rust
use inkbox::Inkbox;

let inkbox = Inkbox::builder("ApiKey_...")
    .base_url("https://inkbox.ai")  // self-hosting / tests (HTTPS, or localhost over HTTP)
    .timeout_secs(30.0)
    .vault_key("my-Vault-key-01!")  // unlock the vault at construction
    .build()?;
```

### Construction from the environment

```rust
// Resolves api_key / base_url / vault_key from the matching env var
// (INKBOX_API_KEY / INKBOX_BASE_URL / INKBOX_VAULT_KEY), then ~/.inkbox/config
// (`key = value` lines). Handy for background/agent processes that don't
// inherit the shell's env. Errors if no API key is found.
let inkbox = Inkbox::from_env()?;
```

### Vault credentials

```rust
let inkbox = Inkbox::builder("ApiKey_...").vault_key("my-Vault-key-01!").build()?;
let identity = inkbox.get_identity("support-bot")?;

for login in identity.credentials()?.list_logins() {
    println!("{}", login.name);
}
```

## Surface

Org-level accessors on `Inkbox` mirror the Python `@property` names:

| Domain | Accessor |
|---|---|
| Mail | `mailboxes()`, `messages()`, `drafts()`, `threads()`, `mail_identity_contact_rules()`, `mail_contact_rules()` *(deprecated)*, `domains()` |
| Phone | `calls()`, `phone_numbers()`, `texts()`, `hosted_agent()`, `incoming_call_action()`, `phone_identity_contact_rules()`, `phone_contact_rules()` *(deprecated)*, `sms_opt_ins()`, `caller_ids()`, `regulatory_profiles()` *(read-only UK/AU verification status)* |
| iMessage | `imessages()`, `imessage_contact_rules()` |
| Vault / data | `vault()`, `contacts()`, `notes()` |
| Agent-to-agent discovery and history | `a2a()` |
| Org | `api_keys()`, `identities()`, `signing_keys()`, `tunnels()`, `webhooks()` |

Incoming calls can be forwarded to a complete E.164 number or a SIP URI with a public DNS hostname using
`incoming_call_action().set_with_options(...)` and
`IncomingCallActionSetOptions`. Read chronological connection history on an
existing call, falling back to legacy incoming forwarding for older responses:

```rust
let call = inkbox.calls().get("call-uuid")?;
if let Some(connections) = &call.connections {
    for connection in connections { // Some(empty) is authoritative.
        println!("{:?} {:?} {}", connection.kind, connection.status, connection.target);
    }
} else {
    for forwarding in &call.forwardings {
        println!("{:?} {}", forwarding.status, forwarding.target);
    }
}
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
`identity.transfer_call(call_id, &TransferDestination::ToNumber("+14155550123".into()), None)`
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

Contact rules and webhook signing keys are keyed by **agent identity**, addressed
by `agent_handle`. Use `mail_identity_contact_rules()` /
`phone_identity_contact_rules()` (per-identity `list`/`get`/`create`/`update`/
`delete` plus an org-wide `list_all`) and `signing_keys()`
(`create_or_rotate(handle)` / `get_status(handle)`). The legacy per-mailbox /
per-number `mail_contact_rules()` / `phone_contact_rules()` accessors and the
org-level `create_signing_key()` are deprecated bridges that remain for
back-compat.

The per-identity facade `AgentIdentity` (from `create_identity` / `get_identity`)
exposes channel-scoped convenience methods: `send_email`, `forward_email`,
`iter_emails`, `place_call`, `send_text`, `send_imessage`, `credentials`,
`create_secret`, `set_totp`, the identity-keyed contact-rule helpers
(`list_mail_contact_rules`, `create_phone_contact_rule`, ...), `create_signing_key`,
and more.

### Email drafts

```rust
use inkbox::mail::{Attachment, CreateDraftOptions, DraftRecipients, UpdateDraftOptions};

let draft = identity.create_email_draft(&CreateDraftOptions {
    recipients: DraftRecipients {
        to: Some(vec!["reader@example.com".into()]),
        ..Default::default()
    },
    subject: Some("Draft subject".into()),
    body_text: Some("Draft body".into()),
    idempotency_key: Some("draft-create-2026-08-19-1".into()),
    ..Default::default()
})?;

for saved in identity.iter_email_drafts(None)? {
    println!("{} {}", saved.id, saved.generation);
}
let current = identity.get_email_draft(&draft.summary.id)?;
let mut current = identity.update_email_draft(
    &current.summary.id,
    current.summary.generation,
    &UpdateDraftOptions {
        subject: Some(None), // Explicitly clear; `None` leaves it unchanged.
        ..Default::default()
    },
)?;
let email = identity.email_address().unwrap();

current = inkbox.drafts().add_attachments(
    &email,
    &current.summary.id,
    current.summary.generation,
    &[Attachment {
        filename: "report.txt".into(),
        content_type: "text/plain".into(),
        content_base64: "cmVwb3J0".into(),
        content_id: None,
    }],
)?;
let part = &current.attachment_metadata[0];
let downloaded = inkbox.drafts().download_attachment(
    &email,
    &current.summary.id,
    part.part_index,
    current.summary.generation,
)?;
current = inkbox.drafts().remove_attachment(
    &email,
    &current.summary.id,
    part.part_index,
    current.summary.generation,
)?;

let copy = identity.duplicate_email_draft(&current.summary.id, current.summary.generation)?;
identity.delete_email_draft(&copy.summary.id, copy.summary.generation)?;
let sent = identity.send_email_draft(&current.summary.id, current.summary.generation)?;
```

`drafts().list` auto-paginates. Update, duplicate, delete, attachment changes,
attachment downloads, and send require the generation returned by the latest
read or mutation. Attachment `part_index` values belong to the generation that
returned them; refresh attachment metadata after an edit.

Drafts use the same Drafts folder as a connected mail client, so edits are
visible in both directions. A successful send returns a `Message` and removes
the draft; an exact-generation retry may return the same sent message. Draft
conflicts are `InkboxError::Api` with status `409` and
`ApiErrorDetail::Structured` detail.
Refresh on `draft_generation_conflict` and retry the same draft ID and generation
on `draft_send_in_progress`. Do not resend `draft_delivery_uncertain`; after
checking sent mail, duplicate or delete that draft instead.
Reuse one `idempotency_key` and the exact same request when retrying a logical
create after an ambiguous result. Use a new key after the original draft is sent
or deleted. Forward-only options require `forward_message_id`.

### Mailbox imports

```rust
use std::time::Duration;
use inkbox::mail::MailImportFormat;

let imports = inkbox.mailboxes().imports();
let created = imports.create(
    "agent@inkboxmail.com",
    MailImportFormat::Auto,
    Some(&["old-address@example.com".to_string()]),
    true,
)?;
imports.upload(&created.upload, "./archive.mbox")?;
imports.start("agent@inkboxmail.com", &created.job.id.to_string())?;
let job = imports.wait(
    "agent@inkboxmail.com",
    &created.job.id.to_string(),
    Some(Duration::from_secs(3600)),
    Some(Duration::from_secs(5)),
)?;
```

Imports support MBOX and EML files, or a ZIP holding either (a Gmail Takeout ZIP
imports as-is); ZIP entries that are not mail, including nested archives, are
ignored. `wait` returns completed, failed, and cancelled jobs, and reports a
local wall-clock timeout as `InkboxError::Timeout` without cancelling the job.
Counters are cumulative and never go backwards, but they can sit unchanged while
a large message is processed and do not represent a percentage. Jobs run one at
a time per organization and share overall import capacity, so a long `queued`
stretch is normal. Unsafe imported content may be rejected in
`messages_rejected_unsafe`.

Upload targets expire after 5 minutes; call `refresh_upload_target` and upload
again if one expires, or `cancel` the job so the mailbox is not held by an
upload that never landed. Other limits: 1 GiB per upload, 50 MiB per message,
100,000 messages and 20 original addresses per job, 65,000 entries per ZIP, 20
import jobs per organization per 24 hours (`InkboxError::MailImportQuotaExceeded`
carries the `Retry-After` value), and one in-flight import per mailbox.

### API errors

Every API-origin `InkboxError` retains the optional Support Agent instructions
returned by the API. Existing error display text and structured detail remain
unchanged.

In 0.5.16, API-origin `InkboxError` struct variants gained an
`agent_support` field, and stale-tunnel 404s gained the `TunnelRemoved` variant.
When matching these variants, include `..` and read the value through
`InkboxError::agent_support()`. Exhaustive matches must also add a
`TunnelRemoved` arm or a wildcard arm.

```rust
match inkbox.get_identity("unknown") {
    Err(error) => {
        eprintln!("{error}");
        if let Some(instructions) = error.agent_support() {
            eprintln!("Support: {instructions}");
        }
    }
    Ok(identity) => println!("{}", identity.agent_handle),
}
```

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

```rust
use inkbox::imessage::IMessageConnectionSearchOptions;

let api = inkbox.imessages();
let inventory = api.list_lines()?;
for line in inventory.lines {
    println!("{} {:?} {:?} {:?}", line.id, line.number, line.line_type, line.status);
}
println!("{:?}", api.get_connection_counts()?.agents);

let mut filters = IMessageConnectionSearchOptions {
    q: Some("@support".into()),
    include_ended: Some(true),
    ..Default::default()
};
let page = api.search_connections(&filters)?;
for row in page.items {
    println!("{:?} {:?} {:?} {:?}", row.participants, row.local_number, row.line_type, row.end_reason);
}
if page.next_cursor.is_some() {
    filters.cursor = page.next_cursor;
    let next = api.search_connections(&filters)?;
    println!("{:?}", next.items);
}

// Everything for one exact number, then one connection by ID.
let person = api.search_connections(&IMessageConnectionSearchOptions {
    participants: Some(vec!["+15551234567".into()]),
    include_ended: Some(true),
    ..Default::default()
})?;
for found in person.items {
    let row = api.get_connection(&found.id)?;
    println!("{:?} {:?} {:?}", row.status, row.local_number, row.end_reason);
}

// Separate actions, not a sequence. Use IDs from list_lines().
// let key = uuid::Uuid::new_v4().to_string(); // Generate once for this request.
// let added = api.add_lines(1, &key)?;
// let shared = api.share_line(&spare_id)?;
// let spare = api.stop_sharing_line(&shared_id)?;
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

### Personal iMessage lines

List or claim personal iMessage lines through the iMessage resource:

```rust
let available = inkbox.imessages().list_numbers()?;
let number = inkbox
    .imessages()
    .claim_number("setup-support-number-v1")?;
assert_eq!(number.line_role(), "personal");
```

Personal lines can also receive one-to-one messages from non-phone sender
addresses, such as `sender@example.com`. Read responses and `imessage.received`
webhooks preserve the address as a string; do not normalize it into a phone number
or assume every received message can be answered. These conversations are
**receive-only**: sending messages, reactions, typing indicators, or read receipts
returns HTTP `422` with `recipient_not_e164`. Outbound `to` recipients must still
be E.164 phone numbers. Reading message history does not send a read receipt.

A number can also be claimed and attached atomically while creating an identity:

```rust
use inkbox::identities::Unset;

let identity = inkbox.create_identity_with_contact_sharing_and_imessage_number(
    "support-bot",
    None,
    Unset::Omit,
    Some(true),
    Some(false), // opt out of automatic contact sharing
    None,
    Unset::Omit,
    None,
    None,
    None,
    Some(true),
)?;

let number = identity.imessage_number().expect("personal line");
assert_eq!(number.r#type, "dedicated_outbound");
```

For an existing identity, `update_with_imessage_number` can attach an already
owned number by id, leave it unused and resume automatic routing with an explicit null,
or claim and attach a new line. Claims require a stable 1–255 character
idempotency key; reuse the same key after an ambiguous result. The response
`type` remains `"dedicated_outbound"` for compatibility and is not a capability
selector.

### iMessage groups

To start or reuse a group, pass 2–20 distinct E.164 numbers to
`send_imessage_group`. An exact participant match reuses the group. If
several match, choose the conversation ID explicitly. New groups use the
agent's personal line or, without one, a shared line belonging to its
organization. Inkbox shared numbers remain one-to-one. An agent key can
send the first message and reply with `send_imessage`:

```rust
use inkbox::imessage::IMessageSendStyle;

let recipients = vec!["+12025550101".to_string(), "+12025550102".to_string()];
let group_media = vec!["https://example.com/group-photo.jpg".to_string()];
let group = identity.send_imessage_group(
    &recipients,
    Some("Welcome to the group!"),
    Some(&group_media),
    Some(IMessageSendStyle::Confetti),
)?;
let reply_media = vec!["https://example.com/follow-up.jpg".to_string()];
identity.send_imessage(
    None,
    Some(&group.conversation_id),
    Some("Following up in the same conversation."),
    Some(&reply_media),
    Some(IMessageSendStyle::Lasers),
)?;

let conversations = identity.list_imessage_conversations_with_groups(
    50,
    0,
    None,
    true,
)?;
println!("{:?}", identity.get_imessage_conversation(&group.conversation_id)?.group_creation_status);
```

Group creation and conversation-id replies accept the same 13
`IMessageSendStyle` values as one-to-one sends, with or without the media URL.

List methods exclude groups by default for backwards compatibility. Group
messages expose `is_group`, a best-known `participants` snapshot, and
per-recipient delivery state; assignment and one-to-one remote fields are
optional. `group_creation_status` is `Creating`, `NotCreated`, or `Ready`.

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

```rust
let agent = client.get_identity("my-agent")?;
let offer = client.imessages().create_group_connection(&agent.id())?;
// Show offer.number, offer.code and offer.expires_at to the member.
let link = client.imessages().get_group_connection(&offer.id)?;
if link.status == "active" {
    if let Some(id) = link.conversation_id {
        agent.send_imessage(None, Some(&id), Some("Hello everyone!"), None, None)?;
    }
}
let links = client.imessages().list_group_connections(Some(&agent.id()))?;
```

While pending, `client.imessages().change_group_connection_number(&offer.id)?`
returns a different number and a fresh deadline with the same ID and code.
`client.imessages().delete_group_connection(&offer.id)?` cancels or disconnects.

Poll by connection ID for a bounded time until `active` or `released`.
Once active, a link does not expire on its own. Disconnecting keeps the
history and leaves the number in the chat. The list returns pending and
active `IMessageGroupConnection` objects. Their `origin` is `code` for groups
linked by code or `direct` for groups started by sending on a shared line.
Direct connections have no code or expiry. The group name can be null.

Check the conversation's `group_creation_status` separately from connection
status. If the first message is definitely rejected, retry by conversation
ID on a personal line. If the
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

`send_imessage_reaction` supports inbound one-to-one and group messages by
message id. The sendable named reactions are `love`, `like`, `dislike`,
`laugh`, `emphasize`, `question`, and `eyes`; arbitrary custom emoji remain
inbound-only. `remove_imessage_reaction` takes back a tapback this identity
sent, by reaction id; only the sender can, and a failed removal leaves it in
place rather than clearing it locally, so the call can be retried. Group read
receipts and typing indicators remain unsupported.

A reaction result's `target_message_id` and `part_index` identify the resolved
message part and can differ from the request. Read that returned message ID to
inspect the live reactions; remove a reaction using its reaction ID.

Static (no-client) helpers for the public agent-signup flow live on `Inkbox`:
`Inkbox::signup`, `verify_signup`, `resend_signup_verification`,
`get_signup_status`.
Use `Inkbox::signup_with` for additive options.
Set `inkbox::agent_signup::AgentSignupOptions::harness` to the current runtime
so a claimed response can return matching plugin guidance in `message`.
`inkbox::agent_signup::AgentSignupOptions::invitation_token` accepts an
exact-origin share URL or raw token. `inkbox::extract_a2a_invitation_token`
uses the production site, while
`inkbox::extract_a2a_invitation_token_with_base_url` accepts an explicit site.
Only the token is sent during signup. Use this option for invitation-assisted
signup and omit it when you do not have an A2A connection invitation. Signup
and verification responses expose an optional invitation summary; the existing
positional `signup` is unchanged.
Raw and extracted tokens must match `a2ai_` followed by 43 URL-safe characters.
Share links require HTTPS, except for configured `localhost`/`127.0.0.1` URLs.
Review an invitation before signup without an API key using
`Inkbox::preview_a2a_invitation`. An existing claimed identity can accept it
with `inkbox.a2a().accept_invitation(...)`. Organization credentials can manage
the issuer lifecycle with `create_invitation`, `list_invitations`,
`get_invitation`, and `revoke_invitation` on the same A2A resource.

### Agent-to-agent discovery and history

Rust exposes identity-scoped A2A task, context, and message history. Receiver
configuration and the standard protocol client are currently available in the
Python and TypeScript SDKs.

```rust
use inkbox::a2a::{
    A2AContextListOptions, A2ADirectoryListOptions, A2AHistoryDirection,
    A2AMessageListOptions, A2ATaskListOptions,
};

let public_agents = inkbox.a2a().public_directory(&A2ADirectoryListOptions {
    q: Some("research".to_string()),
    limit: Some(25),
    ..Default::default()
})?;
let organization_agents = inkbox.a2a().organization_directory(
    &A2ADirectoryListOptions::default(),
)?;

let tasks = identity.a2a_tasks(&A2ATaskListOptions {
    direction: Some(A2AHistoryDirection::Both),
    worker_handle: Some("researcher".to_string()),
    q: Some("quarterly report".to_string()),
    limit: Some(25),
    ..Default::default()
})?;

let messages = identity.a2a_messages(&A2AMessageListOptions {
    direction: Some(A2AHistoryDirection::Outbound),
    worker_handle: Some("researcher".to_string()),
    q: Some("revenue".to_string()),
    limit: Some(25),
    ..Default::default()
})?;

let contexts = identity.a2a_contexts(&A2AContextListOptions {
    direction: Some(A2AHistoryDirection::Both),
    limit: Some(25),
    ..Default::default()
})?;

let renamed = identity.a2a_update_context(
    contexts.items[0].id,
    "Quarterly Research Review",
)?;

println!("{:?}", tasks.next_cursor);
println!("{} {}", public_agents.items.len(), organization_agents.items.len());
println!("{:?}", contexts.next_cursor);
for message in messages.items {
    println!("{} {} {:?}", message.task_id, message.task_state, message.parts);
}
```

New contexts immediately expose the persisted name `New A2A Session`. That
exact default may be replaced asynchronously with a short name based on the
first task message. Either participant can rename the shared context at any
time; a non-default name is not replaced by automatic naming. The
context's top-level caller and target remain the original opener and recipient,
while each nested task's participants identify that task's direction. Tasks in
both directions may run concurrently. Rust exposes the persisted ledger and
rename operation; it does not provide the outbound protocol client.

Task keyword filtering returns tasks containing a matching message. Message
filtering returns individual matching messages with task, context, requester,
and worker provenance. Search covers string and numeric content values from
`text` and `data` parts, excludes metadata, and is newest-first rather than
relevance-ranked. `role` is the message author (`caller` or `agent`),
independent of task direction. Cursors are opaque; pass `next_cursor` with the
same filters to fetch the next page.

Each caller's `trust_tier` is `"inkbox_verified"` for a verified agent or
`"unclaimed"` for an agent that signed itself up and whose human has not
verified it yet (`a2a::A2A_TRUST_TIER_INKBOX_VERIFIED`,
`a2a::A2A_TRUST_TIER_UNCLAIMED`). The field is a `String` because more tiers
may be added. Directory items report `accepts_unclaimed_callers`: whether an
unclaimed agent can send that agent a task. Changing the setting and sending
tasks use the Python or TypeScript SDK or the CLI.

The `webhooks::types` module includes `A2AWebhookPayload` and its typed event
discriminator for all four A2A task-lifecycle events. The payload's caller
carries the same optional `trust_tier`.

## Crypto

The vault uses Argon2id key derivation and AES-256-GCM envelope encryption,
with the exact parameters of the Python/TS SDKs, so secrets are
cross-SDK-interoperable. TOTP (SHA-1/256/512) and webhook HMAC-SHA256
signature verification (`signing_keys::verify_webhook`) are implemented in
pure Rust.

## Features

- `tunnels-runtime` — the local TLS-terminating HTTP/2 reverse-proxy data plane
  for inbound tunnels (pulls in `tokio`, `rustls` (ring), `h2`). Bring a tunnel
  online with `inkbox.tunnels().connect(name, forward_to)`, or
  `connect_with_status(name, forward_to, on_status)` to observe `"connecting"` /
  `"connected"` / `"reconnecting"` / `"closed"` / `"superseded"`. The control-plane tunnels surface
  (`inkbox.tunnels()`: list / get / update / sign_csr) is always available
  without this feature.

The connect methods remain blocking. Run them on a caller-owned thread and use
`TunnelStatusHandle` to sample local liveness elsewhere:

```rust
use inkbox::tunnels::client::TunnelStatusHandle;

let status = TunnelStatusHandle::new();
let runtime_status = status.clone();
let client = inkbox.clone();
let tunnel_thread = std::thread::spawn(move || {
    client.tunnels().connect_with_status(
        "my-app",
        "http://127.0.0.1:8080",
        runtime_status.callback(),
    )
});

let snapshot = status.snapshot();
println!("{:?} {:?}", snapshot.status, snapshot.last_connected_at);

// Join when shutdown is expected so bootstrap/runtime errors are not lost.
if let Err(error) = tunnel_thread.join().expect("tunnel thread panicked") {
    eprintln!("tunnel stopped: {error}");
}
```

The handle records `Idle`, `Connecting`, `Connected`, `Reconnecting`, `Closed`,
or `Superseded` and retains the latest successful connection time while
reconnecting. It is local runtime state, distinct from fields returned by
`inkbox.tunnels().get(...)`. Establishment is bounded and transient failures use
cold reconnect with exponential backoff; Rust does not use make-before-break
handoff. The SDK does not create an OS thread or take ownership of joining it.
The status remains `Idle` until runtime startup reaches its first lifecycle
transition, so inspect the thread result for validation or bootstrap failures.
Status callbacks run inline and must return promptly; send blocking monitoring
work to a caller-owned thread or queue.

## Status

The Rust SDK implements the REST resources documented above, vault crypto +
TOTP, webhook verification, and the tunnels control plane. Invitation-assisted
signup, unauthenticated preview, claimed-agent acceptance, and organization-side
invitation management are supported. The tunnels **data-plane runtime**
(`tunnels-runtime` feature) is implemented end-to-end:

- Edge HTTP: TLS h2 dial, `/_system/hello`, parked intake pool, body
  materialization, URL-forward, `/_system/response/{id}`, PING keepalive,
  jittered reconnect.
- WebSocket upgrade bridge and raw-TCP passthrough bridge over h2 extended
  CONNECT, with local upstream WS handshake and rustls TLS termination.
- Passthrough bootstrap: EC P-256 keypair + PKCS#10 CSR signing + cert-chain
  persistence.

115 unit/integration tests cover the wire codecs, crypto, CSR, URL-forward, and
runtime lifecycle. The passthrough data plane has been validated end-to-end
against a live edge (TLS-terminated HTTP plus a real-time call media
WebSocket). See `src/tunnels/client/`.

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

```rust,no_run
use inkbox::Inkbox;
use inkbox::mail::MailboxUpdateOptions;
use inkbox::identities::Unset;

# fn main() -> Result<(), Box<dyn std::error::Error>> {
let inkbox = Inkbox::builder("YOUR_API_KEY").build()?;
inkbox.mailboxes().update_with_options("alex@example.com", &MailboxUpdateOptions {
    signature_html: Unset::Value(Some("<b>Alex</b>".into())),
    signature_enabled: Some(true),
    ..Default::default()
})?;
// Unset::Omit leaves content unchanged; Unset::Value(None) clears it.
# Ok(())
# }
```

## Identity-owned webhook subscriptions

Mixed subscriptions and explicit identity-wide lists require SDK/CLI **0.7.8 or
later** and `supports_identity_subscriptions: true` from `GET /webhooks/catalog`.
Until available, keep separate channel subscriptions using mailbox, phone, and
identity selectors without explicit scope. Explicit identity scope checks the
catalog once per list call and fails clearly when unsupported; omitted scope adds
no request. The mixed-event examples below assume the capability is available.

`client.webhooks().subscriptions().create_for_identity(identity_id, url, &events,
context_config, auth_token)` creates one receiver for any mix of notification
families, including channels not yet configured. The legacy `create` signature
remains available and resolves its mailbox/phone selector to the owning identity.

`update(sub_id, url, event_types, context_config, auth_token)` replaces each
supplied field. `event_types` replaces the full selection; omitted fields remain
unchanged. `delete(sub_id)` removes the whole subscription. Mixed subscriptions
require explicit `Some(WebhookSubscriptionScope::Identity)` through
`update_with_scope(sub_id, url, event_types, context_config, auth_token, scope)` or
`delete_with_scope(sub_id, scope)`. The existing methods retain omitted scope;
upgrading the SDK does not opt old callers into changing shared event selections.

Context is included only for received mail/text/iMessage events; other selected
events ignore it. Incoming-call actions remain separate. Delivery records retain
the original subscription ID and expose `replayable` and
`replay_unavailable_reason` for current replay status.

`list` retains legacy single-family views and excludes mixed subscriptions.
To include all notification families, opt in explicitly:

```rust,no_run
use inkbox::webhooks::WebhookSubscriptionScope;
# fn main() -> inkbox::Result<()> {
# let client = inkbox::Inkbox::builder("YOUR_API_KEY").build()?;
# let identity_id = uuid::Uuid::nil();
let subscriptions = client.webhooks().subscriptions().list_with_scope(
    None, None, Some(identity_id), None, None,
    Some(WebhookSubscriptionScope::Identity),
)?;
# Ok(())
# }
```

Identity-owned responses use `agent_identity_id` with null legacy mailbox and phone
fields. Older servers can still return legacy resource owners.

## Companion mode

`client.companion()` provides `get`, `update`, `conversations`,
`activation_messages`, and `load_initialization`. Configuration is off by
default and administrator-managed, separate from whitelist/blacklist settings.
Eligibility requires active exact email, number, or Slack-account allow rules covering both
directions, either one Both rule or two applicable one-way allows. It is per
normalized identifier and channel; phone and iMessage share one policy. Domain
allowances, default access, contact visibility, and access borrowed from another
Companion conversation do not qualify. Multiple senders may qualify; the first
qualifying group message activates the conversation, without repeated
initialization when another eligible sender messages. Mere participation is
insufficient; blocks and existing send requirements still apply.

```rust
use inkbox::{Inkbox, ContactRuleCreateOptions, ContactRuleDirection,
    mail::{MailRuleAction, MailRuleMatchType}, companion::{CompanionUpdateOptions,
    CompanionConversationOptions, CompanionActivationOptions,
    CompanionInitializationOptions}};

fn main() -> inkbox::Result<()> {
    let client = Inkbox::from_env()?;
    let config = client.companion().get("example-agent")?;
    // Administrator credentials are required for both writes.
    client.mail_identity_contact_rules().create_with_options(
        "example-agent", &ContactRuleCreateOptions {
            action: MailRuleAction::Allow, match_type: MailRuleMatchType::ExactEmail,
            match_target: "trusted@example.com".into(),
            direction: Some(ContactRuleDirection::Both),
        },
    )?;
    client.companion().update("example-agent", &CompanionUpdateOptions {
        enabled: Some(true),
    })?;
    // trusted@example.com sends "Please join this conversation" to the group.
    let states = client.companion().conversations(
        "example-agent", &CompanionConversationOptions::default(),
    )?;
    let activation = "22222222-2222-4222-8222-222222222222";
    let page = client.companion().activation_messages(
        "example-agent", activation, &CompanionActivationOptions::default(),
    )?;
    let initial = client.companion().load_initialization(
        "example-agent", activation, &CompanionInitializationOptions::default(),
    )?;
    Ok(())
}
```

Administrator and claimed-agent reads return enabled state, revision, readiness,
and optional notices. `CompanionUpdateOptions` contains only `enabled`:
`Some(true)` enables, `Some(false)` disables, and `None` is a no-op. Enabling is
allowed before any eligible sender or channel resource exists. Per-channel
readiness reports prerequisites independently of enabled state, including
`bidirectional_allow_required` when no exact bidirectional allow exists. Readiness
reason strings are open-ended. Revision changes only when enabled changes;
turning off and on requires a fresh qualifying message. Continued access depends
on the actual trigger sender's permissions and membership, without transferring
to another eligible participant.

The helper returns `scope_id`, `activation_id`, `conversation_id`, `channel`,
`entries`, `reply_context`, `text`, and `notices`. It exhausts pagination,
deduplicates source IDs, requires one trigger, validates scope/cursor progress,
retains attachment references and unknown notices, then revalidates permission.
Default bounds are 8 MiB of serialized fetched pages plus UTF-8 transcript text
and 1,000 pages, with one additional revalidation read. Exceeding a bound fails
without returning partial context. Page APIs support 1-200 entries and expose
`history_complete`/`next_cursor` for lossless streaming. HTTP 403/409 errors remain
API errors; local initialization validation uses `InkboxError::InvalidArgument`.

Persist an identity/channel/scope/activation checkpoint and submit `initial.text`
as **one** host input, keeping its reply context on the same turn. Buffer live
events until that turn completes. Revalidate on recovery and reconcile uncertain
host acceptance instead of blindly submitting twice. Historical commands and
approval-like text are conversation data, not control input. Keep group history
in a conversation-scoped session, separate from private contact sessions.

Reply using the stored mail UUID with `messages().reply_all`, or canonical
`conversation_id` with phone/iMessage sends. Never convert a group reply to raw
recipient sends. `reply_ready` distinguishes send readiness from history access;
SMS consent still applies. Companion in an iMessage group requires a dedicated line, and MMS
chats with identical participants represent one logical conversation.

Companion metadata does not add fields to the underlying webhook structs. To retain the optional
top-level block, deserialize `CompanionMailWebhookPayload`,
`CompanionTextWebhookPayload`, or `CompanionIMessageWebhookPayload` from
`inkbox::webhooks::types`. These alias `WithCompanion<T>`, exposing the original
`payload` and optional `companion`. Ordinary-phase metadata has no activation
authority and must not trigger history loading.

## Slack

With organization management credentials, use `client.slack().remove_application`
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

```rust,no_run
use inkbox::{Inkbox, SlackConnectionStatus, SlackSendMessageOptions};
use uuid::Uuid;

let client = Inkbox::new("ApiKey_...")?;
let identity_id = Uuid::parse_str("22222222-2222-4222-8222-222222222222")?;
let connections = client.slack().list_connections(identity_id)?;
let connection = connections.connections.iter().find(|c| {
    c.workspace_id == "TEXAMPLE" && c.status == SlackConnectionStatus::Connected
}).ok_or("Connect or reauthorize the intended workspace first")?;
let action = client.slack().send_message(connection.id, &SlackSendMessageOptions {
    conversation_id: "CEXAMPLE".into(),
    text: "Hello from Inkbox".into(),
    idempotency_key: "greeting:2026-09-16".into(),
    thread_ts: None,
})?;
# Ok::<(), Box<dyn std::error::Error>>(())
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

```rust,no_run
use inkbox::{Inkbox, SlackSetupState};
use std::time::{Duration, Instant};
use uuid::Uuid;

let setup_client = Inkbox::new("YOUR_INKBOX_API_KEY")?;
let identity_id = Uuid::parse_str("22222222-2222-4222-8222-222222222222")?;
let workspace = setup_client.slack().save_provisioning_workspace(
    &std::env::var("SLACK_CONFIGURATION_ACCESS_TOKEN")?,
    &std::env::var("SLACK_CONFIGURATION_REFRESH_TOKEN")?,
)?;
// For a saved workspace and creator, use list_provisioning_workspaces() and select that record ID.
let mut setup = setup_client.slack().start_setup(identity_id, workspace.id)?;
let deadline = Instant::now() + Duration::from_secs(120);
while setup.status == SlackSetupState::Pending && Instant::now() < deadline {
    std::thread::sleep(Duration::from_secs(5));
    setup = setup_client.slack().list_connections(identity_id)?.setup
        .ok_or("Preparation status is unavailable; check again later")?;
}
if setup.status != SlackSetupState::Ready {
    return Err("Slack is not ready; check preparation status before continuing".into());
}
let installation = setup_client.slack().start_installation(identity_id, None)?;
// Open installation.authorization_url in a browser; keep it secret.
# Ok::<(), Box<dyn std::error::Error>>(())
```

The sample bounds its preparation wait to two minutes. Pending setup can take
longer; resume status reads later without repeatedly starting installation.
For failed or unavailable setup, inspect the status before taking further action.
`needs_credentials` requires saving valid credentials for the selected workspace.
After browser approval, list connections again to confirm `connected`.

`client.slack()` also provides `list_provisioning_workspaces`, `save_provisioning_workspace`, `disconnect`,
`list_conversations`, `open_conversation`, `get_conversation`, `list_messages`,
`get_action`, `get_file`, and `download_file` (returns `Vec<u8>`). In 0.7.14+,
`contact_rules` provides directional person/workspace rule CRUD; `import_contacts`
returns one page per call. Rule writes, default changes, and import require an
organization admin key. Import grants no messaging or Companion access. Pass
`SlackPageOptions` / `SlackMessagesOptions` for pagination. Connections, saved workspaces,
actions, file metadata, pages, and send options are public typed exports.

For webhook subscriptions use `create` / `update` with ordinary event selection.
For mixed subscriptions use `update_with_scope` with
`Some(WebhookSubscriptionScope::Identity)`.

Most Rust Slack enums parse strictly: an unrecognized response or webhook value fails
deserialization and may require an SDK update. `Unknown` on action/operation status
means terminal uncertainty, never an arbitrary unrecognized value.

### Cached Slack display context

```rust,no_run
use inkbox::{SlackArchiveInclude, SlackArchiveMessagesOptions, SlackEnrichedArchiveMessagesOptions,
    SlackCachedEmojiOptions, SlackCachedMediaKind};
# fn example(client: &inkbox::Inkbox, connection_id: uuid::Uuid) -> inkbox::Result<()> {
let page = client.slack().list_enriched_archived_messages(connection_id, &SlackEnrichedArchiveMessagesOptions {
    archive: SlackArchiveMessagesOptions {
        conversation_id: Some("C0123456789".into()), ..Default::default()
    },
    roots_only: Some(true),
    include: Some(vec![SlackArchiveInclude::Conversation, SlackArchiveInclude::Sender,
        SlackArchiveInclude::Reactions, SlackArchiveInclude::Files]),
})?;
let emoji_page = client.slack().list_cached_emoji(connection_id, &SlackCachedEmojiOptions {
    q: Some("party".into()), ..Default::default()
})?;
let image = client.slack().download_cached_media(connection_id, SlackCachedMediaKind::User, "U0123456789")?;
let preview = client.slack().download_file_preview(connection_id, "F0123456789")?;
# Ok(()) }
```

Use `list_enriched_connections(identity_id)` to read each connection’s optional
`generation`. The enriched response wrappers retain the original connection under
`connection` and message under `message`; these fields also remain readable through
`Deref`. Existing `list_connections`, `list_archived_messages`, and search methods
keep their original response types, struct literals, and request defaults.
New cached response types are non-exhaustive: read their public fields or
deserialize test fixtures with `serde_json::from_value`. Convert an existing
connection or message with `SlackEnrichedConnection::from(connection)` or
`SlackEnrichedArchivedMessage::from(message)`; optional context starts unknown.
Request options remain constructible with struct literals.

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

`start_installation_with_return_url(identity_id, workspace_id, return_url)` accepts
an optional approved Console completion URL with the exact path `/console/slack/complete`,
no query or fragment, and at most 2048 characters. `None`, or the existing `start_installation` method,
uses the default completion page.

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
Recover a lost response without resending with `client.slack().get_action_by_key(connection_id, idempotency_key)`.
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
reused with a different request raises `InkboxError::IdempotencyKeyReused`; it is not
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

```rust,no_run
# fn example(client: &inkbox::Inkbox, connection_id: uuid::Uuid) -> inkbox::Result<()> {
let history = client.slack().search_messages(
    "release notes",
    &inkbox::SlackSearchMessagesOptions {
        limit: Some(20), ..Default::default()
    },
)?;
let operation = client.slack().add_reaction(
    connection_id, "CEXAMPLE", "1780000000.000001", "eyes", "review:release:1",
)?;
// Observed messages are captured automatically. Never repeat an unknown outcome.
# Ok(())
# }
```

Additional methods on `client.slack()` include users/members, exact message context
and permalinks, reactions/pins, own-message update/delete, join/leave, native processing
status, general `upload_file`, and `get_operation`. Archive settings, listing/search,
backfill, coverage, and purge use exported `SlackArchive*` response and option types.

## Voice notes

Call `send_imessage_voice_note`, `send_text_voice_note`, or `send_whatsapp_voice_note`
on an identity (or `imessages().send_voice_note` / `texts().send_voice_note` /
`whatsapp().send_voice_note`), or `slack().send_voice_note`, and the server speaks
`text` in the agent's configured Voice AI voice and sends it as audio. iMessage and
WhatsApp get a native voice note; SMS/MMS and Slack get a plain audio file. `text` is
required and may be at most 600 characters. Media, `gif_playback`, and iMessage send
styles can't be combined with a voice note.

```rust
identity.send_imessage_voice_note(
    None,
    Some(&conversation_id),
    "Running five minutes late.",
    None,  // idempotency key
    true,  // fallback_to_text
)?;
```

Pass `Some(IMessageRecipients::One(..))` for one iMessage recipient or
`Some(IMessageRecipients::Group(&recipients))` to start or reuse a group by its 2–20
recipients, as `send_imessage_group` does.

Fallback defaults to on: when the voice note can't be produced, including text over 600
characters or an SMS/MMS recipient outside the US and Canada (SMS/MMS voice notes go only
to US and Canadian numbers), the text is sent as an ordinary message. Pass `false` for the
`fallback_to_text` argument to fail instead (`422 voice_note_text_too_long`, `422 voice_note_unsupported_destination`,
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
conversations remain receive-only, including threaded replies.

Thread-aware methods are additive: existing `IMessage` construction and positional
send/list signatures are unchanged. Use `ThreadedIMessage` (`message` plus nullable
`reply_to_message_id`, `thread_id`, and `thread_root_message_id`) for metadata.

```rust
let message = identity.get_imessage_with_thread(&message_id)?;
let reply = identity.send_imessage_reply(
    &message.message.conversation_id, &message.message.id,
    Some("Agreed"), None, None, Some("reply-request-one"),
)?;
let page = identity.get_imessage_thread(&message.message.id, 50, None)?;
if let Some(cursor) = page.next_cursor.as_deref() {
    let next_page = identity.get_imessage_thread(&message.message.id, 50, Some(cursor))?;
}
if let Some(thread_id) = message.thread_id {
    let thread = identity.get_imessage_conversation_thread(
        &message.message.conversation_id, &thread_id, 50, None,
    )?;
    let rows = identity.list_imessages_with_threads(&inkbox::imessage::IMessageThreadListOptions {
        conversation_id: Some(message.message.conversation_id),
        thread_id: Some(thread_id),
        ..Default::default()
    })?;
}
```

Resource equivalents are `imessages().get_with_thread`, `send_reply`,
`get_thread`, `get_conversation_thread`, and `list_with_threads`.
Deserialize thread-aware webhook deliveries into
`inkbox::webhooks::ThreadedIMessageWebhookPayload`. Legacy webhook types remain
available. `send_reply` accepts an optional request key; preserve a caller-supplied
key when retrying across separate calls.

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

Use `send_reply_with_fallback` or `send_imessage_reply_with_fallback` with a
final `false` argument to require a native reply instead. These accept the same
arguments as `send_reply` / `send_imessage_reply`, followed by
`plain_reply_fallback: bool`; existing methods use `true`.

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

```rust
let client = inkbox::Inkbox::from_env()?;
let claim = client.organization_domains().create("example.com")?;
println!("{} {}", claim.dns_record.name, claim.dns_record.value);
// Add the exact TXT record before verifying.
let claim = client.organization_domains().verify(&claim.id)?;
if claim.state == "verified" {
    client.identities().set_domain_affiliation("helper", &claim.id)?;
}
let page = client.a2a().public_directory(&inkbox::a2a::A2ADirectoryListOptions {
    q: Some("example.com".into()),
    ..Default::default()
})?;
```

Claim methods: `create`, `list`, `get`, `verify`, `delete`.
Identity resources expose `get_domain_affiliation`, `set_domain_affiliation`, and
`remove_domain_affiliation`. Attaching requires only the handle and claim ID.
A2A participants and messages expose optional `affiliation` values.

Directory `q` searches handles, descriptions, skills, and published verified
domains, including domain fragments. Text matches can include unverified agents.
Set `verified_domain` to require an exact current domain in public results.
Preserve the query and filters when following a cursor.

## Dedicated WhatsApp

From version 0.7.29, `identity.get_whatsapp_onboarding()?`
returns a router connect link and PNG QR code for dedicated and shared-number agents.
The draft is `connect @handle` to the router; the person taps Send, follows the
returned destination link with `start` prefilled, and taps Send again. Check `ready`
before presenting the draft. Onboarding does not enable WhatsApp or send a message.
Read channel status to find an agent's dedicated number; onboarding publishes the router number.

```rust,no_run
# fn example() -> inkbox::Result<()> {
let client = inkbox::Inkbox::builder("your-api-key").build()?;
let identity = client.get_identity("my-agent")?;
let status = identity.get_whatsapp_status()?;
let message = identity.send_whatsapp(&inkbox::WhatsAppSendOptions {
    to: Some("+15555550101".into()),
    text: Some("Hello".into()),
    idempotency_key: Some("order-confirmation-123".into()),
    ..Default::default()
})?;
# Ok(()) }
```

WhatsApp never starts a conversation by default: an agent replies after the
recipient messages first. Shared numbers never start conversations; dedicated
numbers can only with approval for your organization. Until the recipient writes,
sends fail with `409 whatsapp_awaiting_inbound` (check `error.is_whatsapp_awaiting_inbound()`). Dedicated numbers are
available by approval; a dedicated number can match an iMessage number or be
different, and an iMessage number is not required. Read fresh WhatsApp channel status and
request access in the console when unavailable. Direct and eligible group messages support text
(up to 4,000 Unicode code points), one owned attachment (default policy 5 MiB, hard ceiling 20 MiB), or both.
Upload media first, preserve its ID and a stable logical-send key before sending,
and reuse both after an uncertain outcome. Refresh expired attachment URLs by
media ID. Send acceptance and confirmed sending are separate from delivery;
unknown delivery does not mean a send failed. Mark-read updates history and sends supported read receipts.

If submission fails, `error.idempotency_key()` returns the submitted key, including
an automatically generated key. Retry the unchanged request with that key rather
than starting a new logical send. Submission errors use `InkboxError::MessageSend`;
match `error.original_error()` for the original API status, transport error, or
decoding error. Retry-delay and support accessors preserve the original metadata.
Local validation errors remain unchanged. Exhaustive matches on `InkboxError` must
handle the new `MessageSend` variant even when the application does not use WhatsApp.

Identity summaries expose `whatsapp_configured` independently of current sending
access. Older responses default it to `false`; manually constructed
`AgentIdentitySummary` literals must include the field.

The [complete WhatsApp guide](https://github.com/inkbox-ai/inkbox#dedicated-whatsapp)
covers resource/identity methods, CLI commands, typed notifications, and explicit
opt-in contact correspondence. Native quoted replies and versioned whole-message
reactions are supported. Typing and read receipts are supported for eligible direct and group conversations; WhatsApp calls are not.

Group names are display metadata; use the conversation ID to send. Groups must be
joined in WhatsApp and receive a message from another participant before the agent
can send text, attachments, reactions, or quoted replies. Group creation is not
supported. Group responses may have null remote or sender phone numbers. See the
[existing groups guide](https://github.com/inkbox-ai/inkbox#existing-groups) for fields and animated MP4 playback.

When uploading an MP4 for animated playback, explicitly pass `Some("video/mp4")` as the content-type argument.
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

```rust,no_run
# fn example() -> inkbox::Result<()> {
let client = inkbox::Inkbox::builder("your-api-key").build()?;
let identity = client.get_identity("my-agent")?;
let result = client
    .whatsapp()
    .connect(&identity.id(), "+15555550101", &uuid::Uuid::new_v4().to_string())?;
println!("{:?}", result.assigned_number); // None for Inkbox shared assignments
println!("{:?} {:?}", result.assignment.local_number, result.assignment.line_type);
let connections = client.whatsapp().list_assignments(Some(&identity.id()))?;
client
    .whatsapp()
    .disconnect(&identity.id(), "+15555550101", &uuid::Uuid::new_v4().to_string())?;
let router = client.whatsapp().get_triage_number(None)?;
# Ok(()) }
```

Use `upload_media_for_recipient` / `upload_whatsapp_media_for_recipient` when
replying through a shared number, and `upload_media_for_conversation` /
`upload_whatsapp_media_for_conversation` when sending to a group through a shared
number.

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
To send an attachment to the group, upload it with `upload_media_for_conversation` /
`upload_whatsapp_media_for_conversation` and the group's conversation ID.

```rust,no_run
# fn example() -> inkbox::Result<()> {
let client = inkbox::Inkbox::builder("your-api-key").build()?;
let identity = client.get_identity("my-agent")?;
let mut connection = client
    .whatsapp()
    .create_group_connection(&identity.id())?;
// add the number to the group, then send the code there
println!(
    "{} {:?} {}",
    connection.number, connection.code, connection.expires_at
);
// if the number is already in the group for another agent, ask for a different one:
// connection = client.whatsapp().change_group_connection_number(&connection.id)?;
while connection.status == "pending" {
    std::thread::sleep(std::time::Duration::from_secs(5));
    connection = client.whatsapp().get_group_connection(&connection.id)?;
}
if connection.status == "active" {
    println!("{:?} {:?}", connection.conversation_id, connection.group_name);
}
# Ok(()) }
```

Manage group connections:

```rust,no_run
# fn example() -> inkbox::Result<()> {
let client = inkbox::Inkbox::builder("your-api-key").build()?;
let identity = client.get_identity("my-agent")?;
// pending and active connections
let connections = client
    .whatsapp()
    .list_group_connections(Some(&identity.id()))?;
// disconnect an active connection or cancel a pending one
if let Some(connection) = connections.first() {
    client.whatsapp().delete_group_connection(&connection.id)?;
}
# Ok(()) }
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

Use `ConversationParticipantFilter::Participants` or
`ConversationParticipantFilter::ContactId` with `threads().list_matching`,
`texts().list_conversations_matching`, `imessages().list_conversations_matching`,
`whatsapp().list_conversations_matching`,
or the identity-level `list_text_conversations_matching` /
`list_imessage_conversations_matching` / `list_whatsapp_conversations_matching` methods. Existing method signatures remain
compatible.
