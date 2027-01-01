//! iMessage operations: send, list, conversations, reactions, read
//! receipts, typing indicators, media upload.
//!
//! Messages and conversations are identity-scoped. One-to-one conversations may
//! carry assignment state; groups use the agent's own line or a shared line
//! belonging to its organization. Manage dedicated lines through
//! [`IMessagesResource::list_numbers`] and
//! [`IMessagesResource::claim_number`].

use std::sync::Arc;

use serde_json::json;
use uuid::Uuid;

use crate::error::{InkboxError, Result};
use crate::filters::DateRangeFilter;
use crate::http::{validate_idempotency_key, HttpTransport};
use crate::imessage::types::{
    IMessage, IMessageAddedLines, IMessageAssignment, IMessageConnection, IMessageConnectionCounts,
    IMessageConnectionPage, IMessageConnectionSearchOptions, IMessageConversation,
    IMessageConversationSummary, IMessageGroupConnection, IMessageLine, IMessageLineList,
    IMessageMarkReadResult, IMessageMediaUpload, IMessageNumber, IMessageReaction,
    IMessageReactionType, IMessageSendStyle, IMessageThread, IMessageThreadListOptions,
    IMessageTriageNumber, ThreadedIMessage,
};

/// The `to` argument of [`IMessagesResource::send_voice_note`]: one E.164
/// recipient, or 2–20 distinct recipients for a group send as in
/// [`IMessagesResource::send_group`].
#[derive(Debug, Clone, Copy)]
pub enum IMessageRecipients<'a> {
    /// A single E.164 recipient.
    One(&'a str),
    /// 2–20 distinct E.164 recipients (group send).
    Group(&'a [String]),
}

pub struct IMessagesResource {
    http: Arc<HttpTransport>,
}

/// Body for `POST /messages`, inserting only the fields that were supplied.
fn send_body(
    to: Option<IMessageRecipients<'_>>,
    conversation_id: Option<&Uuid>,
    text: Option<&str>,
    media_urls: Option<&[String]>,
    send_style: Option<IMessageSendStyle>,
) -> serde_json::Map<String, serde_json::Value> {
    let mut body = serde_json::Map::new();
    match to {
        Some(IMessageRecipients::One(t)) => {
            body.insert("to".to_string(), json!(t));
        }
        Some(IMessageRecipients::Group(to)) => {
            body.insert("to".to_string(), json!(to));
        }
        None => {}
    }
    if let Some(cid) = conversation_id {
        body.insert("conversation_id".to_string(), json!(cid.to_string()));
    }
    if let Some(t) = text {
        body.insert("text".to_string(), json!(t));
    }
    if let Some(urls) = media_urls {
        body.insert("media_urls".to_string(), json!(urls));
    }
    if let Some(style) = send_style {
        body.insert("send_style".to_string(), json!(style.as_str()));
    }
    body
}

impl IMessagesResource {
    pub fn new(http: Arc<HttpTransport>) -> Self {
        Self { http }
    }

    /// POST a send body and decode the row the server wraps under `"message"`.
    /// `agent_identity_id` rides as a query param when present.
    fn post_send<T: serde::de::DeserializeOwned>(
        &self,
        body: serde_json::Map<String, serde_json::Value>,
        agent_identity_id: Option<&Uuid>,
        idempotency_key: Option<&str>,
    ) -> Result<T> {
        let params = agent_identity_id
            .map(|id| vec![("agent_identity_id", id.to_string())])
            .unwrap_or_default();
        let data = self.http.post_message(
            "/messages",
            &serde_json::Value::Object(body),
            &params,
            idempotency_key,
        )?;
        Ok(serde_json::from_value(
            data.get("message")
                .cloned()
                .unwrap_or(serde_json::Value::Null),
        )?)
    }

    /// Read one message including nullable thread metadata.
    pub fn get_with_thread(
        &self,
        message_id: &Uuid,
        agent_identity_id: Option<&Uuid>,
    ) -> Result<ThreadedIMessage> {
        let params = agent_identity_id
            .map(|id| vec![("agent_identity_id", id.to_string())])
            .unwrap_or_default();
        Ok(serde_json::from_value(
            self.http.get(&format!("/messages/{message_id}"), &params)?,
        )?)
    }

    /// Read a chronological thread page using any visible message in it.
    pub fn get_thread(
        &self,
        message_id: &Uuid,
        agent_identity_id: Option<&Uuid>,
        limit: i64,
        cursor: Option<&str>,
    ) -> Result<IMessageThread> {
        self.get_thread_page(
            &format!("/messages/{message_id}/thread"),
            agent_identity_id,
            limit,
            cursor,
        )
    }

    /// Read a thread by its opaque ID within a conversation.
    pub fn get_conversation_thread(
        &self,
        conversation_id: &Uuid,
        thread_id: &Uuid,
        agent_identity_id: Option<&Uuid>,
        limit: i64,
        cursor: Option<&str>,
    ) -> Result<IMessageThread> {
        self.get_thread_page(
            &format!("/conversations/{conversation_id}/threads/{thread_id}"),
            agent_identity_id,
            limit,
            cursor,
        )
    }

    fn get_thread_page(
        &self,
        path: &str,
        agent_identity_id: Option<&Uuid>,
        limit: i64,
        cursor: Option<&str>,
    ) -> Result<IMessageThread> {
        let mut params = vec![("limit", limit.to_string())];
        if let Some(id) = agent_identity_id {
            params.push(("agent_identity_id", id.to_string()));
        }
        if let Some(cursor) = cursor {
            params.push(("cursor", cursor.to_string()));
        }
        Ok(serde_json::from_value(self.http.get(path, &params)?)?)
    }

    /// List messages with threading metadata, newest first. Existing list methods are unchanged.
    pub fn list_with_threads(
        &self,
        options: &IMessageThreadListOptions,
    ) -> Result<Vec<ThreadedIMessage>> {
        if options.thread_id.is_some() && options.conversation_id.is_none() {
            return Err(InkboxError::InvalidArgument(
                "thread_id requires conversation_id".into(),
            ));
        }
        let mut params = vec![
            ("limit", options.limit.to_string()),
            ("offset", options.offset.to_string()),
        ];
        if let Some(id) = options.agent_identity_id {
            params.push(("agent_identity_id", id.to_string()));
        }
        if let Some(id) = options.conversation_id {
            params.push(("conversation_id", id.to_string()));
        }
        if let Some(id) = options.thread_id {
            params.push(("thread_id", id.to_string()));
        }
        if let Some(value) = options.is_read {
            params.push(("is_read", value.to_string()));
        }
        if let Some(value) = options.is_blocked {
            params.push(("is_blocked", value.to_string()));
        }
        if options.include_groups {
            params.push(("include_groups", "true".to_string()));
        }
        options.date_range.apply(&mut params);
        Ok(serde_json::from_value(
            self.http.get("/messages", &params)?,
        )?)
    }

    /// Reply to a message, allowing an ordinary send when native threading is unsupported.
    #[allow(clippy::too_many_arguments)]
    pub fn send_reply(
        &self,
        conversation_id: &Uuid,
        reply_to_message_id: &Uuid,
        text: Option<&str>,
        media_urls: Option<&[String]>,
        send_style: Option<IMessageSendStyle>,
        agent_identity_id: Option<&Uuid>,
        idempotency_key: Option<&str>,
    ) -> Result<ThreadedIMessage> {
        self.send_reply_with_fallback(
            conversation_id,
            reply_to_message_id,
            text,
            media_urls,
            send_style,
            agent_identity_id,
            idempotency_key,
            true,
        )
    }

    /// Reply with explicit fallback behavior. False requires a native reply.
    /// Fallback stays in the same conversation and is handled by the API.
    #[allow(clippy::too_many_arguments)]
    pub fn send_reply_with_fallback(
        &self,
        conversation_id: &Uuid,
        reply_to_message_id: &Uuid,
        text: Option<&str>,
        media_urls: Option<&[String]>,
        send_style: Option<IMessageSendStyle>,
        agent_identity_id: Option<&Uuid>,
        idempotency_key: Option<&str>,
        plain_reply_fallback: bool,
    ) -> Result<ThreadedIMessage> {
        let mut body = send_body(None, Some(conversation_id), text, media_urls, send_style);
        body.insert("reply_to_message_id".into(), json!(reply_to_message_id));
        body.insert("plain_reply_fallback".into(), json!(plain_reply_fallback));
        self.post_send(body, agent_identity_id, idempotency_key)
    }

    /// Read a visible message and its current delivery status.
    pub fn get(&self, message_id: &Uuid, agent_identity_id: Option<&Uuid>) -> Result<IMessage> {
        let params = agent_identity_id
            .map(|id| vec![("agent_identity_id", id.to_string())])
            .unwrap_or_default();
        let data = self.http.get(&format!("/messages/{message_id}"), &params)?;
        Ok(serde_json::from_value(data)?)
    }

    /// Return the active triage line and the connect command.
    ///
    /// Recipients text the returned `connect_command` (e.g.
    /// `connect @your-handle`) to the triage `number` to get connected to an
    /// agent identity. Resolve this at runtime instead of hardcoding the
    /// number — the line can change.
    ///
    /// Returns an API error (404) when no triage line is active.
    pub fn get_triage_number(&self) -> Result<IMessageTriageNumber> {
        let data = self.http.get("/triage-number", crate::http::NO_QUERY)?;
        Ok(serde_json::from_value(data)?)
    }

    /// List your iMessage numbers and Inkbox shared number usage (admin API key).
    pub fn list_lines(&self) -> Result<IMessageLineList> {
        Ok(serde_json::from_value(
            self.http.get("/lines", crate::http::NO_QUERY)?,
        )?)
    }

    /// Add 1–10 shared numbers within quota, all or none (admin API key).
    /// Before the first shared number, someone must watch the short video in the Inkbox console.
    /// Generate one key and reuse it with the same quantity on retries.
    pub fn add_lines(&self, quantity: u32, idempotency_key: &str) -> Result<IMessageAddedLines> {
        if !(1..=10).contains(&quantity) {
            return Err(InkboxError::InvalidArgument(
                "quantity must be between 1 and 10".into(),
            ));
        }
        validate_idempotency_key(idempotency_key)?;
        let data = self.http.post_with_headers(
            "/lines",
            Some(&json!({"quantity": quantity})),
            crate::http::NO_QUERY,
            &[("Idempotency-Key", idempotency_key)],
        )?;
        Ok(serde_json::from_value(data)?)
    }

    /// Share a number nobody uses yet (admin API key, same video requirement as add_lines).
    pub fn share_line(&self, line_id: &Uuid) -> Result<IMessageLine> {
        self.set_line_type(line_id, "organization_shared")
    }

    /// Disconnect everyone and keep the number, with nobody using it (admin API key).
    /// History, quota usage and billing are unchanged.
    pub fn stop_sharing_line(&self, line_id: &Uuid) -> Result<IMessageLine> {
        self.set_line_type(line_id, "dedicated")
    }

    fn set_line_type(&self, line_id: &Uuid, line_type: &str) -> Result<IMessageLine> {
        let data = self.http.patch(
            &format!("/lines/{line_id}"),
            &json!({"line_type": line_type}),
        )?;
        Ok(serde_json::from_value(data)?)
    }

    /// Search people and groups with an admin API key. Only page one includes counts.
    /// Use a contact name, number or handle for q. Ended rows require q or participants.
    pub fn search_connections(
        &self,
        options: &IMessageConnectionSearchOptions,
    ) -> Result<IMessageConnectionPage> {
        let limit = options.limit.unwrap_or(50);
        if !(1..=100).contains(&limit) {
            return Err(InkboxError::InvalidArgument(
                "limit must be between 1 and 100".into(),
            ));
        }
        if options
            .q
            .as_deref()
            .is_some_and(|q| q.chars().count() > 255)
        {
            return Err(InkboxError::InvalidArgument(
                "q cannot exceed 255 characters".into(),
            ));
        }
        let status = options.status.as_deref().unwrap_or("connected");
        let include_ended = options.include_ended.unwrap_or(false);
        if include_ended
            && options.participants.is_none()
            && options.q.as_deref().unwrap_or("").trim().is_empty()
        {
            return Err(InkboxError::InvalidArgument(
                "q or participants is required to search ended connections".into(),
            ));
        }
        if include_ended && status != "connected" {
            return Err(InkboxError::InvalidArgument(
                "include_ended requires connected status".into(),
            ));
        }
        let mut params = vec![("limit", limit.to_string())];
        for (key, value) in [
            ("q", &options.q),
            ("kind", &options.kind),
            ("status", &options.status),
            ("line_type", &options.line_type),
            ("sort", &options.sort),
            ("cursor", &options.cursor),
        ] {
            if let Some(value) = value {
                params.push((key, value.clone()));
            }
        }
        if let Some(value) = options.include_ended {
            params.push(("include_ended", value.to_string()));
        }
        if let Some(values) = &options.participants {
            crate::ConversationParticipantFilter::Participants(values.clone())
                .apply(&mut params)?;
        }
        if let Some(id) = options.line_id {
            params.push(("line_id", id.to_string()));
        }
        if let Some(id) = options.agent_identity_id {
            params.push(("agent_identity_id", id.to_string()));
        }
        Ok(serde_json::from_value(
            self.http.get("/connections", &params)?,
        )?)
    }

    /// Read one connection, connected or ended: its number, status and end
    /// reason (admin API key). Pass a search result's id, or the assignment id
    /// returned when you connected a person. Reading never connects anyone.
    pub fn get_connection(&self, connection_id: &Uuid) -> Result<IMessageConnection> {
        Ok(serde_json::from_value(self.http.get(
            &format!("/connections/{connection_id}"),
            crate::http::NO_QUERY,
        )?)?)
    }

    /// Person and group counts per agent (admin API key).
    pub fn get_connection_counts(&self) -> Result<IMessageConnectionCounts> {
        Ok(serde_json::from_value(
            self.http
                .get("/connections/counts", crate::http::NO_QUERY)?,
        )?)
    }

    /// List the organization's dedicated iMessage lines, including lines that
    /// are not currently attached to an identity.
    pub fn list_numbers(&self) -> Result<Vec<IMessageNumber>> {
        let data = self.http.get("/numbers", crate::http::NO_QUERY)?;
        Ok(serde_json::from_value(data)?)
    }

    /// Claim a dedicated iMessage line for the organization.
    ///
    /// The returned number is initially unattached. Pass its id to a number-aware
    /// identity update to attach it, or claim and attach atomically through an
    /// identity create/update operation.
    ///
    /// `idempotency_key` must contain 1–255 characters. Reuse the same key when
    /// retrying an ambiguous result so the original claim is replayed.
    pub fn claim_number(&self, idempotency_key: &str) -> Result<IMessageNumber> {
        validate_idempotency_key(idempotency_key)?;
        let body = json!({});
        let headers = [("Idempotency-Key", idempotency_key)];
        let data = self.http.post_with_headers(
            "/numbers",
            Some(&body),
            crate::http::NO_QUERY,
            &headers,
        )?;
        Ok(serde_json::from_value(data)?)
    }

    /// Send an outbound iMessage or reply by conversation ID.
    ///
    /// On Inkbox shared numbers, a one-to-one recipient must connect first.
    /// A dedicated line can initiate a conversation, subject to consent and rate limits.
    ///
    /// # Arguments
    /// * `to` - E.164 recipient number. Mutually exclusive with
    ///   `conversation_id`.
    /// * `conversation_id` - Existing conversation UUID to reply into.
    /// * `text` - Message body.
    /// * `media_urls` - Media URLs (at most one). Pass with `text` or by
    ///   themselves. Use [`Self::upload_media`] to turn raw bytes into a
    ///   sendable URL first.
    /// * `send_style` - Optional expressive send style. The same
    ///   [`IMessageSendStyle`] values work for one-to-one and group replies,
    ///   including sends with one media URL.
    /// * `agent_identity_id` - Identity to send as. Required for org-wide API
    ///   keys when sending by `to`; ignored for identity-scoped keys.
    ///
    /// # Returns
    /// The queued [`IMessage`] row.
    #[allow(clippy::too_many_arguments)]
    pub fn send(
        &self,
        to: Option<&str>,
        conversation_id: Option<&Uuid>,
        text: Option<&str>,
        media_urls: Option<&[String]>,
        send_style: Option<IMessageSendStyle>,
        agent_identity_id: Option<&Uuid>,
    ) -> Result<IMessage> {
        self.send_with_idempotency_key(
            to,
            conversation_id,
            text,
            media_urls,
            send_style,
            agent_identity_id,
            &Uuid::new_v4().to_string(),
        )
    }

    /// Retry one iMessage request with a stable key and unchanged input.
    #[allow(clippy::too_many_arguments)]
    pub fn send_with_idempotency_key(
        &self,
        to: Option<&str>,
        conversation_id: Option<&Uuid>,
        text: Option<&str>,
        media_urls: Option<&[String]>,
        send_style: Option<IMessageSendStyle>,
        agent_identity_id: Option<&Uuid>,
        idempotency_key: &str,
    ) -> Result<IMessage> {
        let body = send_body(
            to.map(IMessageRecipients::One),
            conversation_id,
            text,
            media_urls,
            send_style,
        );
        self.post_send(body, agent_identity_id, Some(idempotency_key))
    }

    /// Speak `text` (at most 600 characters) in the agent's voice and send it
    /// as a native voice note. With `fallback_to_text`, the text is sent as an
    /// ordinary message when a voice note can't be produced; false makes the
    /// send fail. A generated key is used when `idempotency_key` is `None`.
    /// Pass [`IMessageRecipients::Group`] to start or reuse a group by its
    /// recipient list, as [`Self::send_group`] does.
    pub fn send_voice_note(
        &self,
        to: Option<IMessageRecipients<'_>>,
        conversation_id: Option<&Uuid>,
        text: &str,
        agent_identity_id: Option<&Uuid>,
        idempotency_key: Option<&str>,
        fallback_to_text: bool,
    ) -> Result<IMessage> {
        let mut body = send_body(to, conversation_id, Some(text), None, None);
        body.insert("send_as_voice_note".to_string(), json!(true));
        if !fallback_to_text {
            body.insert("fallback_to_text".to_string(), json!(false));
        }
        self.post_send(body, agent_identity_id, idempotency_key)
    }

    /// Send to 2–20 distinct recipients. New groups use the agent's own
    /// iMessage line or, without one, a shared line belonging to its organization.
    ///
    /// The server selects or creates a group from the exact best-known
    /// participant set. Use [`Self::send`] with `conversation_id` for later
    /// replies so the canonical group remains unambiguous. `send_style` accepts
    /// the same [`IMessageSendStyle`] values as one-to-one sends and may be
    /// combined with the single supported media URL.
    #[allow(clippy::too_many_arguments)]
    pub fn send_group(
        &self,
        to: &[String],
        text: Option<&str>,
        media_urls: Option<&[String]>,
        send_style: Option<IMessageSendStyle>,
        agent_identity_id: Option<&Uuid>,
    ) -> Result<IMessage> {
        self.send_group_with_idempotency_key(
            to,
            text,
            media_urls,
            send_style,
            agent_identity_id,
            &Uuid::new_v4().to_string(),
        )
    }

    /// Retry one group send using the original key.
    #[allow(clippy::too_many_arguments)]
    pub fn send_group_with_idempotency_key(
        &self,
        to: &[String],
        text: Option<&str>,
        media_urls: Option<&[String]>,
        send_style: Option<IMessageSendStyle>,
        agent_identity_id: Option<&Uuid>,
        idempotency_key: &str,
    ) -> Result<IMessage> {
        let body = send_body(
            Some(IMessageRecipients::Group(to)),
            None,
            text,
            media_urls,
            send_style,
        );
        self.post_send(body, agent_identity_id, Some(idempotency_key))
    }

    /// List iMessages visible to the caller, newest first.
    ///
    /// Identity-scoped API keys never see contact-rule-blocked rows regardless
    /// of `is_blocked` — the server filters them at the access-policy layer.
    ///
    /// # Arguments
    /// * `agent_identity_id` - Narrow to one agent identity. Ignored for
    ///   identity-scoped keys.
    /// * `conversation_id` - Narrow to one conversation.
    /// * `limit` - Max results to return (1–200).
    /// * `offset` - Pagination offset.
    /// * `is_read` - Filter by read state (`None` for all).
    /// * `is_blocked` - Tri-state filter (`None` for all).
    #[allow(clippy::too_many_arguments)]
    pub fn list(
        &self,
        agent_identity_id: Option<&Uuid>,
        conversation_id: Option<&Uuid>,
        limit: i64,
        offset: i64,
        is_read: Option<bool>,
        is_blocked: Option<bool>,
    ) -> Result<Vec<IMessage>> {
        // Delegate with an empty (default) date range — wire-identical to the
        // original list.
        self.list_filtered_with_groups(
            agent_identity_id,
            conversation_id,
            limit,
            offset,
            is_read,
            is_blocked,
            &DateRangeFilter::default(),
            false,
        )
    }

    /// List iMessages with an explicit group-visibility opt-in.
    #[allow(clippy::too_many_arguments)]
    pub fn list_with_groups(
        &self,
        agent_identity_id: Option<&Uuid>,
        conversation_id: Option<&Uuid>,
        limit: i64,
        offset: i64,
        is_read: Option<bool>,
        is_blocked: Option<bool>,
        include_groups: bool,
    ) -> Result<Vec<IMessage>> {
        self.list_filtered_with_groups(
            agent_identity_id,
            conversation_id,
            limit,
            offset,
            is_read,
            is_blocked,
            &DateRangeFilter::default(),
            include_groups,
        )
    }

    /// List iMessages, newest first, additionally narrowed by a `created_at`
    /// [`DateRangeFilter`].
    ///
    /// Identical to [`IMessagesResource::list`] but also forwards the filter's
    /// `start_datetime` / `end_datetime` / `tz`. A default filter sends nothing extra.
    ///
    /// # Arguments
    /// * `agent_identity_id` / `conversation_id` / `limit` / `offset` /
    ///   `is_read` / `is_blocked` - See [`IMessagesResource::list`].
    /// * `filter` - Optional `created_at` date-range bounds.
    #[allow(clippy::too_many_arguments)]
    pub fn list_filtered(
        &self,
        agent_identity_id: Option<&Uuid>,
        conversation_id: Option<&Uuid>,
        limit: i64,
        offset: i64,
        is_read: Option<bool>,
        is_blocked: Option<bool>,
        filter: &DateRangeFilter,
    ) -> Result<Vec<IMessage>> {
        self.list_filtered_with_groups(
            agent_identity_id,
            conversation_id,
            limit,
            offset,
            is_read,
            is_blocked,
            filter,
            false,
        )
    }

    /// List date-filtered iMessages with an explicit group-visibility opt-in.
    #[allow(clippy::too_many_arguments)]
    pub fn list_filtered_with_groups(
        &self,
        agent_identity_id: Option<&Uuid>,
        conversation_id: Option<&Uuid>,
        limit: i64,
        offset: i64,
        is_read: Option<bool>,
        is_blocked: Option<bool>,
        filter: &DateRangeFilter,
        include_groups: bool,
    ) -> Result<Vec<IMessage>> {
        // limit/offset always sent; httpx renders bools lowercase.
        let mut params: Vec<(&str, String)> =
            vec![("limit", limit.to_string()), ("offset", offset.to_string())];
        if let Some(id) = agent_identity_id {
            params.push(("agent_identity_id", id.to_string()));
        }
        if let Some(cid) = conversation_id {
            params.push(("conversation_id", cid.to_string()));
        }
        if let Some(r) = is_read {
            params.push(("is_read", r.to_string()));
        }
        if let Some(b) = is_blocked {
            params.push(("is_blocked", b.to_string()));
        }
        if include_groups {
            params.push(("include_groups", "true".to_string()));
        }
        filter.apply(&mut params);
        let data = self.http.get("/messages", &params)?;
        Ok(serde_json::from_value(data)?)
    }

    /// List active iMessage connections, newest first.
    ///
    /// One row per recipient currently connected to an agent identity through
    /// triage. Released connections are not returned.
    ///
    /// # Arguments
    /// * `agent_identity_id` - Narrow to one agent identity. Ignored for
    ///   identity-scoped keys.
    /// * `limit` - Max results to return (1–200).
    /// * `offset` - Pagination offset.
    pub fn list_assignments(
        &self,
        agent_identity_id: Option<&Uuid>,
        limit: i64,
        offset: i64,
    ) -> Result<Vec<IMessageAssignment>> {
        let mut params: Vec<(&str, String)> =
            vec![("limit", limit.to_string()), ("offset", offset.to_string())];
        if let Some(id) = agent_identity_id {
            params.push(("agent_identity_id", id.to_string()));
        }
        let data = self.http.get("/assignments", &params)?;
        Ok(serde_json::from_value(data)?)
    }

    /// Release an active iMessage connection.
    ///
    /// Requires an admin API key; identity-scoped keys are rejected. Inbound
    /// from the recipient stops routing to the agent and the shared line can
    /// be reassigned. The recipient is not notified and can reconnect by
    /// texting the triage number again. Returns a not-found error if the
    /// connection does not exist or is already released.
    ///
    /// # Arguments
    /// * `assignment_id` - UUID of the connection, from `list_assignments`.
    pub fn release_assignment(&self, assignment_id: &Uuid) -> Result<()> {
        self.http.delete(&format!("/assignments/{assignment_id}"))
    }

    /// Request a number and code for an existing group. Requires an admin API key.
    /// Have a member add the number and post the code as plain text in the group
    /// before `expires_at`. Poll [`Self::get_group_connection`] until active or
    /// released.
    /// Inkbox must be able to verify when the code was sent.
    /// Repeating the request returns the same pending offer only if the
    /// agent still has iMessage enabled and no dedicated line.
    pub fn create_group_connection(
        &self,
        agent_identity_id: &Uuid,
    ) -> Result<IMessageGroupConnection> {
        let body = json!({"agent_identity_id": agent_identity_id});
        Ok(serde_json::from_value(self.http.post(
            "/group-connections",
            Some(&body),
            crate::http::NO_QUERY,
        )?)?)
    }

    /// Read a group connection in any state; requires an admin-scoped API key.
    pub fn get_group_connection(&self, id: &Uuid) -> Result<IMessageGroupConnection> {
        Ok(serde_json::from_value(self.http.get(
            &format!("/group-connections/{id}"),
            crate::http::NO_QUERY,
        )?)?)
    }

    /// List pending and active connections of both origins, newest first.
    /// Requires an admin API key.
    pub fn list_group_connections(
        &self,
        agent_identity_id: Option<&Uuid>,
    ) -> Result<Vec<IMessageGroupConnection>> {
        let mut params = Vec::new();
        if let Some(id) = agent_identity_id {
            params.push(("agent_identity_id", id.to_string()));
        }
        let data = self.http.get("/group-connections", &params)?;
        Ok(serde_json::from_value(data)?)
    }

    /// Request a different number and fresh deadline for a pending connection.
    /// The agent must still have iMessage enabled and no dedicated line.
    /// The ID and code stay the same. Requires an admin API key.
    pub fn change_group_connection_number(&self, id: &Uuid) -> Result<IMessageGroupConnection> {
        Ok(serde_json::from_value(self.http.post(
            &format!("/group-connections/{id}/change-number"),
            None::<&serde_json::Value>,
            crate::http::NO_QUERY,
        )?)?)
    }

    /// Cancel a request or disconnect a group. Requires an admin API key.
    /// The number stays in the group and the agent keeps its history.
    pub fn delete_group_connection(&self, id: &Uuid) -> Result<()> {
        self.http.delete(&format!("/group-connections/{id}"))
    }

    /// List iMessage conversations with latest-message preview.
    ///
    /// # Arguments
    /// * `agent_identity_id` - Narrow to one agent identity. Ignored for
    ///   identity-scoped keys.
    /// * `limit` - Max results to return (1–200).
    /// * `offset` - Pagination offset.
    /// * `is_blocked` - Tri-state filter applied to the underlying messages
    ///   (`None` for all).
    pub fn list_conversations(
        &self,
        agent_identity_id: Option<&Uuid>,
        limit: i64,
        offset: i64,
        is_blocked: Option<bool>,
    ) -> Result<Vec<IMessageConversationSummary>> {
        // Delegate with an empty (default) date range — wire-identical to the
        // original list_conversations.
        self.list_conversations_filtered_with_groups(
            agent_identity_id,
            limit,
            offset,
            is_blocked,
            &DateRangeFilter::default(),
            false,
        )
    }

    /// List iMessage conversations with an explicit group-visibility opt-in.
    pub fn list_conversations_with_groups(
        &self,
        agent_identity_id: Option<&Uuid>,
        limit: i64,
        offset: i64,
        is_blocked: Option<bool>,
        include_groups: bool,
    ) -> Result<Vec<IMessageConversationSummary>> {
        self.list_conversations_filtered_with_groups(
            agent_identity_id,
            limit,
            offset,
            is_blocked,
            &DateRangeFilter::default(),
            include_groups,
        )
    }

    /// List iMessage conversations, additionally narrowed by a `created_at`
    /// [`DateRangeFilter`].
    ///
    /// Identical to [`IMessagesResource::list_conversations`] but also forwards
    /// the filter's `start_datetime` / `end_datetime` / `tz`. A default filter sends
    /// nothing extra.
    ///
    /// # Arguments
    /// * `agent_identity_id` / `limit` / `offset` / `is_blocked` - See
    ///   [`IMessagesResource::list_conversations`].
    /// * `filter` - Optional `created_at` date-range bounds.
    pub fn list_conversations_filtered(
        &self,
        agent_identity_id: Option<&Uuid>,
        limit: i64,
        offset: i64,
        is_blocked: Option<bool>,
        filter: &DateRangeFilter,
    ) -> Result<Vec<IMessageConversationSummary>> {
        self.list_conversations_filtered_with_groups(
            agent_identity_id,
            limit,
            offset,
            is_blocked,
            filter,
            false,
        )
    }

    /// List date-filtered conversations with an explicit group-visibility opt-in.
    pub fn list_conversations_filtered_with_groups(
        &self,
        agent_identity_id: Option<&Uuid>,
        limit: i64,
        offset: i64,
        is_blocked: Option<bool>,
        filter: &DateRangeFilter,
        include_groups: bool,
    ) -> Result<Vec<IMessageConversationSummary>> {
        self.list_conversations_matching(
            agent_identity_id,
            limit,
            offset,
            is_blocked,
            filter,
            include_groups,
            None,
        )
    }

    /// List conversations matching any participant or a saved contact.
    #[allow(clippy::too_many_arguments)]
    pub fn list_conversations_matching(
        &self,
        agent_identity_id: Option<&Uuid>,
        limit: i64,
        offset: i64,
        is_blocked: Option<bool>,
        filter: &DateRangeFilter,
        include_groups: bool,
        participants: Option<&crate::ConversationParticipantFilter>,
    ) -> Result<Vec<IMessageConversationSummary>> {
        let mut params: Vec<(&str, String)> =
            vec![("limit", limit.to_string()), ("offset", offset.to_string())];
        if let Some(id) = agent_identity_id {
            params.push(("agent_identity_id", id.to_string()));
        }
        if let Some(b) = is_blocked {
            params.push(("is_blocked", b.to_string()));
        }
        if include_groups {
            params.push(("include_groups", "true".to_string()));
        }
        filter.apply(&mut params);
        if let Some(selector) = participants {
            selector.apply(&mut params)?;
        }
        let data = self.http.get("/conversations", &params)?;
        Ok(serde_json::from_value(data)?)
    }

    /// Get one iMessage conversation by ID.
    ///
    /// # Arguments
    /// * `conversation_id` - UUID of the conversation.
    /// * `agent_identity_id` - Optional identity assertion; 404s when the
    ///   conversation belongs to a different identity.
    pub fn get_conversation(
        &self,
        conversation_id: &Uuid,
        agent_identity_id: Option<&Uuid>,
    ) -> Result<IMessageConversation> {
        let mut params: Vec<(&str, String)> = Vec::new();
        if let Some(id) = agent_identity_id {
            params.push(("agent_identity_id", id.to_string()));
        }
        let path = format!("/conversations/{conversation_id}");
        let data = self.http.get(&path, &params)?;
        Ok(serde_json::from_value(data)?)
    }

    /// Send a tapback reaction to an inbound one-to-one or group message.
    ///
    /// # Arguments
    /// * `message_id` - UUID of the message being reacted to.
    /// * `reaction` - Tapback kind. Sends accept `love`, `like`, `dislike`,
    ///   `laugh`, `emphasize`, `question`, and `eyes`; `custom` is inbound-only
    ///   and rejected locally before a request is sent.
    /// * `part_index` - Part of a multi-part message to react to.
    pub fn send_reaction(
        &self,
        message_id: &Uuid,
        reaction: IMessageReactionType,
        part_index: i64,
    ) -> Result<IMessageReaction> {
        if reaction == IMessageReactionType::Custom {
            return Err(InkboxError::InvalidArgument(
                "reaction must be one of: love, like, dislike, laugh, emphasize, question, eyes"
                    .into(),
            ));
        }
        let body = json!({
            "message_id": message_id.to_string(),
            "reaction": reaction.as_str(),
            "part_index": part_index,
        });
        let data = self
            .http
            .post("/reactions", Some(&body), crate::http::NO_QUERY)?;
        Ok(serde_json::from_value(data)?)
    }

    /// Take back a tapback this agent sent.
    ///
    /// Only the sender can remove a tapback, so a reaction the other party
    /// sent is rejected. A tapback Inkbox already shows as gone -- taken back
    /// already, or replaced by a newer one -- succeeds without contacting the
    /// messaging network. A failed removal leaves the tapback in place rather
    /// than clearing it locally, so the call can be retried.
    ///
    /// # Arguments
    /// * `reaction_id` - UUID of the reaction to take back.
    pub fn remove_reaction(&self, reaction_id: &Uuid) -> Result<()> {
        self.http.delete(&format!("/reactions/{reaction_id}"))
    }

    /// Send a one-to-one read receipt and mark inbound messages read locally.
    /// Group conversations return 409.
    /// Non-phone conversations are receive-only and return 422 recipient_not_e164.
    ///
    /// # Arguments
    /// * `conversation_id` - UUID of the conversation.
    ///
    /// # Returns
    /// [`IMessageMarkReadResult`] with the count of rows updated.
    pub fn mark_conversation_read(&self, conversation_id: &Uuid) -> Result<IMessageMarkReadResult> {
        let body = json!({ "conversation_id": conversation_id.to_string() });
        let data = self
            .http
            .post("/mark-read", Some(&body), crate::http::NO_QUERY)?;
        Ok(serde_json::from_value(data)?)
    }

    /// Show a typing indicator to a one-to-one recipient.
    /// Group conversations return 409.
    /// Non-phone conversations are receive-only and return 422 recipient_not_e164.
    ///
    /// # Arguments
    /// * `conversation_id` - UUID of the conversation.
    pub fn send_typing(&self, conversation_id: &Uuid) -> Result<()> {
        let body = json!({ "conversation_id": conversation_id.to_string() });
        self.http
            .post("/typing", Some(&body), crate::http::NO_QUERY)?;
        Ok(())
    }

    /// Upload media and get back a URL usable in `media_urls`.
    ///
    /// # Arguments
    /// * `content` - Raw file bytes (max 10 MiB).
    /// * `filename` - Original filename, used for type inference.
    /// * `content_type` - Optional MIME type; defaults to
    ///   `application/octet-stream`.
    ///
    /// # Returns
    /// [`IMessageMediaUpload`] with the reusable `media_url`.
    pub fn upload_media(
        &self,
        content: Vec<u8>,
        filename: &str,
        content_type: Option<&str>,
    ) -> Result<IMessageMediaUpload> {
        let data = self.http.post_multipart(
            "/media",
            "file",
            filename,
            content,
            content_type.unwrap_or("application/octet-stream"),
        )?;
        Ok(serde_json::from_value(data)?)
    }
}

#[cfg(test)]
mod tests {
    use httpmock::prelude::*;
    use serde_json::json;
    use uuid::Uuid;

    use crate::client::Inkbox;
    use crate::error::InkboxError;
    use crate::imessage::types::{IMessageNumberStatus, IMessageReactionType, IMessageSendStyle};

    fn client(server: &MockServer) -> std::sync::Arc<Inkbox> {
        Inkbox::builder("test-key")
            .base_url(server.base_url())
            .build()
            .unwrap()
    }

    fn thread_page_json() -> serde_json::Value {
        let mut message = group_message_json();
        message["thread_id"] = json!("eeee5555-0000-0000-0000-000000000001");
        message["reply_to_message_id"] = json!("aaaa7777-0000-0000-0000-000000000001");
        message["thread_root_message_id"] = message["reply_to_message_id"].clone();
        json!({"thread_id": message["thread_id"], "conversation_id": message["conversation_id"],
            "thread_root_message_id": message["thread_root_message_id"], "messages": [message], "next_cursor": "opaque:next"})
    }

    #[test]
    fn threaded_reply_and_thread_pages_preserve_wire_contract() {
        let server = MockServer::start();
        let page = thread_page_json();
        let conversation = Uuid::parse_str(page["conversation_id"].as_str().unwrap()).unwrap();
        let message = Uuid::parse_str(page["thread_root_message_id"].as_str().unwrap()).unwrap();
        let reply_id = Uuid::parse_str(page["messages"][0]["id"].as_str().unwrap()).unwrap();
        let thread = Uuid::parse_str(page["thread_id"].as_str().unwrap()).unwrap();
        let identity = Uuid::new_v4();
        let send = server.mock(|when, then| {
            when.method(POST).path("/api/v1/imessage/messages")
                .query_param("agent_identity_id", identity.to_string())
                .header("Idempotency-Key", "reply-one")
                .json_body(json!({"conversation_id":conversation,"reply_to_message_id":message,"plain_reply_fallback":true,"text":"Agreed"}));
            then.status(200).json_body(json!({"message":page["messages"][0]}));
        });
        let read = server.mock(|when, then| {
            when.method(GET)
                .path(format!("/api/v1/imessage/messages/{reply_id}"))
                .query_param("agent_identity_id", identity.to_string());
            then.status(200).json_body(page["messages"][0].clone());
        });
        let by_message = server.mock(|when, then| {
            when.method(GET)
                .path(format!("/api/v1/imessage/messages/{message}/thread"))
                .query_param("agent_identity_id", identity.to_string())
                .query_param("limit", "2")
                .query_param("cursor", "prior+/=");
            then.status(200).json_body(page.clone());
        });
        let by_conversation = server.mock(|when, then| {
            when.method(GET)
                .path(format!(
                    "/api/v1/imessage/conversations/{conversation}/threads/{thread}"
                ))
                .query_param("limit", "50");
            then.status(200).json_body(page.clone());
        });
        let list = server.mock(|when, then| {
            when.method(GET)
                .path("/api/v1/imessage/messages")
                .query_param("conversation_id", conversation.to_string())
                .query_param("thread_id", thread.to_string())
                .query_param("limit", "50")
                .query_param("offset", "10");
            then.status(200).json_body(page["messages"].clone());
        });
        let sdk = client(&server);
        let reply = sdk
            .imessages()
            .send_reply(
                &conversation,
                &message,
                Some("Agreed"),
                None,
                None,
                Some(&identity),
                Some("reply-one"),
            )
            .unwrap();
        assert_eq!(reply.thread_id, Some(thread));
        let read_result = sdk
            .imessages()
            .get_with_thread(&reply_id, Some(&identity))
            .unwrap();
        assert_eq!(read_result.message.id, reply_id);
        assert_eq!(read_result.thread_id, Some(thread));
        assert_eq!(read_result.reply_to_message_id, Some(message));
        let result = sdk
            .imessages()
            .get_thread(&message, Some(&identity), 2, Some("prior+/="))
            .unwrap();
        assert_eq!(result.next_cursor.as_deref(), Some("opaque:next"));
        assert_eq!(result.messages[0].reply_to_message_id, Some(message));
        sdk.imessages()
            .get_conversation_thread(&conversation, &thread, None, 50, None)
            .unwrap();
        let options = crate::imessage::IMessageThreadListOptions {
            conversation_id: Some(conversation),
            thread_id: Some(thread),
            offset: 10,
            ..Default::default()
        };
        assert_eq!(
            sdk.imessages().list_with_threads(&options).unwrap()[0].thread_id,
            Some(thread)
        );
        for mock in [send, read, by_message, by_conversation, list] {
            mock.assert();
        }
        let invalid = crate::imessage::IMessageThreadListOptions {
            conversation_id: None,
            ..options
        };
        assert!(matches!(
            sdk.imessages().list_with_threads(&invalid),
            Err(InkboxError::InvalidArgument(_))
        ));
    }

    #[test]
    fn reply_fallback_is_explicit_and_plain_results_keep_no_parent() {
        let server = MockServer::start();
        let conversation = Uuid::new_v4();
        let target = Uuid::new_v4();
        let sdk = client(&server);
        for plain_reply_fallback in [true, false] {
            let send = server.mock(|when, then| {
                when.method(POST)
                    .path("/api/v1/imessage/messages")
                    .json_body(json!({
                        "conversation_id": conversation, "reply_to_message_id": target,
                        "plain_reply_fallback": plain_reply_fallback, "text": "Agreed"
                    }));
                then.status(200)
                    .json_body(json!({"message": group_message_json()}));
            });
            let result = sdk
                .imessages()
                .send_reply_with_fallback(
                    &conversation,
                    &target,
                    Some("Agreed"),
                    None,
                    None,
                    None,
                    None,
                    plain_reply_fallback,
                )
                .unwrap();
            assert_eq!(result.reply_to_message_id, None);
            assert_eq!(result.thread_id, None);
            send.assert_hits(1);
        }
    }

    #[test]
    fn reply_errors_do_not_trigger_client_plain_fallback() {
        for status in [400, 403, 404, 422] {
            let server = MockServer::start();
            let conversation = Uuid::new_v4();
            let target = Uuid::new_v4();
            let send = server.mock(|when, then| {
                when.method(POST)
                    .path("/api/v1/imessage/messages")
                    .json_body(json!({
                        "conversation_id": conversation, "reply_to_message_id": target,
                        "plain_reply_fallback": true, "text": "Agreed"
                    }));
                then.status(status)
                    .json_body(json!({"detail": {"error": "imessage_reply_target_unavailable"}}));
            });
            let any_send = server.mock(|when, then| {
                when.method(POST).path("/api/v1/imessage/messages");
                then.status(200)
                    .json_body(json!({"message": group_message_json()}));
            });
            let result = client(&server).imessages().send_reply(
                &conversation,
                &target,
                Some("Agreed"),
                None,
                None,
                None,
                None,
            );
            assert!(
                matches!(result, Err(InkboxError::Api { status_code, .. }) if status_code == status)
            );
            send.assert_hits(1);
            any_send.assert_hits(0);
        }
    }

    #[test]
    fn thread_wrapper_accepts_missing_and_null_metadata_without_changing_message() {
        let legacy: crate::imessage::ThreadedIMessage =
            serde_json::from_value(group_message_json()).unwrap();
        assert_eq!(legacy.thread_id, None);
        assert_eq!(legacy.reply_to_message_id, None);
        assert_eq!(legacy.thread_root_message_id, None);
        let mut nulls = group_message_json();
        nulls["thread_id"] = serde_json::Value::Null;
        let parsed: crate::imessage::ThreadedIMessage = serde_json::from_value(nulls).unwrap();
        assert_eq!(parsed.message.id, legacy.message.id);
    }

    fn number_json() -> serde_json::Value {
        json!({
            "id": "11111111-1111-1111-1111-111111111111",
            "number": "+15550001111",
            "type": "dedicated_outbound",
            "status": "active",
            "agent_identity_id": null,
            "agent_handle": null
        })
    }

    fn group_message_json() -> serde_json::Value {
        json!({
            "id": "22222222-2222-2222-2222-222222222222",
            "conversation_id": "33333333-3333-3333-3333-333333333333",
            "assignment_id": null,
            "direction": "outbound",
            "remote_number": null,
            "sender_number": null,
            "participants": ["+15550001111", "+15550002222"],
            "is_group": true,
            "content": "Hello group",
            "message_type": "message",
            "service": "imessage",
            "is_read": false,
            "recipients": [
                {"remote_number": "+15550001111", "delivery_status": "queued"},
                {"remote_number": "+15550002222", "delivery_status": "queued"}
            ],
            "created_at": "2026-07-22T00:00:00Z",
            "updated_at": "2026-07-22T00:00:00Z"
        })
    }

    #[test]
    fn get_message_uses_the_identity_filter() {
        let server = MockServer::start();
        let message_id = Uuid::parse_str("22222222-2222-2222-2222-222222222222").unwrap();
        let identity_id = Uuid::new_v4();
        let request = server.mock(|when, then| {
            when.method(GET)
                .path(format!("/api/v1/imessage/messages/{message_id}"))
                .query_param("agent_identity_id", identity_id.to_string());
            then.status(200).json_body(group_message_json());
        });
        assert_eq!(
            client(&server)
                .imessages()
                .get(&message_id, Some(&identity_id))
                .unwrap()
                .id,
            message_id
        );
        request.assert();
    }

    #[test]
    fn list_numbers_parses_unattached_number() {
        let server = MockServer::start();
        let mock = server.mock(|when, then| {
            when.method(GET).path("/api/v1/imessage/numbers");
            then.status(200).json_body(json!([number_json()]));
        });

        let numbers = client(&server).imessages().list_numbers().unwrap();
        mock.assert();
        assert_eq!(numbers.len(), 1);
        assert_eq!(numbers[0].r#type, "dedicated_outbound");
        assert_eq!(numbers[0].status, IMessageNumberStatus::Active);
        assert_eq!(numbers[0].agent_identity_id, None);
        assert_eq!(numbers[0].agent_handle, None);
    }

    #[test]
    fn claim_number_sends_type_less_body_and_key() {
        let server = MockServer::start();
        let mock = server.mock(|when, then| {
            when.method(POST)
                .path("/api/v1/imessage/numbers")
                .header("Idempotency-Key", "claim-123")
                .json_body(json!({}));
            then.status(201).json_body(number_json());
        });

        let number = client(&server)
            .imessages()
            .claim_number("claim-123")
            .unwrap();
        mock.assert();
        assert_eq!(number.r#type, "dedicated_outbound");
    }

    #[test]
    fn claim_number_parses_quota_error() {
        let server = MockServer::start();
        let mock = server.mock(|when, then| {
            when.method(POST).path("/api/v1/imessage/numbers");
            then.status(402).json_body(json!({
                "detail": {
                    "error": "dedicated_imessage_number_quota_exceeded",
                    "message": "Number allowance reached.",
                    "number_type": "dedicated_inbound",
                    "limit": 1,
                    "current": 1,
                    "upgrade_url": "https://inkbox.ai/billing",
                    "contact_email": "support@inkbox.ai"
                }
            }));
        });

        let error = client(&server)
            .imessages()
            .claim_number("claim-quota")
            .unwrap_err();
        mock.assert();
        match error {
            InkboxError::DedicatedIMessageNumberQuotaExceeded {
                number_type,
                limit,
                current,
                ..
            } => {
                assert_eq!(number_type.as_ref(), "dedicated_inbound");
                assert_eq!(limit, 1);
                assert_eq!(current, 1);
            }
            other => panic!("unexpected error: {other:?}"),
        }
    }

    #[test]
    fn claim_number_parses_inventory_retry_after() {
        let server = MockServer::start();
        let mock = server.mock(|when, then| {
            when.method(POST).path("/api/v1/imessage/numbers");
            then.status(503)
                .header("Retry-After", "3600")
                .json_body(json!({
                    "detail": {
                        "error": "dedicated_imessage_number_inventory_pending",
                        "message": "More numbers are being added.",
                        "number_type": "dedicated_outbound",
                        "retry_after_seconds": 86400
                    }
                }));
        });

        let error = client(&server)
            .imessages()
            .claim_number("claim-inventory")
            .unwrap_err();
        mock.assert();
        match error {
            InkboxError::DedicatedIMessageNumberInventoryPending {
                retry_after_seconds,
                retry_after_header,
                ..
            } => {
                assert_eq!(retry_after_seconds, 3_600);
                assert_eq!(retry_after_header, Some(3_600));
            }
            other => panic!("unexpected error: {other:?}"),
        }
    }

    #[test]
    fn claim_number_rejects_invalid_idempotency_key() {
        let server = MockServer::start();
        let error = client(&server).imessages().claim_number("").unwrap_err();
        assert!(matches!(error, InkboxError::InvalidArgument(_)));

        let too_long = "x".repeat(256);
        let error = client(&server)
            .imessages()
            .claim_number(&too_long)
            .unwrap_err();
        assert!(matches!(error, InkboxError::InvalidArgument(_)));
    }

    #[test]
    fn claim_number_parses_idempotency_conflict() {
        let server = MockServer::start();
        let mock = server.mock(|when, then| {
            when.method(POST)
                .path("/api/v1/imessage/numbers")
                .header("Idempotency-Key", "claim-conflict");
            then.status(409).json_body(json!({
                "detail": {
                    "error": "idempotency_key_reused",
                    "message": "This key was already used with a different request."
                }
            }));
        });

        let error = client(&server)
            .imessages()
            .claim_number("claim-conflict")
            .unwrap_err();
        mock.assert();
        assert!(matches!(error, InkboxError::IdempotencyKeyReused { .. }));
    }

    #[test]
    fn send_group_serializes_style_and_media_with_recipients() {
        let server = MockServer::start();
        let mock = server.mock(|when, then| {
            when.method(POST)
                .path("/api/v1/imessage/messages")
                .json_body(json!({
                    "to": ["+15550001111", "+15550002222"],
                    "text": "Hello group",
                    "media_urls": ["https://media.example/group.jpg"],
                    "send_style": "confetti"
                }));
            then.status(200)
                .json_body(json!({"message": group_message_json()}));
        });

        let recipients = vec!["+15550001111".to_string(), "+15550002222".to_string()];
        let media_urls = vec!["https://media.example/group.jpg".to_string()];
        let message = client(&server)
            .imessages()
            .send_group(
                &recipients,
                Some("Hello group"),
                Some(&media_urls),
                Some(IMessageSendStyle::Confetti),
                None,
            )
            .unwrap();

        mock.assert();
        assert!(message.is_group);
        assert_eq!(message.assignment_id, None);
        assert_eq!(message.remote_number, None);
        assert_eq!(message.participants, Some(recipients));
        assert_eq!(message.recipients.unwrap().len(), 2);
    }

    #[test]
    fn send_serializes_style_and_media_by_conversation_id() {
        let server = MockServer::start();
        let conversation_id = Uuid::parse_str("33333333-3333-3333-3333-333333333333").unwrap();
        let mock = server.mock(|when, then| {
            when.method(POST)
                .path("/api/v1/imessage/messages")
                .json_body(json!({
                    "conversation_id": conversation_id.to_string(),
                    "text": "Group follow-up",
                    "media_urls": ["https://media.example/follow-up.jpg"],
                    "send_style": "lasers"
                }));
            then.status(200)
                .json_body(json!({"message": group_message_json()}));
        });

        let media_urls = vec!["https://media.example/follow-up.jpg".to_string()];
        let message = client(&server)
            .imessages()
            .send(
                None,
                Some(&conversation_id),
                Some("Group follow-up"),
                Some(&media_urls),
                Some(IMessageSendStyle::Lasers),
                None,
            )
            .unwrap();

        mock.assert();
        assert!(message.is_group);
        assert_eq!(message.conversation_id, conversation_id);
    }

    #[test]
    fn list_with_groups_sends_explicit_opt_in() {
        let server = MockServer::start();
        let mock = server.mock(|when, then| {
            when.method(GET)
                .path("/api/v1/imessage/messages")
                .query_param("limit", "50")
                .query_param("offset", "0")
                .query_param("include_groups", "true");
            then.status(200).json_body(json!([group_message_json()]));
        });

        let messages = client(&server)
            .imessages()
            .list_with_groups(None, None, 50, 0, None, None, true)
            .unwrap();

        mock.assert();
        assert!(messages[0].is_group);
    }

    #[test]
    fn list_conversations_with_groups_parses_nullable_assignment() {
        let server = MockServer::start();
        let mock = server.mock(|when, then| {
            when.method(GET)
                .path("/api/v1/imessage/conversations")
                .query_param("limit", "50")
                .query_param("offset", "0")
                .query_param("include_groups", "true");
            then.status(200).json_body(json!([{
                "id": "33333333-3333-3333-3333-333333333333",
                "assignment_id": null,
                "assignment_status": null,
                "remote_number": null,
                "participants": ["+15550001111", "+15550002222"],
                "is_group": true,
                "group_creation_status": "ready",
                "created_at": "2026-07-22T00:00:00Z",
                "updated_at": "2026-07-22T00:00:00Z"
            }]));
        });

        let conversations = client(&server)
            .imessages()
            .list_conversations_with_groups(None, 50, 0, None, true)
            .unwrap();

        mock.assert();
        assert!(conversations[0].is_group);
        assert_eq!(conversations[0].total_count, 0);
        assert!(conversations[0].latest_message_at.is_none());
        assert_eq!(conversations[0].assignment_id, None);
        assert_eq!(conversations[0].assignment_status, None);
        assert_eq!(conversations[0].remote_number, None);
        assert!(matches!(
            conversations[0].group_creation_status,
            Some(crate::imessage::types::IMessageGroupCreationStatus::Ready)
        ));
    }

    #[test]
    fn send_reaction_supports_group_response_without_changing_the_request() {
        let server = MockServer::start();
        let message_id = Uuid::parse_str("22222222-2222-2222-2222-222222222222").unwrap();
        let mock = server.mock(|when, then| {
            when.method(POST)
                .path("/api/v1/imessage/reactions")
                .json_body(json!({
                    "message_id": message_id.to_string(),
                    "reaction": "eyes",
                    "part_index": 1
                }));
            then.status(200).json_body(json!({
                "id": "11111111-1111-1111-1111-111111111111",
                "conversation_id": "33333333-3333-3333-3333-333333333333",
                "assignment_id": null,
                "target_message_id": message_id,
                "direction": "outbound",
                "reaction": "eyes",
                "remote_number": "+15550001111",
                "part_index": 1,
                "created_at": "2026-07-22T00:00:00Z",
                "updated_at": "2026-07-22T00:00:00Z"
            }));
        });

        let reaction = client(&server)
            .imessages()
            .send_reaction(&message_id, IMessageReactionType::Eyes, 1)
            .unwrap();

        mock.assert();
        assert_eq!(reaction.assignment_id, None);
        assert_eq!(reaction.reaction, IMessageReactionType::Eyes);
    }

    #[test]
    fn send_reaction_preserves_resolved_target_and_part() {
        let server = MockServer::start();
        let message_id = Uuid::parse_str("22222222-2222-2222-2222-222222222222").unwrap();
        let primary_id = Uuid::parse_str("50000000-0000-4000-8000-000000000005").unwrap();
        let mock = server.mock(|when, then| {
            when.method(POST)
                .path("/api/v1/imessage/reactions")
                .json_body(json!({"message_id": message_id, "reaction": "like", "part_index": 0}));
            then.status(201).json_body(json!({
                "id": "11111111-1111-1111-1111-111111111111",
                "conversation_id": "33333333-3333-3333-3333-333333333333",
                "assignment_id": null, "target_message_id": primary_id,
                "direction": "outbound", "reaction": "like", "remote_number": "+15550001111",
                "part_index": 2, "created_at": "2026-07-22T00:00:00Z", "updated_at": "2026-07-22T00:00:00Z"
            }));
        });
        let reaction = client(&server)
            .imessages()
            .send_reaction(&message_id, IMessageReactionType::Like, 0)
            .unwrap();
        mock.assert();
        assert_eq!(reaction.target_message_id, primary_id);
        assert_eq!(reaction.part_index, 2);
    }

    #[test]
    fn release_assignment_deletes_the_connection_by_id() {
        let server = MockServer::start();
        let assignment_id = Uuid::parse_str("bbbb2222-0000-0000-0000-000000000001").unwrap();
        let mock = server.mock(|when, then| {
            when.method(DELETE)
                .path(format!("/api/v1/imessage/assignments/{assignment_id}"));
            then.status(204);
        });

        client(&server)
            .imessages()
            .release_assignment(&assignment_id)
            .unwrap();

        mock.assert();
    }

    #[test]
    fn remove_reaction_deletes_the_reaction_by_id() {
        let server = MockServer::start();
        let reaction_id = Uuid::parse_str("11111111-1111-1111-1111-111111111111").unwrap();
        let mock = server.mock(|when, then| {
            when.method(DELETE)
                .path(format!("/api/v1/imessage/reactions/{reaction_id}"));
            then.status(204);
        });

        client(&server)
            .imessages()
            .remove_reaction(&reaction_id)
            .unwrap();

        mock.assert();
    }

    #[test]
    fn send_reaction_rejects_inbound_only_custom_before_sending() {
        let server = MockServer::start();
        let message_id = Uuid::parse_str("22222222-2222-2222-2222-222222222222").unwrap();
        let mock = server.mock(|when, then| {
            when.method(POST).path("/api/v1/imessage/reactions");
            then.status(500);
        });

        let error = client(&server)
            .imessages()
            .send_reaction(&message_id, IMessageReactionType::Custom, 0)
            .unwrap_err();

        assert!(matches!(
            error,
            InkboxError::InvalidArgument(message) if message.contains("reaction must be one of")
        ));
        mock.assert_hits(0);
    }
}
