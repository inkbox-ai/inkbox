# Changelog

## 0.7.72 (unreleased)

### Added

- WhatsApp usernames. Some people in a WhatsApp group have a username and no visible phone number. Messages, reactions, mentions, group conversations and contacts now carry the username next to the existing number fields. Usernames never include the leading `@`. Existing fields keep their meaning: `participants` still lists known phone numbers only and `unresolved_participant_count` still counts members without one.
- Phone contact rules can match a WhatsApp username with the new `whatsapp_username` match type. Pass the username as the match target, with or without the leading `@`; the API returns it in lowercase without the `@`. Username rules apply to WhatsApp only. In Python and TypeScript a rule also shows the username its person uses now, as `renamed_to` / `renamedTo`. The SDKs and CLI do not validate the username; an invalid one is rejected by the API.
- Python: `WhatsAppMessage.sender_username`, `WhatsAppMention.username`, `WhatsAppReaction.remote_username`, `WhatsAppConversation.members` (a list of the new `WhatsAppMember` with `phone_number` and `username`, or `None` for one-to-one conversations and groups without member details), `Contact.whatsapp_usernames` and `PhoneRuleMatchType.WHATSAPP_USERNAME`. The WhatsApp webhook types gain `sender_username`, mention `username` and reaction `remote_username`.
- TypeScript: `WhatsAppMessage.senderUsername`, `WhatsAppMention.username`, `WhatsAppReaction.remoteUsername`, `WhatsAppConversation.members` (`WhatsAppMember[] | null`), `Contact.whatsappUsernames` and `PhoneRuleMatchType.WHATSAPP_USERNAME`, plus `parseWhatsAppMember`. The WhatsApp webhook types gain `sender_username`, mention `username` and reaction `remote_username`.
- Rust: `WhatsAppMessage::sender_username`, `WhatsAppMention::username`, `WhatsAppReaction::remote_username`, `WhatsAppConversation::members` (`Option<Vec<WhatsAppMember>>`), `Contact::whatsapp_usernames`, `WhatsAppWebhookMessage::sender_username` and `PhoneRuleMatchType::WhatsappUsername`.
- CLI: `inkbox identity phone-rules create <handle> --match-type whatsapp_username --match-target <username>`, and `--match-type whatsapp_username` as a filter on `identity phone-rules list|list-all` and `number rules list`. `inkbox whatsapp list` and `inkbox whatsapp conversation` tables show `@username` in the sender column when the sender has no visible number. JSON output includes the new fields.

### Changed

- Python and Rust no longer fail to read phone contact rules whose match type this SDK version does not know. Python keeps the value as a string, so `match_type` on `PhoneContactRule` and `PhoneIdentityContactRule` is typed `PhoneRuleMatchType | str`. Rust decodes it as `PhoneRuleMatchType::Unknown`, which is read-only: the API rejects it in create requests and list filters. Username rules need this version or later in Python and Rust.

### Compatibility

- Contact create, update and lookup do not accept WhatsApp usernames. Sending to a username is not supported; reply in the existing conversation by `conversation_id`.
- Rust: `PhoneRuleMatchType` gains two variants and is now `#[non_exhaustive]`, so a `match` on it outside the crate needs a wildcard arm. `WhatsAppMessage`, `WhatsAppWebhookMessage`, `WhatsAppMention`, `WhatsAppReaction`, `WhatsAppConversation` and `Contact` gain public fields, so struct literals of them must add the new fields. Decoding responses without the new fields keeps working.
- TypeScript: the new `WhatsAppMessage`, `WhatsAppMention`, `WhatsAppReaction`, `WhatsAppConversation` and `Contact` fields are optional, so object literals of those types keep compiling. Parsed API responses always set them.
- Python: the new dataclass fields have defaults, so existing constructor calls keep working.

## 0.7.70 (unreleased)

### Added

- Manage shared iMessage numbers in Python, TypeScript, Rust and the CLI. List owned numbers, add 1–10 within your allowance, share a number nobody uses, or stop sharing one.
- Search iMessage connections across people and groups, page through results, read why connections ended and get counts per agent. Number management and search require an admin API key.
- Find connections by exact phone number or email address with `participants`, and read one by ID with `get_connection` (`getConnection` in TypeScript, `inkbox imessage get-connection` in the CLI). The ID is the assignment ID returned when you connect someone, so you can check their number and whether they are still connected without calling connect again.

### Changed

- iMessage and WhatsApp records and webhooks now show the local number and its `line_type` when available. Calls keep their existing origin and can show a shared number too.
- In Rust, the incoming call webhook's local number is now optional so older deliveries with a missing or null number can be read. Include the new optional fields when constructing records directly.

## 0.7.69 (unreleased)

### Added

- A new per-call setting `on_screener` decides what an outbound Voice AI call does when a call screener answers: an automated service that answers for the person and asks who is calling, or asks the caller to press a key, before connecting. A business phone menu is not a call screener. `answer` (the default) has the agent try to get through: it gives its name and reason, or presses the requested key when keypad input is available, and waits to be connected. `hang_up` has the agent stop speaking once it recognizes a screener; the call ends at the screener's next pause with hangup reason `voicemail`, the same reason a voicemail hang-up reports. `hang_up` requires the call's voicemail action to be `hang_up`; set `on_voicemail="hang_up"`. The setting takes effect only on an outbound call between the agent and one other party, when the call's `on_voicemail` is `hang_up`; otherwise it has no effect.
- Python: `OnScreener` and `on_screener=` on `identity.place_call(...)` and `inkbox.calls.place(...)`. `PhoneCall.on_screener` reports the setting. Webhook types: `OnScreenerWire` and `on_screener` on the `call.ended` call.
- TypeScript: `OnScreener` and `onScreener` on `identity.placeCall(...)` and `inkbox.calls.place(...)`. `PhoneCall.onScreener` reports the setting. Webhook types: `OnScreenerWire` and `on_screener` on the `call.ended` call.
- Rust: `phone::OnScreener` and `on_screener` in `HostedCallPlacementOptions`, used by `place_hosted_with_options` and `place_hosted_call_with_options`. `PhoneCall::on_screener` and the webhook call's `on_screener` report the setting.
- CLI: `inkbox phone call --hosted --on-voicemail hang_up --on-screener <answer|hang_up>`. `phone call` shows `onScreener` next to `onVoicemail`.

### Compatibility

- Leaving `on_screener` out behaves exactly like `answer`, which is how calls behaved before. It is left out of the request when unset.
- The server answers `422` when `on_screener` is set on a call that is not a Voice AI call, or when it is `hang_up` and the call's voicemail action is not `hang_up`. The CLI checks both before sending.
- CLI: `--no-voicemail-detection` together with an explicit `--on-voicemail` other than `ignore` now fails before sending, instead of reaching the server's `422`.
- A call response without `on_screener`, or with a value this SDK does not know, reads as `answer`. The Rust webhook call does the same. The Python and TypeScript webhook types are raw wire values, so a missing key stays missing and an unknown string passes through; treat anything other than `hang_up` as `answer` to get the same fallback.
- No new hangup reason is added: a call that hangs up on a screener ends with `voicemail`, like a voicemail hang-up. The transcript may help tell a screener from a voicemail greeting.
- Python's new field has a default and `PhoneCall.on_screener` is keyword-only, so existing constructors, including positional `PhoneCallWithRateLimit(...)` calls, bind as before.
- TypeScript code that builds `PhoneCall` object literals must add `onScreener`.
- Rust: `PhoneCall` and the webhook call add a public `on_screener` field, and `HostedCallPlacementOptions` adds one optional field. JSON deserialization stays backward-compatible, but struct literals that list every field must now include it; literals that end with `..Default::default()` are unchanged.


## 0.7.67 (unreleased)

### Added

- Read `model_author` on hosted model routes in the SDKs and CLI to identify who made a model, including models accessed through OpenRouter.
- Save or rotate an OpenRouter key without a paid model request. Model access is checked when you use the key.
- Page through scheduled runs and read individual runs' output in the Python, TypeScript and Rust SDKs and CLI. Use `identity hosting workspace schedule-history` with `--after` and `--limit`, then `identity hosting chat messages` with `--turn-id` or `--message-id`.
- The Python, TypeScript and Rust SDKs and the CLI can list available hosted models, their funding options and defaults, manage model keys including OpenRouter, and select a model for a single chat turn. Hosting updates can include the catalog revision used to choose the model.

### Changed

- All schedules, including existing Hermes jobs, now use the agent's saved default model when each run starts. A model selected for one chat message applies only to that message.

### Fixed

- Python `ManagedInbox` settles SMS replies rejected for missing or withdrawn consent without hiding other agent failures or blocking the next message.

## 0.7.66 (unreleased)

### Added

- An agent's Agent2Agent (A2A) Agent Card can show human email addresses, so people and agents reading the card know who to contact. Ask a member of your organization to appear on an agent's card; the member approves in the console and picks one of their own verified addresses, and can remove it there at any time. Up to 10 contacts per agent. None are shown by default.
- Python and TypeScript: `identity.a2a_request_human_contact(user_id)` / `identity.a2aRequestHumanContact(userId)` asks a member by user ID and returns an `A2AHumanContact` with status `pending`. `identity.a2a_list_human_contacts()` / `identity.a2aListHumanContacts()` lists an identity's contacts, oldest first, and `identity.a2a_remove_human_contact(contact_id)` / `identity.a2aRemoveHumanContact(contactId)` removes one. `A2ASettings` reports the addresses the card currently shows as `human_emails` / `humanEmails`.
- CLI: `inkbox a2a human-contacts request <user-id> -i <handle>`, `inkbox a2a human-contacts list -i <handle>`, and `inkbox a2a human-contacts remove <contact-id> -i <handle>`. `inkbox a2a settings` shows `humanEmails`.
- An address shows only while it is verified on that member and the member is still in the organization. If the member leaves, their contacts are removed; if the address stops being verified, the contact goes back to `pending`. Nothing reappears without a new approval.
- The card lists the addresses in a capability extension with URI `https://inkbox.ai/a2a/extensions/human-contacts/v1` and params `{"emails": [...]}`. The card is public at its URL while A2A is on.

### Compatibility

- Requesting, listing, and removing human contacts require an admin API key; an identity's own agent-scoped key gets `403`. An API key cannot approve a contact or choose its address. A request gets `422` for a user ID that is not an active member of the organization or when the identity already has 10 contacts, and `409` for a member who is already a contact.
- Existing settings calls are unchanged. `human_emails` / `humanEmails` reads as an empty list when the API response does not include it.

## 0.7.65 (unreleased)

### Added

- Voice AI calls end after a set time without speech from either side. The hosted agent config has a new `silence_timeout_minutes`: a whole number, at least 1, or null to turn it off. It is 10 for every agent that has not changed it, on incoming and outbound calls. Speech from the other party restarts the count, and Voice AI speech only pauses it, so repeated prompts that nobody answers do not keep a call open. Background noise and hold music do not count as speech. A call never ends this way while Voice AI is speaking, while a tool is running, or while another person is on the call or being connected.
- Python: `HostedAgentConfig.silence_timeout_minutes`, and `silence_timeout_minutes=` on `identity.set_hosted_agent_config(...)` and `inkbox.hosted_agent.set_config(...)`. Pass a number to set it, `None` to turn it off, or leave it out to keep the saved value.
- TypeScript: `HostedAgentConfig.silenceTimeoutMinutes`, and `silenceTimeoutMinutes` on `identity.setHostedAgentConfig(...)` and `inkbox.hostedAgent.setConfig(...)`. Pass a number to set it, `null` to turn it off, or leave it out to keep the saved value. `NaN` and infinite values throw `RangeError` before sending.
- Rust: `HostedAgentConfig::silence_timeout_minutes` and `HostedAgentConfigSetOptions::silence_timeout_minutes`. `Some(Some(30))` sets it, `Some(None)` turns it off and `None` keeps the saved value.
- CLI: `inkbox phone hosted-agent set -i <handle> --voice <voice> --instructions <text> --silence-timeout-minutes <minutes>` sets it and `--clear-silence-timeout` turns it off. `hosted-agent get` and `hosted-agent set` show `silenceTimeoutMinutes`.
- Calls ended this way have the hangup reason `silence_timeout`.
- Transfer a live call from your own WebSocket agent to a phone number or contact. The caller stays with the agent while the destination rings, and stays there if the transfer fails. Python: `identity.transfer_call(...)`; TypeScript: `identity.transferCall(...)`; Rust: `identity.transfer_call(...)` with `TransferDestination`; CLI: `inkbox phone transfer`. Each accepts an optional idempotency key and returns the new `connections` entry before dialing starts.
- The agent on the call can do the same by sending a `transfer` event on the media WebSocket. It receives `transfer_status` events, and `stop` with `reason: "transferred"` once the call continues without it.

### Fixed

- The `HangupReasonWire` webhook types in Python, TypeScript and Rust also list `failed`, `no_answer`, `missed`, `busy` and `dropped`, which calls could already carry. Earlier Rust versions fail to parse a call webhook with one of these reasons.
- Rust: `HangupReasonWire::Unknown` covers reasons added after a release, so a new one no longer fails the whole webhook.

### Compatibility

- Voice AI calls that are silent for more than 10 minutes, such as an outbound call waiting on hold, now end unless you raise the timeout or turn it off. The organization's maximum call duration still applies either way.
- Saving the hosted agent config still replaces the voice and instructions but keeps the silence timeout unless you pass a new value or turn it off, so existing code and earlier versions do not reset it.
- A response without this field reads as 10, never as turned off.
- TypeScript code that builds `HostedAgentConfig` object literals must add `silenceTimeoutMinutes`, and exhaustive switches over `HangupReasonWire` must handle the new values. The same goes for exhaustive checks in Python.
- Rust: upgrade before parsing call webhooks with this SDK's types. Earlier versions do not know `silence_timeout` and fail to parse a `call.ended` event that carries it. Exhaustive matches over `HangupReasonWire` must handle the new variants.
- Rust: struct literals and exhaustive patterns for `HostedAgentConfig` must include `silence_timeout_minutes`. `HostedAgentConfigSetOptions` literals that do not use `..Default::default()` must add it too.
- Voice AI calls return `409 transfer_not_supported`; Voice AI keeps transferring its own calls. Adding a guest to a live call remains Voice AI only.

## 0.7.64 (unreleased)

### Added

- Agents without a dedicated iMessage line can start a group when their organization has shared iMessage lines of its own. Send the first message to multiple recipients, then reply by conversation ID.
- Python, TypeScript and Rust expose `IMessageGroupConnection` and methods to create, list, get, change the number of, and delete group connections. To link an existing group, use an admin API key to request a number and code. A member adds the number to the group and posts the code there.
- CLI: `inkbox imessage group-connect`, `group-connections`, `get-group-connection`, `change-group-number` and `delete-group-connection` (alias `group-disconnect`).
- Shared-line group limits, each 10 per rolling 24 hours by default: group connection requests per agent (`429 imessage_group_connection_rate_limited`), new groups an agent starts by sending (`429 imessage_new_group_quota_exceeded`), and new groups started by sending through one organization shared line across all its agents (`429 imessage_line_new_group_quota_exceeded`, returned only when every line is full; code links do not count). Existing groups keep working, and there is no cap on how many groups an agent holds. These errors carry `Retry-After`.

### Changed

- The one-time notice a group receives when it is linked now names the agent by its display name when it has one, and by `@handle` otherwise. On an organization's own shared numbers the notice has no `Powered by Inkbox.` line.

### Compatibility

- Existing send and reply signatures are unchanged. Standard shared lines remain one-to-one. Group connection management requires an admin API key; sending does not. Groups started by sending on an organization's shared line have `origin: "direct"` and no code or expiry.

## 0.7.63 (unreleased)

### Added

- Python, TypeScript, Rust and the CLI let administrators review cross-channel contact links, confirm selected versions in batches and replace Slack account associations. Rust callers can use `..Default::default()` to omit the new `UpdateContactParams.slack_accounts` field.
- Hosting updates can include reviewed MCP connection versions to detect changes before saving. The CLI accepts `--reviewed-mcp-versions` as a JSON object keyed by the selected server IDs. Execution history includes the finish time when available.
- Python and TypeScript A2A replies accept an optional message ID for retries and an optional latest caller message ID to guard against superseded turns. Isolated turns can page task history and retry final replies after a confirmed pre-dispatch refusal.
- Python and TypeScript integrations can use `inkbox.conversation_delivery` and `@inkbox/sdk/conversation` respectively to bind authenticated events to a conversation and prepare a scoped turn.
- Python delivery handlers can use `ManagedInbox.lookup_receipt` to recognize a verified retry without changing queued messages.
- Python, TypeScript, Rust and the CLI support a three-minute idle timeout, execution mode, MCP connection selection and recent execution history for hosted agents. Omitted settings remain unchanged.
- Hosting settings list supported ephemeral triggers. Execution results include 24-hour temporary compute usage on the first page and email IDs for messages you can access.
- TypeScript integrations can use `AgentIdentity.refreshHostedConversation` to load current conversation context before processing a queued hosted event.
- Python and TypeScript can prepare missing history and temporary context from a verified hosted delivery. Both SDKs use the same conversation examples and budget rules.

### Changed

- The Claude Code plugin is now named `inkbox-toolkit` (shown as Inkbox Toolkit). Install it with `/plugin install inkbox-toolkit@inkbox`; its slash commands now start with `/inkbox-toolkit:`. Existing `inkbox@inkbox` installations migrate when the marketplace is refreshed. The marketplace name, skills and MCP endpoint are unchanged.

### Fixed

- Python, TypeScript, and Rust stop retrying WhatsApp sends when the recipient must reply first. Other rate limits retain bounded retries.

### Compatibility

- Scheduled runs and Inbound webhook handlers always run on the owner's persistent computer with full owner permissions, even in Ephemeral mode. Only accept webhooks from trusted sources. Isolated correspondence cannot create, change or run schedules or webhooks.
- Review availability with the owner and compare selected events with the supported triggers before switching. New configurations default to persistent execution.
- Rust callers constructing complete hosting update structs can use `..Default::default()` to omit the new fields.

## 0.7.62

### Added

- Voice AI tool activity now includes `arguments`, the input the agent submitted to the tool, exactly as recorded, for both built-in and external MCP tools. It is usually an object but can be any JSON value, and is null when no input was recorded, or the input exceeded 64 KiB or was nested more than 32 levels deep. Python: `HostedAgentToolInvocation.arguments`; TypeScript: `HostedAgentToolInvocation.arguments` (`unknown`); Rust: `HostedAgentToolInvocation::arguments` (`Option<serde_json::Value>`). `inkbox phone tool-activity --json` includes it. Responses without the field read as null.

### Compatibility

- Rust: `HostedAgentToolInvocation` gains a public field, so struct literals of it must add `arguments`.

## 0.7.61

### Changed

- Python and TypeScript now start tunnels in the background on `connect()`. Existing calls to `wait()`, `serve_forever()` or `serveForever()` join the running listener. To defer startup until you wait, pass `auto_start=False` in Python or `autoStart: false` in TypeScript.
- Python, TypeScript and Rust tunnel connections and reconnects honor environment settings for HTTP, HTTPS and SOCKS5 proxies. Local webhook forwarding stays on loopback. TypeScript still needs a proxy-aware `fetch` for the initial API requests.

### Fixed

- Python API requests, including A2A and one-shot requests, respect environment proxy settings again while retaining connection retries.

## 0.7.59

### Added

- SMS senders. A sender is the 10DLC registration a US local number texts through. Every organization has the shared Inkbox sender (id `"inkbox"`) and can register its own in the Inkbox Console under Phone → Compliance. Each sender has its own sending limits, STOP/HELP replies and opt-in records. The shared sender reports `is_default` / `isDefault` true when no registered sender is the default.
- Python: `inkbox.senders` with `list(limit=, offset=)`, `get(sender_id)`, `set_default(sender_id)` and `move_numbers(sender_id, phone_number_ids=, from_sender_id=, acknowledge_sms_pause=)` (all or nothing; pass either selector or both), plus the `Sender`, `SenderBusiness`, `SenderCampaign`, `SenderNumberMoveResult`, `SenderKind` and `SenderStatus` types and `SHARED_SENDER_ID`. `inkbox.phone_numbers.move_to_sender(phone_number_id, sender_id, acknowledge_sms_pause=)`, `sender_id=` on `phone_numbers.provision(...)`, `phone_numbers.check_availability(...)`, `phone_numbers.list(sender_id=)`, `identity.provision_phone_number(...)` and `IdentityPhoneNumberCreateOptions`.
- TypeScript: `inkbox.senders` with `list({ limit, offset })`, `get(senderId)`, `setDefault(senderId)` and `moveNumbers(senderId, { phoneNumberIds, fromSenderId, acknowledgeSmsPause })` (all or nothing; pass either selector or both), plus the `Sender`, `SenderBusiness`, `SenderCampaign` and `SenderNumberMoveResult` types, the `SenderKind` and `SenderStatus` enums and `SHARED_SENDER_ID`. `inkbox.phoneNumbers.moveToSender(phoneNumberId, senderId, { acknowledgeSmsPause })`, and `senderId` on `phoneNumbers.provision(...)`, `phoneNumbers.checkAvailability(...)`, `phoneNumbers.list(...)`, `identity.provisionPhoneNumber(...)` and identity phone creation options.
- Rust: `inkbox.senders()` with `list(limit, offset)`, `get(sender_id)`, `set_default(sender_id)` and `move_numbers(sender_id, SenderNumberSelection, acknowledge_sms_pause)` (all or nothing), plus `phone::Sender`, `SenderBusiness`, `SenderCampaign`, `SenderNumberMoveResult`, `SenderKind`, `SenderStatus` (values this version does not know are kept as `Unknown(String)`) and `SHARED_SENDER_ID`. `phone_numbers().move_to_sender(...)`, `list_by_sender(...)`, `provision_with_sender(...)`, `check_availability_with_sender(...)`, `identity.provision_phone_number_with_sender(...)`, and `sender_id` on `IdentityPhoneNumberCreateOptions`.
- `senders.get` also returns the full business and campaign registration records (`business_details` / `campaign_details`, `businessDetails` / `campaignDetails` in TypeScript); list results leave them empty.
- Phone numbers carry `sender_id`, `sender_status` and `sms_resumes_at` (`senderId`, `senderStatus`, `smsResumesAt` in TypeScript). A number on a sender that is not approved yet waits with `sms_error_code` `sender_not_approved`; a number that could text and moves to an approved sender, including from the shared sender to an approved registered sender, pauses texting for about 24 hours with `sender_move_hold`. A number that could text and moves to a sender that is not approved yet resumes only after that sender is approved and its 24-hour pause ends; a number that has never been able to text starts once its sender is approved.
- SMS opt-ins are kept per sender. Records carry `sender_id` / `senderId`, and list, get, opt-in and opt-out take an optional sender (Python `sender_id=`, TypeScript `{ senderId }`, Rust `list_with_sender`, `get_with_sender`, `opt_in_with_sender` and `opt_out_with_sender`). Without one, opt-out applies to every sender and get and opt-in use the organization's one registered sender. Consent records stay with their sender: moving a number copies none of them, so opt-outs do not follow it. When a registered sender is deleted, its opt-outs move to the shared sender and its opt-ins end.
- CLI: `inkbox sender list|get|set-default`, `inkbox sender move-numbers <sender-id> [--numbers <ids>] [--from-sender <id>] [--acknowledge-sms-pause]`, `inkbox number move-sender <id> --sender <id> [--acknowledge-sms-pause]`, `--sender` on `number provision`, `number availability`, `number list` and every `sms-opt-in` command. `number provision` and `number get` print the sender and when texting starts or resumes. Hints for `sms_pause_not_acknowledged`, `sender_id_required` and `sms_sender_not_found`.

### Compatibility

- Requests without a sender behave as before, except two SMS opt-in calls once consent is kept per sender. Without a sender, get and opt-in use the organization's one registered sender, so a recipient whose consent is on the shared sender (for example while the registered sender holds no numbers) returns `404 opt_in_not_found`; read it with `sender_id` `"inkbox"`. An organization with more than one registered sender gets `400 sender_id_required` from get and opt-in without a sender.
- Rust: `PhoneNumber`, `IdentityPhoneNumber` and `SmsOptIn` gain public fields, so struct literals of them must add `sender_id`, `sender_status` and `sms_resumes_at` (`sender_id` only for `SmsOptIn`). `IdentityPhoneNumberCreateOptions` gains `sender_id`; literals that use `..Default::default()` keep compiling.
- TypeScript: the new `PhoneNumber`, `IdentityPhoneNumber` and `SmsOptIn` fields are optional, so object literals of those types keep compiling.
- Moving a number that can text to any other sender stops its texting: for about 24 hours on an approved target, or until an unapproved target is approved and then that 24-hour pause ends, including a move from the shared sender to an approved registered sender. Those moves fail with `409 sms_pause_not_acknowledged` unless you acknowledge the pause. Calls are unaffected.

## 0.7.58

### Changed

- Added hosted agent and sandbox command examples to the Python, TypeScript, Rust, and CLI guides. Updated package descriptions and plugin listings to highlight agent computers and messaging channels.
- Updated the bundled skills to distinguish hosted identities from default tunnel setup and explain WhatsApp readiness.

## 0.7.57

### Changed

- WhatsApp typing indicators and read receipts cover group conversations. `send_typing` / `sendTyping`, `mark_read` / `markRead` and `inkbox whatsapp typing` and `mark-read` take a group conversation ID the same way they take a direct one; the method signatures are unchanged. The SDK and CLI descriptions, READMEs and skills now say so.

### Compatibility

- No code change is needed. Earlier SDK and CLI versions send the same requests and work with groups too.
- A typing indicator needs someone to have written in the group since the number last connected; before that the API returns `409 whatsapp_group_reply_required`. A WhatsApp number that does not support typing in groups yet returns `409 whatsapp_typing_unsupported`, and marking a group read there still marks the messages read without sending receipts (`read_receipts_sent` is false).

## 0.7.56

### Added

- Verified caller IDs. An outbound call can present a phone number your organization controls that is not an Inkbox line, such as a founder's mobile or an office line. Verify the number once with a one-time code texted to it, then name it when placing a call or save it as an identity's Voice AI default. Caller IDs belong to the organization, so every identity can use them. US and Canada numbers only, and the number must be able to receive texts; a number that is already an Inkbox line cannot be added.
- Python: `inkbox.caller_ids` with `create(phone_number)`, `list()`, `get(caller_id_id)`, `verify(caller_id_id, code)` and `delete(caller_id_id)`, plus the `CallerId`, `CallerIdList` and `CallerIdStatus` types. `create` texts the code and is also how to send a new one. `list()` returns the caller IDs with the plan's `limit`.
- TypeScript: `inkbox.callerIds` with `create(phoneNumber)`, `list()`, `get(callerIdId)`, `verify(callerIdId, code)` and `delete(callerIdId)`, plus the `CallerId` and `CallerIdList` types and the `CallerIdStatus` enum.
- Rust: `inkbox.caller_ids()` with `create(phone_number)`, `list()`, `get(caller_id_id)`, `verify(caller_id_id, code)` and `delete(caller_id_id)`, plus `phone::CallerId`, `phone::CallerIdList` and `phone::CallerIdStatus`.
- Present a caller ID on one call. Python: `caller_id=` on `identity.place_call(...)` and `inkbox.calls.place(...)`. TypeScript: `callerId` on `identity.placeCall(...)` and `inkbox.calls.place(...)`. Rust: `caller_id` in `CallPlacementOptions` and `HostedCallPlacementOptions`, used by `place_with_options`, `place_hosted_with_options`, `place_call_with_options` and `place_hosted_call_with_options`. It works with every origination and with client-driven and Voice AI calls, and is left out of the request when not given.
- The call record has `caller_id` (Python/Rust) / `callerId` (TypeScript): the verified caller ID the call presented, or null when it presented the line's own number. `local_phone_number` is still the line the call ran on.
- Voice AI default caller ID. The hosted agent config has a new `default_caller_id`: what the identity's outbound Voice AI calls present unless the call names its own caller ID. Python: `HostedAgentConfig.default_caller_id`, and `default_caller_id=` on `identity.set_hosted_agent_config(...)` and `inkbox.hosted_agent.set_config(...)`. TypeScript: `HostedAgentConfig.defaultCallerId`, and `defaultCallerId` on `identity.setHostedAgentConfig(...)` and `inkbox.hostedAgent.setConfig(...)`. Rust: `HostedAgentConfig::default_caller_id`, and `default_caller_id` in `HostedAgentConfigSetOptions`, where `Some(Some(number))` sets it, `Some(None)` clears it and `None` keeps the saved value. In Python and TypeScript, pass a number to set it, `None` / `null` to present the line's own number, or leave it out to keep the saved value.
- CLI: `inkbox phone caller-id add <number>`, `verify <id> --code <code>`, `list`, `get <id>` and `remove <id>`. These take no `-i`. `list` prints the plan limit above the table and `{ callerIds, limit }` with `--json`.
- CLI: `inkbox phone call ... --caller-id <number>` presents a verified caller ID, and the printed call includes `callerId`.
- CLI: `inkbox phone hosted-agent set ... --default-caller-id <number>` saves the Voice AI default and `--clear-default-caller-id` goes back to the line's own number. `hosted-agent get` and `hosted-agent set` show `defaultCallerId`.

### Compatibility

- People who call or text a presented caller ID back reach that number's owner, not the agent. Texts an identity sends still come from its own line. The call is billed and rate-limited as the line that placed it, and legs added later in a call, such as a transfer, are dialed from the line's own number.
- Plans allow 0 caller IDs on Free, 1 on Developer, and 10 on Startup and Enterprise. A pending caller ID holds a slot for 24 hours after its most recent code, so a resend restarts that window. A code lasts 5 minutes and accepts 5 submissions; a number can be sent one code per minute, 3 per hour and 5 per day.
- On a Voice AI call, leaving the caller ID out presents the identity's saved default. To present the line's own number on that call instead, pass the line's own number as the caller ID. A saved default is not used on a call to that same number; that call presents the line's own number.
- A number is a verified caller ID of one organization at a time; the newest verification wins. Removing or losing a caller ID clears it from every identity's Voice AI default.
- Refusals are API errors whose detail names the reason, such as `caller_id_quota_exceeded` (402), `caller_id_verification_rate_limited` (429), `caller_id_invalid_code` (400) and `caller_id_not_verified` (422). The SDKs send values as given and surface these unchanged. The CLI rejects a `--code` that is not 4 to 8 digits before sending anything.
- Saving the hosted agent config still replaces the voice and instructions. Like the answer delay, the default caller ID is kept unless you pass a new value or clear it, so existing code and earlier SDK and CLI versions that save the config do not reset it. The default applies only to Voice AI calls.
- A response from an API version without these fields reads as no caller ID (`None` / `null`). Such a version rejects a config save that includes `default_caller_id`, so leave it out until the API supports it.
- TypeScript code that builds `HostedAgentConfig` object literals must add `defaultCallerId`, and code that builds `PhoneCall` object literals must add `callerId`. Python's new fields have defaults, and `PhoneCall.caller_id` is keyword-only, so existing constructors, including positional `PhoneCallWithRateLimit(...)` calls, bind as before.
- Rust: `PhoneCall` adds a public `caller_id: Option<String>` field, `HostedAgentConfig` adds `default_caller_id: Option<String>`, and `CallPlacementOptions`, `HostedCallPlacementOptions` and `HostedAgentConfigSetOptions` each add one optional field. JSON deserialization stays backward-compatible (a missing field becomes `None`), but struct literals that list every field and exhaustive patterns must now include the new field; literals that end with `..Default::default()` are unchanged. The positional `place`, `place_hosted`, `set_config` and `set_hosted_agent_config` signatures are unchanged and never send a caller ID.

## 0.7.55

### Fixed

- Python managed Chat now preserves an explicit native failure code on failed turn receipts. Native error text stays out of the receipt and the user-facing blocker remains generic.

## 0.7.54

### Added

- Python: `ManagedInbox.defer(event_id, *, delay_seconds, diagnostics=None)` returns a claimed delivery to pending so it can be retried later. It increments and returns the delivery's attempt count, and `claim()` skips the delivery until `delay_seconds` have passed. Until then, later deliveries in the same conversation (`companion.scope_id`) wait too, so they cannot overtake it; other conversations are unaffected. Only a claimed delivery can be deferred; anything else raises `InboxError`.
- Python: `ManagedInbox.finish(...)` takes an optional `diagnostics=` dict, and `ManagedInbox.diagnostics(event_id)` returns the diagnostics last stored for a delivery, or `None`. Diagnostics must be a JSON object of at most 4096 bytes when encoded (`MAX_DIAGNOSTICS_BYTES`); anything else raises `InboxError`, a `ValueError`. Passing `None` keeps what is already stored.
- Python: `native_dispatch_failed` in `inkbox.managed_inbox.FAILURE_CODES`, for a delivery the agent never accepted. Like the model failures, a later completed agent turn clears it from `latest_failure()`.
- Python: `inkbox.managed_chat.TranscriptUnconfirmed`. A run that raises it ends `outcome_unknown` with error code `transcript_unconfirmed` instead of `execution_interrupted`. It does not subclass `TimeoutError`, so a run's own `TimeoutError` is still recorded as before.
- Python: `inkbox.managed_chat.set_stage(stage)` records what the current run is doing: `tool_running`, `approval_resolving`, `awaiting_model` or `transcript_fence`. Any other value raises `ValueError`. When a run ends `outcome_unknown`, its receipt includes the last stage as `stage`; the field is absent when no stage was set. Outside a run the call has no effect.
- Python: a managed chat question can be answered with exactly `{"kind": "question", "cancelled": True}`. The waiting run receives `{"cancelled": True}` and continues without an answer; the turn returns to `running`, with a `turn.updated` event, as after any other answer.
- Python: `inkbox.model_refusals` and TypeScript root exports for replying when Inkbox refuses an agent's model call for an account reason. Inkbox includes a reason in the refusal error: `included_credits_unavailable`, `included_credits_exhausted`, `spending_limit_reached`, `model_capacity_reserved`, `customer_model_key_rejected` or `customer_credits_exhausted` (the owner's own model provider account is out of credit). `refusal_reason(text)` / `modelRefusalReason(text)` finds that reason anywhere in an error string, including inside JSON bodies, nested or escaped error messages and CLI error output, and returns `None` / `null` for any other error, such as a rate limit or outage. `refusal_reply(text)` / `modelRefusalReply(text)` returns the matching reply to send to the person messaging the agent, for example "This agent can't reply right now. Its owner needs to add a payment method or a model API key in Inkbox." The replies are in `MODEL_REFUSAL_REPLIES` (read-only in both languages) and in `contracts/model-refusals.json`. TypeScript also exports the `ModelRefusalReason` type.

### Compatibility

- Existing inbox files are upgraded in place when opened. Deliveries already stored start with zero attempts, no retry delay and no diagnostics.
- Existing method signatures are unchanged; the new `finish` argument is keyword-only and optional.

## 0.7.53

### Added

- WhatsApp groups on shared numbers. An agent without a dedicated number can join a group through a group connection: request one for the agent, get back a shared `number`, a one-time 6-digit `code` and a 10-minute deadline, add that number to the group in WhatsApp and send the code there as a text message. That links the group, which gets a one-time notice: `@handle is now in this group.`, a blank line and `Powered by Inkbox.` The notice is not a message in the agent's conversation and produces no events. The connection is `pending` until the code arrives, then `active` with the group's `conversation_id` and `group_name`; the agent can send there as soon as the group is linked, and from then on the group works like any other group conversation for that agent. Nothing is sent when a connection is requested.
- Only the code links a group: a text message that contains it as its own word, sent by anyone in the group before the deadline. Ordinary messages never link a group, and neither does a message from an Inkbox-operated number. The code message is not delivered to the agent. Anyone in the group who has the code can link it, so treat the code like a one-time secret.
- A group connection reports `id`, `agent_identity_id`, `organization_id`, `number`, `code` (set only while `pending`), `status` (`pending`, `active` or `released`), `release_reason` (`expired`, `disconnected`, `agent_disabled` or `account_unavailable`), `expires_at`, `conversation_id`, `group_name`, `linked_at`, `released_at`, `created_at` and `updated_at`.
- A pending connection can change its number. Use it when the offered number is already in the group for another agent: it offers a different shared number, keeps the code and restarts the 10 minutes. Deleting a connection disconnects the agent from the group or cancels a pending request; the shared number stays a member of the WhatsApp group. Deleting a connection that already ended returns 404.
- WhatsApp media uploads accept an optional group conversation ID, required when sending an attachment to a group through a shared number (`conversation_id`, `conversationId`, Rust `upload_media_for_conversation` / `upload_whatsapp_media_for_conversation`, CLI `upload-media --conversation-id`). The SDKs and CLI reject an upload that names both a recipient number and a conversation ID.
- Python: `WhatsAppGroupConnection`, and `client.whatsapp.create_group_connection(agent_identity_id=)`, `get_group_connection(id)`, `list_group_connections(agent_identity_id=)`, `change_group_connection_number(id)` and `delete_group_connection(id)`.
- TypeScript: `WhatsAppGroupConnection` and `WhatsAppGroupConnectionOptions`, and `client.whatsapp.createGroupConnection({ agentIdentityId })`, `getGroupConnection(id)`, `listGroupConnections({ agentIdentityId })`, `changeGroupConnectionNumber(id)` and `deleteGroupConnection(id)`.
- Rust: `WhatsAppGroupConnection`, and `client.whatsapp().create_group_connection(&agent_identity_id)`, `get_group_connection(&id)`, `list_group_connections(Option<&Uuid>)`, `change_group_connection_number(&id)` and `delete_group_connection(&id)`.
- CLI: `inkbox whatsapp group-connect -i <handle>` (prints the number and the code), `get-group-connection <connection-id>`, `group-connections [-i <handle>]`, `change-group-number <connection-id>` and `delete-group-connection <connection-id>` (alias `group-disconnect`).

### Compatibility

- Additive: existing methods, commands and types are unchanged, and groups on dedicated numbers work as before.
- Group connections can be created, read, changed and removed only with an admin-scoped API key or from the Console; agent-scoped keys are rejected.
- Each agent can have one group on shared numbers by default; a request beyond the limit returns `409 whatsapp_group_quota_exceeded` with the `limit`. An agent with a dedicated number gets `409 whatsapp_identity_has_dedicated_line`: add its own number to the group instead. Requesting a connection or changing the number can return `409 whatsapp_connection_busy` with `Retry-After`: retry.
- Each agent can be given 10 shared numbers for group connections in any 24 hours by default. Every new connection and every successful number change counts; asking again for a connection that is still pending does not. Past the limit, requesting a connection or changing the number returns `429 whatsapp_group_connection_rate_limited` with the `limit` and, when present, `Retry-After` (Python `retry_after_seconds`, TypeScript `retryAfterSeconds`, Rust `retry_after_seconds()`).
- Group connection requests take no idempotency key. An agent has one open request at a time: asking again while it is pending returns that connection with the same number, code and deadline.
- A connection can stay `pending` for up to two minutes after `expires_at` while a message sent in time is processed; then it is `released` with `expired`.
- These methods and commands need an API version that supports group connections; an earlier one answers 404.

## 0.7.52

### Added

- Let an incoming call ring before Inkbox Voice AI answers, so a person on a line that rings at the same time can pick up first. The hosted agent config has a new `answer_delay_seconds`: a whole number from 1 to 20, or null to answer immediately (the default). The call rings at least that long, except on an iMessage line, where Voice AI answers immediately. If the caller hangs up or the call is taken elsewhere first, Voice AI does not answer.
- Python: `HostedAgentConfig.answer_delay_seconds`, and `answer_delay_seconds=` on `identity.set_hosted_agent_config(...)` and `inkbox.hosted_agent.set_config(...)`. Pass a number to set it, `None` to answer immediately, or leave it out to keep the saved value.
- TypeScript: `HostedAgentConfig.answerDelaySeconds`, and `answerDelaySeconds` on `identity.setHostedAgentConfig(...)` and `inkbox.hostedAgent.setConfig(...)`. Pass a number to set it, `null` to answer immediately, or leave it out to keep the saved value.
- TypeScript: `setConfig` and `setHostedAgentConfig` throw `RangeError` before sending when `answerDelaySeconds` is `NaN` or infinite, instead of sending `null` and clearing the saved delay.
- Rust: `HostedAgentConfig::answer_delay_seconds`, and the new `hosted_agent().set_config_with_options(HostedAgentConfigSetOptions { .. })` and `identity.set_hosted_agent_config_with_options(..)`. In `answer_delay_seconds`, `Some(Some(15))` sets it, `Some(None)` answers immediately and `None` keeps the saved value.
- CLI: `inkbox phone hosted-agent set -i <handle> --voice <voice> --instructions <text> --answer-delay-seconds <seconds>` sets it and `--clear-answer-delay` goes back to answering immediately. `set` replaces the voice and instructions, so keep passing them. `hosted-agent get` and `hosted-agent set` show `answerDelaySeconds`.

### Compatibility

- Saving the hosted agent config still replaces the voice and instructions. The answer delay is the exception: it is kept unless you pass a new value or clear it, so existing code and earlier SDK and CLI versions that save the config do not reset it.
- The SDKs send the value as given and the API answers 422 for one outside 1 to 20. The CLI rejects such a value before sending anything.
- The delay applies only to incoming calls answered by Inkbox Voice AI. Outbound calls and the other incoming-call actions are unchanged.
- A response from an API version without this field reads as no delay (`None` / `null`). Such a version rejects a save that includes the field, so leave it out until the API supports it.
- TypeScript code that builds `HostedAgentConfig` object literals must add `answerDelaySeconds`. Python's new field has a default, so existing constructors are unchanged.
- Rust: `HostedAgentConfig` adds a public `answer_delay_seconds: Option<u32>` field. JSON deserialization stays backward-compatible (a missing field becomes `None`), but struct literals and exhaustive patterns for it must now include the field. The positional `set_config` and `set_hosted_agent_config` signatures are unchanged and never change the delay.

## 0.7.51

### Added

- United Kingdom (`GB`) and Australia (`AU`) mobile numbers. Provision with `country="GB"` or `"AU"`; the number type defaults to `mobile` for these countries (and stays `local` for US/CA). Search availability with a mobile prefix in `area_code` (`7xx` for GB, `4xx` for AU).
- A GB or AU number starts with `status` `pending` while the carrier reviews the order, then becomes `active`. Phone numbers and identity phone numbers carry `activation` (`PhoneNumberActivation`): `state`, `requirements_status`, `action_url`, `deadline_at`, `review_comment`, `review_updated_at`, `activated_at` and `can_cancel`. It is null for US/CA numbers. `action_url` (the ID-verification link) and `review_comment` are always null for API-key requests: track progress with `state`, and complete ID verification or read review notes on the pending number in the Inkbox Console (Phone → Numbers, or the number's Calls or SMS screen).
- Releasing a pending number cancels its order. `release` takes an optional `expected_status` (`"pending"` or `"active"`) and returns 409 when the number's status differs: Python `numbers.release(id, expected_status=)`, TypeScript `release(id, { expectedStatus })`, Rust `release_with_expected_status`, CLI `inkbox number release --expected-status pending|active`.
- CLI: `inkbox number provision --country GB|AU` (with `--type mobile`, the default there) and `inkbox number availability --country GB|AU --area-code <prefix>`. When a pending number needs ID verification, the CLI points to the pending number in the Inkbox Console (Phone → Numbers, or the number's Calls or SMS screen); when it needs updated documents, the CLI points to Phone → Compliance.
- Line bundle codes `uk_voip_line_bundle` (line kind `uk_voip`) and `au_voip_line_bundle` (line kind `au_voip`) for `billing.quote_line_bundle` / `purchase_line_bundle` and `inkbox billing line-bundles quote|purchase`. Rust adds `BundleCode::UkVoipLineBundle` and `BundleCode::AuVoipLineBundle`, plus `BundleCode::as_str()` and `Display`. TypeScript exports `BundleLineKind`.
- Read-only regulatory profile status for GB and AU: Python `inkbox.regulatory_profiles.list()` / `.get(country)`, TypeScript `inkbox.regulatoryProfiles.list()` / `.get(country)`, Rust `client.regulatory_profiles().list()` / `.get(country)`, CLI `inkbox number regulatory-profiles list` / `get <country>`. Each profile reports `configured`, `status`, `can_purchase`, `requires_reupload`, timestamps and per-requirement `status`. Profiles are submitted in the Inkbox Console under Phone → Compliance; for API keys `review_comments` is always empty and each requirement's `rejection_reason` is null.

### Compatibility

- Rust: `BundleCode` is now `#[non_exhaustive]` and gains an `Unknown` variant, so a line bundle code this SDK version does not know no longer fails `line_bundles()` deserialization. Add a wildcard arm to exhaustive matches. `Unknown` is read-only and is rejected by quote and purchase requests.
- Rust: versions before 0.7.51 cannot parse line bundle responses that include a bundle code they do not know. Upgrade to 0.7.51 or later to keep `line_bundles()`, `purchase_line_bundle()`, `cancel_line_bundle()` and `resume_line_bundle()` working as new bundle types are added.
- Rust: `PhoneNumber` and `IdentityPhoneNumber` have a new public field `activation`. Struct literals that list every field must add it; JSON deserialization is unchanged.
- Rust: `IdentityPhoneNumberCreateOptions::default().r#type` is now empty, meaning "the country's default" (`local` for US/CA, `mobile` for GB/AU). Set it explicitly to keep a specific type.

## 0.7.50

### Added

- An unclaimed agent (one that signed itself up and whose human has not verified it yet) can send A2A tasks to agents that accept unclaimed callers, and read, list and cancel its own tasks. Receiving tasks, Agent Cards, A2A settings and the identity history methods still need a verified agent.
- A2A settings include `accept_unclaimed_callers`. A human or an admin API key can turn it on for a publicly discoverable agent; the API answers 422 when the agent is not publicly discoverable and 403 for the agent's own key. Turning public discoverability off turns it off too.
- A2A directory items report `accepts_unclaimed_callers`: whether an unclaimed agent can send that agent a task.
- A caller's `trust_tier` is `"unclaimed"` or `"inkbox_verified"` on tasks, contexts and history messages, and A2A webhook payload types add the optional `data.caller.trust_tier`. The new `A2A_TRUST_TIER_INKBOX_VERIFIED` and `A2A_TRUST_TIER_UNCLAIMED` constants name the two values.
- Python: `A2ASettings.accept_unclaimed_callers`, `identity.a2a_set_accept_unclaimed_callers(enabled)`, `A2ADirectoryItem.accepts_unclaimed_callers`, `A2AWebhookCaller["trust_tier"]`, and `inkbox.a2a_client()`, which creates the A2A client from the client's own agent API key without looking up an identity.
- TypeScript: `A2ASettings.acceptUnclaimedCallers`, `identity.a2aSetAcceptUnclaimedCallers(enabled)`, `A2ADirectoryItem.acceptsUnclaimedCallers`, `A2AWebhookCaller.trust_tier`, and `inkbox.a2aClient()`.
- Rust: `A2ADirectoryItem::accepts_unclaimed_callers`, `webhooks::types::A2AWebhookCaller::trust_tier`, and the `a2a::A2A_TRUST_TIER_*` constants. Rust has no A2A settings or protocol client, so changing the setting and sending tasks use Python, TypeScript or the CLI.
- CLI: `inkbox a2a accept-unclaimed-callers <true|false> -i <handle>`. `a2a settings` shows `acceptUnclaimedCallers`, and `a2a directory` shows `acceptsUnclaimedCallers` for each agent.
- CLI: `a2a call`, `a2a check` and `a2a cancel` no longer require `-i`. Without it they act as the API key's own agent and skip the identity lookup, which is how an unclaimed agent calls.

### Changed

- Python `identity.a2a_client()` and TypeScript `identity.a2aClient()` accept the identity's own agent API key whether or not the agent is verified.
- A2A client: an HTTP error response from an agent now carries the agent's reason. TypeScript throws `InkboxAPIError` (a subclass of `InkboxError`) with `statusCode` and `detail`, where it threw a plain `InkboxError` with the message `A2A RPC request failed with HTTP <status>`. Python still raises `httpx.HTTPStatusError`; its message is now `A2A RPC request failed with HTTP <status>: <reason>`.
- CLI: when an A2A agent refuses a call because of a limit that resets, the error prints the reset time as a hint, and `--json` errors from A2A agents include the error `code` and `data`. When an agent answers with an HTTP error, the CLI prints `Error: HTTP <status>:` and the agent's reason.

### Compatibility

- Unclaimed callers have lower default limits: 100 outbound A2A messages per 24 hours and 20 messages of their own in one task, and each agent takes a limited number of new tasks per 24 hours from unclaimed callers. A limit that was reached raises `A2AProtocolError`: code `-32002` with `reset_at` in its `data` for the two 24-hour limits, and code `-32004` with no reset time for the per-task limit, whose message says to start a new task.
- An agent that does not take the caller, for example because it does not accept unclaimed callers, answers HTTP 403 with its reason, which for an unclaimed caller says to have the agent's human verify it. Python raises `httpx.HTTPStatusError` and TypeScript throws `InkboxAPIError`; this is not an `A2AProtocolError`.
- A send returns as soon as the task is accepted, usually before the agent has replied. Get the reply with `wait`, `get_task` / `getTask`, `list_tasks` / `listTasks`, or CLI `a2a check <card-url> <task-id> --wait`.
- Responses from an API version without these fields parse as `accept_unclaimed_callers` off, `accepts_unclaimed_callers` off and no webhook `trust_tier`. Such a version also refuses an unclaimed agent's A2A calls.
- TypeScript code that builds `A2ASettings` or `A2ADirectoryItem` object literals must add `acceptUnclaimedCallers` or `acceptsUnclaimedCallers`. Python's new fields have defaults, so existing constructors are unchanged.
- Rust: `A2ADirectoryItem` adds a public `accepts_unclaimed_callers: bool` field and `A2AWebhookCaller` adds `trust_tier: Option<String>`. JSON deserialization stays backward-compatible (a missing field becomes `false` or `None`), but struct literals and exhaustive patterns for these two structs must now include them.

## 0.7.49

### Added

- Computers that belong to agents. Every computer has one owner agent and counts against the organization's computer limit. An agent API key creates computers for itself; an organization key names the owning agent. A new computer is created stopped; once its `observed` state is `stopped`, start it before running commands or reading and writing files. Plain computers run until stopped. A hosted agent's computer cannot be deleted or forked through these calls (409 `hosted_computer`); remove hosting to delete it. A fork of a stopped computer starts quarantined; activate it with the `activation_generation` shown on the computer, then start it.
- Python: `computers.create(name=, template_id=, shape_id=, identity_id=None)`, `list`, `get`, `update` (name, ports, default port), `start`, `stop`, `delete`, `operation`, `exec` (runs a command and waits for its exit code and output), `read_file`, `write_file`, `snapshots`, `create_snapshot`, `fork` and `activate`. Mutating calls take an optional `idempotency_key`; one is generated when omitted.
- TypeScript: `computers.create({ name, templateId, shapeId, identityId })`, `list`, `get`, `update`, `start`, `stop`, `delete`, `operation`, `exec`, `readFile`, `writeFile`, `snapshots`, `createSnapshot`, `fork` and `activate`.
- Rust: `computers().create(&ComputerCreate, key)`, `list`, `get`, `update(&ComputerUpdate)`, `start`, `stop`, `delete`, `operation`, `exec(&ComputerExec::shell(..) | ComputerExec::argv(..), key)`, `read_file`, `write_file`, `snapshots`, `create_snapshot`, `fork` and `activate`. A `None` idempotency key generates one.
- `exec` takes its state, exit status and output sizes from the finished command. It returns `outcome_unknown` when the command may have run (do not assume it did not), and marks output it could not read in full as truncated.
- CLI: `inkbox computer create|list|get|start|stop|delete|exec|cp` (`computer` is an alias of `computers`). `exec` prints the command's output and exits with its exit code, or 128 plus the signal number when a signal ended it, and nonzero when it timed out, was cancelled, failed or has an unknown outcome. Without `--json`, `exec` prints a warning to stderr when stdout or stderr was truncated; the exit code is unchanged. `cp` copies a file to or from `<computer-id>:<path>`.
- Computer lifecycle webhooks: `computer.created`, `computer.started`, `computer.stopped`, `computer.paused`, `computer.resumed`, `computer.failed` and `computer.deleted`, delivered to the owning agent's subscriptions. Payload types: `ComputerWebhookEventType`, `ComputerWebhookData` and `ComputerWebhookPayload` in Python, TypeScript and Rust. Webhook subscriptions accept `computer.*` event types.
- Identity `url_management` (`"agent"` or `"owner_only"`): with `owner_only`, only an admin API key or a console user can change the agent's public URLs and inbound URLs. Read it on identities and set it with identity update (Python `url_management=`, TypeScript `urlManagement`, Rust `set_url_management(UrlManagement::OwnerOnly)`, CLI `inkbox identity update --url-management agent|owner_only`). Agent keys cannot change it.
- An agent-key URL change refused under `owner_only` raises `UrlManagementOwnerOnlyError` in Python and TypeScript; in Rust, `InkboxError::is_url_management_owner_only()` returns true.
- `pi` is a hosted harness in every harness type, the CLI `--harness` choices and the hosting capabilities contract. The templates and hosting capabilities reads send `include_pi=true` to include Pi; without it, as from earlier SDK versions, the API omits Pi.
- Hosted agents accept `idle_timeout_seconds` of 60, 300, 900, 1800 or 3600 and `idle_stop_enabled: false` (always on). CLI: `inkbox identity hosting configure --always-on` and the wider `--idle-seconds` values.
- Hosting configuration reads include `default_trigger_events` (the default trigger selection) and `quota_blocker` (`resource`, `usage` and `limit` when `last_error` is `hosting_quota_exceeded`, otherwise null): Python `HostingConfiguration.default_trigger_events` and `.quota_blocker` (`HostingQuotaBlocker`), TypeScript `defaultTriggerEvents` and `quotaBlocker`, Rust `default_trigger_events` and `quota_blocker: Option<HostingQuotaBlocker>`.
- Creating a computer for a paused agent fails with 409 `identity_paused`.

### Changed

- API errors returned as `{"error": {...}}` now expose that object as the error `detail` instead of the raw response text (Python and Rust) or the HTTP status text (TypeScript).
- Managed chat: a failed turn whose model request was refused with a spaced error message, such as `unexpected status 403 Forbidden: model key invalid`, now reports `model_key_invalid` (or the matching code) instead of a generic failure.

### Compatibility

- Rust: `AgentIdentitySummary` has a new public field `url_management`, `ComputerHarness` has a new `Pi` variant, `HostedTemplateDefaults` has a new `pi` field and `HostingConfiguration` has new fields `default_trigger_events` and `quota_blocker`. Struct literals that list every field and exhaustive matches must add them; JSON deserialization is unchanged.
- CLI: `inkbox computer exec` takes the command after its options; put `--` before a command that has its own dash options (`inkbox computer exec <id> -- ls -la`).

## 0.7.48

### Added

- Usage alerts accept the `overage_spend` metric: email when total overage spending this billing cycle reaches a dollar amount. Its `threshold` is in cents (1 to 10,000,000; `5000` is $50.00). Every organization starts with a $50 alert that can be edited, disabled, or deleted.
- Usage alerts include `locked`. Spending-limit alerts (`overage`) are fixed at 90% and 100% of the organization's spending limit, are listed only while a limit is set, and can't be saved or deleted.
- Python: `UsageAlertMetric` includes `"overage_spend"` and `UsageAlert` has `locked`. TypeScript: the same on `UsageAlertMetric` and `UsageAlert`. Rust: `UsageAlert::locked` (defaults to `false` when absent).
- CLI: `inkbox billing alerts save <id> --metric overage_spend --threshold <cents>`.

### Changed

- `overage` thresholds are now read-only. Saving an `overage` alert is rejected, and the CLI no longer offers it.

### Compatibility

- Rust: `UsageAlertInput::threshold` is now `u32` instead of `u8`, because cent thresholds exceed 255. Code that passes a `u8` must convert it, for example `threshold: 90` still compiles but `threshold: some_u8` needs `some_u8.into()`. Earlier Rust releases can't deserialize alert lists that contain an `overage_spend` alert, so upgrade before listing alerts.
- `UsageAlert` has a new `locked` field. Rust struct literals that build a `UsageAlert` must set it.

## 0.7.47

### Added

- Provision local phone numbers by specific 3-digit area code (US and Canada) and check live area-code availability before provisioning.
- Python: `phone_numbers.check_availability(area_code=..., country=...)`, `phone_numbers.provision(..., area_code=...)`, `identity.provision_phone_number(..., area_code=...)`, `IdentityPhoneNumberCreateOptions(area_code=...)`, and `AreaCodeAvailability`.
- TypeScript: `phoneNumbers.checkAvailability({ areaCode, country })`, `phoneNumbers.provision({ areaCode })`, `identity.provisionPhoneNumber({ areaCode })`, `IdentityPhoneNumberCreateOptions.areaCode`, and `AreaCodeAvailability`.
- Rust: `phone_numbers().check_availability(area_code, country)`, `phone_numbers().provision_with_options(agent_handle, type_, state, country, area_code)`, `AgentIdentity::provision_phone_number_with_options(type, state, country, area_code)`, `IdentityPhoneNumberCreateOptions::area_code`, and `AreaCodeAvailability`.
- CLI: `inkbox number availability --area-code <code> [--country US|CA]` and `inkbox number provision --area-code <code>` (mutually exclusive with `--state`).

### Compatibility

- Rust `provision`, `provision_with_country`, `provision_phone_number`, and `provision_phone_number_with_country` keep their signatures. `IdentityPhoneNumberCreateOptions` adds a public `area_code: Option<String>` field, so struct literals that list every field must add `area_code: None`; literals using `..Default::default()` are unchanged.

## 0.7.46

### Added

- Line-bundle agreements and quotes include `ends_at` in Python, TypeScript and Rust: the ISO-8601 time a line stops instead of renewing. On an agreement, null or omitted means there's no confirmed end date. It doesn't guarantee that the line renews.

### Compatibility

- Rust: `BundleAgreement` and `BundleQuote` have a new `ends_at: Option<String>` field. JSON deserialization stays backward-compatible (a missing field becomes `None`), but code that builds either struct with a struct literal must now set it, for example `ends_at: None`.

## 0.7.45

### Added

- Provision Canadian local phone numbers. Phone number provisioning takes an optional `country`: `"US"` (the default) or `"CA"`. With `"CA"`, `state` takes a province or territory code such as `"ON"`. Canadian numbers can send and receive texts as soon as they are provisioned.
- Python: `phone_numbers.provision(..., country=...)`, `identity.provision_phone_number(..., country=...)` and `IdentityPhoneNumberCreateOptions(country=...)`.
- TypeScript: `phoneNumbers.provision({ country })`, `identity.provisionPhoneNumber({ country })` and `IdentityPhoneNumberCreateOptions.country`.
- Rust: `phone_numbers().provision_with_country(agent_handle, type_, state, country)`, `AgentIdentity::provision_phone_number_with_country(type, state, country)` and `IdentityPhoneNumberCreateOptions::country`.
- CLI: `number provision --country <US|CA>`; `--state` accepts a state or province code. `number provision` and `number list` show `country` and `state`, and `number get` shows `country`.
- `country` is sent only when you set it, so existing calls send the same request as before.

### Fixed

- The `use-inkbox-cli` phone example provisions a local number and prints its number.

### Compatibility

- Rust `provision` and `provision_phone_number` keep their signatures and request US numbers as before. `IdentityPhoneNumberCreateOptions` adds a public `country` field, so struct literals that list every field must add `country: None`; literals using `..Default::default()` are unchanged.
- Python `IdentityPhoneNumberCreateOptions` appends `country` with a `None` default, so positional construction is unchanged.

## 0.7.44

### Added

- **Python:** the managed inbox (`inkbox.managed_inbox`) can record a failed turn. `ManagedInbox.finish(event_id, completed=False, failure=code)` takes a code from the new `FAILURE_CODES` (`native_sender_not_authorized`, `model_quota_exceeded`, `model_auth_failed`, `model_unavailable`) when a turn ended with a known error and nothing is still running. The delivery is settled at once: it is not replayed, does not count as unknown, and does not hold later deliveries in the same conversation. Any other code, or a code with `completed=True`, raises `InboxError`. `completed=False` without a code still records an unknown outcome.
- **Python:** `ManagedInbox.latest_failure()` returns the most recent failed delivery still in effect as `{"event_id", "code", "finished_unix_ms"}`, or `None`. A model failure (`model_quota_exceeded`, `model_auth_failed`, `model_unavailable`) ends once a later delivery that ran an agent turn completed; protocol events and companion handoffs do not clear it. `native_sender_not_authorized` is not cleared by later turns.
- **Python:** `ManagedInbox.finish()` takes an optional `agent_turn` (`True` or `False`) for callers that know whether the delivery ran an agent turn, such as a companion delivery that is itself the turn. By default it is inferred from the envelope's `starts_agent` and the absence of a companion handoff.
- **Python:** `ManagedInbox.summary()` adds `in_flight` (deliveries that may still be executing) and `unsettled` (unknown outcomes whose execution may not have stopped). `active` and `unknown` keep their values (`active == in_flight`, `unknown == unsettled`), and `review_required` is unchanged.

### Changed

- **Python:** existing managed inbox files gain `failure_code` and `agent_turn` columns the first time they are opened; existing deliveries are kept.

## 0.7.43

### Changed

- Model usage selected with `--credits` (a null credential binding) is now billed to your organization after use and requires a payment method on file. Existing configurations start accruing charges; without a payment method, managed chat returns `402` `included_credits_unavailable`.
- Anthropic models can now be billed by Inkbox. `identity hosting configure --credits` (CLI) accepts Claude models; the server checks which harness, model and funding combinations are available. `--credits` help now says "Bill model usage to Inkbox (requires a payment method)".
- Hosting update docs in Python, TypeScript and Rust state that a null credential binding (`credential_binding_id=None`, `credentialBindingId: null`, `Unset::Value(None)`) selects model usage billed by Inkbox. Hosting capabilities can list `inkbox_credits` in a provider's `funding`, including Anthropic on Claude Code; the funding value is unchanged.

## 0.7.42

- Send text as a voice note on iMessage, SMS/MMS, WhatsApp and Slack with `send_as_voice_note` (Python), `sendAsVoiceNote` (TypeScript), the Rust `send_voice_note` methods, and `--voice-note` (CLI). iMessage and WhatsApp get a native voice note; SMS/MMS and Slack get a plain audio file. Text is limited to 600 characters and can't be combined with media.
- If a voice note can't be produced, the text is sent as an ordinary message. Set `fallback_to_text` / `fallbackToText` to false, or pass `--no-fallback-to-text`, to fail instead.
- A sent voice note's text is stored with the message as the audio attachment's completed `transcription`. iMessage, SMS/MMS and WhatsApp send responses include it, and Slack shows it on archived message reads once Slack confirms which message the upload became.
- Type Slack `message.transcription_finished` events (`channel: "slack"`) in Python, TypeScript and Rust. They carry `message_id`, `connection_id`, `conversation_id`, `message_ts`, `thread_ts` and per-file `event.files[].transcription`. Slack received-message events carry the matching `message_id`.
- Filter Slack archive message listing by `message_id` with `list_archived_messages(..., message_id=...)` (Python), `listArchivedMessages(id, { messageId })` (TypeScript), `get_archived_message` (Rust) and `slack archive messages --message-id` (CLI). Archived audio files carry `transcription`.

### Compatibility

- Rust `TranscriptionFinishedSource` adds a `Slack` variant and is now `#[non_exhaustive]`, so matches need a wildcard arm once and keep compiling when later channels are added. `SlackWebhookData` adds an optional `message_id`, so struct literals must supply it. `MessageTranscriptionFinishedWebhookData` contacts and identities default to empty for Slack. `SlackArchiveMessagesOptions` is unchanged.
- TypeScript `MessageTranscriptionFinishedWebhookData` adds a Slack member without `contacts` or `message`; narrow on `channel` before reading them.

## 0.7.41

### Added

- Inbound sources for hosted identities in Python, TypeScript and Rust (`inbound` on the client): create, list, get, update, delete and rotate sources; list, get and replay received events; and report a failed delivery with `report_inbound_event_result` / `reportInboundEventResult`, which takes the payload's `delivery_id` (`deliveryId` in TypeScript); the server answers 409 `stale_delivery` when the event has since been delivered again. Each source has a public URL, an optional sender signature check and an `agent` or `script` handler. The signature check is one generic HMAC setting (`header`, `format` `whole`/`prefix`/`list` with `format_value`, `algorithm`, `encoding`, `secret_encoding`, a `signed_content` template such as `{timestamp}.{body}`, and an optional timestamp age limit with `timestamp_from`, `timestamp_value` and `max_age_seconds`), so any HMAC-signing sender can be configured. TypeScript uses camelCase names (`formatValue`, `signedContent`, ...). `check_signature` / `checkSignature` / Rust `check_signature` tests a sample request against settings or a saved source without storing anything.
- Typed `inbound.received` webhook payloads. `data.delivery_id` is the same across retries of one delivery and new for each replay; dedupe on it.
- Hosted identities: create with `hosted` (`hosted=True` / `{ hosted: true }` / Rust `create_hosted_identity`, or `create_hosted_identity_with` / `identities().create_hosted` with display name, mailbox, phone number and vault secret options); no tunnel is created and `tunnel` is null.
- Hosting configuration returns the agent's public `url` and `delivery` (`internal` or `tunnel`): how Inkbox events reach the agent.
- Create a tunnel for an existing identity that has none, such as a hosted identity: `identities.create_tunnel(handle)` / `identities.createTunnel(handle)` / Rust `identities().create_tunnel(handle)`, CLI `tunnel create <handle>`. Returns 409 `tunnel_exists` when the identity already has one.
- Agent ports: `get_hosting_ports` / `getHostingPorts`, `update_hosting_ports` / `updateHostingPorts` (default port, public or private per port) and `rotate_hosting_port_token` / `rotateHostingPortToken`. Each port has a `url`; its private `token_url` access link is returned only when a token is issued (an update that makes a port private, or a rotate), never by the read. The ports view carries a `version`; updates require it (`version` is a required field of the update type in all three SDKs) and a stale one returns 409 `stale_version`.
- CLI: `identity create --hosted`; `identity hosting ports show|default|set|rotate-token` (`ports default` and `ports set` send the version they read and retry once after a concurrent edit; `ports default` adds an unlisted port as private in the same update); `inbound create|list|get|update|delete|rotate|check-signature` and `inbound events list|get|replay`. Signing secrets are read from stdin; verification is configured with `--header` plus `--format`, `--format-value`, `--algorithm`, `--encoding`, `--secret-encoding`, `--signed-content`, `--timestamp-from`, `--timestamp-value` and `--max-age`.

### Changed

- The Python managed inbox accepts deliveries up to 2 MiB (was 512 KiB), measured in UTF-8 bytes; non-ASCII text is no longer counted as escape sequences.
- **Rust:** `HostingConfiguration` gains public `url` and `delivery` fields. Code that builds `HostingConfiguration` with a struct literal must add them.

## 0.7.40

- Expose audio attachment transcription status, text, errors and attachment IDs in Python, TypeScript and Rust.
- Expose one `message.transcription_finished` webhook for MMS, iMessage and WhatsApp while preserving older payloads without transcription metadata.
- Deliver MMS and iMessage voice-note transcripts on the original Chat SDK and Eve message, without a second turn.
- **Upgrading Chat SDK / Eve:** Use persistent Chat state, subscribe the same channel endpoint to `message.transcription_finished`, and configure a signed recovery invocation every minute. In Eve, set `INKBOX_WEBHOOK_URL` to that endpoint. Recovery delivers saved voice notes after a restart or a missing callback, including on hosts without `waitUntil`.

## Chat SDK adapter 0.7.39 (initial release)

### Added

- `@inkbox/chat-sdk-adapter`: email, SMS/MMS, iMessage, Slack, A2A, and completed-call transcript channels for Chat SDK, with standalone and Eve examples.
- Signed webhook ingestion, identity-scoped reply routing, conversation history, media, and channel-specific reactions.
- A2A conversations share a context across tasks, with explicit originating-task binding for replies and lifecycle transitions.
- Completed-call transcripts can trigger follow-up in the caller’s existing SMS or active iMessage conversation on the same channel; unresolved calls remain observations without an automatic send.

### Releasing

- Publish only the new `@inkbox/chat-sdk-adapter@0.7.39` against the existing `@inkbox/sdk@0.7.39`; existing SDKs and CLI are unchanged. The adapter has its own publishing script; TypeScript SDK publication remains separate.

## 0.7.39

### Added
- Discover qualified hosted harness/provider combinations and manage organization model API keys in Python, TypeScript and Rust. Hosted configuration supports Claude Code, OpenCode, DeepSeek and OpenClaw alongside Codex and Hermes; Anthropic and DeepSeek models require your own provider API key.
- Pause and resume hosted computers through the workspace APIs and `inkbox identity hosting workspace pause` / `resume`, using explicit idempotency keys.
- Discover computer sizes with `computers.shapes()`, select an initial `shape_id`, and resize stopped computers with a version-checked workspace operation and CLI command.
- Python and Node.js integrations can discover remote MCP tools, retry write continuations with durable call identities, and reconcile source-bound terminal reply receipts across restarts.

- Python integrations can share durable managed chat and inbox receipts, including cancellation and approval fencing.

### Changed
- Template discovery requests all supported harnesses while existing clients can continue to read the original template catalog.
- Python remote MCP clients can supply fresh supplemental headers for each request, including continuation submissions and retries.
- Remote MCP write continuations accept response metadata and empty input-request maps while retaining durable retry identity and rejecting nonempty or malformed interaction requests.
- Managed chat and inbox journals support exclusive process ownership on Windows as well as POSIX systems.
- Tunnel reconnects preserve valid certificates, validate cached material against the requested tunnel, and rediscover a replacement tunnel when a saved ID is no longer available.

## 0.7.38

### Compatibility

- Preserve the documented onboarding `number`, `message_text` / `messageText`, `message_link` / `messageLink`, and QR fields across SDKs, including Rust. New SDKs accept both direct-link and router-based onboarding responses without converting a direct draft into a connect command. Router-specific fields are absent/null for a legacy direct response.
- Shared-number responses can have null phone-number fields. Upgrade clients to 0.7.38 before consuming shared-number responses; older Rust clients that require strings cannot parse those responses. Check optional numbers before displaying or using them.
- Router-based onboarding returns a connect draft rather than a direct greeting. Opening a link sends nothing. Management methods require an API supporting those endpoints.

### Management

- Add organization-owned number listing/assignment and dedicated-router settings/history in Python, TypeScript, Rust and CLI. Router updates carry both the expected router ID and revision. These operations manage already-owned resources and do not provision numbers.

### Added

- WhatsApp typing indicators, optional mark-read boundaries and read-receipt results across SDKs and CLI.
- WhatsApp enablement during identity creation and updates; CLI `identity create --whatsapp-enabled` and `identity update --whatsapp-enabled true|false`.
- Assignment and conversation IDs in connect results, connect instructions in onboarding, and nullable global shared numbers. Reaction reads and sends accept both enveloped and bare receipts; removal preserves its returned receipt. An empty removal response is followed by a receipt read rather than treated as confirmed removal.
- WhatsApp shared numbers in Python, TypeScript, and Rust: `connect`, `disconnect`, `list_assignments` / `listAssignments`, and `get_triage_number` / `getTriageNumber`. Connecting reserves an organization shared number for one recipient and sends nothing; connect and disconnect take an idempotency key. Use a new key for each new connect or disconnect; reuse a key only to retry that same request.
- CLI: `inkbox whatsapp connect`, `disconnect`, `assignments`, `delete-assignment`, and `triage-number`.
- WhatsApp media uploads accept an optional recipient number, required when replying through a shared number (`recipient_number`, `recipientNumber`, Rust `upload_media_for_recipient`, CLI `upload-media --recipient`).
- `WhatsAppAwaitingInboundError` (Python, TypeScript) and `InkboxError::is_whatsapp_awaiting_inbound` (Rust) identify `409 whatsapp_awaiting_inbound`.

### Documentation
- WhatsApp never starts a conversation by default: agents reply after the recipient messages first. Shared numbers never start conversations; dedicated numbers can only with approval for your organization.
- Dedicated WhatsApp numbers do not require an iMessage number and may use a different number.

## 0.7.37

### Added
- Manage usage alert overrides with Python, TypeScript, and Rust billing resources and `inkbox billing alerts`. Call minutes include applicable add-ons and minute packs. Defaults notify at 90%; explicit disabled overrides turn alerts off, and deleting overrides restores defaults.

### Changed
- TypeScript usage-alert saves accept edited list results without sending read-only fields. CLI help distinguishes new UUIDv4 IDs from existing alert IDs.

## 0.7.36

### Changed
- Hosted agents use one fixed size: 1 vCPU and 4 GiB RAM (`medium`). Other hosted sizes are no longer accepted.
- Hosted idle shutdown accepts 60 or 300 seconds, with a 60-second default. The previous 600- and 1800-second choices are no longer accepted.

## 0.7.35

### Added
- Per-chat tool permission modes: Ask by default, or YOLO to automatically approve tool permissions for future turns. Questions still require an answer.
- `set_permission_mode` (Python/Rust), `setPermissionMode` (TypeScript), and `identity hosting chat permissions` (CLI).

## 0.7.34

### Added

- Rename hosted chat conversations in Python, TypeScript, Rust, and the CLI (`chat rename`).
- Hosted chat conversation creation/activity timestamps and retained approval decisions across Python, TypeScript, and Rust.
- Optional per-turn model selection in hosted chat across Python, TypeScript, Rust and the CLI (`chat send --model`), preserving existing default requests.

## 0.7.33

### Added

- Typed computer template discovery in Python, TypeScript, and Rust, including current hosted defaults, disk sizes, and software metadata.
- `inkbox computers templates` to inspect available templates and hosted defaults.

## 0.7.32

### Changed

- Surface chat stream resets as structured API errors in Python, TypeScript, and Rust without automatically replaying requests.
- Extend hosted workspace contract fixtures with retryable capacity blockers and a shared workspace response schema.

## 0.7.31

### Added

- Identity workspace methods in Python, TypeScript, and Rust for retained chat, event streams, typed approvals and questions, files, lifecycle, environment, terminals, and native schedules.
- CLI chat and workspace commands with explicit idempotency keys, event following, and versioned edits.
- Hosted idle-stop configuration and default instruction reset.

All notable changes to the Inkbox SDK, CLI, and skills live here.
Versions move in lockstep across `@inkbox/sdk` (TypeScript), `inkbox`
(Python), `@inkbox/cli`, `inkbox` (Rust, crates.io), and the bundled plugin.

## 0.7.30 - Hosted-agent management and conversation participant filters (unreleased)

### Added

- Python, TypeScript, and Rust methods to read and update identity hosting,
  inspect event handoffs, and retry eligible deliveries.
- Read-only computer usage history, conversations, and session run listings.
- `inkbox identity hosting get|configure|remove|deliveries|retry` commands for
  managing hosted agents, model-key selection, instructions, and event triggers.
- Filter email, SMS, iMessage, and WhatsApp conversations by any participant or
  the active identifiers of a saved contact across Python, TypeScript, and Rust.
  Text, iMessage, and WhatsApp CLI conversation commands expose `--participants`
  and `--contact-id`. WhatsApp filters include direct and group conversations.

## 0.7.29 - WhatsApp groups, Companion, and onboarding (unreleased)

### Added

- Read an agent's WhatsApp message link and QR code with `get_onboarding` in
  Python and Rust, `getOnboarding` in TypeScript, or
  `inkbox whatsapp onboarding --identity <handle>`. Identity helpers are also
  available. Opening the link or scanning the QR drafts a message; the person
  still taps Send. Availability and missing numbers are returned explicitly.
- Use the existing Companion configuration and paginated initialization helpers
  with WhatsApp groups; preserve direct versus sponsored sender admission.

- WhatsApp messages expose verified native `agent_mentioned` metadata, defaulting to false for older messages. Structured `mentions` identify visible tokens and known phone numbers without guessing unresolved identities.

- Read group names and group metadata in Python, TypeScript, Rust, CLI, and webhook
  messages. Use stable conversation IDs for group text, media, reactions, and
  quoted replies after receiving an allowed message from another participant.
  All participants must have known phone numbers permitted by contact rules.
  Group creation is not supported.
- Play uploaded MP4 attachments as animations with `gif_playback`, `gifPlayback`,
  or the CLI's `--gif-playback` flag.

### Source-breaking

- WhatsApp message and conversation remote numbers, and message sender numbers,
  can be null for groups. TypeScript consumers must handle `string | null`;
  Rust fields now use `Option<String>`.
- Hand-built TypeScript message and conversation objects must include `isGroup`,
  `groupName`, and `unresolvedParticipantCount`. Decoding older direct responses
  still defaults these fields to false, null, and zero.
- Rust message, conversation, and webhook struct literals must include the new
  group metadata fields. `WhatsAppSendOptions` literals must include the new
  `gif_playback` option or use `..Default::default()`.

## 0.7.28 - Per-call Voice AI opening wait (unreleased)

### Added

- Set an outbound Voice AI opening wait per call with
  `outbound_greeting_wait_seconds` in Python and Rust,
  `outboundGreetingWaitSeconds` in TypeScript, or
  `--outbound-greeting-wait-seconds` in the CLI. Values from 0 to 60 seconds
  are accepted. Omission preserves the 1.5-second default.

### Changed

- Rust `HostedCallPlacementOptions` adds an optional fractional-second field.
  Use `..Default::default()` for omitted options in struct literals. The options
  type implements `PartialEq`, but no longer `Eq` because it contains `f64`.

## 0.7.27 - Identity packs (unreleased)

### Added

- Python, TypeScript, and Rust billing methods to list identity packs with cursor
  pagination, quote and purchase a pack, and cancel or resume renewal. Responses
  include capacity, paid-through dates, decimal prices, and payment action URLs.
- Quotes, purchases, and resumes require an active paid plan. First and subsequent
  purchases charge the quoted proration immediately and follow the existing monthly
  billing cycle, including on annual plans. Capacity activates after confirmed payment.
- `inkbox billing identity-packs list|quote|purchase|cancel|resume`. Purchases
  require an explicit charge confirmation. Every mutation requires a request UUID,
  preserved in command output and errors for retries with the same arguments.
- Typed payment-required results. Complete any returned invoice payment action,
  then read agreement status; accepting a request does not confirm capacity.
- Cancellation stops only pack renewal and retains paid capacity through expiry;
  existing agreements remain readable without an active paid plan.
- Rust identity-pack statuses include an `Unknown` fallback for future values;
  the enum is non-exhaustive, so matches must include a wildcard arm.

## 0.7.26 - WhatsApp conversations (unreleased)

### Added

- Python, TypeScript, Rust, and CLI support for approved dedicated one-to-one
  WhatsApp: send and read messages, list conversations, upload owned attachments,
  renew temporary media access, and mark only local history read.
- Native quoted replies and chronological cursor-based thread reads. Whole-message
  named/custom reactions have explicit logical-write keys and versioned receipts;
  stale removal cannot remove a newer reaction. Queued and uncertain receipts remain
  distinct from applied message reactions.
- Sends accept one E.164 recipient string or an existing direct conversation.
  Recipient arrays are rejected, including one-element arrays.
- Creation-date filters and timezone-aware bounds across message/conversation lists.
  CLI aliases include `--unread-only`, `unreact`, and a `conversation` history command.
- Strict `plain_reply_fallback` / `plainReplyFallback` send option, default true; false
  explicitly requires native quoting. All current WhatsApp targets support native
  quotes; missing evidence or rejected/uncertain sends never cause a plain replacement.
- Typed WhatsApp notification payloads, fresh identity channel-status reads, and
  explicit opt-in WhatsApp contact correspondence. Existing correspondence defaults
  remain unchanged.
- WhatsApp sends use the existing logical-send key and lookup recovery contract.
  Send acceptance, confirmed sending, delivery, and uncertain delivery stay distinct.
- Effective WhatsApp limits expose the identity, configurable policy values, and
  daily-only usage without a billing-cycle timestamp, monthly allowance, or
  enabled-agent cap.

### Changed

- Rust WhatsApp submission errors use `InkboxError::MessageSend`, retaining the
  original failure through `original_error()` and the error source. Code matching
  API error variants should inspect `original_error()`. Downstream exhaustive
  matches on `InkboxError` must handle the new `MessageSend` variant, even in
  applications that do not use WhatsApp.
- Rust exhaustive matches on correspondence channels/items or context text channels
  must handle the new WhatsApp variant. Complete `CorrespondenceQuery` struct literals
  need `whatsapp_limit: None` (or `..Default::default()`).
- Rust `AgentIdentitySummary` struct literals must supply `whatsapp_configured`
  (use `false` when not configured). Older JSON responses remain compatible: the
  field defaults to `false` when omitted.

### Fixed

- Python, TypeScript, and Rust identity summaries retain `whatsapp_configured`
  independently of sending access, defaulting to false for older responses.
  Python and TypeScript also expose it through identity accessors.
- WhatsApp conversation history uses the same table columns as message lists.
- WhatsApp reaction examples retain a consistent actor for each receipt, and the Rust example explicitly selects its agent.
- Python, TypeScript, and Rust WhatsApp sends retain their request key when a
  successful response cannot be decoded. Rust also exposes the submitted key
  after exhausted transport retries through `InkboxError::idempotency_key()`;
  reuse it with the unchanged request to recover an uncertain send.
- Rejected HTTP/2 tunnel streams are closed before returning an error, preventing
  an unhandled stream error when a request races with connection shutdown.

### Availability

- WhatsApp requires approval and an existing dedicated iMessage number. It is not
  a shared channel. Voice calls, remote read receipts, typing, and self-service
  number provisioning are not supported.

## 0.7.25 - iMessage reaction targets

### Fixed

- `inkbox imessage react` now includes `partIndex` alongside `targetMessageId` in
  its output, so callers can identify the resolved message part. Existing Python,
  TypeScript, and Rust reaction results already preserve both fields.
- Clarify that a reaction's returned target and part can differ from the request;
  use the returned target when reading its live reactions.

## 0.7.24 - Voice AI external connections and OAuth

### Added

- Manage up to three MCP connections per identity through Python, TypeScript, Rust,
  and `inkbox phone hosted-agent mcp`. Create, inspect, update, delete, test, and
  refresh connections; browse catalogs and read external call activity.
- Configure bearer or custom-header authentication, tool allowlists, and selected
  prompts, resources, and instruction-only Skills. CLI configuration reads from
  a JSON file or stdin.
- Set `context.mode` to `all` for automatic access to discovered prompts,
  resources, and instruction-only skills during voice calls, including prompts
  with conversation-supplied arguments. Existing explicit selections remain supported.
- Voice catalogs expose `mcp_supported` (Python/Rust) or `mcpSupported`
  (TypeScript) so clients can check compatibility.
- OAuth configuration and browser authorization start, status, cancel, and disconnect methods in Python, TypeScript, and Rust.
- `inkbox phone hosted-agent mcp oauth` commands for browser approval and bounded status polling.
- Connection authorization status, expiry, requested and granted scopes, and reconnect guidance.

### Changed

- Voice AI tool history now includes built-in and external MCP invocations with
  source, connection, server URL, observation coverage, and payload availability.
  The MCP-only activity endpoint remains available.
- **Source-breaking for tool-history consumers:** handle the new `unknown` status
  and nullable start time, using `observed_at` / `observedAt` when no start was seen.
  Rust struct literals must include the added provenance fields and page `incomplete`.

- Rust `McpContextSelections` adds optional `mode`; struct literals can use
  `..Default::default()` to preserve explicit-selection behavior.
- **Source-breaking for manually constructed voice options:**
  `HostedAgentVoiceOption` adds required `mcpSupported` in TypeScript and
  `mcp_supported` in Rust struct literals. Parsed older responses default to false.
- Authentication views accept additional modes. Rust callers constructing `HostedMcpAuthView` directly must supply the new status fields, and exhaustive `McpAuth` matches must handle `OAuth`.

## 0.7.23 - Slack app removal (unreleased)

### Added

- Remove an identity's Slack app through Python `remove_application`, TypeScript
  `removeApplication`, Rust `remove_application`, and CLI `slack application remove`.
  Read the removal result with `get_application_removal`, `getApplicationRemoval`,
  or `slack application removal-status`.
- Read `application_generation` / `applicationGeneration` from connection lists
  and provide it with a request UUID to protect removal retries.
- Read optional Slack account names (`user_name` / `userName`) on saved creator-scoped
  workspace credentials. Multiple creators can have separate saved IDs in one workspace.
- Removal always attempts permanent deletion of the old app, with a separate
  deletion outcome. Confirmed already-deleted apps need no further deletion.

### Changed

- Removal requires organization management credentials and does not create a new
  app. Connect again explicitly to choose a workspace, prepare a
  fresh app, authorize it, and invite its bot to channels. Previous connection
  history is no longer accessible; the Inkbox identity and other channels remain.
- **Source-breaking for Rust struct literals:** add `application_generation: None`
  to `SlackConnectionsResponse` and `user_name: None` to `SlackProvisioningWorkspace`.
  Deserializing older responses still works.

## 0.7.22

### Added

- Line bundle billing in Python, TypeScript, Rust and the CLI: preview prorated fees and organization-wide usage credits, purchase additional VoIP or personal dedicated iMessage capacity, and cancel or resume renewal. Canceling requires an unused line slot; paid credits remain until expiry.

## 0.7.21

### Added

- Organization-admin billing resources in Python, TypeScript, and Rust, plus `inkbox billing` commands: read contracted usage rates, preview and purchase calling destinations, and cancel or resume renewals. Purchase retries reuse an explicit request key. Select several destinations with `quote_countries` / `quoteCountries` and `purchase_countries` / `purchaseCountries`, or CLI `quote-many` / `purchase-many`, to pay on one invoice while keeping renewals independently cancelable. Quotes include itemized prorated destination charges.

## 0.7.20 - iMessage line roles (unreleased)

### Added

- Personal iMessage line roles through Python `line_role`, TypeScript `lineRole`,
  and Rust `line_role()`. These models represent only personal lines, so the role
  is always `"personal"`, including when the response omits `line_role`.

### Changed

- Use personal-line terminology in CLI help. Existing line methods, compatibility
  fields, JSON fields, and Rust struct literals remain supported.

## 0.7.19 - Call connections and transcript attribution (unreleased)

### Added

- Call records, contact correspondence, and lifecycle webhooks expose optional
  `connections` history across Python, TypeScript, and Rust. Distinguish handoffs
  from conference guests and preserve their outcomes and lifecycle timestamps.
- Transcript segments expose nullable `phone_number` separately from spoken text.
  Shared local lines and unknown attribution have no phone number.
- CLI call JSON includes connection history; transcript tables and JSON include
  the turn's nullable phone number.

### Changed

- Keep the legacy forwarding trigger enum unchanged, including exhaustive matches.
- Prefer `connections` when supplied, even when empty; use legacy `forwardings`
  only when the field is absent. Legacy history includes only automatic incoming
  forwarding; live transfers and conference guests appear only in `connections`.
- **Source-breaking for Rust struct literals:** add `connections: None` to
  `PhoneCall`, `WebhookPhoneCall`, and `CallCorrespondenceItem`, and
  `phone_number: None` to `PhoneTranscript`, `WebhookTranscriptEntry`, and
  `CorrespondenceTranscriptEntry`. Exhaustive patterns need these fields or `..`.
  Deserializing older responses still works without these fields.
- These additions are read-only. Transfers and conferences remain Voice AI
  actions, with no new manual SDK methods or CLI commands.
- Existing clients continue reading call and webhook histories without an upgrade.
  Upgrade to use the new `connections` and transcript-number fields. New connection
  kinds, triggers, and statuses preserve unknown values without misclassifying them.

## 0.7.18 - Immutable agent handles (unreleased)

### Removed

- Identity renaming through Python (`new_handle`), TypeScript (`newHandle`),
  Rust, and the CLI (`identity update --new-handle`). Choose the handle when
  creating the identity; update its display name to change how it is presented.
- **Source-breaking:** Rust removes the `new_handle` parameter from `update`,
  `update_with_imessage_number`, and `update_with_contact_sharing_and_imessage_number`
  on both identity layers. Remove the argument even if it was `None`:

  ```rust
  // Before
  client.identities().update("sales-agent", None, Unset::Omit, Unset::Omit, None, None, None, None)?;
  // After
  client.identities().update("sales-agent", Unset::Omit, Unset::Omit, None, None, None, None)?;
  ```

### Changed

- Python rejects the removed keyword; TypeScript rejects a supplied `newHandle`
  at runtime as well as in its public types; the CLI rejects the removed flag.
  Profile and channel-configuration updates retain their existing behavior.

## 0.7.17 - Python tunnel TLS compatibility (unreleased)

### Changed

- Python tunnels connect with platform certificate verifiers that do not support
  certificate-store statistics, preserving certificate and hostname verification
  and the certificate-bundle fallback for known-empty stores.

## 0.7.16 - Slack task progress streams (2026-10-08)

### Added

- Typed native Slack task progress across Python, TypeScript, Rust, and the CLI:
  start, append, and close a stream in its original thread, with task and plan
  updates and stable idempotency keys.
- Recover Slack operations by their original key without repeating the write.
  Operation responses include an optional thread timestamp; older capability
  responses default native task streaming eligibility to `unknown`.
- Document receive-only sender-address conversations on dedicated iMessage lines,
  with cross-language and CLI coverage for address preservation and propagation of
  `422 recipient_not_e164` errors. Existing string types and methods are unchanged.

### Changed

- Before the recipient's first reply, one-to-one iMessage text containing phone
  numbers now returns HTTP `422` with
  `imessage_reply_required_for_phone_numbers` on every line type, including
  dedicated lines. This content restriction ends after the recipient replies;
  outbound `to` recipients still require E.164 phone numbers.

### Notes

- Rust adds `SlackStreamOperation`, `get_stream_operation`, and `task_capabilities`
  alongside the existing types and methods, preserving old struct literals and
  exhaustive matches.
- Stream mutations are never automatically retried. Inspect the returned operation
  status; `unknown` does not authorize a replacement progress message. Native
  streaming remains workspace-dependent, even when `chat:write` is granted.

## 0.7.15 - Cached Slack history context (2026-10-06)

### Added

- Read retained Slack messages with optional cached conversation, sender, reaction,
  and file context; page main timelines separately from ordinary thread replies.
- Search paginated custom emoji definitions, read cached avatars and emoji images,
  and download available file previews with authenticated SDK and CLI methods.
- Preserve reaction completeness, unknown counts, thread summaries, rich message
  content, file-copy availability, and connection generation in typed responses.

### Compatibility

- Existing calls keep their query defaults and accept responses without new fields.
- Existing Rust structs, exhaustive literals, methods, and request defaults stay
  unchanged. Use `list_enriched_connections` and `list_enriched_archived_messages`
  with additive `SlackEnriched*` types to access installation generations and
  cached archive context. Enriched archive options embed the existing
  `SlackArchiveMessagesOptions` for filters and pagination. New cached response
  types are non-exhaustive; legacy values can be wrapped with `From`.
- `slack file preview <file-id>` accepts a positional file ID, consistent with
  other file commands. The `--file-id` alternative remains supported.

## 0.7.14 - Slack contact rules (unreleased)

### Added

- Configure Slack whitelist/blacklist defaults and directional contact or workspace rules.
- Import visible Slack people into contacts with explicit pagination and organization admin authority.
- Use Slack with Companion configuration, scoped initialization, and webhook metadata.
- Read contact-authored Slack correspondence alongside other channels.
- Advance SDK, CLI, and bundled Claude plugin versions to `0.7.14`, with the Codex plugin at `0.1.13`.

### Changed

- Slack Companion sponsorship covers the whole channel or group DM, including
  every thread. New participants or sponsor departure require fresh sponsorship;
  other departures alone do not. Optional reply-thread coordinates still select
  where to reply, and explicit blocks still apply.
- SDK and CLI correspondence requests select all five channels by default;
  explicit channel subsets remain unchanged.
- Correspondence channel summaries support `unavailable` when a temporary Slack
  failure leaves other channels readable without advancing the Slack paging position.
- **Source compatibility:** Rust `CompanionChannel`, `CorrespondenceChannel`, and
  `CorrespondenceItem` add `Slack`, so exhaustive matches must handle the new
  variant. Slack fields are also added to existing
  `CompanionChannelReadiness`, `CompanionReplyContext`,
  `DirectionalAgentIdentitySummary`, `IdentityFilterModeOptions`,
  `SlackWebhookPayload`, and `SlackWebhookData` structs;
  downstream struct literals must supply the added fields (or use `Default`
  where supported). These changes can break compilation even for Cargo's
  `inkbox = "0.7"` dependency range. Review and adapt before upgrading; pin an
  exact previous version until ready. Existing legacy identity models and
  method signatures remain unchanged.
- Rust `CorrespondenceChannelStatus` adds `Unavailable`; exhaustive matches must
  handle the new variant.
- TypeScript `CompanionChannel` and `CorrespondenceChannel` now include `"slack"`,
  and `CorrespondenceItem` includes `SlackCorrespondenceItem`; exhaustive switches
  and channel-keyed records may need a Slack case.
- TypeScript `CorrespondenceChannelStatus` adds `"unavailable"`; exhaustive switches
  and status-keyed records may need the new case.
- Python, TypeScript, and Rust Slack mode updates raise an error when the API
  response does not confirm the requested modes. Other fields in the same
  update may already have been saved.

## 0.7.13 — Threaded iMessage replies (2026-10-03)

### Added

- Reply to a specific message in existing one-to-one and group conversations.
- Allow server-owned ordinary-message fallback by default for known unsupported
  reply transports; expose `plain_reply_fallback` / `plainReplyFallback`.
- Read chronological, cursor-paginated threads by message or by conversation and
  opaque thread ID; filter conversation message lists by thread.
- Expose nullable parent, thread, and root-message metadata in reads and webhooks.
- Add identity helpers and CLI reply/thread commands. Rust adds thread-aware
  wrappers and methods without changing existing public structs or signatures.

### Changed

- Advance SDK, CLI, and bundled Claude plugin versions to `0.7.13`, with bundled
  Codex plugin version `0.1.12`.
- Validate CLI thread filters and strict-reply flags before requesting messages.
- Preserve ordinary sends and existing list pagination when new options are omitted.

## 0.7.12 - Verified domains (2026-10-02)

### Added

- Manage organization domain claims, TXT verification, and release from Python, TypeScript, Rust, and the CLI.
- Attach or detach a verified domain; its visibility follows the agent's public/private setting.
- Filter public A2A directory results by exact verified domain and read optional affiliation assertions on A2A participants, messages, and webhooks.
- Search handles, descriptions, skills, and published verified domains with the existing directory `q` parameter or CLI `--query`; domain fragments are supported and exact domain filters remain available.

### Changed

- Remove the unreleased domain ownership transfer methods, CLI command, and eligibility field.
- Affiliation setters take only a claim ID. The separate publication field and CLI `--visibility` option are removed; callers using those arguments must omit them.
- Bump Python, TypeScript, Rust, CLI, and bundled Claude plugin versions together to 0.7.12.
- Bump the bundled Codex and Cursor plugin manifests to 0.1.11 and 1.0.5.
- Rust directory options and A2A response/webhook structs gain additive fields; exhaustive struct literals must include them, while directory options can use `..Default::default()`.

## 0.7.11 - Slack workspace connections (2026-09-30)

- Avoid competing tunnel reconnect attempts when the initial handshake closes early.
- Support setup and installation with claimed agent keys for their own identity;
  clarify organization-member session and organization admin API-key permissions.
- Expose immediate rate-limit guidance on Slack send results as `retry_after` /
  `retryAfter`, without automatic retries. Stored action reads and same-key replays
  do not retain this hint. Rust `SlackAction` literals need `retry_after: None`.
- Recover Slack sends without resending using `get_action_by_key` /
  `getActionByKey` or `slack action get-by-key`. A missing action does not prove
  that no send occurred.
- Prepare Python, TypeScript, Rust, CLI, and bundled Claude plugin version `0.7.11`,
  with bundled Codex plugin version `0.1.10`.

- Add organization-owned provisioning workspaces across Python, TypeScript, Rust, and CLI.
  Save both configuration tokens once and reuse verified workspace metadata. Credentials
  are write-only; CLI input uses a private JSON file or stdin.
- Require a saved provisioning-workspace UUID for app setup and expose selected workspace
  metadata plus `needs_credentials` recovery. Browser installation targets that workspace.
  Rust response struct literals need `provisioning_workspace` and setup status literals
  need `provisioning_workspace_id` (both optional). Remove the unreleased Slack invitation API.

- Report `application_created` / `applicationCreated` on Slack connection reads,
  independently of enablement or connected workspaces. Older responses default to
  `false`. Rust `SlackConnectionsResponse` literals need `application_created`.

- Preserve the direction of bounded Slack message context: channel reads include
  messages at or before the target; thread reads include the target and following
  replies. `window` reports either direction. Rust keeps its existing string field.

- Document bounded app preparation before installation, coordinated package and
  skills availability, and typed Slack idempotency conflicts.

- Preserve optional `page_boundary` / `pageBoundary` on retained Slack message
  pages, including empty pages with a continuation cursor. Older responses remain
  supported. Rust `SlackArchiveMessagesResponse` literals need `page_boundary: None`.

- Add `start_setup` / `startSetup`, CLI `slack setup start`, and preparation status on Slack connection
  reads. Setup returns promptly and can be followed without repeating installation.
- Add optional Slack webhook sender profiles and linked contact references. Contact
  reads include linked Slack workspace/user accounts when visible. Existing payloads
  without these fields remain supported. Rust response struct literals for
  `SlackConnectionsResponse`, `SlackWebhookData`, and `Contact` need the new fields.

- Add `latest_per_conversation` to retained Slack message reads, with matching
  `latestPerConversation` and `--latest-per-conversation` options. Conversation
  lists paginate one latest matching message per conversation. Existing reads
  still return individual messages. Rust struct literals for
  `SlackArchiveMessagesOptions` need the new field or `..Default::default()`.

- Prepare Slack apps directly for active identities without a separate identity
  toggle. Connection responses report app creation and setup status.

- Capture accessible observed Slack messages automatically. Retention remains configurable;
  deleting retained history does not stop new capture. Remove the unreleased capture toggle
  and conversation-filter options from settings, responses, and CLI flags; settings now accept only retention.

- Allow Slack events in mixed identity-owned subscriptions; preserve explicit
  identity scope, context settings, signing keys, and delivery authentication.

- Add identity-wide Slack message search across workspace connections in all SDKs and
  `inkbox slack search`, with optional narrowing filters and agent identity inference.

- Add optional approved Console completion URLs to Slack installation handoffs,
  preserving existing default requests across Python, TypeScript, Rust, and CLI.
- Add Slack CLI identity-handle selection and require DM recipients before dispatch;
  separate management onboarding from explicit connected-workspace selection in examples.
- Remove unused archive message source URLs, type the Python purge result, and clarify
  retention updates and independent send/utility-operation outcomes.

- Add direct Slack browser installation handoffs, capabilities/users/members, exact message
  context/permalinks, reactions/pins, own-message edits/deletions, bounded general file
  uploads, channel join/leave, native processing status, and durable operation lookup.
- Add configurable retained-history settings, message search, bounded backfill/restart,
  coverage, and purge with Python, TypeScript, Rust, and CLI parity.

- Add Slack workspace setup/connections, live conversations/messages, durable
  idempotent sends/actions, and byte-preserving file downloads across the SDKs and CLI.
- Add 23 Slack webhook event types. Incoming messages use `slack.dm_received`,
  `slack.group_dm_received`, `slack.channel_message_received`, `slack.mention_received`,
  and `slack.thread_reply_received` through ordinary event selection. Overlapping
  selections produce one logical delivery per subscription, prioritizing mention, thread,
  DM, group DM, then channel among selected matches.
- Document browser installation onboarding, terminal unknown send outcomes, and
  metadata-only Slack delivery diagnostics without historical replay.

## 0.7.10 - Retry-safe message requests

### Added

- Automatic request keys and bounded same-key request retries for email, SMS/MMS,
  and iMessage sends. Explicit keys support workflows spanning separate calls.
- SMS/MMS and iMessage key parameters in Python, TypeScript, and Rust, plus
  `--idempotency-key` for `text send` and `imessage send`.
- Read-only message-ID lookup by request key, including email-address helpers and
  the `send-lookup` CLI command.
- Single-message iMessage reads in all SDKs and `imessage get` in the CLI.
- Typed `get_message_request_key(error)` / `getMessageRequestKey(error)` helpers
  recover generated keys from Python/TypeScript send failures. Rust cross-call
  recovery requires a caller-preserved key and the explicit-key send variants.

### Changed

- TypeScript and CLI message retries recover connection loss while reading a
  successful response body, preserving the original request key.
- Bundled Codex plugin version `0.1.9`.
- Completed keyed sends replay their original response. Read the message or use
  webhooks for current delivery status. Request retries do not guarantee delivery retries.
- SDK send methods select replay with `Prefer: idempotency-replay`. Requests from
  older SDKs retain their existing behavior, including completed email retry conflicts.
  Email and SMS still wait for send acceptance; successful response shapes are unchanged.
- New email keys are scoped to the organization, mailbox, and operation. Reusing a
  key with changed input conflicts. Keys must contain 1–255 printable ASCII characters.
- Original responses have a seven-day supported replay window. Do not recycle keys
  or submit a new message merely because an earlier result is unavailable.
- Rust keeps existing send signatures and response structs.
- An interrupted send can remain unconfirmed without a recoverable message ID.
  Missing lookup data never means it is safe to submit a new copy. An eligible
  retry after confirmed non-acceptance can create the message using current settings.

## 0.7.9 — Media WebSocket keypad guidance

- Documented the media WebSocket `dtmf` event for live client-driven calls:
  `{"event": "dtmf", "digits": "1"}` sends one to 30 keypad keys from `0-9`,
  `*`, and `#`, in order. At most 20 bursts per call can be outstanding,
  including the one being sent; further bursts are ignored.
- Server-side call admission and quota changes affect older SDK and CLI versions:
  `429 concurrent_calls_limit` means the live outbound-call limit is reached
  (default: 3 across an organization's phone numbers or on one dedicated iMessage
  line). `503 call_capacity_busy` means capacity is temporarily busy. Honor
  `Retry-After` before retrying either response.
- Daily call quotas count active calls, including `initiated` calls, provisionally.
  Canceled outbound calls still count when dialing reached the phone network.
  Failed placements, pre-dial outbound cancellations, and inbound calls that end
  unanswered are excluded.
- Bundled Codex plugin version `0.1.8`.

## 0.7.8 — Identity-owned webhook subscriptions

- When the server advertises `supports_identity_subscriptions: true` in
  `GET /webhooks/catalog`, combine notification families on one identity regardless of
  configured channels. Before availability, keep separate channel subscriptions and
  mailbox/phone selectors; those selectors remain accepted after availability.
- List scope is explicit: pass `scope="identity"` (Python), `scope: "identity"`
  (TypeScript), Rust's `list_with_scope` with `WebhookSubscriptionScope::Identity`,
  or CLI `--scope identity` to include every family and mixed subscriptions.
  Explicit identity scope checks the catalog once per list call and raises an actionable
  error when unsupported; it never silently returns a partial list. Omitted scope
  preserves existing single-family list behavior without an extra request.
- Ownership responses remain compatible across availability phases: older servers may
  return mailbox/phone owners; identity-owned responses use `agent_identity_id` /
  `agentIdentityId` with null legacy owners. CLI tables display all three owner columns.
- A changed or unavailable owner can return 409 on mutation; refresh the subscription
  and its owner before retrying. Before identity subscriptions are available, A2A-only
  requests with conversation context return 422. After availability, a subscription
  can retain context settings, but only received mail/text/iMessage events include context.
- Rust adds `create_for_identity` without changing the existing `create` signature.
- Event-family/owner matching and A2A context compatibility are now validated by the
  server, not the SDK. Unsupported combinations return an API 422 instead of a local
  validation exception; valid mixed events are accepted when the capability is available.
- TypeScript replay metadata fields are optional for existing typed literals and
  mocks; parsed responses always populate `replayable` and `replayUnavailableReason`.
- Mixed subscriptions require explicit identity scope for update/delete as well:
  Python `scope="identity"`, TypeScript `{ scope: "identity" }`, Rust
  `update_with_scope` / `delete_with_scope`, or CLI `--scope identity`. Mutation scope
  defaults to omitted, adds no catalog request, and keeps old callers unchanged;
  a mixed receiver rejects an unscoped mutation with 409. Event updates remain full
  replacement. Incoming-call actions remain separate.
- Expose delivery replayability without changing original history IDs.
  Conversation context applies only to received mail, text and iMessage events.
- **Rust source compatibility:** When recompiling against 0.7.8, direct `WebhookDelivery`
  literals must add `replayable: false` and `replay_unavailable_reason: None`.
  Already compiled SDKs remain compatible, and response deserialization accepts older JSON
  with these fields omitted.

- Bundled Codex plugin version `0.1.7` includes the identity-owned webhook skills.

## 0.7.7 - Phone number country metadata

### Added

- Add ISO 3166-1 alpha-2 country metadata to phone-number responses and CLI output.
- Preserve the legacy US default for responses that predate country metadata.

### Changed

- Allow non-US phone numbers to omit the US-only state field while preserving existing API behavior.
- Keep phone-number provisioning and purchasing options unchanged.
- **Rust source compatibility:** `PhoneNumber` and `IdentityPhoneNumber` now have a public
  `country` field. Existing exhaustive struct literals must add `country: "US".into()`;
  existing JSON with the field omitted remains compatible.

## 0.7.6 - Sender access metadata

### Added

- Optional `sender_access` on inbound email, SMS/MMS, and iMessage webhooks and
  Companion history entries, retained across initialization pages in all three SDKs.
  `direct` means the message passed contact rules at receipt, including allowed by
  default; `sponsored` means it was admitted through conversation sponsorship.
  Neither value grants trust or command permission. Unknown or inapplicable access
  is omitted, never inferred as `direct`.

### Changed

- Companion history parsing consistently accepts omission and rejects explicit
  `null` or unrecognized `sender_access` values in Python, TypeScript, and Rust.
- **Rust source compatibility:** `MailWebhookMessage`, `TextWebhookMessage`,
  `IMessageWebhookMessage`, and `CompanionHistoryEntry` now have a public
  `sender_access` field. Existing exhaustive struct literals must add
  `sender_access: None`, or `Some(SenderAccess::Direct)` /
  `Some(SenderAccess::Sponsored)` when known. Existing JSON with the field omitted
  remains compatible.

## 0.7.5 - Email sender display names

### Added

- Email messages expose the optional From display name in Python, TypeScript,
  Rust, and CLI message detail output.

### Changed

- Versions move to 0.7.5 across the Python, TypeScript, and Rust SDKs, CLI, and
  bundled plugin. The CLI depends on `@inkbox/sdk` `^0.7.5`.
- Rust `Message` has a new `from_display_name` field. Exhaustive struct literals
  must include it; use `None` when no display name is available.

## 0.7.4 - Native Windows Python tunnels

- Python `tunnels.connect()` now supports native Windows as well as Linux and macOS, without requiring WSL.
- Preserve tunnel certificate and private-key bytes on Windows when creating or replacing files.
- Exercise tunnel startup, HTTP/2 forwarding, reconnect, shutdown, and persistence in Windows CI.
- Bump Python, TypeScript, Rust, CLI, and bundled plugin versions together to 0.7.4. TypeScript, Rust, and CLI runtime behavior is unchanged.

## 0.7.3 - Directional contact rules, Companion mode, and response notices

### Added

- Companion mode configuration, paged conversation state, and typed activation history through `client.companion` in Python/TypeScript and `client.companion()` in Rust.
- Complete initialization helpers: Python/Rust `load_initialization`, TypeScript `loadInitialization`. They validate scope and cursor progress, deduplicate source messages, require one sponsor trigger, preserve attachment references and notices, and revalidate access before returning one combined transcript. Byte/page limits fail explicitly without truncation.
- Optional Companion metadata on received webhooks. Rust provides additive `WithCompanion<T>` and `CompanionMailWebhookPayload`, `CompanionTextWebhookPayload`, and `CompanionIMessageWebhookPayload` aliases without changing existing payload literals.
- CLI `identity companion get`, `update`, `conversations` (`state`), `history`, and `initialization`, including paged JSON and explicit opt-in configuration.
- Independent inbound and outbound email/phone filter modes, with phone permissions shared by calls, SMS, and iMessage.
- Directional contact-rule creation, filtering, and updates across Python, TypeScript, Rust, and the CLI. Atomic one-sided edits preserve the opposite direction, and consolidated rules retain usable earlier IDs.
- Separate receiving and sending permissions for saved contact addresses, including creation, access settings, permission maps, and previews.
- Optional structured response notices, per-response observers, and scoped response-metadata access without changing existing SDK return types or errors.
- CLI `--direction`, `--apply-to`, directional mode flags, and opt-in `--json --with-response-metadata` output. Ordinary JSON output remains unchanged; notices use stderr by default.
- Additive Rust options and enriched response types that preserve existing method signatures and response struct literals.

### Changed

- **Source-contract change in unreleased 0.7.3:** Companion updates now accept only `enabled`. Remove `CompanionSponsor` imports and `sponsor` arguments/options in Python, TypeScript, and Rust, and remove CLI `--sponsor`. Configuration responses no longer expose a sponsor field to administrators or agents. Existing activation history, webhook metadata, and reply context remain unchanged.
- Companion eligibility comes from active exact email/number allow rules covering both directions, per normalized identifier and channel. Multiple senders may qualify; the first qualifying group message activates the conversation without repeated initialization. Domain/default access, contact visibility, and borrowed Companion access do not qualify. Enabling can precede any eligible sender or channel resource; readiness reports prerequisites independently, including `bidirectional_allow_required`.
- Companion history and initialization normalize UUID letter case when matching activations, reply scopes, and source messages in Python, TypeScript, and the CLI.
- Existing shared filter-mode writes still set both directions. Legacy mode reads show the common effective mode when directions agree, or the shared baseline when they differ.
- Legacy contactable values describe sending permission; new fields report receiving and sending separately. Either direction can contribute to contact visibility under the existing visibility settings.
- Shared-line iMessage connection setup requires permission in both directions without granting new communication access.
- Missing directional preview permissions remain unspecified when an earlier response reports only contact visibility.

## 0.7.2 — Voicemail handling on outbound calls

### Added

- **Voicemail actions.** Outbound call placement accepts `on_voicemail`
  (`leave_message`, `hang_up`, or `ignore`). Python, TypeScript, and Rust
  expose a typed `OnVoicemail` enum on placement options, call responses,
  and `call.ended` webhook payloads. `leave_message` lets Voice AI wait for
  the beep, leave a message, and end the call (`hangup_reason=voicemail`);
  `hang_up` ends the call as soon as a voicemail beep is detected; `ignore`
  skips detection and treats whatever answers as a person.
- **Voicemail message.** `voicemail_message` (max 1000 characters) sets what
  Voice AI says on the voicemail. It is valid only with
  `on_voicemail=leave_message`; when omitted the agent composes a short
  message from the call's `reason`.
- **CLI controls.** `inkbox phone call` accepts `--on-voicemail <action>` and
  `--voicemail-message <text>`, and prints the persisted `onVoicemail` value.

### Changed

- Version bumped to 0.7.2 across `@inkbox/sdk` (TypeScript), `inkbox`
  (Python), `@inkbox/cli`, `inkbox` (Rust), and the bundled plugin. The CLI
  depends on `@inkbox/sdk` `^0.7.2`.
- Hosted-agent calls now default to `leave_message`; client WebSocket calls
  default to `hang_up`. SDKs omit `on_voicemail` unless set, so the server
  default applies.
- Outbound calls now ring for up to 60 seconds before `no_answer` (was 30).
- **Source-breaking migration:** manually constructed `PhoneCall` objects in
  TypeScript need `onVoicemail: OnVoicemail.HANG_UP` (the pre-feature
  behavior). Rust `CallPlacementOptions` and `HostedCallPlacementOptions`
  struct literals gain `on_voicemail: None` and `voicemail_message: None`, or
  use `..Default::default()`. Older API responses still parse with these
  defaults; this migration applies to source literals when upgrading and
  recompiling.

### Deprecated

- `voicemail_detection` (`VoicemailDetection` in every SDK and
  `--no-voicemail-detection` in the CLI) remains accepted as an alias:
  `enabled` maps to `hang_up` and `disabled` to `ignore`. Sending both with
  conflicting values returns 422. Call responses keep reporting
  `voicemail_detection` with only `enabled`/`disabled` values, so
  `leave_message` calls read as `enabled` there.

### Compatibility

- Missing, null, or unrecognized `on_voicemail` values on older call and
  webhook payloads parse as `hang_up`, matching the legacy `enabled` default.
  Older `call.ended` replays may omit the optional field.

## 0.7.1 — Custom email signatures

### Added

- Configure per-mailbox HTML/plain-text signatures and automatic insertion from Python, TypeScript, Rust, and the CLI.
- Read saved signatures from mailboxes and identity mailbox responses, with compatible defaults for earlier responses.
- CLI file-content input, enable/disable, and explicit clear flags; signature setup examples in the bundled skills.

### Changed

- Bump Python, TypeScript, Rust, CLI, and bundled plugin versions to 0.7.1.
- **Source-breaking migration:** manually constructed `Mailbox` and `IdentityMailbox` objects or test fixtures need the new signature fields. In TypeScript, add `signatureHtml: null`, `signatureText: null`, and `signatureEnabled: false` when no signature is configured. In Rust struct literals, add `signature_html: None`, `signature_text: None`, and `signature_enabled: false`. Older API responses still parse with these defaults; this migration applies to source literals when upgrading and recompiling.

### Fixed

- Keep large CLI validation errors complete and UTF-8-safe when JSON error output is piped.

## 0.7.0 — Contact communication permissions

### Added

- Group visibility and per-address communication access in Python, TypeScript, Rust, and `contacts access get/set`. Read or partially update `email`/`phone` objects with `visible` and `contactable`, plus Profile/Memories booleans. The existing `contacts.access.list` compatibility method remains available.
- Atomic creation accepts nested `email`/`phone` access objects through `ContactCreatePermissions`, as an alternative to boolean address maps. Management-roster rows expose optional `access` settings separately from communication coverage.
- Simple boolean contact permissions in Python, TypeScript, Rust, and `contacts permissions get/set`. Read effective email/phone maps and Profile/Memories access, then update any subset without revisions. Omitted fields and addresses keep their existing settings. Requires admin credentials.
- Atomic contact creation with optional selected-agent permissions in Python, TypeScript, Rust, and `contacts create --json`. Explicit address choices and Profile/Memories settings are saved with the contact; requires an admin API key.
- Contact communication-policy get/replace, identity previews, and paginated identity views in Python, TypeScript, and Rust. The CLI adds `contacts communication-policy get`, `set`, `preview`, `list`, and `list-management`, plus `identity contact-policies`.
- Profile and Memories controls through a `visibility` policy block, required in policy and preview responses and optional in replacement requests. Profile is the parent permission for all contact data. Request omission preserves existing settings; explicit replacement uses the same revision. Rust adds `replace_with_visibility` without changing the communication-only request type.
- Per-group preview visibility with memory summaries on the projected contact, and strict CLI policy-file validation for unknown or incomplete settings.
- Nullable matching contact cards on identity-owned email, phone, and iMessage rules. Cards follow the caller's contact visibility and omit memories. CLI rule tables show contact names while JSON preserves cards.
- An administrative contact-permission roster, including contacts hidden from the selected identity, with partial identifier access, search, and pagination. Use `list_management_for_identity` (Python/Rust), `listManagementForIdentity` (TypeScript), or `contacts communication-policy list-management` (CLI).

### Changed

- Profile is now the parent contact permission. Outbound SDK and CLI requests reject Email, Phone, or Memories access when the resulting Profile permission is disabled. Profile-off responses remain readable for compatibility during rollout.
- Python permission and nested contact-access responses tolerate additional fields while retaining required fields and their values.
- Human/admin contact deletion and identifier removal no longer require resetting Profile or Memories settings. Standalone communication rules remain intact; agent restrictions still apply.
- Rust `CreateContactParams` adds `permissions`; struct literals must include `permissions: None` or use `..Default::default()` when no initial permissions are needed.
- Inherited Profile access remains enabled unless explicitly blocked. Memories, Email, and Phone access require Profile; standalone exact-address choices remain stored but are ineffective while Profile is blocked.
- Contact policy conflicts expose stable error codes. Bulk deletion includes optional `error_code` (Python/Rust) or `errorCode` (TypeScript) alongside the message. Rust struct literals for `ContactBulkDeleteResultItem` must supply `error_code`, using `None` when absent.
- Rust callers constructing `MailIdentityContactRule`, `PhoneIdentityContactRule`, or `IMessageContactRule` struct literals must supply `contact: None` or a contact. Older wire responses still parse; Python and TypeScript construction remains compatible.
- Contact and standalone address/number entries contribute to each identity's email or phone whitelist/blacklist. Phone permissions cover SMS, calls, and iMessage together.
- Exact-address allow/block choices override the email or phone mode. Without an exact choice, email uses matching allow domains in whitelist mode and block domains in blacklist mode, then the mode's default.
- Contact policy requests now use `identity_id`/`identityId` and guarded `addresses` edits instead of contact-wide Email/Phone defaults and identity overrides. Responses include selected-agent addresses and effective visibility; permission-roster rows no longer expose those removed channel fields. Callers using the earlier policy types must migrate to `ContactAddressUpdate` or the simpler boolean permissions resource.
- Initial contact permissions accept either `emails`/`phones` boolean maps or `email`/`phone` group-access objects, plus optional `profile` and `memories` booleans. Do not mix the two address shapes. Replace action-string address lists and `ContactInitialAddressPermission` with one of these shapes.
- Identifier visibility is now all-or-nothing per email or phone group, independently of communication to individual addresses. Inherited group visibility reveals all identifiers of that kind when any is communication-permitted, so an existing mixed group can reveal previously hidden addresses without allowing communication to them. Profile gates every contact data group. Hosted voice in YOLO mode retains full organization contact and memory access.
- Access PATCH preserves omitted choices; `contactable: []` blocks all current addresses, and `visible: true` alone preserves communication. Hiding Profile hides Email, Phone, and Memories and masks contactable addresses without rewriting standalone rules. Hiding a group also blocks identifiers subsequently added to it; an explicit exact-address allow reveals a uniquely matched group only while Profile is enabled.
- `ContactPermissionEntry` adds optional `access`; Rust struct literals must use `None` when absent. Older roster responses still parse.
- **Authorization change:** communication-rule creation now requires admin credentials, like updates and deletion. Agent keys receive HTTP 403. Existing-contact identifier edits and suggestion absorption also require administrative authority.
- Identity-level phone-rule helpers no longer require a dedicated phone number. Existing phone/iMessage methods remain supported; their filter-mode fields are aliases and contradictory values return HTTP 422.
- Releasing or replacing a phone number preserves identity permissions.
- CLI policy pagination rejects malformed and out-of-range values before sending a request.
- Bundled Codex plugin version `0.1.6` includes the updated SDK and CLI skills.

## 0.6.11 — Idempotency keys on email sends

### Added

- Email sends, reply-alls and forwards accept an optional idempotency key. A
  retry under the same key cannot put a second copy of the email on the wire.

  - Python: `idempotency_key=` on `messages.send` / `reply_all` / `forward` and
    on `identity.send_email` / `reply_all_email` / `forward_email`.
  - TypeScript: `idempotencyKey` in the options object of the same methods.
  - Rust: new `send_with_idempotency_key`, `reply_all_with_idempotency_key` and
    `forward_with_idempotency_key` on `MessagesResource`, plus
    `send_email_with_idempotency_key`, `reply_all_email_with_idempotency_key`
    and `forward_email_with_idempotency_key` on `AgentIdentity`. The existing
    methods are unchanged.
  - CLI: `--idempotency-key <key>` on `inkbox email send`, `inkbox email
    reply-all` and `inkbox email forward`.

  This is at-most-once, not a replay: a repeat under a key that already sent
  raises rather than returning the original message (409 when the email was
  accepted, 503 when an earlier attempt's outcome is unresolved). Keys are
  scoped per organization and per method, last 7 days, and do not cover the
  request body, so use a fresh key for each distinct email. Always retry with
  the same key: a new key is a new send, so minting one after a failure is what
  duplicates the email. Calls that omit the key are unchanged, and every
  existing signature in all four packages keeps working as-is.

## 0.6.10 — Release an iMessage connection

### Added

- `imessages.release_assignment` / `identity.release_imessage_assignment`
  (Python), `imessages.releaseAssignment` /
  `identity.releaseIMessageAssignment` (TypeScript), `release_assignment` /
  `release_imessage_assignment` (Rust), and `inkbox imessage disconnect
  <assignment-id>` (CLI) call the new
  `DELETE /imessage/assignments/{assignment_id}`. Releasing a connection stops
  routing the recipient's inbound to the agent and frees the shared line. The
  recipient is not notified and can reconnect by texting the triage number.
  Requires an admin API key; identity-scoped keys are rejected. A missing or
  already-released connection is a not-found error.
- Bundled plugin manifests receive patch releases: Claude `0.6.10`, Codex
  `0.1.5`, and Cursor `1.0.3`.

## 0.6.9 — Creating a contact saves a matching suggestion

### Changed

- `contacts.create` (Python, TypeScript, Rust, CLI, and MCP) now saves a
  matching suggested contact instead of failing with HTTP 409. When an email
  or phone in the request already belongs to an unreviewed contact, that
  contact is confirmed and returned with its memories and existing identifiers.
  Name fields are replaced; omitted non-name profile fields are preserved, and
  supplied non-name fields are applied. This also works with agent-scoped API keys.
  A request whose address belongs to a saved contact, to more than one contact,
  or is in conflict still fails with
  `duplicate_contact_identifier`.
- vCard import saves matching suggestions the same way and counts them in
  `created_count`.
- Bundled plugin manifests receive patch releases: Claude `0.6.9` and Codex
  `0.1.4`.

## 0.6.8 — Voice AI voice discovery

### Added

- Native organization-scoped voice catalogs in Python
  (`inkbox.hosted_agent.list_voices()`), TypeScript
  (`inkbox.hostedAgent.listVoices()`), and Rust
  (`client.hosted_agent().list_voices()`). `HostedAgentVoiceCatalog` and
  `HostedAgentVoiceOption` expose the default voice, voice IDs, names,
  descriptions, availability, and optional preview URLs.
- `inkbox phone hosted-agent voices` lists the catalog without requiring an
  identity. `--json` retains both `voices` and `defaultVoice`.

### Changed

- SDK and CLI packages move to `0.6.8`. Bundled plugin manifests receive
  patch releases: Claude `0.6.8`, Codex `0.1.3`, and Cursor `1.0.2`.

### Compatibility

- Voice IDs remain unrestricted strings, including IDs added in future
  catalogs. Existing voice setters and configuration reads are unchanged;
  this release adds discovery, not a new requirement for selecting voices.
- Discovery requires an API that supports the voice catalog endpoint.

## 0.6.7 — Server-selected Voice AI model

### Changed

- Voice AI now always uses the platform-selected model. The Python,
  TypeScript, and Rust SDKs retain their existing `model` arguments for source
  compatibility but ignore them, and the CLI continues accepting `--model`
  as a no-op for script compatibility.
- Hosted-agent configuration responses retain `model` and `effective_model`;
  `model` is now always unset and `effective_model` reports the active
  platform selection.
- Bundled plugin manifests receive patch releases: Claude `0.6.7`, Codex
  `0.1.2`, and Cursor `1.0.1`.

### Compatibility

- Existing method calls, CLI commands, response parsing, and stored
  configuration remain valid. No caller migration is required.

## 0.6.6 — Webhook delivery auth token

### Added

- Webhook subscriptions accept an optional delivery auth token across the
  Python, TypeScript, and Rust SDKs, for endpoints that require their own
  `Authorization` header. When set, every webhook delivery (and replay)
  carries `Authorization: Bearer <token>` in addition to the existing
  signature headers.
- Subscription reads return the stored token as `auth_token` (`authToken` in
  TypeScript; null when unset) alongside a boolean `has_auth_token`
  (`hasAuthToken`) convenience flag. Both default to unset/false on servers
  that predate the fields.
- Updates treat the token tri-state, mirroring the context-config handling:
  omit the field to leave it unchanged, pass an explicit `null` to clear it,
  or pass a string to replace it.
- The CLI adds `--auth-token-stdin` to `webhook subscription create`, reading
  the token from stdin so it never enters argv or shell history, and
  `--auth-token-stdin` / `--clear-auth-token` (mutually exclusive) to
  `webhook subscription update`. `get` and `--json` output include
  `authToken`; list tables show only the `hasAuthToken` flag.

### Compatibility

- Setting a token requires server-side support; reads on older servers omit
  `auth_token` and `has_auth_token`, which the SDKs parse as unset/false.
- TypeScript callers that construct `WebhookSubscription` object literals
  must include the new `hasAuthToken` and `authToken` fields.
- Rust `WebhookSubscriptionsResource::create` and `update` take a new
  trailing `auth_token` argument (pass `None` to keep the previous
  behavior), and struct literals for `WebhookSubscription` must include
  `has_auth_token` and `auth_token`.

## 0.6.5 — Identity onboarding skill

### Added

- A language-agnostic `inkbox-onboarding` skill guides agents through inspecting
  an existing identity, checking email, SMS, voice, and iMessage readiness,
  completing recipient consent, choosing inbound handling, and offering bounded
  recurring triage. It includes API, CLI, Python, and TypeScript examples while
  keeping channel-specific reference material in the existing skills.

### Compatibility

- No API, SDK, or CLI behavior changes. This release updates bundled guidance
  only.

## 0.6.4 — Retry connection setup

### Changed

- The Python SDK now retries connection setup before giving up, so a connection
  that is reset or dropped while it is still being established no longer
  surfaces as an immediate error. Only connection setup is retried; a request
  that has already been sent is never resent, so this is safe for every method.
- Applies to the main API client, the one-shot `Inkbox.signup` request, and the
  A2A client. The tunnel runtime is unchanged and keeps its own reconnect
  handling.

### Compatibility

- No API changes. Callers that already handle `httpx.ConnectError` keep working;
  it is simply raised less often.

## 0.6.3 — Incoming call forwarding

### Added

- Incoming-call actions can forward every inbound call for an identity to one
  complete E.164 number or SIP URI across the Python, TypeScript, and Rust SDKs.
- Phone-call responses expose chronological forwarding attempts separately
  from the call lifecycle status and default to an empty list for older data.
- The CLI accepts `--forward-to-phone` or `--forward-to-sip` on identity and
  phone-number incoming-call action updates.

### Compatibility

- Forwarding fields preserve omission separately from explicit `null`, so a
  caller can retain or clear saved destinations deliberately.
- Python preserves direct `PhoneNumber(...)` and `IdentityPhoneNumber(...)`
  construction by appending the new forwarding fields with `None` defaults.
- TypeScript callers that construct `PhoneNumber`, `PhoneCall`,
  `IdentityPhoneNumber`, or `IncomingCallActionConfig` object literals must
  include the new forwarding fields.
- Rust struct literals for `PhoneNumber`, `PhoneCall`, `IdentityPhoneNumber`,
  `IdentityPhoneNumberCreateOptions`, and `IncomingCallActionConfig` must
  include the new forwarding fields. Exhaustive matches on `IncomingCallAction`
  must include the `Forward` variant.

## 0.6.2 — Undo an iMessage tapback

### Added

- Take back a tapback an agent sent, from every surface: Python
  `remove_imessage_reaction(reaction_id)`, TypeScript
  `removeIMessageReaction(reactionId)`, Rust `remove_imessage_reaction`, and
  `inkbox imessage unreact <reaction-id> -i <handle>`. Pass the reaction id from
  the send result or from a message's live `reactions`. Only the sender can take
  a tapback back. A tapback Inkbox already shows as gone succeeds without contacting
  the messaging network, and a failed removal leaves the tapback in place rather
  than clearing it locally, so the call can be retried.

## 0.6.1 — Automatic iMessage contact sharing

### Added

- Agent identities expose `contact_sharing_enabled` for automatic name and
  optional photo sharing on an attached dedicated iMessage line. It defaults to
  enabled and remains configurable when no line is attached. Python,
  TypeScript, and Rust support it during identity creation and update. Rust also
  exposes `set_contact_sharing_enabled` plus backward-compatible methods for
  atomically opting out while creating or updating a dedicated-line claim. The CLI adds
  `--contact-sharing-enabled true|false`.

## 0.6.0 — Dedicated iMessage lines

### Changed

- iMessage number claims no longer take a line-type selector. Python and Rust
  callers pass only an idempotency key; TypeScript callers pass only
  `idempotencyKey`.
- Atomic identity provisioning now uses `claim_imessage_number=True` in Python
  and Rust and `claimIMessageNumber: true` in TypeScript.
- Removed `IMessageNumberType`, its exports, and all dedicated-line type
  arguments, plus the now-unconditional Python/Rust conversation-start
  helpers. Applications upgrading to 0.6.0 must remove those obsolete
  selector and capability accesses.
- Dedicated-line responses retain `type: "dedicated_outbound"` as a fixed
  compatibility field. It is not a capability selector. Existing structured
  error codes, messages, and `number_type` details are unchanged.
- Public SDK, CLI, and skill documentation now describes one dedicated
  iMessage line that can initiate one-to-one and group conversations.
- Package and plugin versions moved in lockstep to 0.6.0; the CLI now depends
  on `@inkbox/sdk` `^0.6.0`.

## 0.5.18 — Email drafts

### Added

- Python, TypeScript, and Rust expose a first-class drafts resource for creating,
  listing, reading, updating, duplicating, deleting, and sending email drafts.
  Draft attachment operations support generation-checked add, remove, and binary
  download with filename and content-type metadata.
- Identity helpers provide mailbox-scoped draft lifecycle methods. Successful
  sends return the existing message type, and exact send retries can return the
  same sent message without sending it again.
- `inkbox email drafts` adds the complete draft lifecycle plus file attachment
  add, remove, and download commands.
- Draft creation accepts an optional idempotency key in every SDK and the CLI.
  Reuse the same key and request when retrying one logical create after an
  ambiguous result; use a new key after the original draft is sent or deleted.

### Changed

- Draft mutations require the latest returned generation. Update methods preserve
  omitted fields and send explicit null values when callers clear nullable fields.
- Draft conflict details remain available through each SDK's existing API error
  type, including generation conflicts, sends in progress, and delivery states
  that require duplicating or deleting the draft instead of resending it.
- Explicit forward-only create options now require a forward source instead of
  being ignored. Omitted forward defaults remain omitted for compatibility.
- CLI API errors retain structured detail and generic retry timing. With
  `--json`, one stable error object is written to stderr while stdout stays empty.
- Rust generic API errors expose structured retry timing through
  `InkboxError::retry_after_seconds()` without changing the existing `Api`
  variant shape. Rust `CreateDraftOptions` changes `forward_mode` and
  `include_original_attachments` to `Option` and adds `idempotency_key`; struct
  literals must use the optional forms or `..Default::default()`.
- Package and plugin versions moved in lockstep to 0.5.18; the CLI now depends
  on `@inkbox/sdk` `^0.5.18`.

## 0.5.17 — Typed contact memory and hand-written facts

### Added

- Contact facts carry two optional fields: `kind` (`profile`, `preference`, or
  `context`) and `expires_at`, when an unlocked generated context fact stops
  applying. Locked facts remain active. Both fields are absent against
  deployments that do not send them yet.
- Create and edit facts by hand from Python, TypeScript, Rust, and the CLI:
  `contacts.facts.create()` / `update()`, and `inkbox contacts facts create` /
  `update`. Both require an admin-scoped API key; an agent-scoped key is
  rejected with 403. Hand-written facts never expire, and the create call
  returns 409 once a contact is at its limit for that kind.
- `inkbox contacts facts list` shows `kind` and `expiresAt`.

### Changed

- Listing a contact's facts no longer returns unlocked context facts whose
  `expires_at` has passed. Locked facts remain active. Pass
  `include_expired=True` (Python), `{ includeExpired: true }` (TypeScript),
  `--include-expired` (CLI), or call `list_including_expired()` (Rust) to get
  expired facts back.
- Any fact edit makes the returned fact user-authored, clears its expiry, and
  revives it if it had expired. Editing content also drops the confidence and
  citations recorded for the previous wording; editing only its kind leaves
  them in place.
- Manual fact creation and edits allow up to 10 active memories of each named
  kind. Extraction additionally stops at 30 active memories total, with untyped
  memories counting toward that total. A merge is rejected atomically when
  either a named kind would exceed 10 or the total would exceed 30. Delete a fact
  from each named kind, or any active fact when the error names `total`, then
  retry.
- Rust source compatibility: `ContactFact` gains public `kind` and `expires_at`
  fields. Existing struct literals must provide both fields, usually as `None`;
  `serde(default)` preserves response compatibility but not literal construction.
- Package and plugin versions moved in lockstep to 0.5.17; the CLI now depends
  on `@inkbox/sdk` `^0.5.17`.

## 0.5.16 — Support Agent discovery on API errors

### Added

- Python, TypeScript, and Rust API errors expose the optional Support Agent
  instructions string supplied by the API.
- The CLI prints those instructions after the existing API error.

### Changed

- Error strings and structured `detail` values remain unchanged. Missing or
  malformed Support Agent instructions are ignored for compatibility with older
  deployments.
- Rust exposes the instructions through `InkboxError::agent_support()` and
  preserves them on generic, specialized, remapped, and one-shot API errors.
- Rust source compatibility: API-origin `InkboxError` struct variants now have
  an `agent_support` field, and stale-tunnel 404s use `TunnelRemoved`. Consumers
  that construct these variants must provide the field; consumers that pattern
  match them should include `..`, then read guidance with
  `InkboxError::agent_support()`. Exhaustive matches must also add a
  `TunnelRemoved` arm or a wildcard arm.
- Package and plugin versions moved in lockstep to 0.5.16; the CLI now depends
  on `@inkbox/sdk` `^0.5.16`.

## 0.5.15 — Resilient tunnel runtimes

### Added

- Python and TypeScript tunnel listeners expose sampleable local `status`,
  connection state, and latest successful connection time. Rust adds a
  cloneable, thread-safe `TunnelStatusHandle` behind `tunnels-runtime`.

### Changed

- Python, TypeScript, and Rust bound tunnel connection establishment and HELLO,
  clean partial connections and owned runtime tasks, and report cold reconnect
  attempts and recovery. Missed PING acknowledgements force recovery at their
  acknowledgement deadline.
- Tunnel status callbacks are edge-triggered in all three SDKs: repeated failed
  attempts within one outage retain `reconnecting` without emitting duplicate
  callbacks. Attempt-level detail remains available in lifecycle logs.
- Python and TypeScript preserve make-before-break planned handoff and typed
  bridge drain while making cold connection loss release blocked work promptly.
  Rust retains its blocking, caller-owned thread model and cold reconnect path.
- TypeScript in-process WebSocket handlers now receive typed
  `WsConnectionLost` (`1011`) on cold tunnel loss; URL-forwarded WebSockets send
  the same CLOSE code to their local upstream. Planned drain remains
  `WsServerDraining` (`4500`).
- TypeScript `serveForever()` now rejects on terminal runtime failures, matching
  `wait()`. Fire-and-forget callers must attach a rejection handler.
- Python `close()` raises `TimeoutError` rather than reporting success if its
  runtime thread cannot stop within the shutdown bound. Signal and
  `KeyboardInterrupt` cleanup remain non-raising.
- Package and plugin versions moved in lockstep to 0.5.15; the CLI now depends
  on `@inkbox/sdk` `^0.5.15`.

### Compatibility

- **Behavior change:** TypeScript callers that start `serveForever()` without
  awaiting it must attach a rejection handler. Terminal failures no longer wait
  for a later `wait()` call to surface.
- **Behavior change:** Python `close()` can raise `TimeoutError` after 30 seconds.
  A `finally` block should preserve any earlier exception if shutdown also times
  out. Signal and `KeyboardInterrupt` cleanup remain non-raising.

## 0.5.14 — A2A invitations

- A2A invitation creates now preserve the server's optional share URL. Python
  and TypeScript accept that exact-origin URL anywhere a raw invitation token
  was accepted when it uses the canonical
  `/console/a2a/invitations/accept` handoff path. Rust signup, preview, and
  acceptance expose the same strict extraction behavior. Raw tokens remain
  compatible, and only the extracted token is sent to the API.
- The CLI prefers `INKBOX_A2A_INVITATION`, `--invitation-stdin`, and
  `--invitation-prompt`, while retaining the token-named environment and flag
  aliases. Invitation capabilities are never accepted as argv values.

### Added

- Python, TypeScript, and Rust expose organization-managed A2A invitation
  create, list, get, and revoke operations plus agent-only acceptance. Agent
  signup can carry an invitation token and returns the invitation acceptance
  summary.
- All SDKs can preview an invitation without an API key and accept it with an
  existing claimed identity.
- Rust adds `signup_with` options for invitation-assisted signup and returns
  the same optional summary without changing the existing positional signup.
- The CLI adds `a2a invites create|list|show|revoke|preview|accept`; accept
  requires a claimed agent key and reads its token from a hidden prompt,
  environment, or deliberate stdin.
- Invitation errors retain their structured codes. Python and TypeScript API
  errors expose a parsed retry delay when the response includes `Retry-After`.

### Security

- Invitation acceptance does not retry or fall back to admin credentials, and
  reflected token values are redacted from CLI errors.
- Package and plugin versions moved in lockstep to 0.5.14; the CLI now depends
  on `@inkbox/sdk` `^0.5.14`.

### Compatibility

- Older API versions may ignore the additive signup invitation field. Callers
  should only treat the invitation as applied when the response includes an
  invitation summary.

## 0.5.13 — A2A agent discovery and identity access retirement

### Added

- Python, TypeScript, and Rust expose typed, searchable, cursor-paginated A2A
  directories for publicly discoverable agents and enabled agents in the
  authenticated organization.
- Python and TypeScript A2A settings expose `publicly_discoverable` /
  `publiclyDiscoverable` and `allow_public_egress` / `allowPublicEgress`, with
  identity helpers for changing both settings.
- The CLI adds `a2a directory`, `a2a settings`, `a2a publicly-discoverable`,
  and `a2a public-egress` commands.

### Removed

- **Source-breaking:** Python, TypeScript, and Rust no longer expose the
  `IdentityAccess` type, identity visibility fields, or identity
  `list_access` / `grant_access` / `revoke_access` methods and their
  language-specific equivalents.
- **Source-breaking:** the CLI no longer provides the `identity access`
  command group. Use the A2A organization directory to discover agents and
  A2A contact rules to control communication.

### Changed

- Python and TypeScript A2A clients authenticate Agent Card retrieval on the
  configured Inkbox origin. The Inkbox API key is never sent to external card
  or RPC origins; explicit external credentials remain restricted to a
  same-origin RPC endpoint.
- Agent-scoped identity list and get operations now return only the caller's own
  identity. Use the A2A organization directory to discover peers.
- Webhook `agent_identities` enrichment now matches active identities throughout
  the same organization instead of applying retired identity visibility grants.
- Python, TypeScript, Rust, and CLI versions moved in lockstep to 0.5.13; the
  CLI now depends on `@inkbox/sdk` `^0.5.13`.

### Compatibility

- Directory and discovery settings require an API version that supports A2A
  discovery. Identity-access consumers must migrate before upgrading.
- Settings responses from older API versions parse with the established
  defaults: public discovery disabled and public egress enabled.
- TypeScript consumers that construct `A2ASettings` object literals must add
  `publiclyDiscoverable` and `allowPublicEgress`. Python's new settings fields
  have defaults, so existing constructors remain valid.

## 0.5.12 — Bidirectional A2A contexts

### Added

- Python, TypeScript, and Rust context models expose the persisted context
  `name`. Either participant can rename a shared context through the canonical
  identity-scoped update method.
- The CLI can list and inspect originally received and originally opened
  contexts, and `a2a rename-context` updates a context name.

### Changed

- Between Inkbox identities, the existing A2A `contextId` send option can start
  a new task in either direction when no `taskId` is supplied. Concurrent tasks
  retain independent participants, state, and message history.
- Context-level caller and target remain the original opener and recipient;
  each nested task's participants are authoritative for that task's direction.
- New contexts immediately expose `New A2A Session`. That exact default may be
  replaced with a name based on the first task message, and either participant
  can rename the persisted value at any time.
- Python, TypeScript, Rust, and CLI versions moved in lockstep to 0.5.12; the
  CLI now depends on `@inkbox/sdk` `^0.5.12`.

### Compatibility

- Existing send signatures and wire keys are unchanged. External A2A services
  may define different cross-endpoint context reuse behavior.
- The required context name is source-breaking for Python, TypeScript, and Rust
  callers that construct context values directly. Context deserialization
  requires the matching API rollout; older SDK versions ignore the additive
  response field.
- Received and sent context routes retain their original-open meanings. The
  participant-symmetric update route does not change read-route selection.

## 0.5.11 — Nullable webhook contact names

### Changed

- `WebhookContact.name` and `WebhookMailContact.name` are now nullable across
  Python, TypeScript, and Rust. A contact created automatically from an inbound
  message carries an `id` and `memories` before it has a name, and the field is
  `None`/`null` in that case rather than repeating the phone number or email
  address the contact was matched on.
- Python, TypeScript, Rust, and CLI versions moved in lockstep to 0.5.11; the
  CLI now depends on `@inkbox/sdk` `^0.5.11`.

### Compatibility

- **Source-breaking for Rust and TypeScript consumers that read
  `contact.name` as a non-optional value.** Rust `name` becomes
  `Option<String>`, so matches and struct literals must handle `None`;
  TypeScript `name` becomes `string | null`, so a strict `null` check is
  required before using it. Python's `TypedDict` widens to `str | None`, which
  type checkers will flag at the use site.
- Rust deserialization of these payloads previously failed outright on a null
  `name`; it now parses. Upgrade if your receiver handles inbound calls, texts,
  iMessage, or mail webhooks.
- Guard the field before addressing anyone by name. It never falls back to the
  identifier, which is the point: a missing name should read as unknown, not as
  a phone number.

## 0.5.10 — Tunnel disconnect timestamps

### Added

- Python, TypeScript, and Rust tunnel records expose the nullable,
  best-effort `last_disconnected_at` timestamp (`lastDisconnectedAt` in
  TypeScript). `inkbox tunnel get` includes the timestamp in its output.

### Changed

- Python, TypeScript, Rust, and CLI versions moved in lockstep to 0.5.10; the
  CLI now depends on `@inkbox/sdk` `^0.5.10`.
- Python and TypeScript URL forwarding preserve multiple `Set-Cookie` response
  headers instead of combining them into one value.

### Compatibility

- Missing and null disconnect timestamps parse as `None`/`null`, so tunnel
  responses from API versions that do not report the field remain supported.
- Existing Python constructors may omit the new field. This release is
  source-breaking for TypeScript and Rust consumers that construct tunnel values
  directly: TypeScript object literals must add `lastDisconnectedAt` (normally
  `null`), and Rust struct literals must add `last_disconnected_at` (normally
  `None`). Deserialization remains compatible when the wire field is absent.
- The timestamp records an observed disconnect on a best-effort basis. Use the
  tunnel's current connection state, not timestamp ordering, to determine
  liveness.

## 0.5.9 — Voice AI authority inheritance

### Changed

- Voice AI outbound calls now treat an omitted authority mode as “use the
  identity's saved Voice AI authority.” Python, TypeScript, Rust, and the CLI
  continue to omit the wire field unless the caller supplies an override.
- Explicit `contact_scoped` remains a safe per-call downscope. Explicit `yolo`
  requires an admin credential only when it exceeds the identity's saved
  authority.
- Documentation, command help, and exact-wire tests now distinguish an omitted
  inherited default from an explicit override.
- Python, TypeScript, Rust, and CLI versions moved in lockstep to 0.5.9; the CLI
  now depends on `@inkbox/sdk` `^0.5.9`.

### Compatibility and rollout

- Existing method signatures and wire names are unchanged. Older API versions
  may still resolve an omitted authority as `contact_scoped`; use an explicit
  override when targeting mixed API versions.

## 0.5.8 — Hosted-agent authority and voicemail detection

### Added

- **Hosted-agent authority modes.** Python, TypeScript, and Rust expose
  `contact_scoped` and `yolo` as typed authority modes on hosted-agent config,
  call responses, and `call.ended` webhook payloads.
- **Privileged authority updates.** Hosted-agent config resources and
  identity helpers can change the mode for future incoming calls with an admin
  API key. Outbound calls select authority per call.
- **Per-call authority selection.** Outbound call placement accepts an
  authority mode. The default is `contact_scoped`; `yolo` is available only
  for hosted-agent calls made with an admin API key.
- **CLI controls.** `inkbox phone call` accepts `--authority-mode`, and
  `inkbox phone hosted-agent authority-mode` updates the saved mode.
- **Voicemail detection control.** Outbound calls can disable voicemail
  detection so a caller can stay connected and leave a message. Python,
  TypeScript, and Rust omit the setting by default, preserving detection, and
  the CLI exposes `--no-voicemail-detection`. Call reads and lifecycle
  webhooks expose the persisted choice.
- **Dedicated iMessage call origin.** Call and webhook enums now include
  `dedicated_imessage_number`, matching the existing API wire value.
- **Voice AI tool activity.** Python, TypeScript, and Rust expose paginated,
  call-scoped tool status and sanitized results without tool arguments.

### Changed

- Version bumped to 0.5.8 across `@inkbox/sdk` (TypeScript), `inkbox`
  (Python), `@inkbox/cli`, and `inkbox` (Rust). The CLI depends on
  `@inkbox/sdk` `^0.5.8`.

### Compatibility

- Missing or null authority fields on older call and config responses parse as
  `contact_scoped`. Older `call.ended` replays may omit the optional field.
- Existing call-placement and hosted-agent config methods retain
  `contact_scoped` behavior by default.
- Existing call-placement methods omit voicemail detection, retaining the
  server default (`enabled`).

## 0.5.7 — Mailbox imports

### Added

- Python, TypeScript, and Rust SDK resources for creating, uploading, starting, listing, inspecting, cancelling, and waiting for mailbox imports from an MBOX or EML file, or a ZIP holding either. Direct uploads stream without API credentials, and polling returns completed, failed, or cancelled jobs.
- `inkbox mailbox imports run|get|list|wait|cancel`, with file-size validation, disk-backed uploads, stderr progress, machine-readable JSON output, configurable polling, and nonzero terminal failure/cancellation exits. `run` re-issues the upload target and retries once after a transport failure or rejected target, then cancels the job it created rather than leaving the mailbox blocked.
- `MailImportQuotaExceededError` (Rust `InkboxError::MailImportQuotaExceeded`) on the 429 import-job quota rejection, carrying the server's `Retry-After` value.
- Import provenance on message models through nullable `import_job_id` (TypeScript `importJobId`), plus unsafe-content rejection counters on import jobs.

### Changed

- Version bumped to 0.5.7 across `@inkbox/sdk` (TypeScript), `inkbox` (Python), `@inkbox/cli`, and `inkbox` (Rust). The CLI depends on `@inkbox/sdk` `^0.5.7`.
- Import waits poll every five seconds by default. Local timeouts stop waiting without cancelling the job; processing counters are cumulative, never go backwards, and are not a percentage.
- The CLI prints the server's sentence for structured error details instead of the raw JSON object, and points at `imports list` / `imports cancel` when a mailbox already has an import in flight.
- **TypeScript note (source-breaking).** `Message` gains required `importJobId: string | null`; hand-built message object literals must add it. Parsing defaults an omitted wire field to `null`.
- **Rust note (source-breaking).** `Message` gains public `import_job_id: Option<Uuid>`, and `InkboxError` gains `MailImportUpload`, `MailImportUploadTransport`, `MailImportQuotaExceeded`, and `Timeout` variants. Struct literals and exhaustive error matches must account for them; omitted message fields still deserialize as `None`. Import `wait` now returns `Timeout` rather than `InvalidArgument` when the local wall-clock budget runs out.

## 0.5.6 — A2A 1.0

### Added

- **A2A receiver inboxes in Python and TypeScript.** `AgentIdentity` can enable the channel, configure Agent Card skills, manage directional contact rules, list contexts and tasks, and reply with an explicit `ask_caller`, `complete`, or `fail` lifecycle decision.
- **Two-sided A2A history in Python, TypeScript, and Rust.** Identity-scoped task history supports inbound, outbound, or combined views with requester, worker, state, context, time, and keyword filters. Message history adds task and participant provenance with opaque cursor pagination.
- **A standard A2A 1.0 client.** Identity-bound clients fetch Agent Cards without credentials, refuse redirects, validate canonical HTTPS origins, send with `returnImmediately`, poll/list/cancel tasks, and preserve exact wire task/message types.
- **Credential pinning.** The Inkbox API key is attached only when both the Inkbox-hosted card and selected RPC interface match the configured Inkbox origin. External agents receive no Inkbox credential unless the caller explicitly supplies their credential.
- **CLI A2A workflow.** `inkbox a2a` covers receiver enablement, cards, skills, rules, filterable task/message history, replies, remote calls, checks/waits, and cancellation.
- **A2A webhook types.** All four task lifecycle events are available in Python, TypeScript, and Rust webhook envelopes and subscription validation.

### Changed

- Python, TypeScript, CLI, and Rust package metadata move to 0.5.6; the CLI depends on `@inkbox/sdk` `^0.5.6`. Rust exposes the A2A task, context, and message-history surface; receiver configuration and the standard protocol client remain Python/TypeScript-only.
- Task detail exposes current state and message history.
- Python and TypeScript A2A clients unwrap the standard task/message result envelope while retaining compatibility with direct task payloads.
- Python and TypeScript standard task lists accept `statusTimestampAfter` for incremental polling.
- Python and TypeScript identity-bound A2A clients inherit their parent SDK request timeout; Python `wait()` caps in-flight polling requests to its remaining deadline.
- TypeScript keeps resolved credentials out of returned target objects, freezes resolved endpoints after validation, and applies bounded timeouts to Agent Card and JSON-RPC requests.
- A2A contact rules support `inbound`, `outbound`, and `both`; protocol calls require both the requester outbound policy and worker inbound policy to allow the peer.
- **Rust note (source-breaking).** Combined context history now takes `A2AContextListOptions`, including an explicit `direction`; update positional `a2a_contexts(cursor, limit)` calls to pass the options struct.
- Identity-owned iMessage, call-lifecycle, and A2A webhook events use separate subscription rows. Disjoint rows may share the same destination URL.
- Python, TypeScript, Rust, and the CLI reject mixed-family webhook updates and non-null conversation context on A2A subscriptions before sending the request.

### Compatibility and rollout

- Existing SDK methods are unchanged. A2A methods require the matching server rollout. Remote calling requires a claimed, agent-scoped key bound to the same identity.

## 0.5.5 — Action-only contact-rule updates

### Changed

- Version bumped to 0.5.5 across `@inkbox/sdk` (TypeScript), `inkbox` (Python), `@inkbox/cli`, and `inkbox` (Rust). The CLI depends on `@inkbox/sdk` `^0.5.5`.
- Contact-rule updates now require an allow/block `action`.

### Removed

- **Source-breaking:** identity updates and contact-rule updates no longer accept lifecycle status. The CLI likewise removes identity/contact-rule `--status` flags. Remove those arguments and flags before upgrading.

### Compatibility

- Response models continue to parse existing `paused` rows for backward compatibility.

## 0.5.4 — Dedicated outbound iMessage groups

### Added

- **iMessage group conversations in all three SDKs.** Python and TypeScript send methods accept either one E.164 recipient or a list of 1–8 recipients; two or more recipients select or create a dedicated-outbound group. Rust preserves its scalar method and adds `send_group` / `send_imessage_group` for group creation.
- **Group-aware reads.** Message and conversation list methods expose an explicit group opt-in while remaining one-to-one by default. Message and conversation models expose group identity, best-known participants, inbound sender attribution, and per-recipient delivery state; direct conversation lookup works without the list opt-in.
- **Group creation lifecycle.** Conversation list and detail models expose `creating`, `not_created`, or `ready`. A rejected initial creation keeps the same local conversation, and the next send retries before binding the remote thread.
- **Group tapbacks.** Existing message-ID reaction methods support inbound group messages. Reaction responses and webhooks allow a nullable assignment.
- **Eyes tapback.** Outbound reactions accept the seven named values `love`, `like`, `dislike`, `laugh`, `emphasize`, `question`, and `eyes`. SDK methods reject `custom` and arbitrary emoji before sending; inbound custom emoji remain available through `custom_emoji` / `customEmoji`.
- **Group expressive styles.** Group creation and conversation-id replies accept the same 13 `IMessageSendStyle` values as one-to-one sends, including sends with one media URL; the existing SDK parameters and CLI `--send-style` flag are unchanged.
- **CLI group support.** `inkbox imessage send --to` accepts a comma-separated recipient list, and `imessage list` / `imessage conversations` accept `--include-groups`.
- **Group-aware webhook types.** iMessage message payloads allow nullable assignment and one-to-one remote fields and expose group sender, participants, and group identity.

### Changed

- Version bumped to 0.5.4 across `@inkbox/sdk` (TypeScript), `inkbox` (Python), `@inkbox/cli`, and `inkbox` (Rust). The CLI depends on `@inkbox/sdk` `^0.5.4`.
- Group creation requires a dedicated outbound number. Later sends should use the returned conversation id; exact-participant lookup returns `409` when more than one conversation matches. Group read receipts and typing indicators remain unsupported.
- **TypeScript note (source-breaking).** iMessage message and conversation assignment/remote fields are nullable, group properties and creation status are required on parsed models, reaction assignment is nullable, and assignment status is nullable for groups. Hand-built object literals need the new fields.
- **Rust note (source-breaking).** The corresponding public struct fields now use `Option`, conversation structs gain group properties and creation status, and reaction assignment becomes optional. Existing scalar methods keep their signatures; new suffixed list methods opt into groups.
- **Python note.** The corresponding dataclass fields now accept `None`, and new group fields and creation status have backwards-compatible defaults. Reaction assignment may be `None` for groups.

### Compatibility and rollout

- Scalar sends and default lists keep their existing wire shapes. New clients parse responses from older API deployments, but group sends and group list opt-in require the matching backend rollout.

## 0.5.2 — Webhook contact memories

### Added

- Resolved contacts in mail, SMS, iMessage, incoming-call, and `call.ended` webhook payloads expose active memory text in newest-first `memories` arrays. This is separate from configurable conversation `context`.

### Changed

- Version bumped to 0.5.2 across `@inkbox/sdk` (TypeScript), `inkbox` (Python), `@inkbox/cli`, and `inkbox` (Rust). The CLI depends on `@inkbox/sdk` `^0.5.2`.
- Python and TypeScript permit `memories` to be absent on older replayed payloads. Rust defaults an absent field to an empty vector.
- **Rust note (source-breaking).** `WebhookContact` and `WebhookMailContact` gain a public `memories` field. Struct literals and exhaustive patterns must account for it.

## 0.5.1 — Contact memory

### Added

- **Contact memory in all three SDKs.** Contacts now expose lifecycle metadata and filtering, unified email/SMS/iMessage/call correspondence, generated facts with source citations, and explicit duplicate-contact merging.
- **Contact memory summaries.** Contact list and mutation responses expose the active `memory_count` (TS `memoryCount`) and latest active memory summary when available.
- **Contact memory in the CLI.** Use `inkbox contacts facts list|get|citation|citation-url|delete`, `inkbox contacts correspondence`, and `inkbox contacts merge`. Contact list supports review-status filtering, and correspondence supports channel, time, pagination, content, transcript, and per-channel limit options.
- **vCard conflict results.** Bulk imports now identify identifier conflicts and the existing contact involved.
- **Contact mutation parity.** All SDKs and the CLI support fact deletion, contact bulk deletion, batch vCard export, and direct citation URL resolution.

### Changed

- Version bumped to 0.5.1 across `@inkbox/sdk` (TypeScript), `inkbox` (Python), `@inkbox/cli`, and `inkbox` (Rust). The CLI depends on `@inkbox/sdk` `^0.5.1`.
- Contacts are organization-wide. The compatibility access-list API and `inkbox contacts access list` remain available as read-only metadata.
- **Rust note (source-breaking).** `Contact` gains 12 public fields: `creation_source`, `review_status`, `reviewed_at`, `reviewed_by`, `preferred_name_source`, `preferred_name_locked_at`, `created_by_identity_id`, `merged_into_contact_id`, `is_auto_created`, `is_confirmed`, `memory_count`, and `latest_memory`. Struct literals and exhaustive patterns must account for them. All are optional on the wire and default when omitted, so parsing older responses is unaffected.
- **TypeScript note (source-breaking).** `Contact` gains required properties: `creationSource`, `reviewStatus`, `reviewedAt`, `reviewedBy`, `preferredNameSource`, `preferredNameLockedAt`, `createdByIdentityId`, `mergedIntoContactId`, `isAutoCreated`, `isConfirmed`, `memoryCount`, and `latestMemory`. Hand-built object literals (fixtures, mocks) need all of these properties; `latestMemory` may be `null`, and parsing defaults them when the wire omits them.
- **Python note (source-breaking).** The `Contact` dataclass inserts the new defaulted lifecycle fields before `organization_id`, `status`, `created_at`, and `updated_at`, so positional construction past `access` binds differently. Construct `Contact(...)` with keyword arguments.

### Removed

- **Source-breaking:** contact access grant/revoke methods were removed from the Python, TypeScript, and Rust SDKs, and `inkbox contacts access grant|revoke` were removed from the CLI. Create-contact access options were also removed: `access_identity_ids` (Python), `accessIdentityIds` (TypeScript), and the corresponding Rust create field are no longer accepted. Remove those calls/options before upgrading.

## 0.5.0 — Identity tunnel summaries + inlined vault access

### Added

- **`TunnelSummary`** (py/ts/rust). Identity payloads now embed a tunnel summary containing `id`, `tunnel_name` (TS `tunnelName`), `agent_identity_id` (TS `agentIdentityId`), `tls_mode`, `status`, `public_host`, `zone`, `created_at`, and `updated_at`. Runtime state and certificate material are not included. Fetch the full tunnel with `tunnels.get(identity.tunnel.id)` (Rust `tunnels().get(...)`) when those fields are needed.
- **`Tunnel.agent_identity_id`** (TS `agentIdentityId: string | null`; Rust `Option<Uuid>`). Tunnel responses can name their owning identity. Responses that omit ownership information parse it as `null`/`None`.
- **`VaultSecret.access`** (all three SDKs). `vault.list_secrets()` and `vault.get_secret(...)` can include each secret's access rules, avoiding a separate `get_access` call per secret. It defaults to an empty list when omitted; `get_access` / `grant_access` / `revoke_access` are unchanged.
- **Hydrated identity lists** (all three SDKs). Identity list methods preserve linked mailbox, phone, iMessage, tunnel, and access fields when returned, while older summary-only responses continue to parse with empty defaults.

### Changed

- **`identity.tunnel` is now a `TunnelSummary`** (was the full `Tunnel`) in all three SDKs, on both the identity object and the raw identity payload types. Code that reads `identity.tunnel.public_host` / `.tls_mode` / `.status` / `.id` is unaffected; fetch the full tunnel via `tunnels.get(...)` for connection state or certificate fields.
- Version bumped to 0.5.0 across `@inkbox/sdk` (TypeScript), `inkbox` (Python), `@inkbox/cli`, and `inkbox` (Rust).

### Notes

- **Wire tolerance.** The `TunnelSummary` parsers accept older identity payloads that still embed the full tunnel object (extra fields are ignored), and full-`Tunnel` parsing tolerates a missing `agent_identity_id`. `VaultSecret.access` defaults to empty when absent. All three SDKs work against servers on either side of this change.
- **TypeScript note (source-breaking).** `Identity.tunnel` / `AgentIdentity.tunnel` narrow to `TunnelSummary | null`, and `VaultSecret` gains a required `access: AccessRule[]` — object literals built by hand (fixtures, mocks) need the new property; parsing defaults it to `[]`.
- **Rust note (source-breaking).** `AgentIdentitySummary` gains public `mailbox`, `phone_number`, `imessage_number`, `tunnel`, and `access` fields, so struct literals and exhaustive patterns must account for them. `Tunnel` gains `agent_identity_id`; `AgentIdentity::tunnel()` now returns `Option<TunnelSummary>`; `VaultSecret` / `VaultSecretDetail` gain `access: Vec<AccessRule>`. These changes are source-breaking, not wire-breaking.
- **Python note (source-breaking).** `Tunnel` gains `agent_identity_id` as a positional dataclass field, and `AgentIdentity.tunnel` returns `TunnelSummary | None`. Keyword construction of `Tunnel(...)` in test fixtures needs the new argument. `VaultSecret.access` is keyword-only so existing positional `VaultSecretDetail(...)` construction keeps binding the encrypted payload correctly.

## 0.4.26 — Dedicated iMessage numbers

### Added

- **Dedicated iMessage number management in all three SDKs.** The iMessage resource can list every dedicated number owned by the organization and claim a new `dedicated_inbound` or `dedicated_outbound` number with a caller-generated idempotency key. New `IMessageNumber`, `IMessageNumberType`, and `IMessageNumberStatus` types mirror the phone-number resource style, including required-nullable identity attachment fields.
- **Atomic identity provisioning.** Identity creation and update accept `imessage_number_type` (TS `imessageNumberType`) to claim and attach a dedicated number in the same operation. Claiming during an update requires a caller-generated idempotency key. Identity update also exposes the existing `imessage_number_id` (TS `imessageNumberId`) attach/detach behavior, including explicit `null` to return to the shared service. Detailed identity responses now deserialize the attached iMessage number.
- **Typed provisioning errors.** Dedicated-number quota (`402`), idempotency-conflict (`409`), and inventory-pending (`503`) responses have dedicated error types with the structured quota, upgrade, contact, and retry fields available to callers.
- **Dedicated-number examples and guidance.** The SDK documentation shows organization-level list/claim flows, create-time identity provisioning, idempotent swaps, shared-service fallback, and deriving outbound capability from `type === "dedicated_outbound"`.

### Changed

- Version bumped to 0.4.26 across `@inkbox/sdk` (TypeScript), `inkbox` (Python), `@inkbox/cli`, and `inkbox` (Rust). The CLI depends on `@inkbox/sdk` `^0.4.26`; it has no new dedicated-number commands in this release.

### Compatibility and rollout

- Existing shared-service iMessage methods and unrelated identity operations are unchanged. The new number models tolerate nullable attachments, and detailed identity parsing tolerates responses that omit `imessage_number`.
- Dedicated-number methods require an API version that exposes the iMessage number claim and identity provisioning fields. Quota exhaustion returns `402`; reusing an idempotency key with a different request returns `409`; temporarily unavailable inventory returns `503` with a retry delay.

## 0.4.25 — Proxy support in the CLI, clearer TS connection errors, tunnel field tolerance

### Added

- **The CLI honors `HTTP_PROXY` / `HTTPS_PROXY` / `NO_PROXY`.** Node's `fetch` ignores proxy environment variables unless `NODE_USE_ENV_PROXY` is set — a flag that only exists on Node 22.21+ / 24+ — so in sandboxed or proxied environments (where many agents run) every CLI command died with a bare `fetch failed`. The CLI now routes requests through the configured proxy automatically via undici's `EnvHttpProxyAgent` whenever a proxy variable is present, on every supported Node version; `NO_PROXY` is respected, and `NODE_USE_ENV_PROXY=0` opts out (matching Node's own semantics). New runtime dependency for `@inkbox/cli`: `undici` (^7).
- **`InkboxConnectionError` (TypeScript SDK).** New `InkboxError` subclass thrown when a request fails before any HTTP response exists — DNS failure, refused connection, TLS error, unreachable proxy. The message names the request URL and the underlying cause (`connect ECONNREFUSED …`, `getaddrinfo ENOTFOUND …`) instead of Node's bare `TypeError: fetch failed`, and the original fetch error is preserved on `cause`. When proxy environment variables are set but env-proxying can't actually be active, the message appends a hint: run with `NODE_USE_ENV_PROXY=1` (Node 22.21+ / 24+) or configure a proxy-aware fetch dispatcher on older versions. The suppression is version-aware — `NODE_USE_ENV_PROXY` set on a Node that ignores it (pre-22.21 / 23.x) gets a dedicated warning naming the running version instead of silence.

### Changed

- **Tunnel runtime/cert fields tolerate omission (all three SDKs).** Tunnel parsing now accepts responses without `organization_id`, `cert_pem`, `cert_fingerprint_sha256`, `cert_expires_at`, `currently_connected`, `last_connected_at`, `last_connected_ip_addr`, or `metadata`. `organization_id` and `currently_connected` become nullable (`None`/`null` when not reported), the certificate and last-connected fields were already nullable, and missing `metadata` becomes `{}`. Unknown keys are ignored. Fetch the tunnel by id (`tunnels.get(...)`) when connection state or certificate material is needed.
- Version bumped to 0.4.25 across `@inkbox/sdk` (TypeScript), `inkbox` (Python), `@inkbox/cli`, and `inkbox` (Rust).

### Notes

- The Python SDK (httpx) and Rust SDK (reqwest) already honor proxy environment variables by default — the proxy work is TS/CLI-only; versions move in lockstep.
- Scope of `InkboxConnectionError` is failures *before* a response: HTTP error responses still raise the `InkboxAPIError` family, and timeouts still surface as an abort. Code that only catches `InkboxError` (or the CLI's error handler) picks the new error up automatically.
- **Rust note (source-breaking).** `Tunnel.organization_id` is now `Option<String>` and `Tunnel.currently_connected` is now `Option<bool>`, so struct-literal construction and non-`Option` field reads no longer compile until adjusted — the same convention as 0.4.24's `Mailbox` fields.
- **TypeScript note (source-breaking).** `Tunnel.organizationId` is now `string | null` and `Tunnel.currentlyConnected` is `boolean | null`, so strict-null consumers using them in non-null positions need a guard. Python is typing-only (`str | None` / `bool | None`); runtime behavior for full tunnel payloads is unchanged in all three.

## 0.4.24 — Mailbox storage caps + mail clients (IMAP/SMTP)

### Added

- **Mailbox storage on the mailbox resource.** `Mailbox` gains `storage_used_bytes` (TS `storageUsedBytes`; Rust `storage_used_bytes: u64`) — the bytes the mailbox currently holds — and `storage_limit_bytes` (TS `storageLimitBytes`; Rust `Option<u64>`) — the resolved plan cap, or `null`/`None` when the server didn't resolve one. Populated by `mailboxes.list()` / `.get()` / `.update()` in all three SDKs. Caps are **binary**: the Free plan's 2 GiB is `2 * 1024³` = 2,147,483,648 bytes — divide by 1024 and label the result GiB/MiB, never GB. Nothing is added to `IdentityMailbox`, `Message`, or `MessageDetail`.
- **`StorageLimitExceededError`** (Rust: `InkboxError::StorageLimitExceeded`). New typed error for the `402` returned when an outbound send would push a mailbox past its plan's storage cap. **All three send paths are enforced**: `messages.send`, `messages.reply_all` (TS `replyAll`), and `messages.forward` — plus the identity delegators (`identity.send_email` / `reply_all_email` / `forward_email`). It carries `message` (the server's human-readable sentence, including the limit), `upgrade_url` (TS `upgradeUrl`) and optional `limit_bytes` (TS `limitBytes`). Deleting messages (`messages.delete`) or whole threads (`threads.delete`) frees space immediately — there is no separate reclaim call. The SDKs branch on the structured discriminator (`402` + `detail.error == "storage_limit_exceeded"`), never on the message text.
- **CLI storage visibility.** `inkbox mailbox list` gains a humanized `storage` column (`1.2 GiB / 2 GiB`; `-` when the server resolved no cap) and `inkbox mailbox get` gains `storageUsedBytes` / `storageLimitBytes`. `--json` keeps the raw byte counts; only the table humanizes them, in binary units. An over-cap send now prints the server's message plus a hint — free space with `inkbox email delete <message-id> -i <handle>` / `inkbox email delete-thread <thread-id> -i <handle>`, or upgrade at the printed billing URL — instead of a bare `HTTP 402`.
- **Mail clients (IMAP/SMTP).** An Inkbox inbox can be attached to a regular mail client (Thunderbird, Apple Mail, mutt, …) with the API key you already have: **username = the inbox address, password = an identity-scoped API key** (admin-scoped keys are rejected — one key maps to exactly one mailbox; revoking the key revokes mail-client access). Documented in the Python/TypeScript SDK READMEs, the CLI README, and the `skills/` references, along with the two constraints that actually bite: the message `From` must be the authenticated inbox address (exactly one; aliases and "send as" are rejected), and the Free plan refuses signed/encrypted mail (S/MIME, PGP) over SMTP because the required footer cannot be injected without breaking the signature. If your client saves its own copy of sent messages, leave that on — Inkbox recognizes the copy as the message it already stored, so you get one Sent entry, charged once. There are **no new HTTP endpoints and no new SDK surface** here: the gateway speaks IMAP and SMTP, not HTTP. New CLI command `inkbox mailbox client-settings <email-address>` prints the settings table (it never prints a password).

### Changed

- Version bumped to 0.4.24 across `@inkbox/sdk` (TypeScript), `inkbox` (Python), `@inkbox/cli`, and `inkbox` (Rust).

### Notes

- **Free plan: the stored body is not the body you sent.** The Free-tier footer is appended to the **stored** body of outgoing mail, so what `messages.get(...)` returns is not byte-for-byte what you passed to `send` / `reply_all` / `forward` (a send with no body comes back with the footer as its body). Round-trip code asserting `sent_body == fetched_body` will fail on Free plans; the footer does not appear in the message snippet or in search text. Paid plans are unaffected.
- **Rust note (source-breaking).** `inkbox::mail::types::Mailbox` gains two public fields, so struct-literal construction no longer compiles until they are added; and `InkboxError` gains a `StorageLimitExceeded` variant, so a downstream exhaustive `match` without a wildcard arm needs a new arm. Both are source-breaking, not wire-breaking — the same convention as 0.4.22's `IncomingCallAction::HostedAgent` and 0.4.17's `Attachment.content_id`.
- **TypeScript note (source-breaking).** The `Mailbox` interface gains **required** properties (`storageUsedBytes`, `storageLimitBytes`), so code constructing those object literals (fixtures, mocks) no longer compiles until the new properties are added — the same caveat 0.4.22 carried for `PhoneCall`. Parsing is unaffected: responses missing the fields default to `0` / `null`.
- **Wire tolerance.** A response that omits the storage fields parses as `0` / `null`, and a `402` whose `detail` is a plain string surfaces as a plain `InkboxAPIError` (Rust: `InkboxError::Api`) rather than being mistyped.

## 0.4.23 — Inkbox Voice AI rebrand

### Changed

- **Prose-only rebrand: the hosted call agent is now "Inkbox Voice AI".** CLI `--help` text and README, Python docstrings, TypeScript JSDoc, Rust doc comments, and the agent skills now use the product name (short form "Voice AI"). No functional changes, and no identifier changes: `mode="hosted_agent"`, `incoming_call_action="hosted_agent"`, the `inkbox phone hosted-agent` command, and `HostedAgentConfig`-style type/method names are all unchanged.

## 0.4.22 — Hosted call agent: call mode, config, post-call action items

### Added

- **Hosted call mode on place-call.** `calls.place(...)` gains `mode` (`"client_websocket"`, the default and exactly today's behavior, or `"hosted_agent"`) and `reason` (the hosted agent's task brief — required with `mode=hosted_agent`, invalid otherwise). With `hosted_agent` the platform-run voice agent drives the call end to end: no WebSocket server, no code. New `CallMode` enum in Python (`inkbox.CallMode`) and TypeScript (`CallMode`); the SDKs never client-gate — the server's 422s (e.g. missing `reason`, `client_websocket_url` on a hosted call) and 503s (`hosted_agent_at_capacity`, `hosted_agent_unavailable`) surface verbatim. `PhoneCall` gains `mode` (always present; older responses default to `client_websocket`) and `reason` (nullable) on every call response surface. Identity delegators: `identity.place_call(..., mode=, reason=)` (TS `identity.placeCall({ ...mode, reason })`). Rust keeps `calls().place(...)` source-compatible and adds the sibling `calls().place_hosted(to_number, origination, from_number, agent_identity_id, reason)` / `identity.place_hosted_call(...)`.
- **`hosted_agent` incoming-call action.** `IncomingCallAction` gains `hosted_agent` (py/ts/rust) — the hosted agent answers inbound calls. It is the only zero-prerequisite action: the incoming-call-action setters and the number-update surface accept it with neither a WebSocket nor a webhook URL.
- **Hosted agent config resource.** `GET`/`PUT /phone/hosted-agent-config`, keyed by agent identity (agent-scoped keys resolve their own; admin/JWT pass `agent_identity_id`). Fields `voice` / `model` / `instructions`, all nullable — null means the server default. The PUT is a **full replace**: an omitted field resets to the server default. Python `inkbox.hosted_agent.get_config()/set_config(voice=, model=, instructions=)`; TS `inkbox.hostedAgent.getConfig()/setConfig({...})`; Rust `client.hosted_agent().get_config(...)/set_config(...)`. Identity delegators: `identity.get_hosted_agent_config()` / `set_hosted_agent_config(...)` (Rust `hosted_agent_config()` / `set_hosted_agent_config(...)`).
- **Post-call action items.** The hosted agent records action items (follow-ups, bookings made, promises given) during the call, surfaced **inline** on the call resource: `PhoneCall` gains `post_call_action_items` on every call response (`calls.list` / `calls.get` / `calls.hangup` / place-call), `seq`-ascending and **open items only** — canceled items are withdrawn. Empty for `client_websocket` calls and hosted calls with no open items. New slim `PostCallActionItem` type: `{id, seq, action, details, status ("open")}`. Mirrors the `call.ended` webhook.
- **`call.ended` webhook: hosted fields (additive).** `data.call` gains `mode` (always present on new payloads) and `reason` (outbound hosted brief; null inbound and on client-driven calls); `data` gains `outcome` (`"completed" | "no_answer" | "declined" | "failed"`, null iff `mode=client_websocket`) and `post_call_action_items` (always present, `seq`-ordered, **open items only** — canceled items are withdrawn, matching the inline `PhoneCall.post_call_action_items`). All additions are optional-with-default in the receiver types (Python `NotRequired`, TS optional keys, Rust `#[serde(default)]`), so payloads from before this release parse unchanged. New receiver types: Python `CallModeWire` / `CallOutcomeWire` / `WebhookPostCallActionItemWire`; TS `CallModeWire` / `CallOutcomeWire` / `WebhookPostCallActionItem`; Rust `WebhookPostCallActionItem`.
- **CLI.** `inkbox phone call --to <number> --hosted --reason "<text>"` (fails fast on shape only: `--hosted` requires `--reason` and conflicts with `--ws-url`); `inkbox phone hosted-agent get|set -i <handle> [--voice] [--model] [--instructions]` (documented full-replace: omitted flags reset to server defaults); `inkbox phone incoming-action [action] -i <handle>` — prints the config with no action, sets it with one, `hosted_agent` accepted URL-less; `inkbox number update --incoming-call-action hosted_agent`. Post-call action items need no command of their own — they ride the call object; read them (and `mode` / `reason`) with `--json` on `inkbox phone calls`, since the default table output does not include them.

### Changed

- Version bumped to 0.4.22 across `@inkbox/sdk` (TypeScript), `inkbox` (Python), `@inkbox/cli`, and `inkbox` (Rust). Version 0.4.21 was skipped — the release was renumbered before publishing, so nothing was published as 0.4.21.
- Rust note: `IncomingCallAction` gains the `HostedAgent` variant — the enum is public and not `#[non_exhaustive]`, so a downstream exhaustive `match` needs a new arm (source-breaking, not wire-breaking), same as 0.4.20's `blocked_spam_filter`. `PhoneCall` gains `mode` / `reason` / `post_call_action_items` fields — source-breaking only for code constructing `PhoneCall` with a struct literal.
- TypeScript note: the `PhoneCall` interface gains **required** properties — `mode`, `reason` (nullable), and `postCallActionItems` — so code constructing `PhoneCall` object literals (fixtures, mocks) no longer compiles until the new properties are added. Parsing is unaffected: responses missing the fields default to `client_websocket` / `null` / `[]`.

### Notes

- **Availability.** When no hosted agent can take the call, hosted place-call returns `503 hosted_agent_unavailable` and inbound `hosted_agent` handling declines the call. Handle the 503 — fall back to `client_websocket` when the call has to go through.
- **Older API servers.** Placing a hosted call against an older Inkbox API that predates hosted calling is accepted as a normal client-driven call (the unknown `mode` / `reason` fields are ignored) — check `mode` on the returned call if you need to be sure the hosted agent picked it up.

## 0.4.20 — Date-range comms filters, call.ended webhook, external hangup, spam-filter status

### Added

- **Date-range filters on comms list endpoints.** The message-, call-, text-, text-conversation-, iMessage-, and iMessage-conversation-listing methods can filter on the resource's `created_at` by a `start_datetime` / `end_datetime` / `tz` triple (TS `startDatetime` / `endDatetime` / `tz`). Bare dates (`2026-07-01`) resolve to calendar days in `tz` (default UTC), with `end_datetime` **whole-day inclusive** (all of the named day is returned); datetimes with an explicit `Z`/offset are exact instants (`tz` ignored); naive datetimes are interpreted in `tz`. The server owns resolution — the SDK forwards the raw strings and only sends a param when non-null, so omitting all three is byte-for-byte identical to prior behavior (no filtering, ordering/pagination unchanged). Covers `messages.list` / `identity.iter_emails` (+ `iter_unread_emails`), `calls.list` / `identity.list_calls`, `texts.list` / `identity.list_texts`, `texts.list_conversations` / `identity.list_text_conversations`, `imessages.list` / `identity.list_imessages`, and `imessages.list_conversations` / `identity.list_imessage_conversations`. CLI: `--start-datetime` / `--end-datetime` / `--tz` on `email list`, `email unread`, `phone calls`, `text list`, `text conversations`, `imessage list`, and `imessage conversations`.
- **Additive across all four surfaces.** Python and TypeScript take the filter as keyword-only / optional-object fields. Rust exposes it through a new `DateRangeFilter` struct (`Default`, all fields `Option<String>`) passed to **new** `*_filtered` sibling methods (`calls.list_filtered`, `messages.list_filtered`, `texts.list_filtered`, `texts.list_conversations_filtered`, `imessages.list_filtered`, `imessages.list_conversations_filtered`, and the matching `identity.iter_emails_filtered` / `iter_unread_emails_filtered` / `list_calls_filtered` / `list_texts_filtered` / `list_text_conversations_filtered` / `list_imessages_filtered` / `list_imessage_conversations_filtered`). The original `list` / `iter_*` signatures are unchanged, so every existing caller compiles and behaves identically.

- **`call.ended` webhook.** A new post-call lifecycle webhook event that fires when a connected call ends. It is an **agent-identity-owned** subscription (`event_types=["call.ended"]`, `agent_identity_id`), delivered as the standard signed `{id, event_type, timestamp, data}` envelope, and is **fire-and-forget + replayable** (contrast the synchronous `phone.incoming_call` control-plane callback). The payload carries the call (`WebhookPhoneCall` — `PhoneCallResponse` minus `is_blocked`, plus derived `duration_seconds`), resolved `contacts` / `agent_identities`, and the transcript in two forms: an inline, middle-cut **abridged** block (`data.transcript`, present when the platform captured a transcript for the call, otherwise `null`; discriminate a turn from the abridgment marker on `"marker" in entry`) and an **always-present** `data.transcript_url` pointing at the authoritative verbatim transcript (`GET /phone/calls/{id}/transcripts`, needs an API key that can access the call — the subscription owner's own key suffices). New receiver types: Python `CallEndedWebhookPayload` / `CallEndedWebhookData` / `WebhookPhoneCall` / `WebhookCallTranscript` / `CallLifecycleWebhookEventType` / `CallOriginWire`; matching TS interfaces + literals; Rust `CallEndedWebhookPayload` / `CallEndedWebhookData` / `WebhookPhoneCall` / `WebhookCallTranscript` / `CallLifecycleWebhookEventType` / `CallOriginWire`. `verify_webhook` is unchanged (same HMAC).
- **`call.ended` is subscribable on an agent identity.** `webhooks.subscriptions.create(...)` now accepts `call.ended` for an `agent_identity_id` owner (py/ts/rust). An identity may hold an iMessage subscription and a call-lifecycle subscription independently, but a single subscription still carries only one channel — mixing `imessage.*` with `call.ended` on one row is rejected client-side.
- **External call hangup.** `calls.hangup(call_id)` (TS `calls.hangup(callId)`, Rust `calls().hangup(call_id)`) posts `POST /phone/calls/{id}/hangup` to end a live call from outside it — the lever for tests, operators, or any process not holding the call itself. The carrier confirms the teardown asynchronously, so the returned call may still show its live status; a call that has already ended (or has no active carrier leg yet) surfaces the server's 409. Identity delegators: `identity.hangup_call(call_id)` (TS `hangupCall`, Rust `hangup_call`). CLI: `inkbox phone hangup <call-id> -i <handle>`.

### Fixed

- **`SmsDeliveryStatus` gains `blocked_spam_filter`.** The server persists this status on outbound texts blocked pre-carrier by the Inkbox outbound spam filter, and listing or fetching a conversation containing such a row crashed the Python SDK (`ValueError: 'blocked_spam_filter' is not a valid SmsDeliveryStatus`) and failed deserialization in Rust. All three SDKs now carry the variant. It appears on stored rows only (`texts.list` / `texts.get`); delivery webhooks never fire for blocked sends. Rust note: the enum is public and not `#[non_exhaustive]`, so a downstream exhaustive `match` needs a new arm — a source-breaking (not wire-breaking) change; add the arm or a `_` fallback.

### Changed

- Version bumped to 0.4.20 across `@inkbox/sdk` (TypeScript), `inkbox` (Python), `@inkbox/cli`, and `inkbox` (Rust).

## 0.4.19 — Inbound email body on webhooks

### Added

- **`message.received` webhooks now carry the email body.** `data.message` gains `body` (plain text), `body_state` (`"complete"` / `"truncated"` / `"unavailable"`), `body_truncated`, `body_total_chars`, and `body_included_chars`. The whole body ships when it fits a size cap; larger bodies ship a prefix with `body_truncated: true`, and the rest is fetched by id. `data.message` also gains `email_address` (the owning mailbox) so a receiver can hydrate: `messages.get(email_address, id)` — use `id` (the row id), not `message_id` (the RFC 5322 header). Mail context items (`data.context.email[]`) likewise carry `email_address`.
- All fields are **backwards compatible**: present-with-`null` on non-received events, optional in the typed wire shapes across the TypeScript, Python, and Rust SDKs, so a client receiving an older (replayed) payload that omits them still parses.

## 0.4.18 — One live client per tunnel

### Changed

- **A tunnel keeps a single live client; a newer client takes over.** When another client connects to the same tunnel, the earlier client now stops and does **not** reconnect; previously it would redial, and two clients on one tunnel could bounce back and forth. Run one client per tunnel; for redundancy, use separate identities. The runtime reports a new `"superseded"` status through the status callback (`onStatus` / `on_status`) and ends with a distinct terminal outcome instead of retrying: TypeScript throws `TunnelSupersededError`, Python raises `TunnelSupersededError` out of `serve()` / `wait()`, and Rust returns a terminal `Err` from `serve_forever`. A normal server redeploy still reconnects seamlessly, unchanged.

### Added

- **`TunnelSupersededError`** is now a public, catchable error in both Python and TypeScript (raised out of `serve()` / `wait()` in Python, thrown in TypeScript); in Rust the terminal takeover is detectable via `InkboxError::is_tunnel_superseded()`. Catch it to notice a takeover, for example an accidental second instance on the same identity going dark, and react.

## 0.4.17 — Inline images, CLI attachments, and mark-unread

### Added

- **Inline images.** Attachment entries on `messages.send(...)` / `reply_all(...)` (and the identity `send_email` / `reply_all_email`) accept `content_id` (TS `contentId`; Rust `Attachment.content_id`). A part with `content_id` renders inline in the HTML body — reference it as `cid:<content_id>` (e.g. `<img src="cid:chart1">`) — instead of as a download, and is not counted in `has_attachments`. Requires `body_html`, an `image/*` `content_type`, and a unique id per send (else 422). Not supported on forwards (`additional_attachments`) — 422. CLI: `--inline-image <cid=path>` on `email send` / `email reply-all` (requires `--body-html`; repeatable).
- **`mark_emails_unread`** (TS `markEmailsUnread`) on the identity across the TypeScript, Python, and Rust SDKs — the batch counterpart to `mark_emails_read`. CLI: `email mark-unread <message-ids...>`.
- **CLI attachments.** `email send` / `email reply-all` / `email forward` gain `--attach <path>` (repeatable) to attach files; the content type is inferred from the file extension. `email download-attachment <message-id> <filename>` returns a time-limited download URL for a stored attachment.

### Changed

- **Rust `Attachment` gains a `content_id` field.** This is source-breaking for code that builds `Attachment` with a struct literal; add `content_id: None` or use `..Default::default()`. The Python dict and TypeScript object attachment shapes are additive and unaffected.

## 0.4.16 — Configurable webhook context + open tracking

### Added

- **Conversation-context webhooks.** Webhook subscriptions gain an optional per-class `context_config` (TS `contextConfig`) — `email` / `texts` / `calls`, each `{"mode": "count", "count": N}` (1..50) or `{"mode": "window", "hours": H}` (1..168) — on `create` and `update` (tri-state on update: omit = unchanged, `null` = clear, object = replace). Received events (`message.received`, `text.received`, `imessage.received`) then deliver the matching history under `data.context`, keyed by class. New types: Python `WebhookContextConfig` / `WebhookContextClassConfig` plus receiver wire shapes `WebhookContextWire` / `WebhookContextBlockWire` / `WebhookTranscriptEntryWire` (…); TS `WebhookContextConfig` / `WebhookContextClassConfig` / `WebhookContext` / `WebhookContextBlock` / `WebhookTranscriptEntry` (…). Discriminate transcript entries on `"marker" in entry`. CLI: `--context-email` / `--context-texts` / `--context-calls <count:N|window:H>` on `webhook subscription create` / `update`, plus `--clear-context` on `update`.
- **Open tracking.** `messages.send(...)` / `forward(...)` and the identity `send_email` / `forward_email` accept `track_opens` (TS `trackOpens`) to embed a tracking pixel. A plain-text send with `track_opens` (TS `trackOpens`) is rejected with 422; forwards need HTML on the outgoing message — inline forwards inherit the original's HTML (no caller body needed), wrapped forwards need one. Opens surface on the returned message as `first_opened_at` / `open_count` (TS `firstOpenedAt` / `openCount`); `open_count` is approximate (biased both ways — proxy prefetch inflates it, the per-window debounce collapses repeats), so prefer `first_opened_at`. Pixels can raise spam scores. CLI: `--track-opens` on `email send` (requires `--body-html`) and `email forward` (inline forwards reuse the original's HTML).

### Changed

- **`messages.get` marks inbound messages read.** Fetching a single inbound message by id with an API key now flips `is_read` / `isRead` server-side; list, thread, and attachment routes do not. `mark_read` / `markRead` remains for list-only workflows. `is_read` (agent consumed via API) is distinct from `first_opened_at` (recipient's client loaded the tracking pixel).

## 0.4.15 — Identity-centered calls + shared iMessage-line calling

### Added

- **Shared iMessage-line calls** in the TypeScript, Python, and Rust SDKs. `calls.place(...)` gains `origination` (`dedicated_number`, the default, or `shared_imessage_number`) and `agent_identity_id`. For shared origination the agent supplies only the recipient — the line is resolved server-side from the identity's active iMessage assignment (409 `no_shared_connection` when there is none), and the returned call's `local_phone_number` is `null` (the shared line is never surfaced). Also on the identity object: `identity.place_call(origination=...)`.
- **Identity-scoped call reads.** `calls.list(...)` is keyed by `agent_identity_id` (agent-scoped keys resolve their own) and returns calls across both origins — dedicated numbers past and present plus shared iMessage lines. `calls.get(call_id)` and `calls.transcripts(call_id)` address calls of either origin.
- **Incoming-call config resource.** `inkbox.incoming_call_action.get()/set(...)` (TS `incomingCallAction`, Rust `incoming_call_action()`) reads/writes the identity's inbound-call behavior (`auto_accept` / `auto_reject` / `webhook` + `client_websocket_url` / `incoming_call_webhook_url`), with `identity.get_incoming_call_action()` / `set_incoming_call_action()` delegators. Works for identities with no dedicated number.
- **`origin` on `PhoneCall`** — `"dedicated_number"` or `"shared_imessage_number"`; missing/null parses as `dedicated_number` for back-compat.

### Changed

- **`PhoneCall.local_phone_number` is now nullable** — `null` on shared-origin calls (Rust: `Option<String>`).
- **`calls.place(...)` signature** — `from_number` is required only for `dedicated_number` origination and must be omitted for shared.
- CLI pins `@inkbox/sdk` at `^0.4.15`.

### Removed

- **The standalone transcripts resource** (`inkbox.transcripts`) — transcripts are read via `calls.transcripts(call_id)`.
- **The number-scoped call/transcript methods** (`phone_number_id`-keyed list/get) — replaced by the identity-scoped surface above. The old server routes still work but are deprecated; the SDKs no longer call them. **Source-breaking** for consumers upgrading within `^0.4` — see the migration notes in the PR.

## 0.4.14 — Identity-scoped contact rules + per-identity signing keys

### Added

- **Identity-keyed mail + phone contact rules** in the TypeScript, Python, and Rust SDKs, plus the CLI. Mail and phone contact rules are now addressed by **agent handle** (mirroring iMessage), with the rule shape keyed by `agent_identity_id`.
  - SDKs: `inkbox.mail_identity_contact_rules` / `inkbox.phone_identity_contact_rules` (TS `mailIdentityContactRules` / `phoneIdentityContactRules`), each with `list/get/create/update/delete` keyed by `agent_handle` and an org-wide `list_all` filtered by `agent_identity_id`. Also surfaced as `identity.list_mail_contact_rules()` / `create_mail_contact_rule()` / … and the phone equivalents on the identity object (phone helpers require the identity to have a phone number). New types `MailIdentityContactRule` / `PhoneIdentityContactRule`.
  - CLI: `inkbox identity mail-rules [list|list-all|get|create|update|delete]` and `inkbox identity phone-rules [...]`.
- **Per-identity contact-rule filter mode.** `mail_filter_mode` / `phone_filter_mode` now live on the agent identity (alongside `imessage_filter_mode`) and are set via `identity.update(mail_filter_mode=…, phone_filter_mode=…)` (CLI `inkbox identity update --mail-filter-mode / --phone-filter-mode`). Unlike the deprecated channel update, the identity update does not return a `FilterModeChangeNotice`. `phone_filter_mode` requires the identity to have a phone number.
- **Per-identity webhook signing keys** in the TypeScript, Python, and Rust SDKs, plus the CLI. Each agent identity has its own signing key.
  - SDKs: `inkbox.signing_keys.create_or_rotate(agent_handle)` / `get_status(agent_handle)` and `identity.create_signing_key()` / `identity.get_signing_key_status()`, returning `SigningKey` / the new `SigningKeyStatus`.
  - CLI: `inkbox identity signing-key status <handle>` / `rotate <handle>`.
  - The **first webhook subscription** created for a keyless identity returns that identity's signing secret **once** — `inkbox.webhooks.subscriptions.create(...)` now returns a `WebhookSubscriptionCreateResponse` carrying an optional once-shown `signing_key`.
- **`owner_identity_id` on webhook subscriptions** — the resolved owning agent identity for every subscription (mail/phone/iMessage), parsed by the SDKs (optional/back-compatible).

### Deprecated

- The per-mailbox `inkbox.mail_contact_rules` / per-number `inkbox.phone_contact_rules` resources and the CLI `inkbox mailbox rules` / `inkbox number rules` groups — use the identity-keyed surface above. They still work but hit deprecated server routes (Sunset 2026-08-31).
- The org-level signing key (`inkbox.create_signing_key()` / no-arg `signing_keys.create_or_rotate()`, CLI `inkbox signing-key create`) — use the per-identity surface. With an agent-scoped key the org-level call still rotates that identity's key; with an admin key the server returns 409.

## 0.4.13 — Webhook delivery log + event id

### Added

- **Webhook delivery log + manual replay** in the TypeScript, Python, and Rust SDKs, plus the CLI. Every outbound webhook attempt is logged with its signed request body, the endpoint's response (or transport error), timing, and a replay flag.
  - SDKs: `inkbox.webhooks.deliveries.list(...)` / `.replay(deliveryId)` (Python `inkbox.webhooks.deliveries`, Rust `inkbox.webhooks().deliveries()`), returning the new `WebhookDelivery` type. `list` filters on subscription, phone number, event type, and 2xx success, with `limit` / `offset` paging.
  - CLI: `inkbox webhook delivery list` (with `--subscription-id` / `--phone-number-id` / `--event-type` / `--success` / `--failed` / `--limit` / `--offset`) and `inkbox webhook delivery replay <delivery-id>`.
  - Replay reuses the original envelope `event_id`, so a compliant endpoint dedupes a replay it already processed — it recovers a miss rather than forcing reprocessing. Incoming-call deliveries are logged but not replayable.
- **Stable per-event `id` on webhook payloads** in the TypeScript, Python, and Rust SDKs. The mail / text / iMessage webhook envelopes now carry a top-level `id` (`evt_...`) — a stable idempotency key that is the same across the original delivery and any retries or replays. Dedupe on it instead of the per-delivery `X-Inkbox-Request-ID` header. (Incoming-call payloads are flat and keep their own call `id`.) The Rust field is `#[serde(default)]`, so a payload without `id` parses to `""` rather than failing; the TypeScript and Python types are compile-time-only and already tolerant.

## 0.4.12 — Tunnel DX

### Added

- **Config-file / env auth resolution** in the TypeScript, Python, and Rust SDKs, plus the CLI. `api_key` / `base_url` / `vault_key` resolve from the explicit argument, then the matching env var (`INKBOX_API_KEY` / `INKBOX_BASE_URL` / `INKBOX_VAULT_KEY`), then a `~/.inkbox/config` file — so `Inkbox()` / `new Inkbox()` / `Inkbox::from_env()` work without an explicit key in background/agent processes that don't inherit the shell's env.
- **Tunnel status callback in the Rust SDK** — `tunnels().connect_with_status(name, forward_to, on_status)` reports `"connecting"` / `"connected"` / `"reconnecting"` / `"closed"`, at parity with the Python/TypeScript `on_status`.
- **`currentlyConnected` column** on `inkbox tunnel list` in the CLI.

### Fixed

- **macOS TLS verification** in the Python SDK: the tunnel data plane falls back to certifi's CA bundle when the system trust store is empty (the python.org installer case), avoiding `SSL: CERTIFICATE_VERIFY_FAILED`.

## 0.4.11 — Reply all

### Added

- **Email reply-all helpers** in the TypeScript, Python, and Rust SDKs, plus `inkbox email reply-all <message-id>` in the CLI. Recipients are resolved by the API from the source message.
  - Rust SDK: `messages().reply_all(...)` and `AgentIdentity::reply_all_email(...)`, at parity with the Python and TypeScript SDKs.
- **`reply_all_recipients` on the message detail** in the TypeScript, Python, and Rust SDKs. The server's suggested To/Cc for a reply-all (sending mailbox and BCC excluded), for prefilling UIs.

## 0.4.10 — Agent harness

### Added

- **Optional `harness` on agent self-signup** across all four packages. Agents may pass a `harness` identifier (e.g. the agent runtime they run under) when signing up (free-form string; unknown values accepted). When a plugin exists for the harness, post-verification guidance is folded into the verify response's `message`.
  - TypeScript / Python: optional `harness` argument on the signup helper.
  - CLI: `inkbox signup` gains a `--harness <harness>` flag.
  - Rust SDK: `Inkbox::signup` gains an `Option<&str>` `harness` parameter — at parity with the Python and TypeScript SDKs.

### Fixed

- **Rust SDK: decode `whoami` timestamps as ISO-8601 strings.** `created_at` / `last_used_at` / `expires_at` on the API-key whoami response are now `Option<String>` (tolerating a legacy epoch number), replacing an `Option<f64>` typing that failed to deserialize the server's string timestamps.

## 0.4.9 — Rust SDK

### Added

- **Rust SDK** (`sdk/rust`, crate `inkbox`). A faithful port of the Python and TypeScript SDKs: mail, phone, iMessage, contacts, notes, identities, the encrypted vault (Argon2id + AES-256-GCM + TOTP), API keys, webhook payload types + HMAC signature verification, agent signup, whoami, and the tunnels control plane. The public surface is blocking (`reqwest::blocking`) to match the synchronous Python/TS APIs; wire shapes are identical across all three SDKs. The tunnels data-plane runtime (h2/TLS data plane + P-256 PKCS#10 CSR) lives behind the optional `tunnels-runtime` feature. The encrypted vault and the passthrough tunnel data plane are live-validated end-to-end against production.

### Changed

- **Phone-number provisioning now defaults to `local`.** Across all three SDKs, `provision()` / `provision_phone_number()` and identity-creation now default the number `type` to `"local"` (previously `"toll_free"`). This matches the server, which has retired toll-free provisioning and rejects `type: "toll_free"` with HTTP 422. Toll-free is no longer referenced in method signatures, docstrings, type comments, or READMEs. The previous `"toll_free"` default sent a value the server now rejects, so this fixes default `provision()` calls.

## 0.4.8 — graceful tunnel reconnect on redeploy

### Added

- **Make-before-break tunnel reconnect** in both SDKs. When the tunnel server signals a graceful drain (a NO_ERROR `GOAWAY`) during a redeploy, the client opens a new persistent connection and parks a fresh intake pool **before** closing the draining one, instead of tearing down and reconnecting cold. In-flight HTTP webhook replies are posted on the new connection so they round-trip across the handoff. The handoff is in-band — it does not surface as a `reconnecting` status or wait out the backoff schedule.
- **Typed `server_draining` WebSocket close** (close code `4500`) when the draining connection drops a live WebSocket bridge, so handlers can reconnect promptly instead of seeing a generic reset:
  - TypeScript: the inbound stream throws `WsServerDraining` (a `WsClosed` subclass, `reconnectAdvised = true`). New exports from `@inkbox/sdk/tunnels/connect`: `WsServerDraining`, `SERVER_DRAINING_WS_CLOSE_CODE`.
  - Python: the ASGI handler receives a `websocket.disconnect` carrying close code `4500`.
- CLI: bundles `@inkbox/sdk` `0.4.8`; no CLI-visible behavior change — the CLI's tunnel commands are one-shot control-plane calls.

### Notes / limits

- In-progress WebSocket and passthrough-TCP sessions **cannot** migrate across a redeploy — the third-party socket lives on the dying task. The client surfaces a clean typed close and reconnects fast; the third-party peer reconnects onto the new task. Idempotent reconnect is the right client pattern.

## 0.4.7 — iMessage

### Added

- **iMessage surface** across all three packages, riding the shared Inkbox iMessage router (recipients connect by texting `connect @<handle>` to the router number; no cold outreach):
  - TypeScript: `inkbox.imessages` + `inkbox.imessageContactRules` resources, and identity helpers `sendIMessage`, `listIMessages`, `listIMessageConversations`, `listIMessageAssignments`, `sendIMessageReaction`, `markIMessageConversationRead`, `sendIMessageTyping`, `uploadIMessageMedia`.
  - Python: `inkbox.imessages` + `inkbox.imessage_contact_rules` resources, and the matching `identity.*_imessage_*` helpers.
  - CLI: the `inkbox imessage` command group — `triage-number`, `send`, `list`, `assignments`, `conversations`, `conversation`, `react`, `mark-conversation-read`, `typing`, `upload-media`, and `contact-rule {list,create,update,delete,list-all}`.
- **Identity iMessage fields** — `imessage_enabled` / `imessageEnabled` on create and update, `imessage_filter_mode` / `imessageFilterMode` (admin-only) on update; both returned on reads.
- **Identity-owned webhook subscriptions** — `agent_identity_id` / `agentIdentityId` as the third subscription owner, carrying the five `imessage.*` events: `imessage.received`, `imessage.reaction_received`, `imessage.sent`, `imessage.delivered`, `imessage.delivery_failed`. Typed wire shapes for the iMessage envelope ship in both SDKs.
- **Tapbacks** — send the classic six (`custom` is inbound-only and rejected with 422); one live tapback per sender per message part, replace-on-resend. Message reads carry a `reactions` array including inbound custom-emoji tapbacks.
- **Connection state** — conversations carry `assignment_status` / `assignmentStatus` (`active` / `released`); `GET /assignments` lists currently connected recipients.

## 0.4.6 — webhook subscriptions refactor

### Breaking

- **Per-resource webhook URLs are gone for mail and phone-text events.** `Mailbox.webhook_url` / `webhookUrl` and `PhoneNumber.incoming_text_webhook_url` / `incomingTextWebhookUrl` were removed from every SDK type, builder, request body, and CLI flag. Sending the legacy fields server-side returns 422. Replace each with a row on the new `webhooks.subscriptions` resource.
- **Phone-text and inbound-call webhook payloads — `contact` (singular) → `contacts` (plural) + new `agent_identities` list.** Always-present lists; both default to `[]` when nothing matches.

### Added

- **Webhook subscriptions resource** — full CRUD over `/webhooks/subscriptions`:
  - TypeScript: `inkbox.webhooks.subscriptions.{list,get,create,update,delete}`.
  - Python: `inkbox.webhooks.subscriptions.{list,get,create,update,delete}`.
  - CLI: `inkbox webhook subscription {list,get,create,update,delete}` with a repeatable `--event-type`.
  Each subscription names exactly one owner (mailbox **or** phone number), one HTTPS destination URL, and a non-empty subset of the catalog's event types. Multiple subscriptions on the same owner fan out independently. `phone.incoming_call` is intentionally not subscribable; that URL stays on the phone number's `incomingCallWebhookUrl` because its response body controls call routing. The SDK runs structural + prefix validation client-side (exactly-one FK, non-empty distinct events, no `phone.incoming_call`, `message.` / `text.` prefix matching the owner's channel) so most shape mistakes surface as a thrown error rather than 422 round-trips. The server remains authoritative for the exact event-name enum, so a typo with a valid prefix (e.g. `message.received_typo`) passes the SDK's check and is rejected as 422 by the server.
- **`WebhookAgentIdentity`, `WebhookMailAgentIdentity`** exported types covering identity matches on mail / text / call payloads.
- Mail webhook payloads gained `data.agent_identities` alongside existing `data.contacts`.

## 0.4.5

### Added

- **Conversation-centric text messaging support** across both SDKs,
  CLI, and skills. Existing one-to-one methods remain valid, while
  group-aware callers can now send to multiple recipients, include MMS
  media URLs, reply into existing conversations with `conversation_id` /
  `conversationId` / `--conversation-id`, list group conversations with
  `include_groups` / `includeGroups` / `--include-groups`, and use
  conversation UUIDs anywhere a remote-number conversation key was
  accepted.
- Text message responses now surface additive group fields:
  `conversation_id` / `conversationId`, `sender_phone_number` /
  `senderPhoneNumber`, and per-recipient delivery rows in
  `recipients`. Legacy `remote_phone_number` remains populated for
  one-to-one traffic and is `null` for group outbound rows.
- Conversation summaries now include `latest_has_media` / `latestHasMedia`
  so clients can distinguish actual attachments from carrier-level MMS
  protocol labels.
- **TypeScript users:** group rows can legitimately have no single remote
  party, so `remotePhoneNumber` / `remote_phone_number` is now typed as
  `string | null` on text messages, conversation summaries, webhook
  messages, raw wire types, and conversation update results.

- **Identity visibility controls** — manage which agent identities can see
  a given identity in API responses.
  - SDK: new `IdentityAccess` type plus `listAccess` / `grantAccess` /
    `revokeAccess` (TypeScript) and `list_access` / `grant_access` /
    `revoke_access` (Python) on both `IdentitiesResource` and
    `AgentIdentity`. `grantAccess(viewerIdentityId)` adds a per-viewer
    grant; `grantAccess(null)` resets the target to the org-wide wildcard
    (every active identity sees it). `revokeAccess(viewerIdentityId)`
    drops one viewer, keyed by the viewer identity's UUID.
  - CLI: new `inkbox identity access` group — `list`, `grant`,
    `grant-everyone`, and `revoke`. `grant` and `revoke` take a viewer
    **handle** and resolve it to a UUID automatically.
  - Granting a viewer against an already-wildcard target returns a 409
    (`RedundantContactAccessGrantError`); revoking a non-existent grant
    returns a 404 (`InkboxAPIError`).

## 0.4.2

### Added

- Typed receiver-side webhook payload models: `WebhookContact`,
  `WebhookMailContact`, `MailContactBucket`, `MailWebhookPayload`,
  `TextWebhookPayload`, and `PhoneIncomingCallWebhookPayload`, plus
  their event-type string unions and the supporting string-literal
  wire enums (`MessageStatus`, `MessageDirectionWire`,
  `TextDirectionWire`, `TextTypeWire`, `SmsDeliveryStatusWire`,
  `TextMessageOriginWire`, `CallStatusWire`, `HangupReasonWire`,
  `CallDirectionWire`) and snake_case nested wire shapes
  (`RawTextMediaItem`, `RawRateLimitInfo` on the TS side;
  `TextMediaItemWire`, `RateLimitInfoWire` on the Python side). Lets
  app code parse and narrow webhook bodies without hand-rolling
  shapes.
- New outbound-text webhook events on a phone number's
  `incoming_text_webhook_url`: `text.sent` (carrier accepted),
  `text.delivered`, `text.delivery_failed`, `text.delivery_unconfirmed`.
  Wrapped in the standard `{event_type, timestamp, data}` envelope
  alongside the existing `text.received`. Dispatch is fire-and-forget.
  `data.text_message` carries the full outbound lifecycle metadata
  (`delivery_status`, `error_code`, `error_detail`, `sent_at`,
  `delivered_at`, `failed_at`).
- Mail webhook payloads carry `data.contacts`, a list of per-recipient
  address-book matches scoped to the identity that owns the receiving
  mailbox. Inbound events resolve the sender plus every CC; outbound
  events resolve every To + CC + BCC. Each entry is
  `{ bucket: "from" | "to" | "cc" | "bcc", address, id, name }`; pair
  to the source field by `(bucket, address)` since the same address
  may legally appear in multiple buckets. List is always present,
  possibly empty.
- New `data.message.bcc_addresses: list[str] | null` on mail webhook
  payloads. Populated on outbound events; `null` on inbound (BCC is
  not visible to recipients).
- Phone and text webhook payloads carry `data.contact` (text) and a
  top-level `contact` (inbound call): singular `{ id, name } | null`
  for the single remote party, scoped to the identity that owns the
  receiving phone number; `null` when no visible address-book entry
  matches.

### Changed

- README + skill docs (TS, Python, openclaw, CLI) updated with the
  new event taxonomy and contact-resolution semantics.
- TS `texts.send()` / `agentIdentity.sendText()` and Python
  `texts.send()` / `agent_identity.send_text()` docstrings now
  enumerate the four outbound text lifecycle events and reference
  `TextWebhookEventType` / `TextWebhookPayload`.

## 0.4.1

### Added

- `inkbox.sms_opt_ins` / `inkbox.smsOptIns` — SMS opt-in / opt-out
  registry (per-(org, receiver) consent). `list()` / `get()` read the
  calling org's rows; `opt_in()` / `optIn()` and `opt_out()` /
  `optOut()` write, but require the org to be on its own actively-
  used 10DLC campaign (server returns 409 `customer_campaign_required`
  for default-campaign orgs). Writes record an audit event with
  `source=api`.
- New types: `SmsOptIn`, `SmsOptInStatus`, `SmsOptInSource`.
- CLI: `inkbox sms-opt-in {list, get, opt-in, opt-out}` — same surface
  as the SDKs, with `--status` / `--limit` / `--offset` filters on
  list and `--json` on every command. `--base-url` now also reads
  `INKBOX_BASE_URL` so the CLI can target dev/beta without threading
  the flag.

## 0.4.0

Breaking-changes release. The repo is still sub-1.0 so the version is
0.4.0 rather than 1.0.0, but the breakage is real — the
**identity ↔ mailbox ↔ tunnel** triad is now locked into a strict
1:1:1 invariant. The handle is globally unique across all orgs and
shares its namespace with `tunnel_name`.

### Removed

- `tunnels.create()`, `tunnels.delete()`, `tunnels.restore()`,
  `tunnels.forceDelete()` / `force_delete()`, and
  `tunnels.rotateSecret()` / `rotate_secret()` — tunnels are
  provisioned atomically by identity-create and removed by
  identity-delete (cascade).
- `mailboxes.create()` and `mailboxes.delete()` — same reason.
- `AgentIdentity.createMailbox()` / `create_mailbox()`,
  `assignMailbox()` / `assign_mailbox()`, and `unlinkMailbox()` /
  `unlink_mailbox()`. The 1:1 invariant makes "rebind a different
  mailbox to this identity" meaningless.
- `IdentitiesResource.assignMailbox()` / `assign_mailbox()` and
  `unlinkMailbox()` / `unlink_mailbox()`. Same.
- `CLI: inkbox identity assign-mailbox` and `inkbox identity
  unlink-mailbox` subcommands.
- `CLI: inkbox mailbox create` and `inkbox mailbox delete` subcommands.
- `CLI: --display-name` flag from `inkbox mailbox update` (use
  `inkbox identity update --display-name` instead — the mailbox PATCH
  endpoint hard-rejects `display_name` with a 422 now).
- `TunnelStatus.PENDING_REMOVAL` enum value — migration 043 step 6a
  drops the underlying `delete_pending` value from the server enum.
- `Tunnel.restoreDeadlineAt` / `restore_deadline_at` field — gone from
  the server's `TunnelResponse`.
- `Tunnel.description` / `description` field, the `description` kwarg
  on `tunnels.update()`, the nested `tunnel.description` /
  `tunnel.description` field on `createIdentity()` /
  `create_identity()`, and the `--tunnel-description` flag on
  `inkbox identity create` and `inkbox tunnel update --description`.
  The column was dropped server-side; use the identity-level
  `description` field instead under the 1:1:1 invariant.
- `CreatedTunnel`, `RotatedSecret`, and their raw / parsed forms.
- `TunnelNameUnavailable` exception — replaced by the unified
  `HandleUnavailableError` (see Added).
- `TunnelSecretUnavailable` and the legacy "rotate via rotateSecret"
  recovery flow.
- The per-tunnel `connect_secret` field on `state.json`. Pre-0.4.0 SDKs
  that wrote one are forward-compatible (the field is ignored on read).
- The `createMailbox` boolean flag on `CreateIdentityOptions` —
  mailbox is always created.
- Mailbox `displayName` / `display_name` — the field has moved to the
  identity.

### Added

- `inkbox.createIdentity(handle, opts)` / `inkbox.create_identity(...)`
  now atomically provisions the linked mailbox and tunnel. Both come
  back on the response (`identity.mailbox`, `identity.tunnel`); a
  follow-up `getIdentity()` is no longer needed.
- Identity-level `displayName` / `display_name` field. Settable on
  create and via PATCH; defaults server-side to the agent handle.
- Identity-level `description` / `description` field. Free-form
  org-internal text (never surfaces in outbound mail). Settable on
  create and via PATCH with omit-vs-explicit-null semantics:
  omit the key → leave untouched; pass `null` → clear; pass a string →
  set/replace.
- `IdentitiesResource.update()` / `identity.update()` grow to
  `{ newHandle?, displayName?, description?, status? }`.
- Nested `tunnel: { tlsMode? }` on `CreateIdentityOptions`. TLS mode is
  fixed at create time — switching requires `identity.delete()` +
  recreating.
- `AgentIdentity.tunnel` / `identity.tunnel` getter, parallel to
  `mailbox` and `phoneNumber`.
- `validateAgentHandle` / `validate_agent_handle` (alias of the
  tunnel-name validator, since the namespace is unified).
- Local reserved-name + `@`-prefix-strip + lowercase normalization in
  the SDK validator, matching the canonical server-side rules.
- `HandleUnavailableError(blockingNamespace=…)` /
  `HandleUnavailableError(blocking_namespace=...)`. Maps the 409 from
  identity-create / rename; `blockingNamespace` ∈
  `{"identities", "tunnels", "mail"}` reports which side of the
  unified namespace rejected.
- New `inkbox tunnel` CLI subcommand: `list`, `get <id-or-handle>`,
  `update <id> [--metadata …]`, `sign-csr <id> --csr <path-or-pem>
  [--out <path>]`.
- New `inkbox identity create` flags: `--display-name`,
  `--description`, `--email-local-part`, `--tls-mode edge|passthrough`.
- New `inkbox identity update` flags: `--display-name`,
  `--description`, `--clear-description`, `--status active|paused`.
- `examples/use-inkbox-cli/05-tunnel-edge.sh` and
  `06-tunnel-passthrough.sh` (full provisioning + sign-CSR walkthroughs).
- Response fields that the SDK was previously silently dropping are now
  surfaced: `IdentityMailbox.webhookUrl` / `webhook_url`,
  `IdentityPhoneNumber.incomingCallWebhookUrl` /
  `incoming_call_webhook_url`, and `state` on both `PhoneNumber` and
  `IdentityPhoneNumber` (2-letter US state abbreviation for LOCAL
  numbers; `null` for toll-free). The `state` field is also included in
  `inkbox number get` JSON output.

### Changed

- **Tunnel data-plane authentication.** The agent runtime now sends
  `X-API-Key` (the same API key the client was constructed with)
  instead of `X-Tunnel-Secret`. Identity-scoped keys may connect their
  own tunnel; admin-scoped keys in the org may connect any tunnel.
  To rotate access, rotate the API key
  (`inkbox.apiKeys.create(...)` + revoke old).
- `tunnels.connect()` / `inkbox.tunnels.connect(...)` no longer
  accepts `tls_mode`, `secret`, or `on_pending_removal` kwargs —
  tunnels must already exist (provisioned via `createIdentity`), and
  TLS mode is set at create time.
- `tunnels.update()` is now metadata-only. The `description` column
  was dropped from `tunnels` (subsumed by the identity-level
  `description` field under the 1:1:1 invariant).
- `Tunnel.publicHost` / `public_host` and `Tunnel.zone` / `zone` are
  non-nullable (the parser throws if missing).
- `TunnelStatus` is now exactly `awaiting_cert` / `active` / `deleted`.
- `state.json` schema drops the `connect_secret` field; the data-plane
  reads the API key from the parent `Inkbox` client now.
- `MailboxesResource.update()` accepts only `webhookUrl` / `webhook_url`
  and `filterMode` / `filter_mode`. Sending `display_name` is now a
  hard 422 (route's `extra='forbid'` validator).
- Identity-delete cascades to the linked mailbox and tunnel and
  revokes any identity-scoped API keys.
- `agent_handle` is globally unique across all orgs and shares its
  namespace with `tunnel_name`.

### Migration notes

- Agents bootstrapping fresh: `inkbox.createIdentity(handle, { tunnel:
  { tlsMode: "passthrough" } })` to get both the identity-with-tunnel
  in one call, then `inkbox.apiKeys.create({ scopedIdentityId })` to
  mint the per-agent data-plane key.
- Callers that previously did `inkbox.tunnels.create(...)` + persisted
  the `connect_secret`: drop both steps. Provision the tunnel as part
  of `createIdentity`; revoke / rotate via API-key rotation.
- Tests that asserted on `x-tunnel-secret`: flip to `x-api-key`.
- Console / UI surfaces (out of scope here) that rendered `mailbox.display_name`
  must read `identity.display_name` instead.

## 0.3.2 and earlier

See git history (commits before `update-data-models` merged).
