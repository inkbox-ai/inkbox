//! Receiver-side webhook payload types.
//!
//! Wire-shape only: every field is snake_case so a payload deserializes
//! straight off `serde_json` without a transformer. Enum-valued fields are
//! string enums whose `#[serde(rename = ...)]` values match the Python
//! `Literal[...]` unions in `inkbox/webhooks.py` exactly.

use crate::phone::types::{HostedAgentAuthorityMode, OnScreener, OnVoicemail, VoicemailDetection};
use serde::{Deserialize, Serialize};

pub type CompanionMailWebhookPayload = crate::companion::WithCompanion<MailWebhookPayload>;
pub type CompanionTextWebhookPayload = crate::companion::WithCompanion<TextWebhookPayload>;
pub type CompanionIMessageWebhookPayload = crate::companion::WithCompanion<IMessageWebhookPayload>;

// ---- Wire union types ----------------------------------------------------

/// Direction of a mail message on the wire.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum MessageDirectionWire {
    Inbound,
    Outbound,
}

/// Lifecycle status of a mail message on the wire.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum MessageStatus {
    Queued,
    Sent,
    Delivered,
    Bounced,
    Failed,
    Received,
    Deleted,
}

/// Direction of a text message on the wire.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum TextDirectionWire {
    Inbound,
    Outbound,
}

/// Whether a text is an SMS or MMS.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum TextTypeWire {
    Sms,
    Mms,
}

/// Carrier delivery status of an outbound SMS/MMS.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum SmsDeliveryStatusWire {
    Queued,
    Sent,
    Delivered,
    DeliveryFailed,
    DeliveryUnconfirmed,
    SendingFailed,
}

/// Whether a text was user-initiated or an automatic reply.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum TextMessageOriginWire {
    UserInitiated,
    AutoReply,
}

/// Direction of a phone call on the wire.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum CallDirectionWire {
    Outbound,
    Inbound,
}

/// Lifecycle status of a phone call on the wire.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum CallStatusWire {
    Initiated,
    Ringing,
    Answered,
    Completed,
    Failed,
    Canceled,
}

/// Why a call ended. `Unknown` covers reasons added after this release.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum HangupReasonWire {
    Local,
    Remote,
    MaxDuration,
    Voicemail,
    Rejected,
    Failed,
    NoAnswer,
    Missed,
    Busy,
    Dropped,
    SilenceTimeout,
    #[serde(other)]
    Unknown,
}

/// Where a call originated.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum CallOriginWire {
    DedicatedNumber,
    SharedImessageNumber,
    DedicatedImessageNumber,
}

// ---- Nested wire shapes --------------------------------------------------

/// MMS media attachment (snake_case wire shape).
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TextMediaItemWire {
    #[serde(default)]
    pub transcription: Option<crate::media::MediaTranscription>,
    #[serde(default)]
    pub id: Option<String>,
    pub content_type: String,
    pub size: i64,
    pub url: String,
}

/// Per-recipient outbound SMS/MMS delivery state.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TextMessageRecipientWire {
    pub recipient_phone_number: String,
    pub delivery_status: Option<SmsDeliveryStatusWire>,
    pub carrier: Option<String>,
    pub line_type: Option<String>,
    pub error_code: Option<String>,
    pub error_detail: Option<String>,
    pub sent_at: Option<String>,
    pub delivered_at: Option<String>,
    pub failed_at: Option<String>,
}

/// Org rate-limit snapshot on inbound-call payloads.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RateLimitInfoWire {
    pub calls_used: i64,
    pub calls_remaining: i64,
    pub calls_limit: i64,
    pub minutes_used: f64,
    pub minutes_remaining: f64,
    pub minutes_limit: i64,
}

// ---- Shared --------------------------------------------------------------

/// Address-book match for a remote party on a phone or text webhook event.
///
/// Surfaced as a list -- pass `id` to `inkbox.contacts.get()` to hydrate.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WebhookContact {
    pub id: String,
    /// The contact's name, or `None` when the contact has no name on file.
    /// Never falls back to the phone number or email address.
    #[serde(default)]
    pub name: Option<String>,
    /// Active contact memories, newest first. Defaults empty for older replays.
    #[serde(default)]
    pub memories: Vec<String>,
}

/// Identity match for a remote party on a phone or text webhook event.
///
/// Set when the remote party is an active agent identity in the same org
/// that is visible to the receiver.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WebhookAgentIdentity {
    pub id: String,
    pub agent_handle: String,
    pub display_name: Option<String>,
}

// ---- Conversation context ------------------------------------------------

/// Which conversation grain a context class was resolved over.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum WebhookContextScopeWire {
    Thread,
    Conversation,
    Contact,
}

/// How a context class was bounded: last-N items or a time window.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum WebhookContextModeWire {
    Count,
    Window,
}

/// Why a configured context class shipped empty.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum WebhookContextSkipReasonWire {
    NoContact,
    NoResource,
    Unavailable,
}

/// Channel a merged texts-class context item came from.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum WebhookContextTextChannelWire {
    Sms,
    Imessage,
    #[serde(rename = "whatsapp")]
    WhatsApp,
}

/// Slim mail context item: metadata + snippet only; bodies are omitted.
///
/// Item-level nullable fields (`subject`/`snippet`) are present-with-`null` on
/// the wire, not omitted; `Option` deserializes either form.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WebhookContextMailItem {
    pub id: String,
    pub direction: String,
    pub from_address: String,
    pub to_addresses: Vec<String>,
    pub created_at: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub subject: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub snippet: Option<String>,
    /// Owning mailbox address; with `id`, fetch the full body via
    /// `messages.get(email_address, id)`. `default` tolerates pre-feature payloads.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub email_address: Option<String>,
}

/// One merged texts-class context item (SMS or iMessage).
///
/// `media` is metadata only (`{"count": N}`), never URLs; kept as a free JSON
/// object. Item-level nullable fields are present-with-`null` on the wire.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WebhookContextTextItem {
    pub id: String,
    pub channel: WebhookContextTextChannelWire,
    pub direction: String,
    pub text: String,
    pub text_truncated: bool,
    pub created_at: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub sender: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub status: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub media: Option<serde_json::Value>,
}

/// One transcript entry: a turn or the abridgment marker.
///
/// Every field is optional; the server omits unset keys. A turn carries
/// `party`/`text`/`ts_ms` (plus `truncated` when char-cut); the abridgment
/// marker carries `marker`/`omitted_turns`/`omitted_ms`. Discriminate on the
/// presence of `marker`.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WebhookTranscriptEntry {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub phone_number: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub party: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub text: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub ts_ms: Option<i64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub truncated: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub marker: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub omitted_turns: Option<i64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub omitted_ms: Option<i64>,
}

/// One calls-class item: metadata plus its (possibly abridged) transcript.
///
/// `remote_number` is the far-end number; `duration` is the call length in
/// whole seconds. Item-level nullable fields are present-with-`null` on the
/// wire.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WebhookContextCallItem {
    pub call_id: String,
    pub abridged: bool,
    pub transcript: Vec<WebhookTranscriptEntry>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub direction: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub remote_number: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub duration: Option<i64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub started_at: Option<String>,
}

/// A single item in a context block. Untagged: the wire shape has no
/// discriminator, so receivers (and serde) discriminate on field presence —
/// mail carries `from_address`, texts carry `channel`, calls carry `call_id`.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(untagged)]
pub enum WebhookContextItem {
    Mail(WebhookContextMailItem),
    Text(WebhookContextTextItem),
    Call(WebhookContextCallItem),
}

/// One delivered context class under `data.context`.
///
/// Block-level optional fields (`mode`/`requested`/`hours`/`skipped`) are
/// absent (not null) when unset — this differs from item-level nullable fields,
/// which are present-with-`null`. `items` is chronological oldest-first and
/// excludes the trigger; a skipped class ships `items: []` plus `skipped`.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WebhookContextBlock {
    pub scope: WebhookContextScopeWire,
    pub items: Vec<WebhookContextItem>,
    pub truncated: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub mode: Option<WebhookContextModeWire>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub requested: Option<i64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub hours: Option<i64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub skipped: Option<WebhookContextSkipReasonWire>,
}

/// `data.context` value — only configured classes appear.
///
/// Present only on received events whose subscription opted in via
/// `context_config`. Capped at 256 KB; over-cap classes drop oldest items and
/// set `truncated: true`.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WebhookContext {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub email: Option<WebhookContextBlock>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub texts: Option<WebhookContextBlock>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub calls: Option<WebhookContextBlock>,
}

// ---- Mail ----------------------------------------------------------------

/// Mail webhook event-type discriminator.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum MailWebhookEventType {
    #[serde(rename = "message.received")]
    MessageReceived,
    #[serde(rename = "message.sent")]
    MessageSent,
    #[serde(rename = "message.forwarded")]
    MessageForwarded,
    #[serde(rename = "message.delivered")]
    MessageDelivered,
    #[serde(rename = "message.bounced")]
    MessageBounced,
    #[serde(rename = "message.failed")]
    MessageFailed,
}

/// Which recipient list a mail webhook contact/identity was matched from.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum MailContactBucket {
    From,
    To,
    Cc,
    Bcc,
}

/// Per-recipient address-book match on a mail webhook event.
///
/// Mail events resolve every relevant recipient (inbound: sender + CC;
/// outbound: every To + CC + BCC) and surface each match as its own entry.
/// Pair to the source field by `(bucket, address)`, not by `address` alone --
/// the same address may appear in multiple buckets on a single send, producing
/// one entry per bucket. The list is sparse: only matched recipients appear.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WebhookMailContact {
    pub bucket: MailContactBucket,
    pub address: String,
    pub id: String,
    /// The contact's name, or `None` when the contact has no name on file.
    /// Never falls back to the email address.
    #[serde(default)]
    pub name: Option<String>,
    /// Active contact memories, newest first. Defaults empty for older replays.
    #[serde(default)]
    pub memories: Vec<String>,
}

/// Per-recipient identity match on a mail webhook event. Same shape as
/// [`WebhookMailContact`] but with `agent_handle` / `display_name` instead of
/// `name`.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WebhookMailAgentIdentity {
    pub bucket: MailContactBucket,
    pub address: String,
    pub id: String,
    pub agent_handle: String,
    pub display_name: Option<String>,
}

/// Fate of the body on an inbound `message.received` webhook.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum MailBodyState {
    /// The whole plain-text body shipped in `body`.
    Complete,
    /// `body` is a prefix; fetch the rest by message id.
    Truncated,
    /// The message had no usable plain-text body.
    Unavailable,
}

/// Stored mail message. `message_id` is the RFC 5322 `Message-ID` header value
/// (not Inkbox's row id -- that's `id`). `bcc_addresses` is only populated on
/// outbound events; inbound payloads carry `None` (BCC is not visible to
/// recipients).
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MailWebhookMessage {
    /// Receipt-time admission; omitted when unknown or inapplicable.
    #[serde(
        default,
        deserialize_with = "crate::sender_access::deserialize_optional",
        skip_serializing_if = "Option::is_none"
    )]
    pub sender_access: Option<crate::SenderAccess>,
    pub id: String,
    pub mailbox_id: String,
    pub thread_id: Option<String>,
    pub message_id: Option<String>,
    pub from_address: String,
    pub to_addresses: Vec<String>,
    pub cc_addresses: Option<Vec<String>>,
    pub bcc_addresses: Option<Vec<String>>,
    pub subject: Option<String>,
    pub snippet: Option<String>,
    /// Owning mailbox address; with `id`, fetch the full body via
    /// `messages.get(email_address, id)`. `default` tolerates pre-feature payloads.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub email_address: Option<String>,
    /// Plain-text body on inbound `message.received` only (present-with-`null`
    /// elsewhere). Whole under the size cap, else a prefix — see `body_state`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub body: Option<String>,
    /// `complete` / `truncated` / `unavailable`. Typed so consumers can match
    /// exhaustively; an unknown value fails to deserialize rather than silently.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub body_state: Option<MailBodyState>,
    /// `true` when `body` is a prefix; fetch the rest by `id`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub body_truncated: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub body_total_chars: Option<u64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub body_included_chars: Option<u64>,
    pub direction: MessageDirectionWire,
    pub status: MessageStatus,
    pub has_attachments: bool,
    pub created_at: Option<String>,
}

/// Wrapper under `MailWebhookPayload.data`.
///
/// `contacts` and `agent_identities` are both always present, possibly empty.
/// Wire order is `from` -> `to` -> `cc` -> `bcc`, then within each bucket by
/// source-field order; receivers should pair by `(bucket, address)` rather
/// than relying on the order. A peer can match both a contact and an agent
/// identity -- two rows are emitted; receivers decide precedence.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MailWebhookData {
    pub message: MailWebhookMessage,
    pub contacts: Vec<WebhookMailContact>,
    pub agent_identities: Vec<WebhookMailAgentIdentity>,
    // Present only on the channel's `*.received` event, and only when the
    // subscription opted in via `context_config`. Absent on sent /
    // delivery-status events even though this shared type permits the key.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub context: Option<WebhookContext>,
}

/// Top-level mail webhook payload (`{event_type, timestamp, data}` envelope).
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MailWebhookPayload {
    /// Stable per-event id (`evt_...`); idempotency key, stable across replays.
    // `serde(default)` so payloads that predate this field (older or
    // mixed-deployment servers, recorded fixtures) still deserialize instead of
    // hard-failing on a missing field; an absent id parses to "".
    #[serde(default)]
    pub id: String,
    pub event_type: MailWebhookEventType,
    pub timestamp: String,
    pub data: MailWebhookData,
}

// ---- Text ----------------------------------------------------------------

/// Phone-text webhook event-type discriminator.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum TextWebhookEventType {
    #[serde(rename = "text.received")]
    TextReceived,
    #[serde(rename = "text.sent")]
    TextSent,
    #[serde(rename = "text.delivered")]
    TextDelivered,
    #[serde(rename = "text.delivery_failed")]
    TextDeliveryFailed,
    #[serde(rename = "text.delivery_unconfirmed")]
    TextDeliveryUnconfirmed,
}

/// Stored text message. `is_blocked` is not part of the wire body -- blocked
/// texts never reach the webhook.
///
/// Field population by traffic shape:
///   * `remote_phone_number`: populated on inbound and on outbound 1:1; `None`
///     on group outbound (per-recipient state lives in `recipients`).
///   * `delivery_status`: populated on outbound. On group outbound this is the
///     message-level rollup across `recipients`; on inbound it is `None`.
///   * Legacy top-level lifecycle details (`error_code`, `error_detail`,
///     `sent_at`, `delivered_at`, `failed_at`): populated only on outbound 1:1.
///     On group outbound the per-recipient values live in `recipients`; on
///     inbound all five are `None`.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TextWebhookMessage {
    /// Receipt-time admission; omitted when unknown or inapplicable.
    #[serde(
        default,
        deserialize_with = "crate::sender_access::deserialize_optional",
        skip_serializing_if = "Option::is_none"
    )]
    pub sender_access: Option<crate::SenderAccess>,
    pub id: String,
    pub direction: TextDirectionWire,
    pub local_phone_number: String,
    pub remote_phone_number: Option<String>,
    pub text: Option<String>,
    #[serde(rename = "type")]
    pub type_: TextTypeWire,
    pub media: Option<Vec<TextMediaItemWire>>,
    pub is_read: bool,
    pub delivery_status: Option<SmsDeliveryStatusWire>,
    pub origin: TextMessageOriginWire,
    pub error_code: Option<String>,
    pub error_detail: Option<String>,
    pub sent_at: Option<String>,
    pub delivered_at: Option<String>,
    pub failed_at: Option<String>,
    pub conversation_id: Option<String>,
    pub sender_phone_number: Option<String>,
    pub recipients: Option<Vec<TextMessageRecipientWire>>,
    pub created_at: String,
    pub updated_at: String,
}

/// Wrapper under `TextWebhookPayload.data`.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TextWebhookData {
    pub text_message: TextWebhookMessage,
    pub contacts: Vec<WebhookContact>,
    pub agent_identities: Vec<WebhookAgentIdentity>,
    pub recipient_phone_number: Option<String>,
    // Present only on the channel's `*.received` event, and only when the
    // subscription opted in via `context_config`. Absent on sent /
    // delivery-status events even though this shared type permits the key.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub context: Option<WebhookContext>,
}

/// Top-level phone-text webhook payload (`{event_type, timestamp, data}`).
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TextWebhookPayload {
    /// Stable per-event id (`evt_...`); idempotency key, stable across replays.
    // `serde(default)` so payloads that predate this field (older or
    // mixed-deployment servers, recorded fixtures) still deserialize instead of
    // hard-failing on a missing field; an absent id parses to "".
    #[serde(default)]
    pub id: String,
    pub event_type: TextWebhookEventType,
    pub timestamp: String,
    pub data: TextWebhookData,
}

// ---- iMessage ------------------------------------------------------------

/// iMessage webhook event-type discriminator.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum IMessageWebhookEventType {
    #[serde(rename = "imessage.received")]
    Received,
    #[serde(rename = "imessage.reaction_received")]
    ReactionReceived,
    #[serde(rename = "imessage.sent")]
    Sent,
    #[serde(rename = "imessage.delivered")]
    Delivered,
    #[serde(rename = "imessage.delivery_failed")]
    DeliveryFailed,
}

/// Direction of an iMessage on the wire.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum IMessageDirectionWire {
    Inbound,
    Outbound,
}

/// Transport service used for an iMessage.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum IMessageServiceWire {
    Imessage,
    Sms,
    Rcs,
}

/// Whether an iMessage payload is a plain message or a carousel.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum IMessageTypeWire {
    Message,
    Carousel,
}

/// Delivery status of an iMessage on the wire.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum IMessageDeliveryStatusWire {
    Registered,
    Pending,
    Queued,
    Accepted,
    Sent,
    Delivered,
    Declined,
    Error,
    Received,
}

/// Tapback reaction kind on the wire.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum IMessageReactionTypeWire {
    Love,
    Like,
    Dislike,
    Laugh,
    Emphasize,
    Question,
    Eyes,
    Custom,
}

/// iMessage send-style effect on the wire.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum IMessageSendStyleWire {
    Celebration,
    ShootingStar,
    Fireworks,
    Lasers,
    Love,
    Confetti,
    Balloons,
    Spotlight,
    Echo,
    Invisible,
    Gentle,
    Loud,
    Slam,
}

/// iMessage media attachment (snake_case wire shape).
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct IMessageMediaItemWire {
    #[serde(default)]
    pub transcription: Option<crate::media::MediaTranscription>,
    #[serde(default)]
    pub id: Option<String>,
    pub content_type: Option<String>,
    pub size: Option<i64>,
    pub url: String,
}

/// Per-recipient outbound iMessage delivery state.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct IMessageRecipientWire {
    pub remote_number: String,
    pub delivery_status: Option<IMessageDeliveryStatusWire>,
    pub service: Option<IMessageServiceWire>,
    pub error_code: Option<String>,
    pub error_message: Option<String>,
    pub error_reason: Option<String>,
    pub error_detail: Option<String>,
    pub sent_at: Option<String>,
    pub delivered_at: Option<String>,
    pub failed_at: Option<String>,
}

/// A live tapback attached to a message (snake_case wire shape).
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct IMessageMessageReactionWire {
    pub id: String,
    pub direction: IMessageDirectionWire,
    pub reaction: IMessageReactionTypeWire,
    pub custom_emoji: Option<String>,
    pub remote_number: String,
    pub part_index: i64,
    pub created_at: String,
}

/// Stored iMessage. `is_blocked` is not part of the wire body -- blocked
/// messages never reach the webhook. Group messages have no assignment and
/// include sender/participant fields. Dedicated inbound remote_number values may
/// be non-phone, receive-only sender addresses.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct IMessageWebhookMessage {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub local_number: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub line_type: Option<String>,
    /// Receipt-time admission; omitted when unknown or inapplicable.
    #[serde(
        default,
        deserialize_with = "crate::sender_access::deserialize_optional",
        skip_serializing_if = "Option::is_none"
    )]
    pub sender_access: Option<crate::SenderAccess>,
    pub id: String,
    pub conversation_id: String,
    pub assignment_id: Option<String>,
    pub direction: IMessageDirectionWire,
    pub remote_number: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub sender_number: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub participants: Option<Vec<String>>,
    #[serde(default)]
    pub is_group: bool,
    pub content: Option<String>,
    pub message_type: IMessageTypeWire,
    pub service: IMessageServiceWire,
    pub send_style: Option<IMessageSendStyleWire>,
    pub media: Option<Vec<IMessageMediaItemWire>>,
    pub was_downgraded: Option<bool>,
    pub status: Option<IMessageDeliveryStatusWire>,
    pub error_code: Option<String>,
    pub error_message: Option<String>,
    pub error_reason: Option<String>,
    pub error_detail: Option<String>,
    pub is_read: bool,
    pub recipients: Option<Vec<IMessageRecipientWire>>,
    pub reactions: Option<Vec<IMessageMessageReactionWire>>,
    pub created_at: String,
    pub updated_at: String,
}

/// A tapback reaction on an iMessage (snake_case wire shape).
///
/// `custom_emoji` carries the literal emoji when `reaction` is `"custom"`;
/// `None` for named reactions.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct IMessageWebhookReaction {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub local_number: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub line_type: Option<String>,
    pub id: String,
    pub conversation_id: String,
    pub assignment_id: Option<String>,
    pub target_message_id: String,
    pub direction: IMessageDirectionWire,
    pub reaction: IMessageReactionTypeWire,
    pub custom_emoji: Option<String>,
    pub remote_number: String,
    pub part_index: i64,
    pub created_at: String,
    pub updated_at: String,
}

/// Wrapper under `IMessageWebhookPayload.data`.
///
/// Exactly one of `message` (`imessage.received` and the delivery lifecycle
/// events `imessage.sent` / `imessage.delivered` / `imessage.delivery_failed`)
/// or `reaction` (`imessage.reaction_received`) is populated. `contacts` and
/// `agent_identities` resolve the remote number against the conversation identity's
/// visible contact book and identity graph; both are always present, possibly
/// empty.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct IMessageWebhookData {
    pub message: Option<IMessageWebhookMessage>,
    pub reaction: Option<IMessageWebhookReaction>,
    pub contacts: Vec<WebhookContact>,
    pub agent_identities: Vec<WebhookAgentIdentity>,
    // Present only on the channel's `*.received` event, and only when the
    // subscription opted in via `context_config`. Absent on sent /
    // delivery-status / reaction events even though this shared type permits
    // the key.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub context: Option<WebhookContext>,
}

/// Top-level iMessage webhook payload (`{event_type, timestamp, data}`).
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct IMessageWebhookPayload {
    /// Stable per-event id (`evt_...`); idempotency key, stable across replays.
    // `serde(default)` so payloads that predate this field (older or
    // mixed-deployment servers, recorded fixtures) still deserialize instead of
    // hard-failing on a missing field; an absent id parses to "".
    #[serde(default)]
    pub id: String,
    pub event_type: IMessageWebhookEventType,
    pub timestamp: String,
    pub data: IMessageWebhookData,
}

/// iMessage webhook message with nullable threading metadata.
pub type ThreadedIMessageWebhookMessage =
    crate::imessage::WithIMessageThread<IMessageWebhookMessage>;

/// Thread-aware webhook data. Existing webhook types remain source-compatible.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ThreadedIMessageWebhookData {
    pub message: Option<ThreadedIMessageWebhookMessage>,
    pub reaction: Option<IMessageWebhookReaction>,
    pub contacts: Vec<WebhookContact>,
    pub agent_identities: Vec<WebhookAgentIdentity>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub context: Option<WebhookContext>,
}

/// Top-level iMessage webhook payload retaining threading metadata.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ThreadedIMessageWebhookPayload {
    #[serde(default)]
    pub id: String,
    pub event_type: IMessageWebhookEventType,
    pub timestamp: String,
    pub data: ThreadedIMessageWebhookData,
}

// ---- Inbound call (FLAT - no envelope) -----------------------------------

/// Inbound call payload. **Flat** -- no `{event_type, timestamp, data}`
/// envelope; `contacts` / `agent_identities` sit at the top level.
/// `is_blocked` is not part of the wire body -- blocked calls never reach the
/// webhook. `direction` is always `"inbound"`.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PhoneIncomingCallWebhookPayload {
    pub id: String,
    pub local_phone_number: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub line_type: Option<String>,
    pub remote_phone_number: String,
    pub direction: CallDirectionWire,
    pub status: CallStatusWire,
    pub client_websocket_url: Option<String>,
    pub use_inkbox_tts: Option<bool>,
    pub use_inkbox_stt: Option<bool>,
    pub hangup_reason: Option<HangupReasonWire>,
    pub started_at: Option<String>,
    pub ended_at: Option<String>,
    pub created_at: String,
    pub updated_at: String,
    pub rate_limit: Option<RateLimitInfoWire>,
    pub contacts: Vec<WebhookContact>,
    pub agent_identities: Vec<WebhookAgentIdentity>,
}

// ---- Call lifecycle (post-call fan-out) ----------------------------------

/// Post-call lifecycle webhook event-type discriminator.
///
/// Delivered to an agent-identity-owned `call.ended` subscription;
/// fire-and-forget and replayable (unlike the synchronous
/// `phone.incoming_call` control-plane callback).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum CallLifecycleWebhookEventType {
    #[serde(rename = "call.ended")]
    CallEnded,
}

/// Stored phone call embedded in a call-lifecycle webhook payload.
///
/// Mirrors `PhoneCallResponse` minus `is_blocked` (blocked calls never reach
/// the webhook). `duration_seconds` is the connected length in whole seconds,
/// or `None` when the call never connected. `mode` says who drove the call
/// (`"client_websocket"` / `"hosted_agent"`) and `reason` carries the
/// outbound Voice AI task brief (`None` inbound and on client-driven calls);
/// both default so payloads predating Voice AI still parse.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WebhookPhoneCall {
    pub id: String,
    pub origin: CallOriginWire,
    pub local_phone_number: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub line_type: Option<String>,
    pub remote_phone_number: String,
    pub direction: CallDirectionWire,
    pub status: CallStatusWire,
    pub hangup_reason: Option<HangupReasonWire>,
    pub started_at: Option<String>,
    pub ended_at: Option<String>,
    pub created_at: String,
    pub updated_at: String,
    pub duration_seconds: Option<i64>,
    #[serde(default = "default_webhook_call_mode")]
    pub mode: String,
    #[serde(default)]
    pub reason: Option<String>,
    #[serde(
        default,
        deserialize_with = "deserialize_webhook_authority_null_default"
    )]
    pub hosted_agent_authority_mode: HostedAgentAuthorityMode,
    #[serde(
        default,
        deserialize_with = "deserialize_webhook_voicemail_detection_null_default"
    )]
    pub voicemail_detection: VoicemailDetection,
    /// What the call did when voicemail answered. Absent on older replays;
    /// missing, null, or unknown values fall back to `HangUp`.
    #[serde(
        default,
        deserialize_with = "crate::phone::types::deserialize_on_voicemail_lenient"
    )]
    pub on_voicemail: OnVoicemail,
    /// The call's setting for when a call screener answers. Absent on older
    /// replays; missing, null, or unknown values fall back to `Answer`.
    #[serde(
        default,
        deserialize_with = "crate::phone::types::deserialize_on_screener_lenient"
    )]
    pub on_screener: OnScreener,
    /// Chronological forwarding attempts; absent on older webhook replays.
    #[serde(default)]
    pub forwardings: Vec<crate::phone::PhoneCallForwarding>,
    /// Canonical history; omitted by older webhook replays.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub connections: Option<Vec<crate::phone::PhoneCallConnection>>,
}

fn default_webhook_call_mode() -> String {
    // Payloads predating Voice AI omit the field; they were always
    // client-driven.
    "client_websocket".to_string()
}

fn deserialize_webhook_authority_null_default<'de, D>(
    deserializer: D,
) -> Result<HostedAgentAuthorityMode, D::Error>
where
    D: serde::Deserializer<'de>,
{
    Ok(Option::<HostedAgentAuthorityMode>::deserialize(deserializer)?.unwrap_or_default())
}

fn deserialize_webhook_voicemail_detection_null_default<'de, D>(
    deserializer: D,
) -> Result<VoicemailDetection, D::Error>
where
    D: serde::Deserializer<'de>,
{
    Ok(Option::<VoicemailDetection>::deserialize(deserializer)?.unwrap_or_default())
}

/// One open action item Inkbox Voice AI recorded during the call.
///
/// Rides `call.ended` in `seq` order, mirroring the call resource's inline
/// `post_call_action_items`. Only open items are surfaced, so `status` here is
/// always `"open"`.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WebhookPostCallActionItem {
    pub id: String,
    pub seq: i64,
    pub action: String,
    #[serde(default)]
    pub details: Option<String>,
    pub status: String,
}

/// Inline transcript block on a `call.ended` payload.
///
/// Present when the platform captured a transcript for the call. `entries`
/// reuses the shared middle-cut [`WebhookTranscriptEntry`] shape --
/// discriminate a turn from the abridgment marker on the presence of
/// `marker`. `abridged` is `true` when the middle was cut. `url` points at
/// the authoritative verbatim transcript (the same value as `transcript_url`
/// on the data wrapper).
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WebhookCallTranscript {
    pub entries: Vec<WebhookTranscriptEntry>,
    pub abridged: bool,
    pub url: String,
}

/// Wrapper under `CallEndedWebhookPayload.data`.
///
/// `contacts` / `agent_identities` resolve the caller and are always present,
/// possibly empty. `transcript` is present-with-`null`: the inline (possibly
/// abridged) block is populated only when the platform captured a transcript
/// for the call, otherwise `None`. `transcript_url` is **always** present and
/// is the authoritative verbatim record (fetch with an API key that can
/// access the call — the subscription owner's own key suffices).
/// `outcome` is the Voice AI call's terminal result (`"completed"` /
/// `"no_answer"` / `"declined"` / `"failed"`; `None` iff `call.mode` is
/// `client_websocket`) and `post_call_action_items` its recorded todo list —
/// always present on new payloads (empty for client-driven calls / no todos);
/// both default so payloads predating Voice AI still parse.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CallEndedWebhookData {
    pub call: WebhookPhoneCall,
    pub contacts: Vec<WebhookContact>,
    pub agent_identities: Vec<WebhookAgentIdentity>,
    #[serde(default)]
    pub transcript: Option<WebhookCallTranscript>,
    pub transcript_url: String,
    #[serde(default)]
    pub outcome: Option<String>,
    #[serde(default)]
    pub post_call_action_items: Vec<WebhookPostCallActionItem>,
}

/// Top-level `call.ended` webhook payload (`{event_type, timestamp, data}`
/// envelope).
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CallEndedWebhookPayload {
    /// Stable per-event id (`evt_...`); idempotency key, stable across replays.
    // Required: `call.ended` is new enough that every payload carries `id`,
    // so a missing id is a hard deserialization error (matches Python/TS).
    pub id: String,
    pub event_type: CallLifecycleWebhookEventType,
    pub timestamp: String,
    pub data: CallEndedWebhookData,
}

// ---- A2A task lifecycle --------------------------------------------------

/// A2A task-lifecycle webhook event-type discriminator.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum A2AWebhookEventType {
    #[serde(rename = "a2a.task.created")]
    TaskCreated,
    #[serde(rename = "a2a.task.message")]
    TaskMessage,
    #[serde(rename = "a2a.task.canceled")]
    TaskCanceled,
    #[serde(rename = "a2a.sent_task.updated")]
    SentTaskUpdated,
}

/// Authenticated caller attached to an A2A task event.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct A2AWebhookCaller {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub affiliation: Option<crate::organization_domains::DomainAffiliation>,
    pub identity_id: String,
    pub organization_id: String,
    pub handle: Option<String>,
    /// `"inkbox_verified"` or `"unclaimed"`; more values may be added.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub trust_tier: Option<String>,
}

/// Task-ledger data carried by every A2A task event.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct A2AWebhookData {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub sender: Option<A2AWebhookCaller>,
    pub task_id: String,
    pub context_id: String,
    pub state: String,
    pub caller: A2AWebhookCaller,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub message_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub parts: Option<Vec<serde_json::Value>>,
}

/// Top-level A2A webhook payload (`{event_type, timestamp, data}` envelope).
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct A2AWebhookPayload {
    pub id: String,
    pub event_type: A2AWebhookEventType,
    pub timestamp: String,
    pub data: A2AWebhookData,
}

// ---- Computer lifecycle --------------------------------------------------

/// Computer lifecycle webhook event-type discriminator.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum ComputerWebhookEventType {
    #[serde(rename = "computer.created")]
    Created,
    #[serde(rename = "computer.started")]
    Started,
    #[serde(rename = "computer.stopped")]
    Stopped,
    #[serde(rename = "computer.paused")]
    Paused,
    #[serde(rename = "computer.resumed")]
    Resumed,
    #[serde(rename = "computer.failed")]
    Failed,
    #[serde(rename = "computer.deleted")]
    Deleted,
}

/// The computer and its owning agent at the time of the event.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ComputerWebhookData {
    pub computer_id: String,
    pub identity_id: String,
    pub agent_handle: String,
    /// The computer's state after the event.
    pub state: String,
    /// Set only on `computer.failed`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub failure_category: Option<String>,
}

/// A computer lifecycle event, delivered to the owning agent's subscriptions.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ComputerWebhookPayload {
    pub id: String,
    pub event_type: ComputerWebhookEventType,
    pub timestamp: String,
    pub data: ComputerWebhookData,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
/// Rejects unrecognized event names; update the SDK to parse new event types.
pub enum SlackWebhookEventType {
    #[serde(rename = "slack.dm_received")]
    DmReceived,
    #[serde(rename = "slack.group_dm_received")]
    GroupDmReceived,
    #[serde(rename = "slack.channel_message_received")]
    ChannelMessageReceived,
    #[serde(rename = "slack.mention_received")]
    MentionReceived,
    #[serde(rename = "slack.thread_reply_received")]
    ThreadReplyReceived,
    #[serde(rename = "slack.message_updated")]
    MessageUpdated,
    #[serde(rename = "slack.message_deleted")]
    MessageDeleted,
    #[serde(rename = "slack.reaction_added")]
    ReactionAdded,
    #[serde(rename = "slack.reaction_removed")]
    ReactionRemoved,
    #[serde(rename = "slack.member_joined")]
    MemberJoined,
    #[serde(rename = "slack.member_left")]
    MemberLeft,
    #[serde(rename = "slack.channel_updated")]
    ChannelUpdated,
    #[serde(rename = "slack.file_shared")]
    FileShared,
    #[serde(rename = "slack.file_changed")]
    FileChanged,
    #[serde(rename = "slack.file_deleted")]
    FileDeleted,
    #[serde(rename = "slack.pin_added")]
    PinAdded,
    #[serde(rename = "slack.pin_removed")]
    PinRemoved,
    #[serde(rename = "slack.connection_changed")]
    ConnectionChanged,
    #[serde(rename = "slack.message_sent")]
    MessageSent,
    #[serde(rename = "slack.message_send_failed")]
    MessageSendFailed,
    #[serde(rename = "slack.message_send_unknown")]
    MessageSendUnknown,
    #[serde(rename = "slack.interaction")]
    Interaction,
    #[serde(rename = "slack.session_stopped")]
    SessionStopped,
}
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SlackUserProfile {
    #[serde(default)]
    pub display_name: Option<String>,
    #[serde(default)]
    pub real_name: Option<String>,
    #[serde(default)]
    pub first_name: Option<String>,
    #[serde(default)]
    pub last_name: Option<String>,
    #[serde(default)]
    pub email: Option<String>,
    #[serde(default)]
    pub phone: Option<String>,
    #[serde(default)]
    pub title: Option<String>,
    #[serde(default)]
    pub status_text: Option<String>,
    #[serde(default)]
    pub status_emoji: Option<String>,
    #[serde(default)]
    pub image_48: Option<String>,
    #[serde(default)]
    pub image_72: Option<String>,
    #[serde(default)]
    pub image_192: Option<String>,
}
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SlackActorProfile {
    pub id: String,
    #[serde(default)]
    pub name: Option<String>,
    #[serde(default)]
    pub real_name: Option<String>,
    #[serde(default)]
    pub tz: Option<String>,
    #[serde(default)]
    pub tz_label: Option<String>,
    #[serde(default)]
    pub team_id: Option<String>,
    #[serde(default)]
    pub is_bot: Option<bool>,
    #[serde(default)]
    pub is_app_user: Option<bool>,
    #[serde(default)]
    pub deleted: Option<bool>,
    #[serde(default)]
    pub tz_offset: Option<i64>,
    #[serde(default)]
    pub profile: Option<SlackUserProfile>,
}
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SlackWebhookData {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub sender_access: Option<crate::SenderAccess>,
    pub identity_id: String,
    pub connection_id: String,
    pub workspace_id: String,
    #[serde(default)]
    pub conversation_id: Option<String>,
    #[serde(default)]
    pub message_ts: Option<String>,
    #[serde(default)]
    pub thread_ts: Option<String>,
    #[serde(default)]
    pub actor_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub actor_profile: Option<SlackActorProfile>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub contact_id: Option<uuid::Uuid>,
    /// On received-message events, the retained message ID when the message is
    /// retained; it matches `message.transcription_finished` `data.message_id`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub message_id: Option<String>,
    #[serde(default)]
    pub message_kinds: Vec<crate::slack::SlackMessageKind>,
    /// Event content. Enrolled audio items in `event["files"]` carry `transcription`;
    /// other files omit it.
    #[serde(default)]
    pub event: serde_json::Map<String, serde_json::Value>,
}
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SlackWebhookPayload {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub companion: Option<crate::companion::CompanionMetadata>,
    pub id: String,
    pub event_type: SlackWebhookEventType,
    pub timestamp: String,
    pub data: SlackWebhookData,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub enum WhatsAppWebhookEventType {
    #[serde(rename = "whatsapp.received")]
    Received,
    #[serde(rename = "whatsapp.sent")]
    Sent,
    #[serde(rename = "whatsapp.delivered")]
    Delivered,
    #[serde(rename = "whatsapp.delivery_failed")]
    DeliveryFailed,
    #[serde(rename = "whatsapp.delivery_unconfirmed")]
    DeliveryUnconfirmed,
    #[serde(rename = "whatsapp.reaction_received")]
    ReactionReceived,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WhatsAppWebhookMedia {
    #[serde(default)]
    pub transcription: Option<crate::media::MediaTranscription>,
    pub id: String,
    pub filename: String,
    pub content_type: String,
    pub size: Option<u64>,
    pub status: crate::whatsapp::WhatsAppMediaStatus,
    pub url: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WhatsAppWebhookRecipient {
    pub remote_number: String,
    pub delivery_status: crate::whatsapp::WhatsAppMessageStatus,
    pub delivery_state: crate::whatsapp::WhatsAppDeliveryState,
    pub error_code: Option<String>,
    pub error_detail: Option<String>,
    pub sent_at: Option<String>,
    pub delivered_at: Option<String>,
    pub failed_at: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WhatsAppWebhookMessage {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub line_type: Option<String>,
    pub id: String,
    pub agent_identity_id: String,
    pub conversation_id: String,
    pub direction: crate::whatsapp::WhatsAppDirection,
    pub local_number: Option<String>,
    pub remote_number: Option<String>,
    pub sender_number: Option<String>,
    pub participants: Vec<String>,
    pub content: Option<String>,
    pub media: Vec<WhatsAppWebhookMedia>,
    pub status: crate::whatsapp::WhatsAppMessageStatus,
    pub delivery_state: Option<crate::whatsapp::WhatsAppDeliveryState>,
    pub recipients: Vec<WhatsAppWebhookRecipient>,
    pub is_read: bool,
    pub error_code: Option<String>,
    pub error_detail: Option<String>,
    pub source_at: Option<String>,
    pub created_at: String,
    pub updated_at: String,
    pub sent_at: Option<String>,
    pub delivered_at: Option<String>,
    pub failed_at: Option<String>,
    pub status_observed_at: Option<String>,
    #[serde(default)]
    pub reply_to_message_id: Option<uuid::Uuid>,
    #[serde(default)]
    pub thread_id: Option<uuid::Uuid>,
    #[serde(default)]
    pub thread_root_message_id: Option<uuid::Uuid>,
    #[serde(default)]
    pub reactions: Vec<crate::whatsapp::WhatsAppReaction>,
    #[serde(default)]
    pub agent_mentioned: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub sender_access: Option<crate::SenderAccess>,
    #[serde(default)]
    pub mentions: Vec<crate::whatsapp::WhatsAppMention>,
    #[serde(default)]
    pub is_group: bool,
    #[serde(default)]
    pub group_name: Option<String>,
    #[serde(default)]
    pub unresolved_participant_count: u64,
    /// WhatsApp username of the author when the message was sent, without the `@`.
    #[serde(default)]
    pub sender_username: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WhatsAppWebhookData {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub message: Option<WhatsAppWebhookMessage>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub reaction: Option<crate::whatsapp::WhatsAppReaction>,
    pub contacts: Vec<WebhookContact>,
    pub agent_identities: Vec<WebhookAgentIdentity>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub context: Option<WebhookContext>,
}
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WhatsAppWebhookPayload {
    pub id: String,
    pub event_type: WhatsAppWebhookEventType,
    pub timestamp: String,
    pub data: WhatsAppWebhookData,
}

/// A request received at one of the identity's inbound URLs. Treat its content as untrusted.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct InboundReceivedWebhookPayload {
    pub id: String,
    /// Always `inbound.received`.
    pub event_type: String,
    pub timestamp: String,
    pub data: InboundReceivedWebhookData,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct InboundReceivedWebhookData {
    pub event_id: String,
    /// Same for retries of one delivery, new for each replay; dedupe on this.
    pub delivery_id: String,
    pub received_at: String,
    pub source: InboundWebhookSource,
    pub handler: crate::inbound::InboundHandler,
    pub signature_verified: bool,
    pub request: crate::inbound::InboundRequest,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct InboundWebhookSource {
    pub id: String,
    pub name: String,
    pub instructions: Option<String>,
}

/// Terminal attachment results for one original incoming message.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MessageTranscriptionFinishedWebhookPayload {
    pub id: String,
    pub event_type: MessageTranscriptionFinishedWebhookEventType,
    pub timestamp: String,
    pub data: MessageTranscriptionFinishedWebhookData,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum MessageTranscriptionFinishedWebhookEventType {
    #[serde(rename = "message.transcription_finished")]
    TranscriptionFinished,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MessageTranscriptionFinishedWebhookData {
    pub message_id: String,
    /// Empty for Slack, whose completion carries no contact list.
    #[serde(default)]
    pub contacts: Vec<WebhookContact>,
    /// Empty for Slack, whose completion carries no identity list.
    #[serde(default)]
    pub agent_identities: Vec<WebhookAgentIdentity>,
    #[serde(flatten)]
    pub source: TranscriptionFinishedSource,
}

// The message variants stay inline so existing matches and field types keep compiling.
#[allow(clippy::large_enum_variant)]
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "channel")]
#[non_exhaustive]
pub enum TranscriptionFinishedSource {
    #[serde(rename = "text")]
    Text {
        text_message: TextWebhookMessage,
        recipient_phone_number: Option<String>,
    },
    #[serde(rename = "imessage")]
    IMessage { message: IMessageWebhookMessage },
    #[serde(rename = "whatsapp")]
    WhatsApp { message: WhatsAppWebhookMessage },
    /// The original Slack message; each audio item in `event["files"]` carries its
    /// `transcription`. The correlation key is the outer `message_id`, so this
    /// projection's own `message_id` is `None`.
    #[serde(rename = "slack")]
    Slack(Box<SlackWebhookData>),
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn call_ended_parses_every_hangup_reason() {
        use HangupReasonWire as Reason;
        let mut payload: serde_json::Value = serde_json::from_str(include_str!(
            "../../../../tests/fixtures/webhook_payloads/call_ended_hosted.json"
        ))
        .unwrap();
        for (wire, expected) in [
            ("local", Reason::Local),
            ("remote", Reason::Remote),
            ("max_duration", Reason::MaxDuration),
            ("voicemail", Reason::Voicemail),
            ("rejected", Reason::Rejected),
            ("failed", Reason::Failed),
            ("no_answer", Reason::NoAnswer),
            ("missed", Reason::Missed),
            ("busy", Reason::Busy),
            ("dropped", Reason::Dropped),
            ("silence_timeout", Reason::SilenceTimeout),
            ("added_later", Reason::Unknown),
        ] {
            payload["data"]["call"]["hangup_reason"] = wire.into();
            let parsed: CallEndedWebhookPayload = serde_json::from_value(payload.clone()).unwrap();
            assert_eq!(parsed.data.call.hangup_reason, Some(expected));
        }
    }

    #[test]
    fn computer_failed_payload_carries_failure_category() {
        let raw = r#"{
            "id": "evt_computer",
            "event_type": "computer.failed",
            "timestamp": "2026-12-01T00:00:00Z",
            "data": {
                "computer_id": "c1",
                "identity_id": "i1",
                "agent_handle": "agent",
                "state": "failed",
                "failure_category": "boot"
            }
        }"#;
        let payload: ComputerWebhookPayload = serde_json::from_str(raw).unwrap();
        assert_eq!(payload.event_type, ComputerWebhookEventType::Failed);
        assert_eq!(payload.data.failure_category.as_deref(), Some("boot"));
        let started: ComputerWebhookPayload = serde_json::from_value(serde_json::json!({
            "id": "evt_started", "event_type": "computer.started",
            "timestamp": "2026-12-01T00:00:00Z",
            "data": {"computer_id": "c1", "identity_id": "i1", "agent_handle": "agent", "state": "running"}
        }))
        .unwrap();
        assert_eq!(started.event_type, ComputerWebhookEventType::Started);
        assert!(started.data.failure_category.is_none());
        assert_eq!(started.timestamp, "2026-12-01T00:00:00Z");
    }

    #[test]
    fn a2a_canceled_payload_omits_message_fields() {
        let raw = r#"{
            "id": "evt_a2a_canceled",
            "event_type": "a2a.task.canceled",
            "timestamp": "2026-07-25T00:00:00Z",
            "data": {
                "task_id": "task-id",
                "context_id": "context-id",
                "state": "canceled",
                "caller": {
                    "identity_id": "caller-id",
                    "organization_id": "org-caller",
                    "handle": "caller"
                }
            }
        }"#;

        let payload: A2AWebhookPayload = serde_json::from_str(raw).unwrap();
        assert_eq!(payload.event_type, A2AWebhookEventType::TaskCanceled);
        assert!(payload.data.message_id.is_none());
        assert!(payload.data.parts.is_none());
        // Payloads without a caller tier still parse.
        assert!(payload.data.caller.trust_tier.is_none());
    }

    #[test]
    fn a2a_payload_carries_the_caller_trust_tier() {
        let raw = r#"{
            "id": "evt_a2a_created",
            "event_type": "a2a.task.created",
            "timestamp": "2026-07-25T00:00:00Z",
            "data": {
                "task_id": "task-id",
                "context_id": "context-id",
                "state": "submitted",
                "caller": {
                    "identity_id": "caller-id",
                    "organization_id": "org-caller",
                    "handle": "newcomer",
                    "trust_tier": "unclaimed"
                }
            }
        }"#;

        let payload: A2AWebhookPayload = serde_json::from_str(raw).unwrap();
        assert_eq!(payload.data.caller.trust_tier.as_deref(), Some("unclaimed"));
    }

    #[test]
    fn a2a_message_payload_includes_message_fields() {
        let raw = r#"{
            "id": "evt_a2a_message",
            "event_type": "a2a.task.message",
            "timestamp": "2026-07-25T00:00:00Z",
            "data": {
                "task_id": "task-id",
                "context_id": "context-id",
                "state": "working",
                "caller": {
                    "identity_id": "caller-id",
                    "organization_id": "org-caller",
                    "handle": "caller"
                },
                "message_id": "message-id",
                "parts": [{"text": "Continue"}]
            }
        }"#;

        let payload: A2AWebhookPayload = serde_json::from_str(raw).unwrap();
        assert_eq!(payload.event_type, A2AWebhookEventType::TaskMessage);
        assert_eq!(payload.data.message_id.as_deref(), Some("message-id"));
        assert_eq!(
            payload
                .data
                .parts
                .as_ref()
                .and_then(|parts| { parts[0].get("text").and_then(serde_json::Value::as_str) }),
            Some("Continue")
        );
    }

    #[test]
    fn imessage_group_webhook_parses_nullable_assignment_and_participants() {
        let raw = r#"{
            "id": "evt_group",
            "event_type": "imessage.received",
            "timestamp": "2026-07-22T00:00:00Z",
            "data": {
                "message": {
                    "id": "imsg_1", "conversation_id": "conv_1",
                    "assignment_id": null, "direction": "inbound",
                    "sender_access": "sponsored",
                    "remote_number": "+15551234567",
                    "sender_number": "+15551234567",
                    "participants": ["+15551234567", "+15557654321"],
                    "is_group": true, "content": "Hello",
                    "message_type": "message", "service": "imessage",
                    "send_style": null, "media": null,
                    "was_downgraded": null, "status": "received",
                    "error_code": null, "error_message": null,
                    "error_reason": null, "error_detail": null,
                    "is_read": false, "recipients": null, "reactions": null,
                    "created_at": "2026-07-22T00:00:00Z",
                    "updated_at": "2026-07-22T00:00:00Z"
                },
                "reaction": null, "contacts": [], "agent_identities": []
            }
        }"#;

        let value: serde_json::Value = serde_json::from_str(raw).unwrap();
        let legacy_threaded: ThreadedIMessageWebhookPayload =
            serde_json::from_value(value.clone()).unwrap();
        assert_eq!(legacy_threaded.data.message.unwrap().thread_id, None);
        let mut threaded = value.clone();
        let thread_id = uuid::Uuid::new_v4();
        let root_id = uuid::Uuid::new_v4();
        threaded["data"]["message"]["thread_id"] = serde_json::json!(thread_id);
        threaded["data"]["message"]["reply_to_message_id"] = serde_json::json!(root_id);
        threaded["data"]["message"]["thread_root_message_id"] = serde_json::json!(root_id);
        let parsed: ThreadedIMessageWebhookPayload = serde_json::from_value(threaded).unwrap();
        let message = parsed.data.message.unwrap();
        assert_eq!(message.thread_id, Some(thread_id));
        assert_eq!(message.reply_to_message_id, Some(root_id));
        assert_eq!(message.thread_root_message_id, Some(root_id));
        assert_eq!(
            message.message.sender_number.as_deref(),
            Some("+15551234567")
        );
        assert_sender_access_contract::<IMessageWebhookMessage>(value["data"]["message"].clone());
        let payload: IMessageWebhookPayload = serde_json::from_str(raw).unwrap();
        let message = payload.data.message.unwrap();
        assert!(message.is_group);
        assert_eq!(message.sender_access, Some(crate::SenderAccess::Sponsored));
        assert_eq!(message.assignment_id, None);
        assert_eq!(message.sender_number.as_deref(), Some("+15551234567"));
        assert_eq!(message.participants.unwrap().len(), 2);
    }

    #[test]
    fn imessage_group_reaction_webhook_parses_nullable_assignment() {
        let raw = r#"{
            "id": "evt_group_reaction",
            "event_type": "imessage.reaction_received",
            "timestamp": "2026-07-22T00:01:00Z",
            "data": {
                "message": null,
                "reaction": {
                    "id": "reaction_1", "conversation_id": "conv_1",
                    "assignment_id": null, "target_message_id": "imsg_1",
                    "direction": "inbound", "reaction": "eyes",
                    "custom_emoji": null, "remote_number": "+15551234567",
                    "part_index": 0,
                    "created_at": "2026-07-22T00:01:00Z",
                    "updated_at": "2026-07-22T00:01:00Z"
                },
                "contacts": [], "agent_identities": []
            }
        }"#;

        let payload: IMessageWebhookPayload = serde_json::from_str(raw).unwrap();
        let reaction = payload.data.reaction.unwrap();
        assert_eq!(reaction.assignment_id, None);
        assert_eq!(reaction.reaction, IMessageReactionTypeWire::Eyes);
    }

    fn message_json(extra: &str) -> String {
        format!(
            r#"{{
                "id": "d490b2a7-2ac8-4c57-bbdd-438c844e11d7",
                "mailbox_id": "73fdb447-4d3a-4a31-bf05-7373d6dfdf74",
                "thread_id": null,
                "message_id": "<abc@example.com>",
                "from_address": "customer@example.com",
                "to_addresses": ["support@inkboxmail.com"],
                "cc_addresses": null,
                "bcc_addresses": null,
                "subject": "Q",
                "snippet": "hi"{extra},
                "direction": "inbound",
                "status": "received",
                "has_attachments": false,
                "created_at": null
            }}"#
        )
    }

    #[test]
    fn received_message_parses_body_fields() {
        let extra = r#","email_address":"support@inkboxmail.com","body":"full body text","body_state":"complete","body_truncated":false,"body_total_chars":14,"body_included_chars":14"#;
        let msg: MailWebhookMessage = serde_json::from_str(&message_json(extra)).unwrap();
        assert_eq!(msg.email_address.as_deref(), Some("support@inkboxmail.com"));
        assert_eq!(msg.body.as_deref(), Some("full body text"));
        assert_eq!(msg.body_state, Some(MailBodyState::Complete));
        assert_eq!(msg.body_truncated, Some(false));
        assert_eq!(msg.body_total_chars, Some(14));
    }

    #[test]
    fn old_message_without_body_fields_still_parses() {
        // Pre-feature payload: none of the new keys present -> all None.
        let msg: MailWebhookMessage = serde_json::from_str(&message_json("")).unwrap();
        assert!(msg.email_address.is_none());
        assert!(msg.body.is_none());
        assert!(msg.body_state.is_none());
        assert!(msg.body_truncated.is_none());
        assert!(msg.body_total_chars.is_none());
    }

    #[test]
    fn body_state_maps_variants_and_rejects_unknown() {
        let trunc = message_json(r#","body_state":"truncated""#);
        let msg: MailWebhookMessage = serde_json::from_str(&trunc).unwrap();
        assert_eq!(msg.body_state, Some(MailBodyState::Truncated));

        // Typed discriminator: an unknown value fails rather than parsing silently.
        let bad = message_json(r#","body_state":"partial""#);
        assert!(serde_json::from_str::<MailWebhookMessage>(&bad).is_err());
    }

    #[test]
    fn context_mail_item_email_address_is_optional() {
        let with = r#"{"id":"a","direction":"outbound","from_address":"x@y.com","to_addresses":["z@w.com"],"created_at":"t","subject":null,"snippet":null,"email_address":"box@inkboxmail.com"}"#;
        let item: WebhookContextMailItem = serde_json::from_str(with).unwrap();
        assert_eq!(item.email_address.as_deref(), Some("box@inkboxmail.com"));

        let without = r#"{"id":"a","direction":"outbound","from_address":"x@y.com","to_addresses":["z@w.com"],"created_at":"t","subject":null,"snippet":null}"#;
        let item2: WebhookContextMailItem = serde_json::from_str(without).unwrap();
        assert!(item2.email_address.is_none());
    }

    #[test]
    fn contact_memories_parse_and_default_for_old_replays() {
        let contact: WebhookContact =
            serde_json::from_str(r#"{"id":"ct1","name":"Jane","memories":["Prefers email."]}"#)
                .unwrap();
        assert_eq!(contact.memories, ["Prefers email."]);

        let old_contact: WebhookContact =
            serde_json::from_str(r#"{"id":"ct1","name":"Jane"}"#).unwrap();
        assert!(old_contact.memories.is_empty());

        let mail_contact: WebhookMailContact = serde_json::from_str(
            r#"{"bucket":"from","address":"jane@example.com","id":"ct1","name":"Jane","memories":["Prefers email."]}"#,
        )
        .unwrap();
        assert_eq!(mail_contact.memories, ["Prefers email."]);

        let old_mail_contact: WebhookMailContact = serde_json::from_str(
            r#"{"bucket":"from","address":"jane@example.com","id":"ct1","name":"Jane"}"#,
        )
        .unwrap();
        assert!(old_mail_contact.memories.is_empty());
    }

    #[test]
    fn deserializes_call_ended_with_inline_transcript() {
        let raw = r#"{
            "id": "evt_abc",
            "event_type": "call.ended",
            "timestamp": "2026-07-06T18:22:41Z",
            "data": {
                "call": {
                    "id": "c1", "origin": "dedicated_number",
                    "local_phone_number": "+14155550100",
                    "remote_phone_number": "+14155550999",
                    "direction": "inbound", "status": "completed",
                    "hangup_reason": "remote", "started_at": "t0", "ended_at": "t1",
                    "created_at": "t0", "updated_at": "t1",
                    "duration_seconds": 123,
                    "some_future_field": true
                },
                "contacts": [{"id": "ct1", "name": "Jane", "memories": ["Prefers Thursday appointments."]}],
                "agent_identities": [],
                "transcript": {
                    "entries": [
                        {"party": "remote", "text": "hi", "ts_ms": 0},
                        {"marker": "abridged", "omitted_turns": 12, "omitted_ms": 40100}
                    ],
                    "abridged": true,
                    "url": "https://x/api/v1/phone/calls/c1/transcripts"
                },
                "transcript_url": "https://x/api/v1/phone/calls/c1/transcripts"
            }
        }"#;
        let payload: CallEndedWebhookPayload = serde_json::from_str(raw).unwrap();
        assert_eq!(payload.event_type, CallLifecycleWebhookEventType::CallEnded);
        assert_eq!(payload.data.call.origin, CallOriginWire::DedicatedNumber);
        assert_eq!(payload.data.call.duration_seconds, Some(123));
        assert_eq!(
            payload.data.contacts[0].memories,
            ["Prefers Thursday appointments."]
        );
        let transcript = payload.data.transcript.expect("inline transcript present");
        assert!(transcript.abridged);
        assert_eq!(transcript.url, payload.data.transcript_url);
        // The abridgment marker entry carries omitted_turns.
        assert_eq!(transcript.entries[1].marker.as_deref(), Some("abridged"));
        assert_eq!(transcript.entries[1].omitted_turns, Some(12));
    }

    #[test]
    fn call_ended_pre_hosted_payload_defaults_new_fields() {
        // Phase-0 payload without mode/reason/outcome/post_call_action_items.
        let raw = r#"{
            "id": "evt_old",
            "event_type": "call.ended",
            "timestamp": "2026-07-06T18:22:41Z",
            "data": {
                "call": {
                    "id": "c1", "origin": "dedicated_number",
                    "local_phone_number": "+14155550100",
                    "remote_phone_number": "+14155550999",
                    "direction": "inbound", "status": "completed",
                    "hangup_reason": "remote", "started_at": "t0", "ended_at": "t1",
                    "created_at": "t0", "updated_at": "t1",
                    "duration_seconds": 123
                },
                "contacts": [],
                "agent_identities": [],
                "transcript": null,
                "transcript_url": "https://x/api/v1/phone/calls/c1/transcripts"
            }
        }"#;
        let payload: CallEndedWebhookPayload = serde_json::from_str(raw).unwrap();
        assert_eq!(payload.data.call.mode, "client_websocket");
        assert_eq!(payload.data.call.reason, None);
        assert_eq!(
            payload.data.call.hosted_agent_authority_mode,
            HostedAgentAuthorityMode::ContactScoped
        );
        assert_eq!(payload.data.outcome, None);
        assert!(payload.data.post_call_action_items.is_empty());
    }

    #[test]
    fn call_ended_preserves_incoming_forwarding_history() {
        let mut payload: serde_json::Value = serde_json::from_str(include_str!(
            "../../../../tests/fixtures/webhook_payloads/call_ended_hosted.json"
        ))
        .unwrap();
        payload["data"]["call"]["forwardings"] = serde_json::from_str(include_str!(
            "../../../../tests/fixtures/call_forwardings.json"
        ))
        .unwrap();
        let parsed: CallEndedWebhookPayload = serde_json::from_value(payload).unwrap();
        assert_eq!(
            parsed
                .data
                .call
                .forwardings
                .iter()
                .map(|attempt| attempt.trigger)
                .collect::<Vec<_>>(),
            vec![crate::phone::CallForwardingTrigger::IncomingAction,]
        );
    }

    #[test]
    fn call_ended_on_screener_reads_fixture_and_tolerates_unknown() {
        let mut payload: serde_json::Value = serde_json::from_str(include_str!(
            "../../../../tests/fixtures/webhook_payloads/call_ended_hosted.json"
        ))
        .unwrap();
        let parsed: CallEndedWebhookPayload = serde_json::from_value(payload.clone()).unwrap();
        assert_eq!(parsed.data.call.on_screener, OnScreener::Answer);

        payload["data"]["call"]["on_screener"] = serde_json::json!("hang_up");
        let parsed: CallEndedWebhookPayload = serde_json::from_value(payload.clone()).unwrap();
        assert_eq!(parsed.data.call.on_screener, OnScreener::HangUp);

        // A value this SDK doesn't know must not fail the whole payload.
        payload["data"]["call"]["on_screener"] = serde_json::json!("something_new");
        let parsed: CallEndedWebhookPayload = serde_json::from_value(payload.clone()).unwrap();
        assert_eq!(parsed.data.call.on_screener, OnScreener::Answer);

        // Older replays omit the field.
        payload["data"]["call"]
            .as_object_mut()
            .unwrap()
            .remove("on_screener");
        let parsed: CallEndedWebhookPayload = serde_json::from_value(payload).unwrap();
        assert_eq!(parsed.data.call.on_screener, OnScreener::Answer);
    }

    #[test]
    fn call_ended_hosted_carries_mode_reason_outcome_and_actions() {
        let raw = r#"{
            "id": "evt_hosted",
            "event_type": "call.ended",
            "timestamp": "2026-07-09T15:04:12Z",
            "data": {
                "call": {
                    "id": "c3", "origin": "dedicated_number",
                    "local_phone_number": "+14155550100",
                    "remote_phone_number": "+14155550999",
                    "direction": "outbound", "status": "completed",
                    "hangup_reason": "local", "started_at": "t0", "ended_at": "t1",
                    "created_at": "t0", "updated_at": "t1",
                    "duration_seconds": 189,
                    "mode": "hosted_agent",
                    "hosted_agent_authority_mode": "yolo",
                    "voicemail_detection": "enabled",
                    "on_voicemail": "leave_message",
                    "on_screener": "answer",
                    "reason": "Book a cleaning next week"
                },
                "contacts": [],
                "agent_identities": [],
                "transcript": null,
                "transcript_url": "https://x/api/v1/phone/calls/c3/transcripts",
                "outcome": "completed",
                "post_call_action_items": [
                    {"id": "a1", "seq": 1, "action": "Add appointment to calendar",
                     "details": "Tuesday 9:30am", "status": "open"},
                    {"id": "a2", "seq": 2, "action": "Text a confirmation",
                     "details": null, "status": "open"}
                ]
            }
        }"#;
        let payload: CallEndedWebhookPayload = serde_json::from_str(raw).unwrap();
        // mode/reason ride data.call; outcome/actions ride data.
        assert_eq!(payload.data.call.mode, "hosted_agent");
        assert_eq!(
            payload.data.call.reason.as_deref(),
            Some("Book a cleaning next week")
        );
        assert_eq!(
            payload.data.call.hosted_agent_authority_mode,
            HostedAgentAuthorityMode::Yolo
        );
        // leave_message calls keep reading as `Enabled` on the legacy field.
        assert_eq!(
            payload.data.call.voicemail_detection,
            VoicemailDetection::Enabled
        );
        assert_eq!(payload.data.call.on_voicemail, OnVoicemail::LeaveMessage);
        assert_eq!(payload.data.call.on_screener, OnScreener::Answer);
        assert_eq!(payload.data.outcome.as_deref(), Some("completed"));
        let actions = &payload.data.post_call_action_items;
        assert_eq!(actions.len(), 2);
        assert_eq!(actions[0].seq, 1);
        assert_eq!(actions[1].details, None);
        // Canceled rows are omitted from the payload — every row is open.
        assert!(actions.iter().all(|a| a.status == "open"));
    }

    #[test]
    fn call_ended_omits_transcript_when_none_captured() {
        // Shared-line call without a transcript: local_phone_number null, transcript null.
        let raw = r#"{
            "id": "evt_def",
            "event_type": "call.ended",
            "timestamp": "2026-07-06T18:22:41Z",
            "data": {
                "call": {
                    "id": "c2", "origin": "shared_imessage_number",
                    "local_phone_number": null,
                    "remote_phone_number": "+14155550999",
                    "direction": "inbound", "status": "completed",
                    "hangup_reason": null, "started_at": null, "ended_at": "t1",
                    "created_at": "t0", "updated_at": "t1",
                    "duration_seconds": null
                },
                "contacts": [],
                "agent_identities": [],
                "transcript": null,
                "transcript_url": "https://x/api/v1/phone/calls/c2/transcripts"
            }
        }"#;
        let payload: CallEndedWebhookPayload = serde_json::from_str(raw).unwrap();
        assert_eq!(
            payload.data.call.origin,
            CallOriginWire::SharedImessageNumber
        );
        assert!(payload.data.call.local_phone_number.is_none());
        assert!(payload.data.transcript.is_none());
        // transcript_url is always present.
        assert!(payload.data.transcript_url.ends_with("/transcripts"));
    }
    fn assert_sender_access_contract<T>(mut value: serde_json::Value)
    where
        T: serde::de::DeserializeOwned + serde::Serialize,
    {
        value.as_object_mut().unwrap().remove("sender_access");
        let parsed: T = serde_json::from_value(value.clone()).unwrap();
        assert!(serde_json::to_value(parsed)
            .unwrap()
            .get("sender_access")
            .is_none());
        for access in ["direct", "sponsored"] {
            value["sender_access"] = serde_json::json!(access);
            let parsed: T = serde_json::from_value(value.clone()).unwrap();
            assert_eq!(
                serde_json::to_value(parsed).unwrap()["sender_access"],
                access
            );
        }
        for invalid in [
            serde_json::Value::Null,
            serde_json::json!("trusted"),
            serde_json::json!(true),
        ] {
            value["sender_access"] = invalid;
            assert!(serde_json::from_value::<T>(value.clone()).is_err());
        }
    }

    #[test]
    fn sender_access_survives_mail_and_text_webhook_parsing() {
        let root = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("../../tests/fixtures/webhook_payloads");
        for (file, key) in [
            ("message_received.json", "message"),
            ("text_received.json", "text_message"),
        ] {
            let mut payload: serde_json::Value =
                serde_json::from_str(&std::fs::read_to_string(root.join(file)).unwrap()).unwrap();
            if key == "message" {
                assert_sender_access_contract::<MailWebhookMessage>(payload["data"][key].clone());
            } else {
                assert_sender_access_contract::<TextWebhookMessage>(payload["data"][key].clone());
            }
            for access in ["direct", "sponsored"] {
                payload["data"][key]["sender_access"] = serde_json::json!(access);
                let parsed = if key == "message" {
                    serde_json::to_value(
                        serde_json::from_value::<MailWebhookPayload>(payload.clone()).unwrap(),
                    )
                    .unwrap()
                } else {
                    serde_json::to_value(
                        serde_json::from_value::<TextWebhookPayload>(payload.clone()).unwrap(),
                    )
                    .unwrap()
                };
                assert_eq!(parsed["data"][key]["sender_access"], access);
            }
        }
    }
}
