//! WhatsApp conversations, shared-number connections, quoted replies, reactions,
//! and owned attachments.
//!
//! WhatsApp never starts a conversation by default: an agent replies after the
//! recipient messages first. Shared numbers never start conversations; dedicated
//! numbers can only with approval for your organization. Otherwise sends fail with
//! `409 whatsapp_awaiting_inbound` (see [`InkboxError::is_whatsapp_awaiting_inbound`]).
//! Replying through a shared number to a recipient the agent is not connected to
//! returns `403 whatsapp_access_required`.
use crate::{http::HttpTransport, InkboxError, Result};
use serde::{Deserialize, Serialize};
use serde_json::json;
use std::sync::Arc;
use uuid::Uuid;
/// A message draft; router-specific fields are absent in legacy direct-link responses.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(from = "RawWhatsAppOnboarding")]
pub struct WhatsAppOnboarding {
    pub agent_identity_id: Uuid,
    pub number: Option<String>,
    pub message_text: String,
    pub message_link: Option<String>,
    pub message_qr_png_data_url: Option<String>,
    pub ready: bool,
    pub triage_number: Option<String>,
    pub connect_command: Option<String>,
    pub connect_link: Option<String>,
    pub connect_qr_png_data_url: Option<String>,
}

#[derive(Deserialize)]
struct RawWhatsAppOnboarding {
    agent_identity_id: Uuid,
    number: Option<String>,
    message_text: Option<String>,
    message_link: Option<String>,
    message_qr_png_data_url: Option<String>,
    ready: bool,
    triage_number: Option<String>,
    connect_command: Option<String>,
    connect_link: Option<String>,
    connect_qr_png_data_url: Option<String>,
}

impl From<RawWhatsAppOnboarding> for WhatsAppOnboarding {
    fn from(raw: RawWhatsAppOnboarding) -> Self {
        Self {
            agent_identity_id: raw.agent_identity_id,
            number: raw.triage_number.clone().or(raw.number),
            message_text: raw
                .connect_command
                .clone()
                .or(raw.message_text)
                .unwrap_or_default(),
            message_link: raw.connect_link.clone().or(raw.message_link),
            message_qr_png_data_url: raw
                .connect_qr_png_data_url
                .clone()
                .or(raw.message_qr_png_data_url),
            ready: raw.ready,
            triage_number: raw.triage_number,
            connect_command: raw.connect_command,
            connect_link: raw.connect_link,
            connect_qr_png_data_url: raw.connect_qr_png_data_url,
        }
    }
}
/// An already-owned dedicated number and its assignment readiness.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WhatsAppNumber {
    pub id: Uuid,
    pub number: String,
    pub agent_identity_id: Option<Uuid>,
    pub revision: u64,
    pub state: String,
    pub binding_state: Option<String>,
    pub assignable: bool,
    pub unavailable_reason: Option<String>,
}
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WhatsAppNumberList {
    pub numbers: Vec<WhatsAppNumber>,
    pub has_more: bool,
}
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WhatsAppRouter {
    pub id: Uuid,
    pub number: String,
    pub revision: u64,
    pub state: String,
    pub profile_display_name: Option<String>,
    pub accepting_new_connections: bool,
}
#[derive(Deserialize)]
struct WhatsAppRouterResponse {
    router: Option<WhatsAppRouter>,
}
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WhatsAppRouterThread {
    pub remote_number: String,
    pub last_message_at: String,
    pub latest_text: String,
    pub message_count: u64,
}
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WhatsAppRouterThreads {
    pub items: Vec<WhatsAppRouterThread>,
    pub has_more: bool,
}
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WhatsAppRouterMessage {
    pub id: Uuid,
    pub direction: WhatsAppDirection,
    pub content: String,
    pub status: String,
    pub created_at: String,
}
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WhatsAppRouterMessages {
    pub items: Vec<WhatsAppRouterMessage>,
    pub has_more: bool,
}
/// Effective server limits and independent usage. Unknown public policy keys remain available.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WhatsAppLimits {
    pub agent_identity_id: Uuid,
    pub limits: std::collections::HashMap<String, i64>,
    pub usage: std::collections::HashMap<String, i64>,
}
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum WhatsAppDirection {
    Inbound,
    Outbound,
}
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum WhatsAppMessageStatus {
    Received,
    Queued,
    Sending,
    Sent,
    Delivered,
    Failed,
    Uncertain,
    Cancelled,
}
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum WhatsAppDeliveryState {
    Pending,
    Delivered,
    Unknown,
}
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum WhatsAppMediaStatus {
    Pending,
    Ready,
    Unavailable,
}
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum WhatsAppReactionType {
    Love,
    Like,
    Dislike,
    Laugh,
    Emphasize,
    Question,
    Eyes,
    Custom,
}
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum WhatsAppReactionStatus {
    Queued,
    Sending,
    Applied,
    Removed,
    Failed,
    Uncertain,
    Superseded,
}
/// A versioned receipt. Queued and uncertain reactions are not applied live state.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WhatsAppReaction {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub local_number: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub line_type: Option<String>,
    pub id: Uuid,
    pub target_message_id: Uuid,
    pub conversation_id: Uuid,
    pub agent_identity_id: Uuid,
    pub direction: WhatsAppDirection,
    pub remote_number: Option<String>,
    pub reaction: WhatsAppReactionType,
    pub custom_emoji: Option<String>,
    pub emoji: String,
    pub status: WhatsAppReactionStatus,
    pub revision: u64,
    pub created_at: String,
    pub updated_at: String,
    pub removed_at: Option<String>,
    /// WhatsApp username of the person who reacted, without the `@`, when known.
    #[serde(default)]
    pub remote_username: Option<String>,
}
#[derive(Debug, Clone, Default, Serialize)]
pub struct WhatsAppReactionOptions {
    pub message_id: Uuid,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub reaction: Option<WhatsAppReactionType>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub custom_emoji: Option<String>,
    #[serde(skip)]
    pub idempotency_key: String,
    #[serde(skip)]
    pub agent_identity_id: Option<Uuid>,
}
#[derive(Debug, Clone, Default)]
pub struct WhatsAppThreadOptions {
    pub agent_identity_id: Option<Uuid>,
    pub limit: Option<u64>,
    pub cursor: Option<String>,
}
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WhatsAppThread {
    pub conversation_id: Uuid,
    pub thread_id: Option<Uuid>,
    pub thread_root_message_id: Option<Uuid>,
    pub messages: Vec<WhatsAppMessage>,
    pub next_cursor: Option<String>,
}
fn valid_phone(value: &str) -> bool {
    value.strip_prefix('+').is_some_and(|digits| {
        (7..=15).contains(&digits.len())
            && !digits.starts_with('0')
            && digits.bytes().all(|char| char.is_ascii_digit())
    })
}
/// An agent's shared-number assignment.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WhatsAppAssignment {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub local_number: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub line_type: Option<String>,
    pub id: Uuid,
    pub agent_identity_id: Uuid,
    pub remote_number: String,
    pub organization_id: String,
    pub status: String,
    pub released_at: Option<String>,
    pub created_at: String,
    pub updated_at: String,
}
/// Connecting sends nothing. Global shared numbers have no assigned_number.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WhatsAppConnectResult {
    pub assignment: WhatsAppAssignment,
    pub conversation_id: Uuid,
    pub assigned_number: Option<String>,
    pub already_connected: bool,
    pub awaiting_inbound: bool,
}
/// The released assignment, or None when already disconnected.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WhatsAppDisconnectResult {
    pub assignment_id: Option<Uuid>,
    pub disconnected: bool,
}
/// A request to bring an agent into a WhatsApp group through a shared number.
///
/// Add `number` to the group and send `code` (6 digits) there before `expires_at`. Anyone in
/// the group can send it, so treat it like a one-time secret. `status` is `pending`
/// until the code arrives, then `active`; `released` carries a `release_reason` of
/// `expired`, `disconnected`, `agent_disabled` or `account_unavailable`. `code` is
/// set only while pending. `conversation_id` and `group_name` are set once active.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WhatsAppGroupConnection {
    pub id: Uuid,
    pub agent_identity_id: Uuid,
    pub organization_id: String,
    pub number: String,
    #[serde(default)]
    pub code: Option<String>,
    pub status: String,
    #[serde(default)]
    pub release_reason: Option<String>,
    pub expires_at: String,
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
/// The triage number and a connect draft link and QR code.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WhatsAppTriageNumber {
    pub number: String,
    pub connect_command: String,
    pub whatsapp_link: String,
    pub connect_qr_png_data_url: String,
}
fn recipient(value: &str) -> Result<()> {
    if !valid_phone(value) {
        return Err(InkboxError::InvalidArgument(
            "Provide one E.164 recipient_number".into(),
        ));
    }
    Ok(())
}
fn reaction_key(value: &str) -> Result<()> {
    if value.trim().is_empty() || value.chars().count() > 255 {
        return Err(InkboxError::InvalidArgument(
            "A stable idempotency key is required".into(),
        ));
    }
    Ok(())
}
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WhatsAppMedia {
    #[serde(default)]
    pub transcription: Option<crate::media::MediaTranscription>,
    pub id: Uuid,
    pub filename: String,
    pub content_type: String,
    pub size: Option<u64>,
    pub status: WhatsAppMediaStatus,
    pub url: Option<String>,
}
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WhatsAppRecipient {
    pub remote_number: String,
    pub delivery_status: WhatsAppMessageStatus,
    pub delivery_state: WhatsAppDeliveryState,
    pub error_code: Option<String>,
    pub error_detail: Option<String>,
    pub sent_at: Option<String>,
    pub delivered_at: Option<String>,
    pub failed_at: Option<String>,
}
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WhatsAppMention {
    pub text: Option<String>,
    pub phone_number: Option<String>,
    pub is_agent: bool,
    /// WhatsApp username of the mentioned person, without the `@`, when known.
    #[serde(default)]
    pub username: Option<String>,
}
/// One other member of a WhatsApp group.
///
/// A member can have a phone number, a WhatsApp username (no leading `@`),
/// both, or neither.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct WhatsAppMember {
    #[serde(default)]
    pub phone_number: Option<String>,
    #[serde(default)]
    pub username: Option<String>,
}
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WhatsAppMessage {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub line_type: Option<String>,
    #[serde(default)]
    pub logical_conversation_id: Option<Uuid>,
    pub id: Uuid,
    pub agent_identity_id: Uuid,
    pub conversation_id: Uuid,
    pub direction: WhatsAppDirection,
    pub local_number: Option<String>,
    pub remote_number: Option<String>,
    pub sender_number: Option<String>,
    pub participants: Vec<String>,
    pub content: Option<String>,
    pub media: Vec<WhatsAppMedia>,
    pub status: WhatsAppMessageStatus,
    pub delivery_state: Option<WhatsAppDeliveryState>,
    pub recipients: Vec<WhatsAppRecipient>,
    pub is_read: bool,
    pub is_blocked: bool,
    pub error_code: Option<String>,
    pub error_detail: Option<String>,
    pub source_at: Option<String>,
    pub created_at: String,
    pub updated_at: String,
    pub sent_at: Option<String>,
    pub delivered_at: Option<String>,
    pub failed_at: Option<String>,
    pub status_observed_at: Option<String>,
    pub status_refresh_pending: bool,
    #[serde(default)]
    pub reply_to_message_id: Option<Uuid>,
    #[serde(default)]
    pub thread_id: Option<Uuid>,
    #[serde(default)]
    pub thread_root_message_id: Option<Uuid>,
    #[serde(default)]
    pub reactions: Vec<WhatsAppReaction>,
    #[serde(default)]
    pub agent_mentioned: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub sender_access: Option<crate::SenderAccess>,
    #[serde(default)]
    pub mentions: Vec<WhatsAppMention>,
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
pub struct WhatsAppConversation {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub line_type: Option<String>,
    #[serde(default)]
    pub active_conversation_id: Option<Uuid>,
    pub id: Uuid,
    pub agent_identity_id: Uuid,
    pub local_number: Option<String>,
    pub remote_number: Option<String>,
    pub participants: Vec<String>,
    pub created_at: String,
    pub updated_at: String,
    #[serde(default)]
    pub is_group: bool,
    #[serde(default)]
    pub group_name: Option<String>,
    #[serde(default)]
    pub unresolved_participant_count: u64,
    /// Other group members, including those without a visible phone number.
    ///
    /// `None` for one-to-one conversations and for groups whose member details
    /// are not available. `participants` still lists known phone numbers only.
    #[serde(default)]
    pub members: Option<Vec<WhatsAppMember>>,
}
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WhatsAppConversationSummary {
    #[serde(flatten)]
    pub conversation: WhatsAppConversation,
    pub latest_text: Option<String>,
    pub latest_message_at: Option<String>,
    pub latest_direction: Option<WhatsAppDirection>,
    pub latest_has_media: bool,
    pub unread_count: u64,
    pub total_count: u64,
}
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WhatsAppMarkReadResult {
    pub conversation_id: Uuid,
    pub updated_count: u64,
    #[serde(default)]
    pub read_receipts_sent: bool,
}
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WhatsAppChannelStatus {
    pub enabled: bool,
    pub number: Option<String>,
    pub status: String,
}

#[derive(Debug, Clone, Default, Serialize)]
pub struct WhatsAppSendOptions {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub to: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub conversation_id: Option<Uuid>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub reply_to_message_id: Option<Uuid>,
    #[serde(skip_serializing_if = "Option::is_none")]
    /// Defaults to true. False requires native quoting; unavailable evidence or uncertain sends never trigger a plain replacement.
    pub plain_reply_fallback: Option<bool>,
    /// Play an uploaded MP4 attachment as an animation.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub gif_playback: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub text: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub media_ids: Option<Vec<Uuid>>,
    #[serde(skip)]
    pub agent_identity_id: Option<Uuid>,
    #[serde(skip)]
    pub idempotency_key: Option<String>,
}
#[derive(Debug, Clone, Default)]
pub struct WhatsAppListOptions {
    pub agent_identity_id: Option<Uuid>,
    pub conversation_id: Option<Uuid>,
    pub thread_id: Option<Uuid>,
    pub start_datetime: Option<String>,
    pub end_datetime: Option<String>,
    pub tz: Option<String>,
    pub limit: Option<u64>,
    pub offset: Option<u64>,
    pub is_read: Option<bool>,
    pub is_blocked: Option<bool>,
}
fn owner(id: Option<&Uuid>) -> Vec<(&'static str, String)> {
    id.map(|id| vec![("agent_identity_id", id.to_string())])
        .unwrap_or_default()
}
pub struct WhatsAppResource {
    http: Arc<HttpTransport>,
}
impl WhatsAppResource {
    pub fn new(http: Arc<HttpTransport>) -> Self {
        Self { http }
    }
    /// Queue one logical send. Reuse its key and owned media IDs after uncertainty.
    /// Submission failures retain the key in [`InkboxError::idempotency_key`],
    /// and the original failure in [`InkboxError::original_error`].
    pub fn send(&self, o: &WhatsAppSendOptions) -> Result<WhatsAppMessage> {
        self.send_message(o, None)
    }
    /// Speak `o.text` (at most 600 characters, no media) in the agent's voice and send it
    /// as a native voice note. With `fallback_to_text`, the text is sent as an ordinary
    /// message instead when the voice note can't be produced; false makes the send fail.
    /// Key handling matches [`Self::send`].
    pub fn send_voice_note(
        &self,
        o: &WhatsAppSendOptions,
        fallback_to_text: bool,
    ) -> Result<WhatsAppMessage> {
        self.send_message(o, Some(fallback_to_text))
    }
    fn send_message(
        &self,
        o: &WhatsAppSendOptions,
        voice_note_fallback: Option<bool>,
    ) -> Result<WhatsAppMessage> {
        if o.gif_playback == Some(true) && o.media_ids.as_ref().map_or(true, |v| v.is_empty()) {
            return Err(InkboxError::InvalidArgument(
                "gif_playback requires one MP4 media attachment".into(),
            ));
        }
        if o.to.is_some() == o.conversation_id.is_some() {
            return Err(InkboxError::InvalidArgument(
                "Specify exactly one of to or conversation_id".into(),
            ));
        }
        if o.to.as_ref().is_some_and(|value| !valid_phone(value)) {
            return Err(InkboxError::InvalidArgument(
                "Provide one E.164 recipient".into(),
            ));
        }
        if o.reply_to_message_id.is_some() && o.conversation_id.is_none() {
            return Err(InkboxError::InvalidArgument(
                "reply_to_message_id requires conversation_id".into(),
            ));
        }
        if o.media_ids.as_ref().is_some_and(|v| v.len() > 1) {
            return Err(InkboxError::InvalidArgument(
                "WhatsApp supports at most one attachment".into(),
            ));
        }
        if o.text.as_ref().map_or(true, |v| v.trim().is_empty())
            && o.media_ids.as_ref().map_or(true, |v| v.is_empty())
        {
            return Err(InkboxError::InvalidArgument(
                "Provide text or one media ID".into(),
            ));
        }
        if o.text.as_ref().is_some_and(|v| v.chars().count() > 4000) {
            return Err(InkboxError::InvalidArgument(
                "WhatsApp text must be at most 4000 characters".into(),
            ));
        }
        let mut body = serde_json::to_value(o)?;
        if o.gif_playback != Some(true) {
            body.as_object_mut()
                .expect("send options serialize to an object")
                .remove("gif_playback");
        }
        if o.reply_to_message_id.is_none() || o.plain_reply_fallback != Some(false) {
            body.as_object_mut()
                .expect("send options serialize to an object")
                .remove("plain_reply_fallback");
        }
        if let Some(fallback_to_text) = voice_note_fallback {
            let body = body
                .as_object_mut()
                .expect("send options serialize to an object");
            body.insert("send_as_voice_note".into(), serde_json::json!(true));
            if !fallback_to_text {
                body.insert("fallback_to_text".into(), serde_json::json!(false));
            }
        }
        let key = o
            .idempotency_key
            .clone()
            .unwrap_or_else(|| Uuid::new_v4().to_string());
        crate::http::validate_message_key(&key)?;
        self.http
            .post_message(
                "/messages",
                &body,
                &owner(o.agent_identity_id.as_ref()),
                Some(&key),
            )
            .and_then(|data| serde_json::from_value(data["message"].clone()).map_err(Into::into))
            .map_err(|source| InkboxError::MessageSend {
                idempotency_key: key.into(),
                source: Box::new(source),
            })
    }
    pub fn get(&self, id: &Uuid, identity: Option<&Uuid>) -> Result<WhatsAppMessage> {
        Ok(serde_json::from_value(
            self.http
                .get(&format!("/messages/{id}"), &owner(identity))?,
        )?)
    }
    pub fn list(&self, o: &WhatsAppListOptions) -> Result<Vec<WhatsAppMessage>> {
        let mut p = owner(o.agent_identity_id.as_ref());
        p.push(("limit", o.limit.unwrap_or(50).to_string()));
        p.push(("offset", o.offset.unwrap_or(0).to_string()));
        if let Some(v) = o.conversation_id {
            p.push(("conversation_id", v.to_string()));
        }
        if let Some(v) = o.thread_id {
            if o.conversation_id.is_none() {
                return Err(InkboxError::InvalidArgument(
                    "thread_id requires conversation_id".into(),
                ));
            }
            p.push(("thread_id", v.to_string()));
        }
        for (name, value) in [
            ("start_datetime", &o.start_datetime),
            ("end_datetime", &o.end_datetime),
            ("tz", &o.tz),
        ] {
            if let Some(value) = value {
                p.push((name, value.clone()));
            }
        }
        if let Some(v) = o.is_read {
            p.push(("is_read", v.to_string()));
        }
        if let Some(v) = o.is_blocked {
            p.push(("is_blocked", v.to_string()));
        }
        Ok(serde_json::from_value(self.http.get("/messages", &p)?)?)
    }
    pub fn list_conversations(
        &self,
        o: &WhatsAppListOptions,
    ) -> Result<Vec<WhatsAppConversationSummary>> {
        self.list_conversations_matching(o, None)
    }
    /// List direct and group conversations matching any participant or a saved contact.
    pub fn list_conversations_matching(
        &self,
        o: &WhatsAppListOptions,
        selector: Option<&crate::ConversationParticipantFilter>,
    ) -> Result<Vec<WhatsAppConversationSummary>> {
        let mut p = owner(o.agent_identity_id.as_ref());
        if let Some(selector) = selector {
            selector.apply(&mut p)?;
        }
        p.push(("limit", o.limit.unwrap_or(50).to_string()));
        p.push(("offset", o.offset.unwrap_or(0).to_string()));
        for (name, value) in [
            ("start_datetime", &o.start_datetime),
            ("end_datetime", &o.end_datetime),
            ("tz", &o.tz),
        ] {
            if let Some(value) = value {
                p.push((name, value.clone()));
            }
        }
        if let Some(v) = o.is_blocked {
            p.push(("is_blocked", v.to_string()));
        }
        Ok(serde_json::from_value(
            self.http.get("/conversations", &p)?,
        )?)
    }
    pub fn get_conversation(
        &self,
        id: &Uuid,
        identity: Option<&Uuid>,
    ) -> Result<WhatsAppConversation> {
        Ok(serde_json::from_value(
            self.http
                .get(&format!("/conversations/{id}"), &owner(identity))?,
        )?)
    }
    pub fn get_thread(&self, id: &Uuid, o: &WhatsAppThreadOptions) -> Result<WhatsAppThread> {
        self.thread_page(&format!("/messages/{id}/thread"), o)
    }
    pub fn get_conversation_thread(
        &self,
        conversation: &Uuid,
        thread: &Uuid,
        o: &WhatsAppThreadOptions,
    ) -> Result<WhatsAppThread> {
        self.thread_page(
            &format!("/conversations/{conversation}/threads/{thread}"),
            o,
        )
    }
    fn thread_page(&self, path: &str, o: &WhatsAppThreadOptions) -> Result<WhatsAppThread> {
        let limit = o.limit.unwrap_or(50);
        if !(1..=200).contains(&limit) {
            return Err(InkboxError::InvalidArgument(
                "Thread limit must be 1–200".into(),
            ));
        }
        let mut params = owner(o.agent_identity_id.as_ref());
        params.push(("limit", limit.to_string()));
        if let Some(cursor) = &o.cursor {
            params.push(("cursor", cursor.clone()));
        }
        Ok(serde_json::from_value(self.http.get(path, &params)?)?)
    }
    pub fn send_reaction(&self, o: &WhatsAppReactionOptions) -> Result<WhatsAppReaction> {
        reaction_key(&o.idempotency_key)?;
        if o.reaction.is_some() == o.custom_emoji.is_some()
            || o.reaction == Some(WhatsAppReactionType::Custom)
        {
            return Err(InkboxError::InvalidArgument(
                "Provide exactly one named reaction or custom_emoji".into(),
            ));
        }
        if let Some(emoji) = &o.custom_emoji {
            if emoji.is_empty()
                || emoji.chars().count() > 32
                || emoji
                    .chars()
                    .any(|value| value.is_whitespace() || value.is_control())
            {
                return Err(InkboxError::InvalidArgument(
                    "custom_emoji must contain 1–32 non-whitespace characters".into(),
                ));
            }
        }
        let result = self.http.post_with_headers(
            "/reactions",
            Some(o),
            &owner(o.agent_identity_id.as_ref()),
            &[("Idempotency-Key", &o.idempotency_key)],
        )?;
        Ok(serde_json::from_value(
            result
                .get("reaction")
                .filter(|v| v.is_object())
                .unwrap_or(&result)
                .clone(),
        )?)
    }
    pub fn get_reaction(&self, id: &Uuid, identity: Option<&Uuid>) -> Result<WhatsAppReaction> {
        let result = self
            .http
            .get(&format!("/reactions/{id}"), &owner(identity))?;
        Ok(serde_json::from_value(
            result
                .get("reaction")
                .filter(|v| v.is_object())
                .unwrap_or(&result)
                .clone(),
        )?)
    }
    pub fn remove_reaction(
        &self,
        id: &Uuid,
        key: &str,
        identity: Option<&Uuid>,
    ) -> Result<WhatsAppReaction> {
        reaction_key(key)?;
        let result = self.http.delete_with_response_params_and_headers(
            &format!("/reactions/{id}"),
            &owner(identity),
            &[("Idempotency-Key", key)],
        )?;
        if result.is_null() {
            return self.get_reaction(id, identity);
        }
        Ok(serde_json::from_value(
            result
                .get("reaction")
                .filter(|value| value.is_object())
                .unwrap_or(&result)
                .clone(),
        )?)
    }
    pub fn upload_media(
        &self,
        content: Vec<u8>,
        filename: &str,
        content_type: Option<&str>,
        identity: Option<&Uuid>,
    ) -> Result<WhatsAppMedia> {
        self.upload_media_for_recipient(content, filename, content_type, identity, None)
    }
    /// Upload media for a reply through a shared number, which requires
    /// `recipient_number`. With `None` this matches [`Self::upload_media`].
    pub fn upload_media_for_recipient(
        &self,
        content: Vec<u8>,
        filename: &str,
        content_type: Option<&str>,
        identity: Option<&Uuid>,
        recipient_number: Option<&str>,
    ) -> Result<WhatsAppMedia> {
        let mut params = owner(identity);
        if let Some(number) = recipient_number {
            recipient(number)?;
            params.push(("recipient_number", number.to_string()));
        }
        self.upload_media_with_params(content, filename, content_type, params)
    }
    /// Upload media for a group the agent is in through a shared number, which
    /// requires the group's `conversation_id`. With `None` this matches
    /// [`Self::upload_media`].
    pub fn upload_media_for_conversation(
        &self,
        content: Vec<u8>,
        filename: &str,
        content_type: Option<&str>,
        identity: Option<&Uuid>,
        conversation_id: Option<&Uuid>,
    ) -> Result<WhatsAppMedia> {
        let mut params = owner(identity);
        if let Some(id) = conversation_id {
            params.push(("conversation_id", id.to_string()));
        }
        self.upload_media_with_params(content, filename, content_type, params)
    }
    fn upload_media_with_params(
        &self,
        content: Vec<u8>,
        filename: &str,
        content_type: Option<&str>,
        params: Vec<(&'static str, String)>,
    ) -> Result<WhatsAppMedia> {
        if content.len() > 20 * 1024 * 1024 {
            return Err(InkboxError::InvalidArgument(
                "WhatsApp media must be at most 20 MiB".into(),
            ));
        }
        Ok(serde_json::from_value(
            self.http.post_multipart_with_params(
                "/media",
                "file",
                filename,
                content,
                content_type.unwrap_or("application/octet-stream"),
                &params,
            )?,
        )?)
    }
    /// Reserve one of the organization's shared numbers for a recipient.
    ///
    /// Nothing is sent. Give the recipient the returned `assigned_number`; the agent can
    /// reply after they message it. Requires an admin-scoped API key.
    ///
    /// Use a new key (for example `Uuid::new_v4()`) for each new connect or
    /// disconnect; reuse a key only to retry that same request, because a
    /// reused key replays the earlier result. Errors include 409
    /// `whatsapp_identity_has_dedicated_line`, `whatsapp_pool_unavailable`,
    /// `whatsapp_recipient_connections_full`,
    /// `whatsapp_connection_busy` or `idempotency_in_progress` (retry with the
    /// same key), [`InkboxError::IdempotencyKeyReused`], 409 `result_unavailable`
    /// (check [`Self::list_assignments`] first), 403 `recipient_blocked`,
    /// and 422 `invalid_idempotency_key`, or 400 when WhatsApp is disabled.
    pub fn connect(
        &self,
        agent_identity_id: &Uuid,
        recipient_number: &str,
        idempotency_key: &str,
    ) -> Result<WhatsAppConnectResult> {
        self.connection_write(
            "/connect",
            agent_identity_id,
            recipient_number,
            idempotency_key,
        )
    }
    /// Release an agent's recipient connection on a dedicated or shared number; history is kept.
    /// Use a new key for each new disconnect; key errors match [`Self::connect`].
    pub fn disconnect(
        &self,
        agent_identity_id: &Uuid,
        recipient_number: &str,
        idempotency_key: &str,
    ) -> Result<WhatsAppDisconnectResult> {
        self.connection_write(
            "/disconnect",
            agent_identity_id,
            recipient_number,
            idempotency_key,
        )
    }
    fn connection_write<T: serde::de::DeserializeOwned>(
        &self,
        path: &str,
        agent_identity_id: &Uuid,
        recipient_number: &str,
        idempotency_key: &str,
    ) -> Result<T> {
        recipient(recipient_number)?;
        reaction_key(idempotency_key)?;
        let body =
            json!({"agent_identity_id": agent_identity_id, "recipient_number": recipient_number});
        Ok(serde_json::from_value(self.http.post_with_headers(
            path,
            Some(&body),
            crate::http::NO_QUERY,
            &[("Idempotency-Key", idempotency_key)],
        )?)?)
    }
    /// List an agent's current dedicated or shared recipient connections.
    pub fn list_assignments(&self, identity: Option<&Uuid>) -> Result<Vec<WhatsAppAssignment>> {
        self.list_assignments_page(identity, 50, 0)
    }
    /// Read a page of active assignments; limit must be between 1 and 200.
    pub fn list_assignments_page(
        &self,
        identity: Option<&Uuid>,
        limit: u64,
        offset: u64,
    ) -> Result<Vec<WhatsAppAssignment>> {
        let mut query = owner(identity);
        query.push(("limit", limit.to_string()));
        query.push(("offset", offset.to_string()));
        Ok(serde_json::from_value(
            self.http.get("/assignments", &query)?,
        )?)
    }
    /// Release an assignment without deleting its conversation history.
    pub fn delete_assignment(&self, id: &Uuid) -> Result<()> {
        self.http.delete(&format!("/assignments/{id}"))
    }
    /// Request a shared number and a one-time code that bring an agent into a
    /// WhatsApp group.
    ///
    /// Nothing is sent. Add the returned `number` to the group and send the returned
    /// 6-digit `code` there as a text message before `expires_at` (10 minutes). Anyone
    /// in the group can send it. That links the group, which gets a one-time notice
    /// naming the agent by its display name, or by `@handle` if it has none
    /// (`My Agent is now in this group.`). On Inkbox's shared numbers a blank line and
    /// `Powered by Inkbox.` follow; on your organization's own shared numbers they do
    /// not. The notice is not in the agent's conversation or events. Poll
    /// [`Self::get_group_connection`] until `status` is `active`; the agent can send in
    /// the group as soon as it is linked. An
    /// agent has one open request at a time: asking again while it is pending returns
    /// the same connection, with the same number, code and deadline. Requires an
    /// admin-scoped API key.
    ///
    /// Errors include 409 `whatsapp_identity_has_dedicated_line`,
    /// `whatsapp_group_quota_exceeded`, `whatsapp_pool_unavailable` or
    /// `whatsapp_connection_busy` (retry), 404 for an unknown agent, 400 when
    /// WhatsApp is disabled for the agent, and 429
    /// `whatsapp_group_connection_rate_limited` when the agent has used its group
    /// connection requests for the last 24 hours (10 by default; new connections and
    /// number changes count). Wait [`InkboxError::retry_after_seconds`] when it is set.
    pub fn create_group_connection(
        &self,
        agent_identity_id: &Uuid,
    ) -> Result<WhatsAppGroupConnection> {
        let body = json!({"agent_identity_id": agent_identity_id});
        Ok(serde_json::from_value(self.http.post(
            "/group-connections",
            Some(&body),
            crate::http::NO_QUERY,
        )?)?)
    }
    /// Read a group connection in any state; requires an admin-scoped API key.
    pub fn get_group_connection(&self, id: &Uuid) -> Result<WhatsAppGroupConnection> {
        Ok(serde_json::from_value(self.http.get(
            &format!("/group-connections/{id}"),
            crate::http::NO_QUERY,
        )?)?)
    }
    /// List pending and active group connections; requires an admin-scoped API key.
    pub fn list_group_connections(
        &self,
        identity: Option<&Uuid>,
    ) -> Result<Vec<WhatsAppGroupConnection>> {
        Ok(serde_json::from_value(
            self.http.get("/group-connections", &owner(identity))?,
        )?)
    }
    /// Offer a different shared number for a pending group connection.
    ///
    /// The connection keeps its ID and its `code`, gets a number not offered for it
    /// before and a new 10-minute `expires_at`. Use it when the first number is already
    /// in the group for another agent. Requires an admin-scoped API key.
    ///
    /// Errors include 409 `whatsapp_group_connection_not_pending`,
    /// `whatsapp_pool_unavailable`, `whatsapp_connection_busy` (retry after
    /// `Retry-After`) or `whatsapp_identity_has_dedicated_line`, 404 for an unknown
    /// connection or an agent that no longer exists, 400 when WhatsApp is
    /// disabled for the agent, and 429 `whatsapp_group_connection_rate_limited`
    /// when the agent has used its group connection requests for the last 24 hours
    /// (each successful change counts). Wait [`InkboxError::retry_after_seconds`] when it
    /// is set.
    pub fn change_group_connection_number(&self, id: &Uuid) -> Result<WhatsAppGroupConnection> {
        Ok(serde_json::from_value(self.http.post(
            &format!("/group-connections/{id}/change-number"),
            None::<&serde_json::Value>,
            crate::http::NO_QUERY,
        )?)?)
    }
    /// Disconnect an agent from a group, or cancel a pending request.
    ///
    /// The agent stops receiving and sending in the group; the shared number stays a
    /// member of the WhatsApp group. Requires an admin-scoped API key.
    ///
    /// Errors include 404 for an unknown connection or one that already ended.
    pub fn delete_group_connection(&self, id: &Uuid) -> Result<()> {
        self.http.delete(&format!("/group-connections/{id}"))
    }
    /// Get the triage number and a connect draft, optionally for a selected agent.
    pub fn get_triage_number(&self, identity: Option<&Uuid>) -> Result<WhatsAppTriageNumber> {
        Ok(serde_json::from_value(
            self.http.get("/triage-number", &owner(identity))?,
        )?)
    }
    /// Send a typing indicator in an existing direct or group conversation.
    pub fn send_typing(
        &self,
        conversation_id: &Uuid,
        identity: Option<&Uuid>,
    ) -> Result<serde_json::Value> {
        self.http.post(
            "/typing",
            Some(&json!({"conversation_id": conversation_id})),
            &owner(identity),
        )
    }
    pub fn get_media(&self, id: &Uuid, identity: Option<&Uuid>) -> Result<WhatsAppMedia> {
        Ok(serde_json::from_value(
            self.http.get(&format!("/media/{id}"), &owner(identity))?,
        )?)
    }
    /// Mark history read and send supported read receipts. Pass None for all unread messages.
    pub fn mark_read<'a>(
        &self,
        conversation_id: &Uuid,
        through_message_id: impl Into<Option<&'a Uuid>>,
        identity: Option<&Uuid>,
    ) -> Result<WhatsAppMarkReadResult> {
        let mut body = json!({"conversation_id":conversation_id});
        if let Some(id) = through_message_id.into() {
            body["through_message_id"] = json!(id);
        }
        Ok(serde_json::from_value(self.http.post(
            "/mark-read",
            Some(&body),
            &owner(identity),
        )?)?)
    }
    /// List up to 100 already-owned dedicated numbers; requires an admin-scoped API key.
    pub fn list_numbers(&self, offset: u64) -> Result<WhatsAppNumberList> {
        Ok(serde_json::from_value(
            self.http
                .get("/numbers", &[("offset", offset.to_string())])?,
        )?)
    }
    /// Attach an owned number, or detach with None. This never purchases a number.
    pub fn assign_number(
        &self,
        account_id: &Uuid,
        agent_identity_id: Option<&Uuid>,
        expected_revision: u64,
        confirmed_imessage_number: Option<&str>,
    ) -> Result<WhatsAppNumber> {
        let mut body =
            json!({"agent_identity_id": agent_identity_id, "expected_revision": expected_revision});
        if let Some(number) = confirmed_imessage_number {
            body["confirmed_imessage_number"] = json!(number);
        }
        Ok(serde_json::from_value(
            self.http.patch(&format!("/numbers/{account_id}"), &body)?,
        )?)
    }
    /// Read your organization's dedicated router; requires an admin-scoped API key.
    pub fn get_router(&self) -> Result<Option<WhatsAppRouter>> {
        let response: WhatsAppRouterResponse =
            serde_json::from_value(self.http.get("/router", crate::http::NO_QUERY)?)?;
        Ok(response.router)
    }
    /// Edit the router you read. None preserves the name; Some(None) clears it.
    pub fn update_router(
        &self,
        expected_router_id: &Uuid,
        expected_revision: u64,
        profile_display_name: Option<Option<&str>>,
        accepting_new_connections: Option<bool>,
    ) -> Result<Option<WhatsAppRouter>> {
        let mut body = json!({"expected_router_id": expected_router_id, "expected_revision": expected_revision});
        if let Some(name) = profile_display_name {
            body["profile_display_name"] = json!(name);
        }
        if let Some(accepting) = accepting_new_connections {
            body["accepting_new_connections"] = json!(accepting);
        }
        let response: WhatsAppRouterResponse =
            serde_json::from_value(self.http.patch("/router", &body)?)?;
        Ok(response.router)
    }
    /// List dedicated-router recipient threads, newest first. Limit is 1–100.
    pub fn list_router_threads(&self, limit: u64, offset: u64) -> Result<WhatsAppRouterThreads> {
        Ok(serde_json::from_value(self.http.get(
            "/router/conversations",
            &[("limit", limit.to_string()), ("offset", offset.to_string())],
        )?)?)
    }
    /// Read one dedicated-router recipient thread; requires an admin-scoped API key.
    pub fn list_router_messages(
        &self,
        remote_number: &str,
        limit: u64,
        offset: u64,
    ) -> Result<WhatsAppRouterMessages> {
        recipient(remote_number)?;
        Ok(serde_json::from_value(self.http.get(
            &format!("/router/conversations/{remote_number}/messages"),
            &[("limit", limit.to_string()), ("offset", offset.to_string())],
        )?)?)
    }
    /// Read a link and QR for messaging the agent, without sending or enabling WhatsApp.
    pub fn get_onboarding(&self, identity: Option<&Uuid>) -> Result<WhatsAppOnboarding> {
        Ok(serde_json::from_value(
            self.http.get("/onboarding", &owner(identity))?,
        )?)
    }
    pub fn get_limits(&self, identity: Option<&Uuid>) -> Result<WhatsAppLimits> {
        Ok(serde_json::from_value(
            self.http.get("/limits", &owner(identity))?,
        )?)
    }
}
