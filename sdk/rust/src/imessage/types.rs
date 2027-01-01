//! Types mirroring the Inkbox iMessage API response models.
//!
//! iMessage messages and conversations are keyed by `conversation_id`.
//! One-to-one rows also expose assignment and remote-number state; group
//! conversations instead expose participant snapshots. Personal line
//! ownership is exposed separately through [`IMessageNumber`].

use uuid::Uuid;

fn deserialize_compatibility_number_type<'de, D>(deserializer: D) -> Result<String, D::Error>
where
    D: serde::Deserializer<'de>,
{
    use serde::de::Error as _;

    let value = <String as serde::Deserialize>::deserialize(deserializer)?;
    if value != "dedicated_outbound" {
        return Err(D::Error::custom(
            "iMessage number type must be 'dedicated_outbound'",
        ));
    }
    Ok(value)
}

fn deserialize_required_nullable<'de, D, T>(deserializer: D) -> Result<Option<T>, D::Error>
where
    D: serde::Deserializer<'de>,
    T: serde::Deserialize<'de>,
{
    <Option<T> as serde::Deserialize>::deserialize(deserializer)
}

// `ContactRuleStatus` lives in the mail domain; Python imports it from
// `inkbox.mail.types`, so we re-export the shared type rather than duplicate it.
pub use crate::mail::types::ContactRuleStatus;

/// Lifecycle state of an iMessage service number.
#[derive(Debug, Clone, Copy, PartialEq, Eq, serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum IMessageNumberStatus {
    Active,
    Paused,
}

/// An organization-owned personal iMessage line.
#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
pub struct IMessageNumber {
    pub id: Uuid,
    /// E.164 number.
    pub number: String,
    /// Fixed legacy wire field. This is not a capability selector.
    #[serde(deserialize_with = "deserialize_compatibility_number_type")]
    pub r#type: String,
    pub status: IMessageNumberStatus,
    /// Attached identity, or `None` while the number is available to the org.
    #[serde(deserialize_with = "deserialize_required_nullable")]
    pub agent_identity_id: Option<Uuid>,
    /// Attached identity handle, or `None` while the number is available.
    #[serde(deserialize_with = "deserialize_required_nullable")]
    pub agent_handle: Option<String>,
}

/// Personal iMessage line embedded in a detailed identity response.
///
/// This shape is intentionally slimmer than [`IMessageNumber`]: attachment
/// and lifecycle fields are only present on the organization number endpoints.
#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
pub struct IdentityIMessageNumber {
    pub id: Uuid,
    /// E.164 number.
    pub number: String,
    /// Fixed legacy wire field. This is not a capability selector.
    #[serde(deserialize_with = "deserialize_compatibility_number_type")]
    pub r#type: String,
}

impl IMessageNumber {
    /// Always `"personal"`; this model represents only personal lines.
    pub fn line_role(&self) -> &'static str {
        "personal"
    }
}

impl IdentityIMessageNumber {
    /// Always `"personal"`; this model represents only personal lines.
    pub fn line_role(&self) -> &'static str {
        "personal"
    }
}

/// Transport a message actually went over (iMessage may downgrade).
#[derive(Debug, Clone, Copy, PartialEq, Eq, serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum IMessageService {
    Imessage,
    Sms,
    Rcs,
}

/// Provider-facing delivery lifecycle for an iMessage.
#[derive(Debug, Clone, Copy, PartialEq, Eq, serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum IMessageDeliveryStatus {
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

/// Tapback reaction kinds.
///
/// `Custom` is inbound-only: recipients can react with any emoji
/// (carried in `custom_emoji`). Sends accept the seven named reactions.
#[derive(Debug, Clone, Copy, PartialEq, Eq, serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum IMessageReactionType {
    Love,
    Like,
    Dislike,
    Laugh,
    Emphasize,
    Question,
    Eyes,
    Custom,
}

/// Expressive send style applied to an outbound iMessage.
#[derive(Debug, Clone, Copy, PartialEq, Eq, serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum IMessageSendStyle {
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

/// Lifecycle of a recipient's triage-created connection to an agent.
#[derive(Debug, Clone, Copy, PartialEq, Eq, serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum IMessageAssignmentStatus {
    Active,
    Released,
}

/// Lifecycle of a local group conversation's initial creation.
#[derive(Debug, Clone, Copy, PartialEq, Eq, serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum IMessageGroupCreationStatus {
    /// The initial remote group thread is still being created.
    Creating,
    /// No remote group thread is bound. A released connection cannot be reused.
    NotCreated,
    /// The remote group thread is bound and ready for sends.
    Ready,
}

/// Whether a matching remote number is allowed through or blocked.
#[derive(Debug, Clone, Copy, PartialEq, Eq, serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum IMessageRuleAction {
    Allow,
    Block,
}

impl IMessageRuleAction {
    /// The wire string value, matching the Python enum `.value`.
    pub fn as_str(&self) -> &'static str {
        match self {
            IMessageRuleAction::Allow => "allow",
            IMessageRuleAction::Block => "block",
        }
    }
}

/// What an iMessage contact rule matches on.
#[derive(Debug, Clone, Copy, PartialEq, Eq, serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum IMessageRuleMatchType {
    ExactNumber,
}

impl IMessageRuleMatchType {
    /// The wire string value, matching the Python enum `.value`.
    pub fn as_str(&self) -> &'static str {
        match self {
            IMessageRuleMatchType::ExactNumber => "exact_number",
        }
    }
}

impl IMessageSendStyle {
    /// The wire string value, matching the Python enum `.value`.
    pub fn as_str(&self) -> &'static str {
        match self {
            IMessageSendStyle::Celebration => "celebration",
            IMessageSendStyle::ShootingStar => "shooting_star",
            IMessageSendStyle::Fireworks => "fireworks",
            IMessageSendStyle::Lasers => "lasers",
            IMessageSendStyle::Love => "love",
            IMessageSendStyle::Confetti => "confetti",
            IMessageSendStyle::Balloons => "balloons",
            IMessageSendStyle::Spotlight => "spotlight",
            IMessageSendStyle::Echo => "echo",
            IMessageSendStyle::Invisible => "invisible",
            IMessageSendStyle::Gentle => "gentle",
            IMessageSendStyle::Loud => "loud",
            IMessageSendStyle::Slam => "slam",
        }
    }
}

impl IMessageReactionType {
    /// The wire string value, matching the Python enum `.value`.
    pub fn as_str(&self) -> &'static str {
        match self {
            IMessageReactionType::Love => "love",
            IMessageReactionType::Like => "like",
            IMessageReactionType::Dislike => "dislike",
            IMessageReactionType::Laugh => "laugh",
            IMessageReactionType::Emphasize => "emphasize",
            IMessageReactionType::Question => "question",
            IMessageReactionType::Eyes => "eyes",
            IMessageReactionType::Custom => "custom",
        }
    }
}

/// A number your organization owns. A dedicated number without an agent is not in use yet.
#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
pub struct IMessageLine {
    pub id: Uuid,
    pub number: Option<String>,
    pub line_type: Option<String>,
    pub status: Option<String>,
    pub agent_identity_id: Option<Uuid>,
    pub agent_handle: Option<String>,
    pub agent_count: u64,
    pub person_count: u64,
    pub group_count: u64,
    pub created_at: String,
}

#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
pub struct IMessageInkboxShared {
    pub agent_count: u64,
    pub person_count: u64,
}

#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
pub struct IMessageLineList {
    pub lines: Vec<IMessageLine>,
    pub inkbox_shared: IMessageInkboxShared,
}

#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
pub struct IMessageAddedLines {
    pub lines: Vec<IMessageLine>,
}

#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
pub struct IMessageConnection {
    pub id: Uuid,
    pub kind: String,
    pub status: Option<String>,
    pub can_disconnect: bool,
    pub agent_identity_id: Uuid,
    pub agent_handle: Option<String>,
    pub participants: Vec<String>,
    pub conversation_id: Option<Uuid>,
    pub line_id: Option<Uuid>,
    pub local_number: Option<String>,
    pub line_type: Option<String>,
    pub connected_at: Option<String>,
    pub last_message_at: Option<String>,
    pub code_expires_at: Option<String>,
    pub ended_at: Option<String>,
    pub end_reason: Option<String>,
}

#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
pub struct IMessageConnectionPage {
    pub items: Vec<IMessageConnection>,
    pub next_cursor: Option<String>,
    pub connected_count: Option<u64>,
    pub no_messages_count: Option<u64>,
    pub has_groups: bool,
}

#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
pub struct IMessageAgentConnectionCount {
    pub agent_identity_id: Uuid,
    pub person_count: u64,
    pub group_count: u64,
}

#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
pub struct IMessageConnectionCounts {
    pub agents: Vec<IMessageAgentConnectionCount>,
}

/// Filters for one page of people and groups. Reuse the same filters with the next cursor.
#[derive(Debug, Clone, Default)]
pub struct IMessageConnectionSearchOptions {
    pub q: Option<String>,
    /// person or group.
    pub kind: Option<String>,
    /// connected (default) or no_messages.
    pub status: Option<String>,
    /// Requires q or participants.
    pub include_ended: Option<bool>,
    /// Exact E.164 numbers or email addresses (1–100). Any match counts,
    /// including groups they are in.
    pub participants: Option<Vec<String>>,
    pub line_id: Option<Uuid>,
    pub line_type: Option<String>,
    pub agent_identity_id: Option<Uuid>,
    /// newest or oldest.
    pub sort: Option<String>,
    pub cursor: Option<String>,
    /// 1–100, default 50.
    pub limit: Option<u32>,
}

/// Media attachment on an iMessage.
#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
pub struct IMessageMediaItem {
    #[serde(default)]
    pub transcription: Option<crate::media::MediaTranscription>,
    #[serde(default)]
    pub id: Option<Uuid>,
    pub url: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub content_type: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub size: Option<i64>,
}

/// Per-recipient outbound delivery state for an iMessage.
#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
pub struct IMessageRecipient {
    pub remote_number: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub delivery_status: Option<IMessageDeliveryStatus>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub service: Option<IMessageService>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub error_code: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub error_message: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub error_reason: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub error_detail: Option<String>,
    // ISO-8601 timestamp strings (see PORTING_CONTRACT: ISO strings stay String).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub sent_at: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub delivered_at: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub failed_at: Option<String>,
}

/// A live tapback attached to a message in read responses.
#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
pub struct IMessageMessageReaction {
    pub id: Uuid,
    /// "inbound" | "outbound"
    pub direction: String,
    pub reaction: IMessageReactionType,
    pub remote_number: String,
    pub created_at: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub custom_emoji: Option<String>,
    #[serde(default)]
    pub part_index: i64,
}

/// An iMessage in a one-to-one or group conversation.
///
/// Group rows have no assignment, carry a best-known participant snapshot,
/// and expose per-recipient outbound delivery state.
#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
pub struct IMessage {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub local_number: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub line_type: Option<String>,
    pub id: Uuid,
    pub conversation_id: Uuid,
    pub assignment_id: Option<Uuid>,
    /// "inbound" | "outbound"
    pub direction: String,
    /// Sender address; non-phone one-to-one conversations are receive-only.
    pub remote_number: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub sender_number: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub participants: Option<Vec<String>>,
    #[serde(default)]
    pub is_group: bool,
    #[serde(default)]
    pub content: Option<String>,
    /// "message" | "carousel"
    pub message_type: String,
    pub service: IMessageService,
    pub is_read: bool,
    pub created_at: String,
    pub updated_at: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub send_style: Option<IMessageSendStyle>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub media: Option<Vec<IMessageMediaItem>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub was_downgraded: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub status: Option<IMessageDeliveryStatus>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub error_code: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub error_message: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub error_reason: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub error_detail: Option<String>,
    #[serde(default)]
    pub is_blocked: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub recipients: Option<Vec<IMessageRecipient>>,
    /// Live (non-removed) tapbacks targeting this message, oldest first.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub reactions: Option<Vec<IMessageMessageReaction>>,
}

/// Thread metadata added without changing the wrapped public message type.
#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
pub struct WithIMessageThread<T> {
    #[serde(flatten)]
    pub message: T,
    #[serde(default)]
    pub reply_to_message_id: Option<Uuid>,
    #[serde(default)]
    pub thread_id: Option<Uuid>,
    #[serde(default)]
    pub thread_root_message_id: Option<Uuid>,
}

/// An iMessage with nullable threading metadata.
pub type ThreadedIMessage = WithIMessageThread<IMessage>;

/// A chronological page of a thread. Use `next_cursor` to retrieve more.
#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
pub struct IMessageThread {
    pub thread_id: Option<Uuid>,
    pub conversation_id: Uuid,
    pub thread_root_message_id: Option<Uuid>,
    pub messages: Vec<ThreadedIMessage>,
    pub next_cursor: Option<String>,
}

/// List options for messages with threading metadata. A thread requires a conversation.
#[derive(Debug, Clone)]
pub struct IMessageThreadListOptions {
    pub agent_identity_id: Option<Uuid>,
    pub conversation_id: Option<Uuid>,
    pub thread_id: Option<Uuid>,
    pub limit: i64,
    pub offset: i64,
    pub is_read: Option<bool>,
    pub is_blocked: Option<bool>,
    pub include_groups: bool,
    pub date_range: crate::filters::DateRangeFilter,
}

impl Default for IMessageThreadListOptions {
    fn default() -> Self {
        Self {
            agent_identity_id: None,
            conversation_id: None,
            thread_id: None,
            limit: 50,
            offset: 0,
            is_read: None,
            is_blocked: None,
            include_groups: false,
            date_range: crate::filters::DateRangeFilter::default(),
        }
    }
}

/// One iMessage conversation.
///
/// One-to-one rows expose assignment state. Group rows have no assignment and
/// expose a best-known participant snapshot and creation lifecycle instead.
#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
pub struct IMessageConversation {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub local_number: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub line_type: Option<String>,
    pub id: Uuid,
    pub assignment_id: Option<Uuid>,
    /// Sender address; non-phone one-to-one conversations are receive-only.
    pub remote_number: Option<String>,
    pub created_at: String,
    pub updated_at: String,
    // Missing legacy status defaults to active; explicit group null stays None.
    #[serde(default = "default_optional_assignment_status")]
    pub assignment_status: Option<IMessageAssignmentStatus>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub participants: Option<Vec<String>>,
    #[serde(default)]
    pub is_group: bool,
    /// Group lifecycle; `None` for one-to-one conversations and older responses.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub group_creation_status: Option<IMessageGroupCreationStatus>,
}

/// Conversation list row with latest-message preview.
#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
pub struct IMessageConversationSummary {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub local_number: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub line_type: Option<String>,
    pub id: Uuid,
    pub assignment_id: Option<Uuid>,
    /// Sender address; non-phone one-to-one conversations are receive-only.
    pub remote_number: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub latest_text: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub latest_message_at: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub latest_direction: Option<String>,
    #[serde(default)]
    pub latest_has_media: bool,
    #[serde(default)]
    pub unread_count: i64,
    #[serde(default)]
    pub total_count: i64,
    #[serde(default = "default_optional_assignment_status")]
    pub assignment_status: Option<IMessageAssignmentStatus>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub participants: Option<Vec<String>>,
    #[serde(default)]
    pub is_group: bool,
    /// Group lifecycle; `None` for one-to-one conversations and older responses.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub group_creation_status: Option<IMessageGroupCreationStatus>,
}

/// A tapback reaction on an iMessage.
#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
pub struct IMessageReaction {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub local_number: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub line_type: Option<String>,
    pub id: Uuid,
    pub conversation_id: Uuid,
    pub assignment_id: Option<Uuid>,
    /// Resolved target; can differ from the request. Read this message for live reactions.
    pub target_message_id: Uuid,
    /// "inbound" | "outbound"
    pub direction: String,
    pub reaction: IMessageReactionType,
    pub remote_number: String,
    pub created_at: String,
    pub updated_at: String,
    /// Literal emoji when reaction is "custom"; None for named reactions.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub custom_emoji: Option<String>,
    #[serde(default)]
    pub part_index: i64,
}

/// Result of marking a conversation's inbound messages read.
#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
pub struct IMessageMarkReadResult {
    pub conversation_id: Uuid,
    pub updated_count: i64,
}

/// A reusable media URL returned by the iMessage media upload.
#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
pub struct IMessageMediaUpload {
    pub media_url: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub content_type: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub size: Option<i64>,
}

/// An active connection between one recipient and one agent identity.
#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
pub struct IMessageAssignment {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub local_number: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub line_type: Option<String>,
    pub id: Uuid,
    pub remote_number: String,
    pub agent_identity_id: Uuid,
    pub organization_id: String,
    pub status: IMessageAssignmentStatus,
    pub created_at: String,
    pub updated_at: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub released_at: Option<String>,
}

/// A group on one of the organization's shared iMessage lines. Only pending
/// connections have a code. Direct connections start active without an expiry;
/// check the conversation's `group_creation_status` for readiness.
#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
pub struct IMessageGroupConnection {
    pub id: Uuid,
    pub agent_identity_id: Uuid,
    pub organization_id: String,
    pub number: String,
    pub origin: String,
    #[serde(default)]
    pub code: Option<String>,
    pub status: String,
    #[serde(default)]
    pub release_reason: Option<String>,
    #[serde(default)]
    pub expires_at: Option<String>,
    #[serde(default)]
    pub conversation_id: Option<Uuid>,
    #[serde(default)]
    pub group_name: Option<String>,
    #[serde(default)]
    pub linked_at: Option<String>,
    #[serde(default)]
    pub released_at: Option<String>,
    pub created_at: String,
    pub updated_at: String,
}

/// The active triage line and how recipients start a connection.
#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
pub struct IMessageTriageNumber {
    pub number: String,
    pub connect_command: String,
}

/// An allow/block rule scoped to an agent identity for iMessage.
#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
pub struct IMessageContactRule {
    #[serde(default)]
    pub contact: Option<crate::contacts::types::Contact>,
    pub id: Uuid,
    pub agent_identity_id: Uuid,
    pub action: IMessageRuleAction,
    pub match_type: IMessageRuleMatchType,
    pub match_target: String,
    pub status: ContactRuleStatus,
    pub created_at: String,
    pub updated_at: String,
}

/// Default for `assignment_status` when an older response omits it.
fn default_assignment_status() -> IMessageAssignmentStatus {
    IMessageAssignmentStatus::Active
}

fn default_optional_assignment_status() -> Option<IMessageAssignmentStatus> {
    Some(default_assignment_status())
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::*;

    #[test]
    fn reaction_types_keep_named_eyes_distinct_from_inbound_custom() {
        assert_eq!(IMessageReactionType::Eyes.as_str(), "eyes");
        assert_eq!(
            serde_json::from_value::<IMessageReactionType>(json!("custom")).unwrap(),
            IMessageReactionType::Custom
        );
    }

    #[test]
    fn number_attachment_fields_accept_null() {
        let number: IMessageNumber = serde_json::from_value(json!({
            "id": "11111111-1111-1111-1111-111111111111",
            "number": "+15550001111",
            "type": "dedicated_outbound",
            "status": "paused",
            "agent_identity_id": null,
            "agent_handle": null
        }))
        .unwrap();
        assert_eq!(number.agent_identity_id, None);
        assert_eq!(number.agent_handle, None);
        assert_eq!(number.r#type, "dedicated_outbound");
    }

    #[test]
    fn dedicated_number_shapes_reject_non_compatibility_types() {
        let organization_number = serde_json::from_value::<IMessageNumber>(json!({
            "id": "11111111-1111-1111-1111-111111111111",
            "number": "+15550001111",
            "type": "dedicated_inbound",
            "status": "active",
            "agent_identity_id": null,
            "agent_handle": null
        }));
        let identity_number = serde_json::from_value::<IdentityIMessageNumber>(json!({
            "id": "11111111-1111-1111-1111-111111111111",
            "number": "+15550001111",
            "type": "dedicated_inbound"
        }));

        assert!(organization_number.is_err());
        assert!(identity_number.is_err());
    }

    #[test]
    fn number_attachment_fields_are_required() {
        let result = serde_json::from_value::<IMessageNumber>(json!({
            "id": "11111111-1111-1111-1111-111111111111",
            "number": "+15550001111",
            "type": "dedicated_outbound",
            "status": "active"
        }));
        assert!(result.is_err());
    }

    #[test]
    fn group_message_fields_deserialize_without_an_assignment() {
        let message: IMessage = serde_json::from_value(json!({
            "id": "22222222-2222-2222-2222-222222222222",
            "conversation_id": "33333333-3333-3333-3333-333333333333",
            "assignment_id": null,
            "direction": "inbound",
            "remote_number": "+15550001111",
            "sender_number": "+15550001111",
            "participants": ["+15550001111", "+15550002222"],
            "is_group": true,
            "message_type": "message",
            "service": "imessage",
            "is_read": false,
            "created_at": "2026-07-22T00:00:00Z",
            "updated_at": "2026-07-22T00:00:00Z"
        }))
        .unwrap();

        assert!(message.is_group);
        assert_eq!(message.assignment_id, None);
        assert_eq!(message.remote_number.as_deref(), Some("+15550001111"));
        assert_eq!(message.sender_number.as_deref(), Some("+15550001111"));
        assert_eq!(message.participants.unwrap().len(), 2);
    }

    #[test]
    fn missing_legacy_assignment_status_stays_active_but_group_null_stays_null() {
        let legacy: IMessageConversation = serde_json::from_value(json!({
            "id": "33333333-3333-3333-3333-333333333333",
            "assignment_id": "44444444-4444-4444-4444-444444444444",
            "remote_number": "+15550001111",
            "created_at": "2026-07-22T00:00:00Z",
            "updated_at": "2026-07-22T00:00:00Z"
        }))
        .unwrap();
        assert_eq!(
            legacy.assignment_status,
            Some(IMessageAssignmentStatus::Active)
        );

        let group: IMessageConversation = serde_json::from_value(json!({
            "id": "33333333-3333-3333-3333-333333333333",
            "assignment_id": null,
            "assignment_status": null,
            "remote_number": null,
            "participants": ["+15550001111", "+15550002222"],
            "is_group": true,
            "group_creation_status": "not_created",
            "created_at": "2026-07-22T00:00:00Z",
            "updated_at": "2026-07-22T00:00:00Z"
        }))
        .unwrap();
        assert_eq!(group.assignment_status, None);
        assert!(group.is_group);
        assert_eq!(
            group.group_creation_status,
            Some(IMessageGroupCreationStatus::NotCreated)
        );
    }
}
