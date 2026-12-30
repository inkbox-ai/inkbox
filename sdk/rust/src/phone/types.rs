//! Structs and enums mirroring the Inkbox Phone API response models.
//!
//! Faithful port of `inkbox/phone/types.py`. Field names are already snake_case
//! and match the wire JSON, so no serde renames are needed on structs. Enums
//! carry per-variant renames to reproduce each Python `.value` exactly.
//!
//! Timestamps arrive as ISO strings and are kept as `String` (the contract
//! forbids inventing chrono). Optional/absent fields are `Option<T>` with
//! `#[serde(default)]` so older server responses that predate a field parse
//! cleanly.

use serde::{Deserialize, Serialize};
use uuid::Uuid;

// ---------------------------------------------------------------------------
// Shared mail-domain types.
//
// `inkbox/phone/types.py` imports `ContactRuleStatus`, `FilterMode`, and
// `FilterModeChangeNotice` from `inkbox.mail.types`. The mail domain is not
// yet ported to Rust, so they are defined here against the same wire shape.
// When mail lands these can be re-exported from there instead.
// ---------------------------------------------------------------------------

/// Contact-rule filter mode on a mailbox or phone number.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum FilterMode {
    /// Only contacts matching an `allow` rule are delivered; everything else
    /// is blocked.
    Whitelist,
    /// Everything is delivered except contacts matching a `block` rule. Default.
    Blacklist,
}

/// Whether a contact rule is currently enforced.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ContactRuleStatus {
    Active,
    Paused,
}

/// Summary returned on PATCH when `filter_mode` actually changed.
///
/// Reports how many existing active rules are now redundant under the new mode
/// so the caller can prompt for cleanup.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FilterModeChangeNotice {
    /// The mode the resource was just flipped to.
    pub new_filter_mode: FilterMode,
    /// The action whose rules are now redundant — `"block"` under whitelist,
    /// `"allow"` under blacklist. Free-form to tolerate new server values.
    pub redundant_rule_action: String,
    /// Count of active rules whose action equals `redundant_rule_action`.
    pub redundant_rule_count: i64,
}

// ---------------------------------------------------------------------------
// Phone enums.
// ---------------------------------------------------------------------------

/// Whether a matching phone number is allowed through or blocked.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum PhoneRuleAction {
    Allow,
    Block,
}

impl PhoneRuleAction {
    /// The wire string value (`"allow"` / `"block"`), for use as a query param.
    pub fn as_str(&self) -> &'static str {
        match self {
            PhoneRuleAction::Allow => "allow",
            PhoneRuleAction::Block => "block",
        }
    }
}

/// What a phone contact rule matches on.
///
/// `ExactNumber` matches an E.164 phone number. `WhatsappUsername` matches a
/// WhatsApp username and applies to WhatsApp only.
///
/// A match type this SDK version does not know deserializes as
/// [`PhoneRuleMatchType::Unknown`], so reading rules keeps working when new
/// match types are added. `Unknown` is read-only: it serializes as `"unknown"`,
/// which the API rejects in create requests and list filters.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
#[non_exhaustive]
pub enum PhoneRuleMatchType {
    ExactNumber,
    WhatsappUsername,
    #[serde(other)]
    Unknown,
}

impl PhoneRuleMatchType {
    /// The wire string value (for example `"exact_number"`), for use as a query param.
    pub fn as_str(&self) -> &'static str {
        match self {
            PhoneRuleMatchType::ExactNumber => "exact_number",
            PhoneRuleMatchType::WhatsappUsername => "whatsapp_username",
            PhoneRuleMatchType::Unknown => "unknown",
        }
    }
}

/// Outbound SMS provisioning readiness for a phone number.
///
/// `pending` means the 10DLC campaign / TFV propagation is still running on the
/// carrier side; `ready` means the number can send SMS; `assignment_failed`
/// means provisioning retries were exhausted.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum SmsStatus {
    Pending,
    Ready,
    AssignmentFailed,
}

/// Carrier-facing outbound delivery lifecycle for a text message.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum SmsDeliveryStatus {
    Queued,
    Sent,
    Delivered,
    DeliveryFailed,
    DeliveryUnconfirmed,
    SendingFailed,
    /// Blocked pre-carrier by the Inkbox outbound spam filter; appears on
    /// stored rows (list/get), never on delivery webhooks.
    BlockedSpamFilter,
}

/// Whether a text was user-initiated or an internal auto-reply.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "snake_case")]
pub enum TextMessageOrigin {
    // Matches the Python dataclass default of `USER_INITIATED`.
    #[default]
    UserInitiated,
    AutoReply,
}

/// Where an outbound (or observed) call originates.
///
/// `dedicated_number` rides an identity's own provisioned phone number;
/// `shared_imessage_number` uses an Inkbox shared number or one of your shared numbers;
/// `dedicated_imessage_number` rides the identity's dedicated iMessage line.
/// Both iMessage origins are scoped by agent identity. Defaults to `dedicated_number`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "snake_case")]
pub enum CallOrigin {
    #[default]
    DedicatedNumber,
    SharedImessageNumber,
    DedicatedImessageNumber,
}

impl CallOrigin {
    /// The call-origin wire string.
    pub fn as_str(&self) -> &'static str {
        match self {
            CallOrigin::DedicatedNumber => "dedicated_number",
            CallOrigin::SharedImessageNumber => "shared_imessage_number",
            CallOrigin::DedicatedImessageNumber => "dedicated_imessage_number",
        }
    }
}

/// Whether Inkbox should end an outbound call after detecting voicemail.
///
/// Deprecated alias for [`OnVoicemail`]: `Enabled` maps to
/// [`OnVoicemail::HangUp`] and `Disabled` to [`OnVoicemail::Ignore`]. Call
/// responses keep reporting this field, with `leave_message` calls reading
/// as `Enabled`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "snake_case")]
pub enum VoicemailDetection {
    /// Detect voicemail and end the call. This is the default.
    #[default]
    Enabled,
    /// Keep the call connected so the caller can leave a voicemail.
    Disabled,
}

impl VoicemailDetection {
    /// The wire string value (`"enabled"` / `"disabled"`).
    pub fn as_str(&self) -> &'static str {
        match self {
            VoicemailDetection::Enabled => "enabled",
            VoicemailDetection::Disabled => "disabled",
        }
    }
}

/// What an outbound call does when voicemail answers.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "snake_case")]
pub enum OnVoicemail {
    /// Wait for the beep, let Voice AI leave a message, then end the call
    /// (`hangup_reason=voicemail`). The server default for hosted-agent calls.
    LeaveMessage,
    /// End the call as soon as a voicemail beep is detected. On a Voice AI
    /// call, the call also ends once a recognized voicemail greeting
    /// finishes. The server default for client-driven calls, and the SDK
    /// default for missing values.
    #[default]
    HangUp,
    /// Skip detection and treat whatever answers as a person.
    Ignore,
}

impl OnVoicemail {
    /// The wire string value (`"leave_message"` / `"hang_up"` / `"ignore"`).
    pub fn as_str(&self) -> &'static str {
        match self {
            OnVoicemail::LeaveMessage => "leave_message",
            OnVoicemail::HangUp => "hang_up",
            OnVoicemail::Ignore => "ignore",
        }
    }

    /// Parse a wire value, returning `None` for values this SDK doesn't know.
    pub fn from_wire(value: &str) -> Option<Self> {
        match value {
            "leave_message" => Some(OnVoicemail::LeaveMessage),
            "hang_up" => Some(OnVoicemail::HangUp),
            "ignore" => Some(OnVoicemail::Ignore),
            _ => None,
        }
    }
}

/// What an outbound Voice AI call does when a call screener answers.
///
/// A call screener is an automated service that answers for the person and
/// asks who is calling, or asks the caller to press a key, before connecting.
/// A business phone menu is not a screener. The setting takes effect only on
/// an outbound Voice AI call between the agent and one other party, when the
/// call's `on_voicemail` is `hang_up`; otherwise it has no effect.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "snake_case")]
pub enum OnScreener {
    /// The agent tries to get through: it gives its name and reason, or
    /// presses the requested key when keypad input is available, and waits
    /// to be connected. The server default, and the SDK default for missing
    /// values.
    #[default]
    Answer,
    /// The agent stops speaking once it recognizes a screener, and the call
    /// ends at the screener's next pause with `hangup_reason=voicemail`, the
    /// same reason a voicemail hang-up reports. The call's resolved voicemail
    /// action must be `HangUp`, or the server answers 422; set
    /// `on_voicemail = Some(OnVoicemail::HangUp)`.
    HangUp,
}

impl OnScreener {
    /// The wire string value (`"answer"` / `"hang_up"`).
    pub fn as_str(&self) -> &'static str {
        match self {
            OnScreener::Answer => "answer",
            OnScreener::HangUp => "hang_up",
        }
    }

    /// Parse a wire value, returning `None` for values this SDK doesn't know.
    pub fn from_wire(value: &str) -> Option<Self> {
        match value {
            "answer" => Some(OnScreener::Answer),
            "hang_up" => Some(OnScreener::HangUp),
            _ => None,
        }
    }
}

/// Optional controls for a client-driven outbound call.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct CallPlacementOptions {
    /// Deprecated alias for `on_voicemail` (`Enabled` = `HangUp`,
    /// `Disabled` = `Ignore`). Omit to retain the server default.
    pub voicemail_detection: Option<VoicemailDetection>,
    /// Omit to retain the server default (`hang_up` for client-driven calls).
    pub on_voicemail: Option<OnVoicemail>,
    /// What Voice AI says on the voicemail (max 1000 characters). Valid only
    /// with `on_voicemail = Some(OnVoicemail::LeaveMessage)`; the server
    /// rejects other combinations with 422.
    pub voicemail_message: Option<String>,
    /// E.164 number the recipient sees instead of the line's own. Must be a
    /// verified caller ID of your organization; the server answers 422
    /// otherwise. Omit to present the line's own number. Callbacks and texts
    /// to a caller ID reach that number's owner, not the agent.
    pub caller_id: Option<String>,
}

/// Optional controls for an Inkbox Voice AI outbound call.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct HostedCallPlacementOptions {
    /// Seconds to wait before an outbound opening (0–60). Omit for 1.5 seconds;
    /// zero requests an immediate opening.
    pub outbound_greeting_wait_seconds: Option<f64>,
    /// Omit to inherit the identity's saved Voice AI authority.
    ///
    /// An explicit `ContactScoped` downscopes the call. An explicit `Yolo`
    /// requires an admin credential unless the saved authority is already
    /// `Yolo`.
    pub authority_mode: Option<HostedAgentAuthorityMode>,
    /// Deprecated alias for `on_voicemail` (`Enabled` = `HangUp`,
    /// `Disabled` = `Ignore`). Omit to retain the server default.
    pub voicemail_detection: Option<VoicemailDetection>,
    /// Omit to retain the server default (`leave_message` for hosted-agent
    /// calls).
    pub on_voicemail: Option<OnVoicemail>,
    /// What Voice AI says on the voicemail (max 1000 characters). Valid only
    /// with `on_voicemail = Some(OnVoicemail::LeaveMessage)`; when omitted
    /// the agent composes a short message from the call's reason.
    pub voicemail_message: Option<String>,
    /// What to do when a call screener answers. Omit for the server default
    /// (`answer`). `Some(OnScreener::HangUp)` requires the call's resolved
    /// voicemail action to be `HangUp`; set
    /// `on_voicemail = Some(OnVoicemail::HangUp)`.
    pub on_screener: Option<OnScreener>,
    /// E.164 number the recipient sees instead of the line's own. Must be a
    /// verified caller ID of your organization; the server answers 422
    /// otherwise. Omit to present the identity's saved default caller ID, or
    /// the line's own number when none is saved. To present the line's own
    /// number when a default is saved, set this to the line's own number. A
    /// saved default is not used on a call to that same number; that call
    /// presents the line's own number. Callbacks and texts to a caller ID
    /// reach that number's owner, not the agent.
    pub caller_id: Option<String>,
}

/// How broadly a hosted voice agent may act.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "snake_case")]
pub enum HostedAgentAuthorityMode {
    /// Confine activity to the current caller.
    #[default]
    ContactScoped,
    /// Allow activity across the identity's available channels.
    Yolo,
}

impl HostedAgentAuthorityMode {
    /// The wire string value (`"contact_scoped"` / `"yolo"`).
    pub fn as_str(&self) -> &'static str {
        match self {
            HostedAgentAuthorityMode::ContactScoped => "contact_scoped",
            HostedAgentAuthorityMode::Yolo => "yolo",
        }
    }
}

/// Routing decision applied to inbound calls for an agent identity.
///
/// `auto_accept` requires a client WebSocket, `webhook` requires a webhook URL,
/// and `forward` requires one phone or SIP destination. `auto_reject` and
/// `hosted_agent` require neither URL.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum IncomingCallAction {
    AutoAccept,
    AutoReject,
    Webhook,
    HostedAgent,
    Forward,
}

impl IncomingCallAction {
    /// The wire string value (`"auto_accept"` / `"auto_reject"` / `"webhook"`
    /// / `"hosted_agent"` / `"forward"`).
    pub fn as_str(&self) -> &'static str {
        match self {
            IncomingCallAction::AutoAccept => "auto_accept",
            IncomingCallAction::AutoReject => "auto_reject",
            IncomingCallAction::Webhook => "webhook",
            IncomingCallAction::HostedAgent => "hosted_agent",
            IncomingCallAction::Forward => "forward",
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ForwardingTargetType {
    Phone,
    Sip,
}

impl ForwardingTargetType {
    pub fn as_str(&self) -> &'static str {
        match self {
            Self::Phone => "phone",
            Self::Sip => "sip",
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum CallForwardingTrigger {
    IncomingAction,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum CallForwardingStatus {
    Requested,
    Dialing,
    Forwarded,
    Failed,
}

/// Whether the caller is handed off or a guest joins the conversation.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum CallConnectionKind {
    Handoff,
    Conference,
    /// A future value, preserved verbatim rather than treated as a known state.
    #[serde(untagged)]
    Unknown(String),
}

/// What initiated the destination connection.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum CallConnectionTrigger {
    IncomingAction,
    AgentTool,
    /// A future value, preserved verbatim rather than treated as a known state.
    #[serde(untagged)]
    Unknown(String),
}

/// Connection progress, separate from the original call's status.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum CallConnectionStatus {
    Requested,
    Dialing,
    Connected,
    Failed,
    /// A future value, preserved verbatim rather than treated as a known state.
    #[serde(untagged)]
    Unknown(String),
}

/// Consent state of a receiver number for the calling org.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum SmsOptInStatus {
    OptedIn,
    OptedOut,
}

impl SmsOptInStatus {
    /// The wire string value, for use as a query param.
    pub fn as_str(&self) -> &'static str {
        match self {
            SmsOptInStatus::OptedIn => "opted_in",
            SmsOptInStatus::OptedOut => "opted_out",
        }
    }
}

/// Channel that recorded the consent transition.
///
/// `api` rows came from an org with its own active, customer-managed 10DLC
/// campaign calling the opt-in / opt-out endpoints directly. `sms` rows came
/// from inbound STOP/START.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum SmsOptInSource {
    Sms,
    Api,
}

// ---------------------------------------------------------------------------
// Helper for the `sms_status` / `origin` defaults that older servers omit.
// ---------------------------------------------------------------------------

fn default_sms_status_ready() -> SmsStatus {
    // Older server responses predate the `sms_status` field; default to READY
    // for backwards compatibility, matching the Python parser.
    SmsStatus::Ready
}

fn default_filter_mode_blacklist() -> FilterMode {
    FilterMode::Blacklist
}

/// Deserialize a `CallOrigin` treating an explicit `null` as the default, so
/// `"origin": null` parses like a missing key (the Python parser coerces
/// null/missing origins to `dedicated_number` for back-compat).
fn deserialize_call_origin_null_default<'de, D>(deserializer: D) -> Result<CallOrigin, D::Error>
where
    D: serde::Deserializer<'de>,
{
    Ok(Option::<CallOrigin>::deserialize(deserializer)?.unwrap_or_default())
}

fn default_call_mode_client_websocket() -> String {
    // Older server responses predate the `mode` field; default to the
    // client-driven mode for backwards compatibility.
    "client_websocket".to_string()
}

/// Deserialize a call `mode` treating an explicit `null` like a missing key
/// (coerced to `client_websocket` for back-compat).
fn deserialize_call_mode_null_default<'de, D>(deserializer: D) -> Result<String, D::Error>
where
    D: serde::Deserializer<'de>,
{
    Ok(Option::<String>::deserialize(deserializer)?
        .unwrap_or_else(default_call_mode_client_websocket))
}

fn deserialize_authority_mode_null_default<'de, D>(
    deserializer: D,
) -> Result<HostedAgentAuthorityMode, D::Error>
where
    D: serde::Deserializer<'de>,
{
    Ok(Option::<HostedAgentAuthorityMode>::deserialize(deserializer)?.unwrap_or_default())
}

fn deserialize_voicemail_detection_null_default<'de, D>(
    deserializer: D,
) -> Result<VoicemailDetection, D::Error>
where
    D: serde::Deserializer<'de>,
{
    Ok(Option::<VoicemailDetection>::deserialize(deserializer)?.unwrap_or_default())
}

/// Lenient `on_voicemail` parser: null and unknown values fall back to
/// `HangUp` so a newer server value never fails deserialization.
pub(crate) fn deserialize_on_voicemail_lenient<'de, D>(
    deserializer: D,
) -> Result<OnVoicemail, D::Error>
where
    D: serde::Deserializer<'de>,
{
    Ok(Option::<String>::deserialize(deserializer)?
        .as_deref()
        .and_then(OnVoicemail::from_wire)
        .unwrap_or_default())
}

/// Lenient `on_screener` parser: null and unknown values fall back to
/// `Answer` so a newer server value never fails deserialization.
pub(crate) fn deserialize_on_screener_lenient<'de, D>(
    deserializer: D,
) -> Result<OnScreener, D::Error>
where
    D: serde::Deserializer<'de>,
{
    Ok(Option::<String>::deserialize(deserializer)?
        .as_deref()
        .and_then(OnScreener::from_wire)
        .unwrap_or_default())
}

// ---------------------------------------------------------------------------
// Phone structs.
// ---------------------------------------------------------------------------

/// Availability status for a specific 3-digit area code.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct AreaCodeAvailability {
    pub country: String,
    pub area_code: String,
    pub available: bool,
}

/// Async carrier activation details for international (UK/AU) mobile numbers.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PhoneNumberActivation {
    /// `under_review`, `id_verification_required`, `action_required`, `active`,
    /// `expired` or `canceled`.
    pub state: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub requirements_status: Option<String>,
    /// Always `None` for API-key requests. The applicant completes ID verification
    /// from the pending number in the Inkbox Console (Phone → Numbers, or the
    /// number's Calls or SMS screen).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub action_url: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub deadline_at: Option<String>,
    /// Always `None` for API-key requests. Review notes are shown on the pending
    /// number in the Inkbox Console; use `state` to track progress.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub review_comment: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub review_updated_at: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub activated_at: Option<String>,
    #[serde(default)]
    pub can_cancel: bool,
}

/// A phone number owned by your organisation.
///
/// `agent_identity_id` is the UUID of the owning agent identity, or `None` only
/// for the pool / released states. SMS-readiness fields reflect 10DLC / TFV
/// provisioning progress.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PhoneNumber {
    pub id: Uuid,
    pub number: String,
    pub r#type: String,
    pub status: String,
    /// Outbound SMS readiness — gate `send_text` on `ready`. Defaults to
    /// `ready` when absent (older server responses).
    #[serde(default = "default_sms_status_ready")]
    pub sms_status: SmsStatus,
    pub incoming_call_action: String,
    #[serde(default)]
    pub client_websocket_url: Option<String>,
    #[serde(default)]
    pub incoming_call_webhook_url: Option<String>,
    #[serde(default)]
    pub forwarding_target_type: Option<ForwardingTargetType>,
    #[serde(default)]
    pub forwarding_phone_number: Option<String>,
    #[serde(default)]
    pub forwarding_sip_uri: Option<String>,
    /// A single value governs both inbound voice and SMS. Defaults to
    /// `blacklist` when absent.
    #[serde(default = "default_filter_mode_blacklist")]
    pub filter_mode: FilterMode,
    pub created_at: String,
    pub updated_at: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub sms_error_code: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub sms_error_detail: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub sms_ready_at: Option<String>,
    /// US state abbreviation when known; null when not applicable.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub state: Option<String>,
    /// ISO 3166-1 alpha-2 code; defaults to US for older responses.
    #[serde(default = "default_phone_country")]
    pub country: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub activation: Option<PhoneNumberActivation>,
    /// SMS sender the number texts through (`"inkbox"` for the shared
    /// sender). `None` only on responses from API versions without senders.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub sender_id: Option<String>,
    /// Status of the number's sender.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub sender_status: Option<crate::phone::types::SenderStatus>,
    /// When texting resumes after the 24-hour pause that follows a sender move
    /// or a sender resubmission. A number inside that pause has
    /// `sms_error_code = "sender_move_hold"`; one waiting for its sender's
    /// approval has `"sender_not_approved"`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub sms_resumes_at: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub agent_identity_id: Option<Uuid>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub filter_mode_change_notice: Option<FilterModeChangeNotice>,
}

/// A phone call record.
///
/// `is_blocked` is `true` when this call was rejected by a contact rule or
/// default-block before connect. Identity-scoped (agent) API keys never observe
/// `is_blocked=true` rows.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PhoneCall {
    pub id: Uuid,
    /// The number used on this call, including shared numbers when available.
    #[serde(default)]
    pub local_phone_number: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub line_type: Option<String>,
    pub remote_phone_number: String,
    pub direction: String,
    pub status: String,
    #[serde(default)]
    pub client_websocket_url: Option<String>,
    #[serde(default)]
    pub use_inkbox_tts: Option<bool>,
    #[serde(default)]
    pub use_inkbox_stt: Option<bool>,
    #[serde(default)]
    pub hangup_reason: Option<String>,
    #[serde(default)]
    pub started_at: Option<String>,
    #[serde(default)]
    pub ended_at: Option<String>,
    pub created_at: String,
    pub updated_at: String,
    /// Defaults to `false` for older server responses without this field.
    #[serde(default)]
    pub is_blocked: bool,
    /// Where the call originated. Defaults to `dedicated_number` when absent
    /// or null (older server responses predate the field).
    #[serde(default, deserialize_with = "deserialize_call_origin_null_default")]
    pub origin: CallOrigin,
    /// Who drove the call (`"client_websocket"` / `"hosted_agent"`). Defaults
    /// to `client_websocket` when absent or null (older server responses
    /// predate the field).
    #[serde(
        default = "default_call_mode_client_websocket",
        deserialize_with = "deserialize_call_mode_null_default"
    )]
    pub mode: String,
    /// Outbound Voice AI task brief; `None` on inbound and client-driven calls.
    #[serde(default)]
    pub reason: Option<String>,
    /// Hosted-agent authority. Missing/null values retain contact-scoped
    /// behavior for compatibility with older responses.
    #[serde(default, deserialize_with = "deserialize_authority_mode_null_default")]
    pub hosted_agent_authority_mode: HostedAgentAuthorityMode,
    /// Whether voicemail detection ran. Missing/null legacy values retain the
    /// server default.
    #[serde(
        default,
        deserialize_with = "deserialize_voicemail_detection_null_default"
    )]
    pub voicemail_detection: VoicemailDetection,
    /// What the call does when voicemail answers. Missing, null, or unknown
    /// values fall back to `HangUp`, matching the legacy `enabled` behavior.
    #[serde(default, deserialize_with = "deserialize_on_voicemail_lenient")]
    pub on_voicemail: OnVoicemail,
    /// What the call does when a call screener answers. Missing, null, or
    /// unknown values fall back to `Answer`.
    #[serde(default, deserialize_with = "deserialize_on_screener_lenient")]
    pub on_screener: OnScreener,
    /// Open action items Voice AI recorded, `seq`-ascending. Empty for
    /// client-driven calls and Voice AI calls with no open items.
    #[serde(default)]
    pub post_call_action_items: Vec<PostCallActionItem>,
    /// Forwarding attempts in chronological order.
    #[serde(default)]
    pub forwardings: Vec<PhoneCallForwarding>,
    /// Prefer when present. None means an older response; Some([]) is authoritative.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub connections: Option<Vec<PhoneCallConnection>>,
    /// Verified caller ID the outbound call presented instead of the line's
    /// own number; `None` when it presented the line's number.
    #[serde(default)]
    pub caller_id: Option<String>,
}

/// Rate limit snapshot for an organisation.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RateLimitInfo {
    pub calls_used: i64,
    pub calls_remaining: i64,
    pub calls_limit: i64,
    pub minutes_used: f64,
    pub minutes_remaining: f64,
    pub minutes_limit: i64,
}

/// `PhoneCall` extended with the caller's current rate limit snapshot.
///
/// Returned by the place-call endpoint. The base call fields are flattened so
/// the wire shape is a single object, matching the Python subclass.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PhoneCallWithRateLimit {
    #[serde(flatten)]
    pub call: PhoneCall,
    /// `None` only if the server omits `rate_limit` (the Python parser tolerates
    /// a missing/empty value).
    #[serde(default)]
    pub rate_limit: Option<RateLimitInfo>,
}

/// Inbound-call routing config for an agent identity.
///
/// `client_websocket_url` is populated when the action bridges accepted calls
/// to a socket; `incoming_call_webhook_url` when the action is `webhook`.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct IncomingCallActionConfig {
    pub agent_identity_id: Uuid,
    pub incoming_call_action: IncomingCallAction,
    #[serde(default)]
    pub client_websocket_url: Option<String>,
    #[serde(default)]
    pub incoming_call_webhook_url: Option<String>,
    #[serde(default)]
    pub forwarding_target_type: Option<ForwardingTargetType>,
    #[serde(default)]
    pub forwarding_phone_number: Option<String>,
    #[serde(default)]
    pub forwarding_sip_uri: Option<String>,
}

/// One handoff or conference attempt, returned oldest-first on the call.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PhoneCallConnection {
    pub id: Uuid,
    pub kind: CallConnectionKind,
    pub trigger: CallConnectionTrigger,
    pub status: CallConnectionStatus,
    pub target_type: ForwardingTargetType,
    pub target: String,
    pub requested_at: String,
    #[serde(default)]
    pub dialing_at: Option<String>,
    #[serde(default)]
    pub connected_at: Option<String>,
    #[serde(default)]
    pub ended_at: Option<String>,
    #[serde(default)]
    pub failure_code: Option<String>,
}

/// Where to transfer a live call.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum TransferDestination {
    /// E.164 number to transfer to.
    ToNumber(String),
    /// UUID of the contact to transfer to.
    ContactId(Uuid),
}

/// One attempt to forward a call, returned oldest-first on the call.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PhoneCallForwarding {
    pub id: Uuid,
    pub trigger: CallForwardingTrigger,
    pub status: CallForwardingStatus,
    pub target_type: ForwardingTargetType,
    pub target: String,
    pub requested_at: String,
    #[serde(default)]
    pub dialing_at: Option<String>,
    #[serde(default)]
    pub forwarded_at: Option<String>,
    #[serde(default)]
    pub ended_at: Option<String>,
    #[serde(default)]
    pub failure_code: Option<String>,
}

/// A voice in the organization's Inkbox Voice AI catalog.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct HostedAgentVoiceOption {
    pub id: String,
    pub name: String,
    pub description: String,
    pub available: bool,
    #[serde(default)]
    pub preview_url: Option<String>,
    #[serde(default)]
    pub mcp_supported: bool,
}

/// Inkbox Voice AI voices and the server-selected default for the organization.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct HostedAgentVoiceCatalog {
    pub voices: Vec<HostedAgentVoiceOption>,
    pub default_voice: String,
}

fn default_silence_timeout_minutes() -> Option<u32> {
    Some(10)
}

/// Per-identity Inkbox Voice AI configuration.
///
/// `voice` and `instructions` are nullable overrides. `model` is a deprecated
/// compatibility field; `effective_model` is server-selected.
/// `answer_delay_seconds` is how long an incoming call rings before Voice AI
/// answers; `None` answers immediately. `silence_timeout_minutes` is how long a
/// call may go without speech from either side before it ends; it is 10 unless
/// changed, and `None` means it is turned off. `default_caller_id` is the
/// verified caller ID outbound Voice AI calls present unless the call names its
/// own; `None` presents the line's own number.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct HostedAgentConfig {
    pub agent_identity_id: Uuid,
    #[serde(default)]
    pub voice: Option<String>,
    #[serde(default)]
    pub model: Option<String>,
    pub effective_voice: String,
    pub effective_model: String,
    #[serde(default)]
    pub instructions: Option<String>,
    #[serde(default, deserialize_with = "deserialize_authority_mode_null_default")]
    pub authority_mode: HostedAgentAuthorityMode,
    #[serde(default)]
    pub answer_delay_seconds: Option<u32>,
    // Null means turned off, so a missing key must read as the default.
    #[serde(default = "default_silence_timeout_minutes")]
    pub silence_timeout_minutes: Option<u32>,
    #[serde(default)]
    pub default_caller_id: Option<String>,
}

/// An action item Inkbox Voice AI recorded during a call.
///
/// Surfaced inline on the call resource via `calls().get(...).post_call_action_items`
/// (open items only, `seq`-ascending), mirroring the `call.ended` webhook.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PostCallActionItem {
    pub id: Uuid,
    pub seq: i64,
    pub action: String,
    #[serde(default)]
    pub details: Option<String>,
    pub status: String,
}

/// A single media attachment in an MMS message.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TextMediaItem {
    #[serde(default)]
    pub transcription: Option<crate::media::MediaTranscription>,
    #[serde(default)]
    pub id: Option<Uuid>,
    pub content_type: String,
    pub size: i64,
    pub url: String,
}

/// Per-recipient delivery state for an outbound text message.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TextMessageRecipient {
    pub recipient_phone_number: String,
    #[serde(default)]
    pub delivery_status: Option<SmsDeliveryStatus>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub carrier: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub line_type: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub error_code: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub error_detail: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub sent_at: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub delivered_at: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub failed_at: Option<String>,
}

/// A text message (SMS or MMS).
///
/// Outbound-only lifecycle fields (`delivery_status`, `error_code`,
/// `error_detail`, `sent_at`, `delivered_at`, `failed_at`) are `None` on
/// inbound rows. `is_blocked` is `true` when this text was rejected by a
/// contact rule or default-block.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TextMessage {
    pub id: Uuid,
    pub direction: String,
    pub local_phone_number: String,
    #[serde(default)]
    pub remote_phone_number: Option<String>,
    #[serde(default)]
    pub text: Option<String>,
    pub r#type: String,
    #[serde(default)]
    pub media: Option<Vec<TextMediaItem>>,
    pub is_read: bool,
    pub created_at: String,
    pub updated_at: String,
    #[serde(default)]
    pub delivery_status: Option<SmsDeliveryStatus>,
    /// Defaults to `user_initiated` when absent.
    #[serde(default)]
    pub origin: TextMessageOrigin,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub error_code: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub error_detail: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub sent_at: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub delivered_at: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub failed_at: Option<String>,
    /// Defaults to `false` for older server responses that predate the field.
    #[serde(default)]
    pub is_blocked: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub conversation_id: Option<Uuid>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub sender_phone_number: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub recipients: Option<Vec<TextMessageRecipient>>,
}

/// One row per text conversation.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TextConversationSummary {
    #[serde(default)]
    pub remote_phone_number: Option<String>,
    pub latest_text: Option<String>,
    pub latest_direction: String,
    pub latest_type: String,
    pub latest_message_at: String,
    pub unread_count: i64,
    pub total_count: i64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub id: Option<Uuid>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub participants: Option<Vec<String>>,
    /// Defaults to `false` when absent.
    #[serde(default)]
    pub is_group: bool,
    /// Defaults to `false` when absent.
    #[serde(default)]
    pub latest_has_media: bool,
}

/// Result from updating a text conversation.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TextConversationUpdateResult {
    #[serde(default)]
    pub remote_phone_number: Option<String>,
    #[serde(default)]
    pub conversation_id: Option<Uuid>,
    pub is_read: bool,
    pub updated_count: i64,
}

/// A transcript segment from a phone call.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PhoneTranscript {
    pub id: Uuid,
    pub call_id: Uuid,
    pub seq: i64,
    pub ts_ms: i64,
    pub party: String,
    pub text: String,
    pub created_at: String,
    /// This turn's line number; None for shared local lines or unknown attribution.
    #[serde(default)]
    pub phone_number: Option<String>,
}

/// Execution state for a Voice AI tool invocation.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum HostedAgentToolInvocationStatus {
    Started,
    Succeeded,
    Failed,
    Unknown,
}

/// Activity record for one Voice AI tool invocation.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct HostedAgentToolInvocation {
    pub id: Uuid,
    pub call_id: Uuid,
    pub tool_name: String,
    pub status: HostedAgentToolInvocationStatus,
    #[serde(default)]
    pub result: Option<serde_json::Map<String, serde_json::Value>>,
    pub started_at: Option<String>,
    #[serde(default)]
    pub completed_at: Option<String>,
    #[serde(default = "default_tool_source")]
    pub source: String,
    #[serde(default)]
    pub connection_id: Option<Uuid>,
    #[serde(default)]
    pub config_version: Option<i64>,
    #[serde(default)]
    pub connection_label: Option<String>,
    #[serde(default)]
    pub server_url: Option<String>,
    #[serde(default)]
    pub error_code: Option<String>,
    #[serde(default)]
    pub observation_coverage: Option<String>,
    #[serde(default)]
    pub arguments_available: Option<bool>,
    #[serde(default)]
    pub result_available: Option<bool>,
    #[serde(default)]
    pub observed_at: Option<String>,
    /// Input the agent submitted to the tool, exactly as recorded. Usually an
    /// object but can be any JSON value; `None` when no input was recorded or
    /// the input was too large or too deeply nested to return.
    #[serde(default)]
    pub arguments: Option<serde_json::Value>,
}

/// A page of Voice AI tool activity for one call.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct HostedAgentToolInvocationPage {
    pub items: Vec<HostedAgentToolInvocation>,
    pub limit: i64,
    pub offset: i64,
    pub has_more: bool,
    #[serde(default)]
    pub incomplete: bool,
}

fn default_tool_source() -> String {
    "builtin".into()
}

/// A per-(org, receiver) SMS consent row.
///
/// `receiver_number` is E.164 (`+15551234567`). `opted_in_at` and
/// `opted_out_at` are each the time of the most recent event of that kind, so
/// both can be populated after the recipient has opted in and out; `status` is
/// the current state.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SmsOptIn {
    pub id: Uuid,
    pub organization_id: String,
    pub receiver_number: String,
    pub status: SmsOptInStatus,
    pub source: SmsOptInSource,
    #[serde(default)]
    pub opted_in_at: Option<String>,
    #[serde(default)]
    pub opted_out_at: Option<String>,
    pub created_at: String,
    pub updated_at: String,
    /// SMS sender the consent belongs to (`"inkbox"` for the shared sender).
    #[serde(default)]
    pub sender_id: Option<String>,
}

/// Verification state of a caller ID.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum CallerIdStatus {
    Pending,
    Verified,
}

impl CallerIdStatus {
    /// The wire string value (`"pending"` / `"verified"`).
    pub fn as_str(&self) -> &'static str {
        match self {
            CallerIdStatus::Pending => "pending",
            CallerIdStatus::Verified => "verified",
        }
    }
}

/// A phone number your organization can present on outbound calls.
///
/// The number is one you control that is not an Inkbox line. It starts
/// `pending` and becomes `verified` once the one-time code texted to it is
/// submitted. Only a verified caller ID can be used on a call.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct CallerId {
    pub id: Uuid,
    /// E.164, e.g. `+14155550102`.
    pub phone_number: String,
    pub status: CallerIdStatus,
    /// When the code was confirmed; `None` while pending.
    #[serde(default)]
    pub verified_at: Option<String>,
    /// While pending, when the most recently sent code stops working. A time
    /// in the past means it has expired. `None` once verified, and `None`
    /// while pending when no code is outstanding, such as after the allowed
    /// wrong submissions are used up; request a new code then.
    #[serde(default)]
    pub code_expires_at: Option<String>,
    pub created_at: String,
    pub updated_at: String,
}

/// Every caller ID your organization holds, with the plan's cap.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct CallerIdList {
    /// Newest first.
    pub caller_ids: Vec<CallerId>,
    /// How many caller IDs the plan allows, counting pending ones.
    pub limit: i64,
}

/// Sender ID of the shared sender every organization has.
pub const SHARED_SENDER_ID: &str = "inkbox";

/// `shared` for the built-in sender, `registered` for one you registered.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
#[non_exhaustive]
pub enum SenderKind {
    Shared,
    Registered,
    /// A future value, preserved verbatim rather than treated as a known kind.
    #[serde(untagged)]
    Unknown(String),
}

impl SenderKind {
    /// The wire string value.
    pub fn as_str(&self) -> &str {
        match self {
            SenderKind::Shared => "shared",
            SenderKind::Registered => "registered",
            SenderKind::Unknown(value) => value,
        }
    }
}

/// Review state of an SMS sender.
///
/// Only an `Approved` sender's numbers can text. `ActionRequired` means you
/// need to act in the Inkbox Console, for example to enter a verification
/// code; only `SendersResource::get` reports it. `Suspended` means the sender
/// was approved and no longer is.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
#[non_exhaustive]
pub enum SenderStatus {
    Incomplete,
    InReview,
    ActionRequired,
    Approved,
    Rejected,
    Suspended,
    /// A future value, preserved verbatim rather than treated as a known status.
    #[serde(untagged)]
    Unknown(String),
}

impl SenderStatus {
    /// The wire string value.
    pub fn as_str(&self) -> &str {
        match self {
            SenderStatus::Incomplete => "incomplete",
            SenderStatus::InReview => "in_review",
            SenderStatus::ActionRequired => "action_required",
            SenderStatus::Approved => "approved",
            SenderStatus::Rejected => "rejected",
            SenderStatus::Suspended => "suspended",
            SenderStatus::Unknown(value) => value,
        }
    }
}

/// The registered business behind a sender.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct SenderBusiness {
    /// The carrier registry's brand ID, once assigned.
    #[serde(default)]
    pub tcr_brand_id: Option<String>,
    /// The registry's status code for the business, e.g. `UNVERIFIED`.
    #[serde(default)]
    pub status: Option<String>,
}

/// The registered campaign (what the sender texts) behind a sender.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct SenderCampaign {
    pub campaign_id: String,
    /// The carrier registry's campaign ID, once assigned.
    #[serde(default)]
    pub tcr_campaign_id: Option<String>,
    /// The registry's status code for the campaign, e.g. `TCR_PENDING`.
    #[serde(default)]
    pub status: Option<String>,
}

/// A business your US local numbers text as.
///
/// Every organization has the shared sender (`id = "inkbox"`, `kind =
/// Shared`), which texts under Inkbox's registration and accepts opt-ins by
/// keyword only. A registered sender is a business you registered in the
/// Inkbox Console. Each US local number belongs to one sender, and opt-ins
/// and opt-outs are kept per sender: they stay with the sender when a number
/// moves. When a registered sender is deleted, its opt-outs move to the
/// shared sender and its opt-ins end.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Sender {
    pub id: String,
    pub kind: SenderKind,
    pub name: String,
    #[serde(default)]
    pub description: Option<String>,
    pub status: SenderStatus,
    #[serde(default)]
    pub status_reason: Option<String>,
    /// Whether new numbers join this sender when provisioning names none. The
    /// shared sender reports `true` when no registered sender is the default.
    #[serde(default)]
    pub is_default: bool,
    #[serde(default)]
    pub phone_number_count: i64,
    /// `None` for the shared sender.
    #[serde(default)]
    pub max_phone_numbers: Option<i64>,
    #[serde(default)]
    pub opt_in_methods: Vec<String>,
    #[serde(default)]
    pub opt_in_keywords: Vec<String>,
    #[serde(default)]
    pub opt_out_keywords: Vec<String>,
    /// `None` for the shared sender.
    #[serde(default)]
    pub business: Option<SenderBusiness>,
    /// `None` for the shared sender.
    #[serde(default)]
    pub campaign: Option<SenderCampaign>,
    #[serde(default)]
    pub created_at: Option<String>,
    #[serde(default)]
    pub updated_at: Option<String>,
    /// Full business registration record. Only `SendersResource::get` returns it.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub business_details: Option<serde_json::Value>,
    /// Full campaign registration record. Only `SendersResource::get` returns it.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub campaign_details: Option<serde_json::Value>,
}

/// The outcome of one number in a bulk move to a sender.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct SenderNumberMoveResult {
    pub phone_number_id: String,
    /// `false` when the number was already on the sender.
    pub moved: bool,
    #[serde(default)]
    pub error: Option<String>,
    /// Why the number cannot text yet, when it waits after the move.
    #[serde(default)]
    pub message: Option<String>,
    /// When texting resumes after a move that pauses it.
    #[serde(default)]
    pub sms_resumes_at: Option<String>,
}

/// An inbound/outbound allow/block rule scoped to a phone number.
///
/// Returned by the **legacy** per-number routes
/// ([`crate::phone::resources::contact_rules::PhoneContactRulesResource`]). The
/// forward-looking, identity-keyed shape is [`PhoneIdentityContactRule`].
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PhoneContactRule {
    pub id: Uuid,
    pub phone_number_id: Uuid,
    pub action: PhoneRuleAction,
    pub match_type: PhoneRuleMatchType,
    pub match_target: String,
    /// Defaults to `active` when absent.
    #[serde(default = "default_contact_rule_status_active")]
    pub status: ContactRuleStatus,
    pub created_at: String,
    pub updated_at: String,
}

/// A phone allow/block rule scoped to an **agent identity** (voice + SMS).
///
/// Returned by the identity-keyed routes
/// ([`crate::phone::resources::identity_contact_rules::PhoneIdentityContactRulesResource`]
/// / `identity.list_phone_contact_rules()`). Same shape as [`PhoneContactRule`]
/// but keyed by `agent_identity_id` instead of `phone_number_id`.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PhoneIdentityContactRule {
    #[serde(default)]
    pub contact: Option<crate::contacts::types::Contact>,
    pub id: Uuid,
    pub agent_identity_id: Uuid,
    pub action: PhoneRuleAction,
    pub match_type: PhoneRuleMatchType,
    pub match_target: String,
    /// On a WhatsApp username rule, the username now used by the person who had
    /// `match_target`. A block still applies to them; an allow does not.
    #[serde(default)]
    pub renamed_to: Option<String>,
    /// Defaults to `active` when absent.
    #[serde(default = "default_contact_rule_status_active")]
    pub status: ContactRuleStatus,
    pub created_at: String,
    pub updated_at: String,
}

fn default_contact_rule_status_active() -> ContactRuleStatus {
    ContactRuleStatus::Active
}

fn default_phone_country() -> String {
    "US".to_owned()
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::*;

    #[test]
    fn phone_country_and_nullable_state_in_both_response_shapes() {
        for (fields, country, state) in [
            (
                json!({"country": "GB", "state": null, "number": "+447700900123"}),
                "GB",
                None,
            ),
            (json!({"country": "US", "state": "NY"}), "US", Some("NY")),
            (json!({"state": "NY"}), "US", Some("NY")),
            (json!({}), "US", None),
        ] {
            let mut raw = json!({
                "id": "11111111-1111-1111-1111-111111111111",
                "number": "+15550001111",
                "type": "local",
                "status": "active",
                "incoming_call_action": "auto_reject",
                "created_at": "2026-06-01T00:00:00Z",
                "updated_at": "2026-06-01T00:00:00Z"
            });
            raw.as_object_mut()
                .unwrap()
                .extend(fields.as_object().unwrap().clone());
            let standalone: PhoneNumber = serde_json::from_value(raw.clone()).unwrap();
            let embedded: crate::identities::types::IdentityPhoneNumber =
                serde_json::from_value(raw.clone()).unwrap();
            assert_eq!(standalone.country, country);
            assert_eq!(embedded.country, country);
            assert_eq!(standalone.state.as_deref(), state);
            assert_eq!(embedded.state.as_deref(), state);
            assert_eq!(standalone.number, raw["number"].as_str().unwrap());
            assert_eq!(embedded.number, standalone.number);
        }
    }

    /// Minimal valid `PhoneCall` payload; tests mutate a copy per case.
    fn call_json() -> serde_json::Value {
        json!({
            "id": "22222222-2222-2222-2222-222222222222",
            "local_phone_number": "+15550001111",
            "remote_phone_number": "+15550002222",
            "direction": "outbound",
            "status": "completed",
            "created_at": "2026-06-01T00:00:00+00:00",
            "updated_at": "2026-06-01T00:00:01+00:00",
            "is_blocked": false,
            "origin": "dedicated_number"
        })
    }

    #[test]
    fn phone_call_dedicated_has_local_number_string() {
        let call: PhoneCall = serde_json::from_value(call_json()).unwrap();
        assert_eq!(call.local_phone_number.as_deref(), Some("+15550001111"));
        assert_eq!(call.origin, CallOrigin::DedicatedNumber);
    }

    #[test]
    fn phone_call_shared_preserves_number_and_line_type() {
        let mut v = call_json();
        v["origin"] = json!("shared_imessage_number");
        v["line_type"] = json!("organization_shared");
        let call: PhoneCall = serde_json::from_value(v).unwrap();
        assert_eq!(call.local_phone_number.as_deref(), Some("+15550001111"));
        assert_eq!(call.line_type.as_deref(), Some("organization_shared"));
        assert_eq!(call.origin, CallOrigin::SharedImessageNumber);
    }

    #[test]
    fn legacy_shared_call_has_null_local_number() {
        let mut v = call_json();
        v["local_phone_number"] = serde_json::Value::Null;
        v["origin"] = json!("shared_imessage_number");
        let call: PhoneCall = serde_json::from_value(v).unwrap();
        assert_eq!(call.local_phone_number, None);
        assert_eq!(call.origin, CallOrigin::SharedImessageNumber);
    }

    #[test]
    fn phone_call_missing_local_number_key_defaults_to_none() {
        let mut v = call_json();
        v.as_object_mut().unwrap().remove("local_phone_number");
        let call: PhoneCall = serde_json::from_value(v).unwrap();
        assert_eq!(call.local_phone_number, None);
    }

    #[test]
    fn phone_call_missing_origin_key_defaults_to_dedicated() {
        // Older server responses predate the field entirely.
        let mut v = call_json();
        v.as_object_mut().unwrap().remove("origin");
        let call: PhoneCall = serde_json::from_value(v).unwrap();
        assert_eq!(call.origin, CallOrigin::DedicatedNumber);
    }

    #[test]
    fn phone_call_null_origin_defaults_to_dedicated() {
        // Parity with the Python parser, which coerces a *null* origin (not
        // just a missing key) to dedicated for back-compat.
        let mut v = call_json();
        v["origin"] = serde_json::Value::Null;
        let call: PhoneCall = serde_json::from_value(v).unwrap();
        assert_eq!(call.origin, CallOrigin::DedicatedNumber);
    }

    #[test]
    fn phone_call_tolerates_unknown_fields() {
        let mut v = call_json();
        v["some_future_field"] = json!({"nested": true});
        let call: PhoneCall = serde_json::from_value(v).unwrap();
        assert_eq!(call.status, "completed");
    }

    #[test]
    fn phone_call_forwardings_default_empty_and_parse() {
        let call: PhoneCall = serde_json::from_value(call_json()).unwrap();
        assert!(call.forwardings.is_empty());

        let mut value = call_json();
        value["forwardings"] = json!([{
            "id": "22222222-2222-2222-2222-222222222299",
            "trigger": "incoming_action",
            "status": "forwarded",
            "target_type": "sip",
            "target": "sip:+14155550100@voice.example.com",
            "requested_at": "2026-08-21T12:00:00Z",
            "dialing_at": "2026-08-21T12:00:01Z",
            "forwarded_at": "2026-08-21T12:00:03Z",
            "ended_at": null,
            "failure_code": null
        }]);
        let call: PhoneCall = serde_json::from_value(value).unwrap();
        assert_eq!(call.forwardings.len(), 1);
        assert_eq!(
            call.forwardings[0].trigger,
            CallForwardingTrigger::IncomingAction
        );
        assert_eq!(call.forwardings[0].status, CallForwardingStatus::Forwarded);
        assert_eq!(call.forwardings[0].target_type, ForwardingTargetType::Sip);
    }

    #[test]
    fn phone_call_with_rate_limit_flatten_round_trip() {
        // The wire shape is one flat object: call fields + rate_limit.
        let mut v = call_json();
        v["rate_limit"] = json!({
            "calls_used": 1,
            "calls_remaining": 9,
            "calls_limit": 10,
            "minutes_used": 1.5,
            "minutes_remaining": 58.5,
            "minutes_limit": 60
        });
        let parsed: PhoneCallWithRateLimit = serde_json::from_value(v.clone()).unwrap();
        assert_eq!(parsed.call.remote_phone_number, "+15550002222");
        let rl = parsed.rate_limit.as_ref().expect("rate_limit present");
        assert_eq!(rl.calls_remaining, 9);
        assert_eq!(rl.minutes_remaining, 58.5);
        // Re-serialization stays flat: no `call` wrapper key, ids at top level.
        let back = serde_json::to_value(&parsed).unwrap();
        assert!(back.get("call").is_none());
        assert_eq!(back["id"], v["id"]);
        assert_eq!(back["rate_limit"]["calls_limit"], 10);
    }

    #[test]
    fn phone_call_preserves_incoming_forwarding_history() {
        // Downstream exhaustive matches on the legacy enum remain source-compatible.
        let label = match CallForwardingTrigger::IncomingAction {
            CallForwardingTrigger::IncomingAction => "Incoming forwarding",
        };
        assert_eq!(label, "Incoming forwarding");
        let history: serde_json::Value = serde_json::from_str(include_str!(
            "../../../../tests/fixtures/call_forwardings.json"
        ))
        .unwrap();
        let mut value = call_json();
        value["forwardings"] = history.clone();
        let call: PhoneCall = serde_json::from_value(value).unwrap();
        assert_eq!(
            call.forwardings
                .iter()
                .map(|attempt| attempt.trigger)
                .collect::<Vec<_>>(),
            vec![CallForwardingTrigger::IncomingAction,]
        );
        assert_eq!(serde_json::to_value(&call.forwardings).unwrap(), history);
    }

    #[test]
    fn phone_call_with_rate_limit_tolerates_missing_rate_limit() {
        let parsed: PhoneCallWithRateLimit = serde_json::from_value(call_json()).unwrap();
        assert!(parsed.rate_limit.is_none());
    }

    #[test]
    fn phone_transcript_deserializes() {
        let seg: PhoneTranscript = serde_json::from_value(json!({
            "id": "55555555-5555-5555-5555-555555555555",
            "call_id": "22222222-2222-2222-2222-222222222222",
            "seq": 3,
            "ts_ms": 1450,
            "party": "agent",
            "text": "Hello!",
            "created_at": "2026-06-01T00:00:02+00:00"
        }))
        .unwrap();
        assert_eq!(seg.seq, 3);
        assert_eq!(seg.ts_ms, 1450);
        assert_eq!(seg.party, "agent");
        assert_eq!(seg.text, "Hello!");
    }

    #[test]
    fn incoming_call_action_wire_strings_round_trip() {
        let cases = [
            (IncomingCallAction::AutoAccept, "auto_accept"),
            (IncomingCallAction::AutoReject, "auto_reject"),
            (IncomingCallAction::Webhook, "webhook"),
            (IncomingCallAction::HostedAgent, "hosted_agent"),
            (IncomingCallAction::Forward, "forward"),
        ];
        for (variant, wire) in cases {
            assert_eq!(variant.as_str(), wire);
            assert_eq!(serde_json::to_value(variant).unwrap(), json!(wire));
            let parsed: IncomingCallAction = serde_json::from_value(json!(wire)).unwrap();
            assert_eq!(parsed, variant);
        }
    }

    #[test]
    fn shared_forwarding_fixture_parses() {
        let fixture: serde_json::Value = serde_json::from_str(include_str!(
            "../../../../tests/fixtures/incoming_call_forwarding.json"
        ))
        .unwrap();
        let config: IncomingCallActionConfig =
            serde_json::from_value(fixture["config"].clone()).unwrap();
        assert_eq!(config.incoming_call_action, IncomingCallAction::Forward);
        assert_eq!(
            config.forwarding_target_type,
            Some(ForwardingTargetType::Sip)
        );
        let forwarding: PhoneCallForwarding =
            serde_json::from_value(fixture["forwarding"].clone()).unwrap();
        assert_eq!(forwarding.status, CallForwardingStatus::Forwarded);
    }

    #[test]
    fn phone_call_missing_mode_key_defaults_to_client_websocket() {
        // Older server responses predate the field entirely.
        let call: PhoneCall = serde_json::from_value(call_json()).unwrap();
        assert_eq!(call.mode, "client_websocket");
        assert_eq!(call.reason, None);
        assert_eq!(
            call.hosted_agent_authority_mode,
            HostedAgentAuthorityMode::ContactScoped
        );
    }

    #[test]
    fn phone_call_null_mode_defaults_to_client_websocket() {
        let mut v = call_json();
        v["mode"] = serde_json::Value::Null;
        let call: PhoneCall = serde_json::from_value(v).unwrap();
        assert_eq!(call.mode, "client_websocket");
    }

    #[test]
    fn phone_call_hosted_mode_and_reason_parse() {
        let mut v = call_json();
        v["mode"] = json!("hosted_agent");
        v["reason"] = json!("Book a cleaning next week");
        let call: PhoneCall = serde_json::from_value(v).unwrap();
        assert_eq!(call.mode, "hosted_agent");
        assert_eq!(call.reason.as_deref(), Some("Book a cleaning next week"));
    }

    #[test]
    fn hosted_agent_config_parses_values_and_nulls() {
        let cfg: HostedAgentConfig = serde_json::from_value(json!({
            "agent_identity_id": "33333333-3333-3333-3333-333333333333",
            "voice": "warm-voice",
            "model": null,
            "effective_voice": "warm-voice",
            "effective_model": "realtime-default",
            "instructions": "Be brief."
        }))
        .unwrap();
        assert_eq!(cfg.voice.as_deref(), Some("warm-voice"));
        assert_eq!(cfg.model, None);
        assert_eq!(cfg.effective_voice, "warm-voice");
        assert_eq!(cfg.effective_model, "realtime-default");
        assert_eq!(cfg.instructions.as_deref(), Some("Be brief."));
        assert_eq!(cfg.authority_mode, HostedAgentAuthorityMode::ContactScoped);
    }

    #[test]
    fn hosted_agent_authority_mode_parses_yolo_and_null_defaults() {
        let mut v = call_json();
        v["hosted_agent_authority_mode"] = json!("yolo");
        let call: PhoneCall = serde_json::from_value(v).unwrap();
        assert_eq!(
            call.hosted_agent_authority_mode,
            HostedAgentAuthorityMode::Yolo
        );

        let mut v = call_json();
        v["hosted_agent_authority_mode"] = serde_json::Value::Null;
        let call: PhoneCall = serde_json::from_value(v).unwrap();
        assert_eq!(
            call.hosted_agent_authority_mode,
            HostedAgentAuthorityMode::ContactScoped
        );
    }

    #[test]
    fn voicemail_detection_parses_disabled_and_null_defaults() {
        let mut v = call_json();
        v["voicemail_detection"] = json!("disabled");
        let call: PhoneCall = serde_json::from_value(v).unwrap();
        assert_eq!(call.voicemail_detection, VoicemailDetection::Disabled);

        let mut v = call_json();
        v["voicemail_detection"] = serde_json::Value::Null;
        let call: PhoneCall = serde_json::from_value(v).unwrap();
        assert_eq!(call.voicemail_detection, VoicemailDetection::Enabled);
    }

    #[test]
    fn on_voicemail_parses_values_and_falls_back_to_hang_up() {
        for (wire, expected) in [
            ("leave_message", OnVoicemail::LeaveMessage),
            ("hang_up", OnVoicemail::HangUp),
            ("ignore", OnVoicemail::Ignore),
        ] {
            let mut v = call_json();
            v["on_voicemail"] = json!(wire);
            let call: PhoneCall = serde_json::from_value(v).unwrap();
            assert_eq!(call.on_voicemail, expected);
            assert_eq!(expected.as_str(), wire);
        }

        // Missing (pre-feature responses) and null both fall back to hang_up.
        let call: PhoneCall = serde_json::from_value(call_json()).unwrap();
        assert_eq!(call.on_voicemail, OnVoicemail::HangUp);
        let mut v = call_json();
        v["on_voicemail"] = serde_json::Value::Null;
        let call: PhoneCall = serde_json::from_value(v).unwrap();
        assert_eq!(call.on_voicemail, OnVoicemail::HangUp);

        // A value this SDK doesn't know must not fail the whole parse.
        let mut v = call_json();
        v["on_voicemail"] = json!("something_new");
        let call: PhoneCall = serde_json::from_value(v).unwrap();
        assert_eq!(call.on_voicemail, OnVoicemail::HangUp);
    }

    #[test]
    fn on_screener_parses_values_and_falls_back_to_answer() {
        for (wire, expected) in [
            ("answer", OnScreener::Answer),
            ("hang_up", OnScreener::HangUp),
        ] {
            let mut v = call_json();
            v["on_screener"] = json!(wire);
            let call: PhoneCall = serde_json::from_value(v).unwrap();
            assert_eq!(call.on_screener, expected);
            assert_eq!(expected.as_str(), wire);
        }

        // Missing (pre-feature responses) and null both fall back to answer.
        let call: PhoneCall = serde_json::from_value(call_json()).unwrap();
        assert_eq!(call.on_screener, OnScreener::Answer);
        let mut v = call_json();
        v["on_screener"] = serde_json::Value::Null;
        let call: PhoneCall = serde_json::from_value(v).unwrap();
        assert_eq!(call.on_screener, OnScreener::Answer);

        // A value this SDK doesn't know must not fail the whole parse.
        let mut v = call_json();
        v["on_screener"] = json!("something_new");
        let call: PhoneCall = serde_json::from_value(v).unwrap();
        assert_eq!(call.on_screener, OnScreener::Answer);
    }

    #[test]
    fn post_call_action_item_parses_with_null_details() {
        let action: PostCallActionItem = serde_json::from_value(json!({
            "id": "44444444-4444-4444-4444-444444444444",
            "seq": 2,
            "action": "Send pricing PDF",
            "details": null,
            "status": "open"
        }))
        .unwrap();
        assert_eq!(action.seq, 2);
        assert_eq!(action.details, None);
        assert_eq!(action.status, "open");
    }

    #[test]
    fn call_origin_wire_strings_round_trip() {
        let cases = [
            (CallOrigin::DedicatedNumber, "dedicated_number"),
            (CallOrigin::SharedImessageNumber, "shared_imessage_number"),
            (
                CallOrigin::DedicatedImessageNumber,
                "dedicated_imessage_number",
            ),
        ];
        for (variant, wire) in cases {
            assert_eq!(variant.as_str(), wire);
            assert_eq!(serde_json::to_value(variant).unwrap(), json!(wire));
            let parsed: CallOrigin = serde_json::from_value(json!(wire)).unwrap();
            assert_eq!(parsed, variant);
        }
    }
}
