//! Identity CRUD. Mailbox and tunnel are provisioned atomically by
//! [`IdentitiesResource::create`]; [`IdentitiesResource::create_tunnel`] adds
//! a tunnel to an identity that has none.
//!
//! Faithful port of `inkbox/identities/resources/identities.py`. Every path,
//! query param, and request body matches the Python source exactly. The
//! resource is mounted at the identities base URL, so all paths are relative
//! (`"/"`, `"/{agent_handle}"`, ...) — matching the Python which posts to `"/"`.

use std::sync::Arc;

use serde_json::{Map, Value};

use crate::error::Result;
use crate::http::{validate_idempotency_key, HttpTransport};
use crate::identities::exceptions::map_identity_conflict_error;
use crate::identities::types::{
    AgentIdentityData, AgentIdentitySummary, IdentityMailboxCreateOptions,
    IdentityPhoneNumberCreateOptions, IdentityTunnelCreateOptions, Unset, VaultSecretIds,
};
use crate::organization_domains::{path_segment, IdentityDomainAffiliation};
use uuid::Uuid;

pub struct IdentitiesResource {
    http: Arc<HttpTransport>,
}

impl IdentitiesResource {
    pub fn workspace(&self, handle: &str) -> crate::hosted_workspace::HostedWorkspace {
        crate::hosted_workspace::HostedWorkspace::new(self.http.clone(), handle)
    }
    pub fn list_hosting_executions(
        &self,
        handle: &str,
        limit: u32,
        before: Option<&str>,
    ) -> Result<crate::identities::HostingExecutionPage> {
        if limit == 0 {
            return Err(crate::InkboxError::InvalidArgument(
                "Expected a positive limit".into(),
            ));
        }
        let mut query = vec![("limit", limit.to_string())];
        if let Some(cursor) = before {
            if cursor.len() != 36 || Uuid::parse_str(cursor).is_err() {
                return Err(crate::InkboxError::InvalidArgument(
                    "Expected an execution UUID".into(),
                ));
            }
            query.push(("before", cursor.to_owned()));
        }
        Ok(serde_json::from_value(self.http.get(
            &format!("/{}/hosting/executions", path_segment(handle)),
            &query,
        )?)?)
    }

    pub fn list_hosting_deliveries(
        &self,
        handle: &str,
        before: Option<&str>,
    ) -> Result<crate::identities::HostingDeliveries> {
        let query = before
            .map(|v| vec![("before", v.to_owned())])
            .unwrap_or_default();
        Ok(serde_json::from_value(self.http.get(
            &format!("/{}/hosting/deliveries", path_segment(handle)),
            &query,
        )?)?)
    }

    pub fn retry_hosting_delivery(&self, handle: &str, delivery_id: &str) -> Result<bool> {
        #[derive(serde::Deserialize)]
        struct Receipt {
            queued: bool,
        }
        let receipt: Receipt = serde_json::from_value(self.http.post(
            &format!(
                "/{}/hosting/deliveries/{}/retry",
                path_segment(handle),
                path_segment(delivery_id)
            ),
            Some(&serde_json::json!({})),
            crate::http::NO_QUERY,
        )?)?;
        Ok(receipt.queued)
    }

    /// Rebuild a queued hosted delivery using its current conversation access.
    pub fn refresh_hosted_conversation(
        &self,
        handle: &str,
        activation_id: &str,
        source: crate::identities::HostedConversationSource<'_>,
    ) -> Result<Value> {
        use crate::identities::HostedConversationSource::{Event, TaskMessage};
        let body = match source {
            Event { event_id } if !event_id.trim().is_empty() => {
                serde_json::json!({"activation_id": activation_id, "event_id": event_id})
            }
            TaskMessage {
                task_id,
                message_id,
            } if !task_id.trim().is_empty() && !message_id.trim().is_empty() => {
                serde_json::json!({
                    "activation_id": activation_id, "task_id": task_id, "message_id": message_id,
                })
            }
            _ => {
                return Err(crate::InkboxError::InvalidArgument(
                    "Expected nonblank delivery IDs".into(),
                ))
            }
        };
        if activation_id.trim().is_empty() {
            return Err(crate::InkboxError::InvalidArgument(
                "Expected a nonblank activation ID".into(),
            ));
        }
        self.http.post(
            &format!("/{}/hosting/conversation-context", path_segment(handle)),
            Some(&body),
            crate::http::NO_QUERY,
        )
    }

    pub fn get_hosting(&self, handle: &str) -> Result<crate::identities::HostingConfiguration> {
        Ok(serde_json::from_value(self.http.get(
            &format!("/{}/hosting", path_segment(handle)),
            crate::http::NO_QUERY,
        )?)?)
    }

    pub fn update_hosting(
        &self,
        handle: &str,
        options: &crate::identities::HostingUpdate,
    ) -> Result<crate::identities::HostingConfiguration> {
        if let Some(model) = &options.default_model {
            crate::identities::hosting::validate_model(model)?;
        }
        if !matches!(
            options.idle_timeout_seconds,
            None | Some(60 | 180 | 300 | 900 | 1800 | 3600)
        ) {
            return Err(crate::InkboxError::InvalidArgument(
                "Unsupported idle timeout".into(),
            ));
        }
        if options
            .ephemeral_mcp_server_ids
            .as_ref()
            .is_some_and(|ids| ids.len() > 3 || !crate::identities::hosting::valid_ids(ids))
        {
            return Err(crate::InkboxError::InvalidArgument(
                "Invalid MCP server IDs".into(),
            ));
        }
        if let Some(versions) = &options.reviewed_mcp_versions {
            let ids = options
                .ephemeral_mcp_server_ids
                .as_deref()
                .unwrap_or_default();
            if versions.len() != ids.len()
                || ids.iter().any(|id| !matches!(versions.get(id), Some(1..)))
            {
                return Err(crate::InkboxError::InvalidArgument(
                    "Review every selected MCP connection".into(),
                ));
            }
        }
        Ok(serde_json::from_value(self.http.put(
            &format!("/{}/hosting", path_segment(handle)),
            options,
        )?)?)
    }

    /// Read the agent URL, default port and per-port access.
    pub fn get_hosting_ports(&self, handle: &str) -> Result<crate::identities::HostingPorts> {
        Ok(serde_json::from_value(self.http.get(
            &format!("/{}/hosting/ports", path_segment(handle)),
            crate::http::NO_QUERY,
        )?)?)
    }

    /// Set the default port and/or which ports are public.
    pub fn update_hosting_ports(
        &self,
        handle: &str,
        options: &crate::identities::HostingPortsUpdate,
    ) -> Result<crate::identities::HostingPorts> {
        Ok(serde_json::from_value(self.http.patch(
            &format!("/{}/hosting/ports", path_segment(handle)),
            options,
        )?)?)
    }

    /// Issue a new access token for a port; the previous token stops working.
    pub fn rotate_hosting_port_token(
        &self,
        handle: &str,
        port: u16,
    ) -> Result<crate::identities::HostingPorts> {
        Ok(serde_json::from_value(self.http.post(
            &format!("/{}/hosting/ports/{port}/token", path_segment(handle)),
            Some(&serde_json::json!({})),
            crate::http::NO_QUERY,
        )?)?)
    }

    /// Create a tunnel for an identity that has none, such as one created hosted.
    /// 409 `tunnel_exists` if it already has one.
    pub fn create_tunnel(&self, handle: &str) -> Result<crate::tunnels::Tunnel> {
        crate::tunnels::Tunnel::from_value(&self.http.post(
            &format!("/{}/tunnel", path_segment(handle)),
            Some(&serde_json::json!({})),
            crate::http::NO_QUERY,
        )?)
    }

    /// Create a hosted identity. No tunnel is created; `tunnel` is `None`.
    pub fn create_hosted(
        &self,
        agent_handle: &str,
        display_name: Option<&str>,
        mailbox: Option<&IdentityMailboxCreateOptions>,
        phone_number: Option<&IdentityPhoneNumberCreateOptions>,
        vault_secret_ids: Option<&VaultSecretIds>,
    ) -> Result<AgentIdentityData> {
        let mut body = serde_json::json!({"agent_handle": agent_handle, "hosted": true});
        if let Some(name) = display_name {
            body["display_name"] = Value::String(name.to_string());
        }
        if let Some(m) = mailbox {
            body["mailbox"] = m.to_wire();
        }
        if let Some(p) = phone_number {
            body["phone_number"] = p.to_wire()?;
        }
        if let Some(ids) = vault_secret_ids {
            body["vault_secret_ids"] = ids.to_wire();
        }
        let data = self
            .http
            .post("/", Some(&body), crate::http::NO_QUERY)
            .map_err(map_identity_conflict_error)?;
        AgentIdentityData::from_value(data)
    }

    pub fn get_with_options(
        &self,
        agent_handle: &str,
    ) -> Result<crate::identities::DirectionalAgentIdentityData> {
        Ok(serde_json::from_value(self.http.get(
            &format!("/{agent_handle}"),
            crate::http::NO_QUERY,
        )?)?)
    }

    pub fn list_with_options(
        &self,
    ) -> Result<Vec<crate::identities::DirectionalAgentIdentitySummary>> {
        crate::contact_rules::parse_list(self.http.get("", crate::http::NO_QUERY)?)
    }

    pub fn update_filter_modes(
        &self,
        agent_handle: &str,
        options: &crate::identities::IdentityFilterModeOptions,
    ) -> Result<crate::identities::DirectionalAgentIdentityData> {
        options.validate()?;
        let data = self
            .http
            .patch(&format!("/{agent_handle}"), options)
            .map_err(map_identity_conflict_error)?;
        let serialized = serde_json::to_value(options)?;
        let mut expected = serialized
            .as_object()
            .unwrap()
            .iter()
            .filter(|(key, _)| key.starts_with("slack_"))
            .map(|(key, value)| (key.clone(), value.clone()))
            .collect::<Map<_, _>>();
        if let Some(shared) = expected.get("slack_filter_mode").cloned() {
            expected.insert("slack_inbound_filter_mode".into(), shared.clone());
            expected.insert("slack_outbound_filter_mode".into(), shared);
        }
        if expected
            .iter()
            .any(|(key, value)| data.get(key) != Some(value))
        {
            return Err(crate::InkboxError::InvalidArgument(
                "Slack filter mode update was not confirmed by the API; ensure Slack contact rules are available before retrying".into(),
            ));
        }
        Ok(serde_json::from_value(data)?)
    }
    /// Toggle WhatsApp reachability without changing other identity settings.
    pub fn set_whatsapp_enabled(&self, handle: &str, enabled: bool) -> Result<AgentIdentityData> {
        Ok(serde_json::from_value(self.http.patch(
            &format!("/{}", path_segment(handle)),
            &serde_json::json!({"whatsapp_enabled": enabled}),
        )?)?)
    }

    pub fn new(http: Arc<HttpTransport>) -> Self {
        Self { http }
    }

    pub fn get_domain_affiliation(&self, agent_handle: &str) -> Result<IdentityDomainAffiliation> {
        Ok(serde_json::from_value(self.http.get(
            &format!("/{}/domain-affiliation", path_segment(agent_handle)),
            crate::http::NO_QUERY,
        )?)?)
    }

    pub fn set_domain_affiliation(
        &self,
        agent_handle: &str,
        domain_claim_id: &str,
    ) -> Result<IdentityDomainAffiliation> {
        Ok(serde_json::from_value(self.http.put(
            &format!("/{}/domain-affiliation", path_segment(agent_handle)),
            &serde_json::json!({"domain_claim_id": domain_claim_id}),
        )?)?)
    }

    pub fn remove_domain_affiliation(&self, agent_handle: &str) -> Result<()> {
        self.http.delete(&format!(
            "/{}/domain-affiliation",
            path_segment(agent_handle)
        ))
    }

    /// Create a new agent identity. Atomically provisions the identity's
    /// mailbox and tunnel; both are returned nested on the response.
    ///
    /// # Arguments
    /// * `agent_handle` - Unique handle, globally unique across all orgs (the
    ///   handle shares its namespace with tunnel names). May be passed with or
    ///   without a leading `@`.
    /// * `display_name` - Human-readable identity name. `None` omits the key;
    ///   the server defaults it to `agent_handle`.
    /// * `description` - Free-form org-internal description. `Unset::Value(None)`
    ///   leaves the column null; `Unset::Omit` defers to the server default.
    /// * `imessage_enabled` - Whether the identity can be reached over
    ///   iMessage. `None` omits the key (server default `false`).
    /// * `mailbox` / `tunnel` / `phone_number` - Optional nested specs.
    /// * `vault_secret_ids` - Optional vault secret selection to attach.
    ///
    /// # Returns
    /// The created identity with `mailbox` and `tunnel` populated from the
    /// atomic create response.
    #[allow(clippy::too_many_arguments)]
    pub fn create(
        &self,
        agent_handle: &str,
        display_name: Option<&str>,
        description: Unset<String>,
        imessage_enabled: Option<bool>,
        mailbox: Option<&IdentityMailboxCreateOptions>,
        tunnel: Option<&IdentityTunnelCreateOptions>,
        phone_number: Option<&IdentityPhoneNumberCreateOptions>,
        vault_secret_ids: Option<&VaultSecretIds>,
    ) -> Result<AgentIdentityData> {
        self.create_with_imessage_number(
            agent_handle,
            display_name,
            description,
            imessage_enabled,
            mailbox,
            tunnel,
            phone_number,
            vault_secret_ids,
            None,
        )
    }

    /// Create an identity and optionally claim and attach a dedicated iMessage
    /// number in the same operation.
    ///
    /// `imessage_enabled` must be `Some(true)` when claiming a line.
    #[allow(clippy::too_many_arguments)]
    pub fn create_with_imessage_number(
        &self,
        agent_handle: &str,
        display_name: Option<&str>,
        description: Unset<String>,
        imessage_enabled: Option<bool>,
        mailbox: Option<&IdentityMailboxCreateOptions>,
        tunnel: Option<&IdentityTunnelCreateOptions>,
        phone_number: Option<&IdentityPhoneNumberCreateOptions>,
        vault_secret_ids: Option<&VaultSecretIds>,
        claim_imessage_number: Option<bool>,
    ) -> Result<AgentIdentityData> {
        self.create_with_contact_sharing_and_imessage_number(
            agent_handle,
            display_name,
            description,
            imessage_enabled,
            None,
            mailbox,
            tunnel,
            phone_number,
            vault_secret_ids,
            claim_imessage_number,
        )
    }

    /// Create an identity while explicitly controlling automatic contact
    /// sharing and optionally claiming a dedicated iMessage number atomically.
    #[allow(clippy::too_many_arguments)]
    pub fn create_with_contact_sharing_and_imessage_number(
        &self,
        agent_handle: &str,
        display_name: Option<&str>,
        description: Unset<String>,
        imessage_enabled: Option<bool>,
        contact_sharing_enabled: Option<bool>,
        mailbox: Option<&IdentityMailboxCreateOptions>,
        tunnel: Option<&IdentityTunnelCreateOptions>,
        phone_number: Option<&IdentityPhoneNumberCreateOptions>,
        vault_secret_ids: Option<&VaultSecretIds>,
        claim_imessage_number: Option<bool>,
    ) -> Result<AgentIdentityData> {
        self.create_with_whatsapp(
            agent_handle,
            display_name,
            description,
            imessage_enabled,
            contact_sharing_enabled,
            mailbox,
            tunnel,
            phone_number,
            vault_secret_ids,
            claim_imessage_number,
            None,
        )
    }

    /// Create an identity with optional WhatsApp enablement in the same request.
    #[allow(clippy::too_many_arguments)]
    pub fn create_with_whatsapp(
        &self,
        agent_handle: &str,
        display_name: Option<&str>,
        description: Unset<String>,
        imessage_enabled: Option<bool>,
        contact_sharing_enabled: Option<bool>,
        mailbox: Option<&IdentityMailboxCreateOptions>,
        tunnel: Option<&IdentityTunnelCreateOptions>,
        phone_number: Option<&IdentityPhoneNumberCreateOptions>,
        vault_secret_ids: Option<&VaultSecretIds>,
        claim_imessage_number: Option<bool>,
        whatsapp_enabled: Option<bool>,
    ) -> Result<AgentIdentityData> {
        if claim_imessage_number == Some(false) {
            return Err(crate::error::InkboxError::InvalidArgument(
                "claim_imessage_number only accepts true when supplied".into(),
            ));
        }
        if claim_imessage_number == Some(true) && imessage_enabled != Some(true) {
            return Err(crate::error::InkboxError::InvalidArgument(
                "claim_imessage_number requires imessage_enabled=true".into(),
            ));
        }
        // Build the body conditionally, omitting any field left unset/None,
        // matching the Python dict-building exactly.
        let mut body = Map::new();
        body.insert(
            "agent_handle".into(),
            Value::String(agent_handle.to_string()),
        );
        if let Some(name) = display_name {
            body.insert("display_name".into(), Value::String(name.to_string()));
        }
        // `description` honours the three-way sentinel: omit vs explicit null.
        if let Unset::Value(d) = &description {
            body.insert(
                "description".into(),
                match d {
                    Some(s) => Value::String(s.clone()),
                    None => Value::Null,
                },
            );
        }
        if let Some(flag) = whatsapp_enabled {
            body.insert("whatsapp_enabled".into(), Value::Bool(flag));
        }
        if let Some(flag) = imessage_enabled {
            body.insert("imessage_enabled".into(), Value::Bool(flag));
        }
        if let Some(flag) = contact_sharing_enabled {
            body.insert("contact_sharing_enabled".into(), Value::Bool(flag));
        }
        if claim_imessage_number == Some(true) {
            body.insert("claim_imessage_number".into(), Value::Bool(true));
        }
        if let Some(m) = mailbox {
            body.insert("mailbox".into(), m.to_wire());
        }
        if let Some(t) = tunnel {
            body.insert("tunnel".into(), t.to_wire());
        }
        if let Some(p) = phone_number {
            // `to_wire` validates the same invariants the Python `ValueError`s on.
            body.insert("phone_number".into(), p.to_wire()?);
        }
        if let Some(ids) = vault_secret_ids {
            body.insert("vault_secret_ids".into(), ids.to_wire());
        }

        let body = Value::Object(body);
        let data = self
            .http
            .post("/", Some(&body), crate::http::NO_QUERY)
            // Map a 409 handle collision to the typed view (see exceptions.rs).
            .map_err(map_identity_conflict_error)?;
        AgentIdentityData::from_value(data)
    }

    /// List identities visible to this credential.
    ///
    /// Agent-scoped credentials return only their own identity. Use the A2A
    /// organization directory to discover peers.
    pub fn list(&self) -> Result<Vec<AgentIdentitySummary>> {
        let data = self.http.get("/", crate::http::NO_QUERY)?;
        let items: Vec<Value> = serde_json::from_value(data)?;
        items
            .into_iter()
            .map(AgentIdentitySummary::from_value)
            .collect()
    }

    /// Get an identity with its linked channels (mailbox, phone number, tunnel).
    pub fn get(&self, agent_handle: &str) -> Result<AgentIdentityData> {
        let data = self
            .http
            .get(&format!("/{agent_handle}"), crate::http::NO_QUERY)?;
        AgentIdentityData::from_value(data)
    }

    /// Set who may change the agent's public and inbound URLs. Requires an
    /// admin API key; agent keys get 403.
    pub fn set_url_management(
        &self,
        agent_handle: &str,
        mode: crate::identities::UrlManagement,
    ) -> Result<AgentIdentityData> {
        let body = serde_json::json!({ "url_management": mode });
        let data = self
            .http
            .patch(&format!("/{agent_handle}"), &body)
            .map_err(map_identity_conflict_error)?;
        AgentIdentityData::from_value(data)
    }

    /// Toggle automatic name and optional photo sharing for an attached
    /// dedicated iMessage line.
    pub fn set_contact_sharing_enabled(
        &self,
        agent_handle: &str,
        enabled: bool,
    ) -> Result<AgentIdentityData> {
        let body = serde_json::json!({ "contact_sharing_enabled": enabled });
        let data = self
            .http
            .patch(&format!("/{agent_handle}"), &body)
            .map_err(map_identity_conflict_error)?;
        AgentIdentityData::from_value(data)
    }

    /// Update an identity's display name, description, iMessage
    /// reachability and contact-rule filter modes.
    ///
    /// Only provided fields are applied; omitted fields are left unchanged. For
    /// `display_name` and `description`, `Unset::Value(None)` clears the column;
    /// `Unset::Omit` leaves it untouched.
    ///
    /// # Arguments
    /// * `agent_handle` - Current handle of the identity to update.
    /// * `display_name` - New display name, or `Unset::Value(None)` to clear.
    /// * `description` - New description, or `Unset::Value(None)` to clear.
    /// * `imessage_enabled` - Toggle identity-level iMessage reachability.
    /// * `imessage_filter_mode` - `"whitelist"` or `"blacklist"` (admin-only).
    /// * `mail_filter_mode` - `"whitelist"` or `"blacklist"` for this identity's
    ///   mail contact rules (admin-only).
    /// * `phone_filter_mode` - `"whitelist"` or `"blacklist"` for this identity's
    ///   phone contact rules (admin-only). The server rejects this with 422 when
    ///   the identity has no phone number.
    #[allow(clippy::too_many_arguments)]
    pub fn update(
        &self,
        agent_handle: &str,
        display_name: Unset<String>,
        description: Unset<String>,
        imessage_enabled: Option<bool>,
        imessage_filter_mode: Option<&str>,
        mail_filter_mode: Option<&str>,
        phone_filter_mode: Option<&str>,
    ) -> Result<AgentIdentitySummary> {
        self.update_with_imessage_number(
            agent_handle,
            display_name,
            description,
            imessage_enabled,
            imessage_filter_mode,
            mail_filter_mode,
            phone_filter_mode,
            Unset::Omit,
            None,
            None,
        )
        .map(|data| data.summary)
    }

    /// Update an identity and optionally change its dedicated iMessage line.
    ///
    /// `imessage_number_id` distinguishes omission from explicit `null`:
    /// `Unset::Value(None)` leaves the number unused and uses shared numbers
    /// for new connections (Inkbox shared numbers if none),
    /// while `Unset::Value(Some(id))` attaches an already-owned number.
    /// `claim_imessage_number` atomically claims and attaches a new line and cannot
    /// be combined with an explicit `imessage_number_id`.
    #[allow(clippy::too_many_arguments)]
    pub fn update_with_imessage_number(
        &self,
        agent_handle: &str,
        display_name: Unset<String>,
        description: Unset<String>,
        imessage_enabled: Option<bool>,
        imessage_filter_mode: Option<&str>,
        mail_filter_mode: Option<&str>,
        phone_filter_mode: Option<&str>,
        imessage_number_id: Unset<Uuid>,
        claim_imessage_number: Option<bool>,
        idempotency_key: Option<&str>,
    ) -> Result<AgentIdentityData> {
        self.update_with_contact_sharing_and_imessage_number(
            agent_handle,
            display_name,
            description,
            imessage_enabled,
            None,
            imessage_filter_mode,
            mail_filter_mode,
            phone_filter_mode,
            imessage_number_id,
            claim_imessage_number,
            idempotency_key,
        )
    }

    /// Update an identity while explicitly controlling automatic contact
    /// sharing and optionally changing its dedicated iMessage line atomically.
    #[allow(clippy::too_many_arguments)]
    pub fn update_with_contact_sharing_and_imessage_number(
        &self,
        agent_handle: &str,
        display_name: Unset<String>,
        description: Unset<String>,
        imessage_enabled: Option<bool>,
        contact_sharing_enabled: Option<bool>,
        imessage_filter_mode: Option<&str>,
        mail_filter_mode: Option<&str>,
        phone_filter_mode: Option<&str>,
        imessage_number_id: Unset<Uuid>,
        claim_imessage_number: Option<bool>,
        idempotency_key: Option<&str>,
    ) -> Result<AgentIdentityData> {
        if claim_imessage_number == Some(false) {
            return Err(crate::error::InkboxError::InvalidArgument(
                "claim_imessage_number only accepts true when supplied".into(),
            ));
        }
        let has_number_id = !imessage_number_id.is_omit();
        let attaches_number_id = matches!(&imessage_number_id, Unset::Value(Some(_)));
        if claim_imessage_number == Some(true) && has_number_id {
            return Err(crate::error::InkboxError::InvalidArgument(
                "claim_imessage_number and imessage_number_id cannot be set together".into(),
            ));
        }
        if imessage_enabled == Some(false)
            && (claim_imessage_number == Some(true) || attaches_number_id)
        {
            return Err(crate::error::InkboxError::InvalidArgument(
                "iMessage number changes cannot be combined with disabling iMessage".into(),
            ));
        }
        if claim_imessage_number == Some(true) && idempotency_key.is_none() {
            return Err(crate::error::InkboxError::InvalidArgument(
                "idempotency_key is required when claim_imessage_number is set".into(),
            ));
        }
        if let Some(key) = idempotency_key {
            validate_idempotency_key(key)?;
        }
        let mut body = Map::new();
        if let Unset::Value(d) = &display_name {
            body.insert(
                "display_name".into(),
                match d {
                    Some(s) => Value::String(s.clone()),
                    None => Value::Null,
                },
            );
        }
        if let Unset::Value(d) = &description {
            body.insert(
                "description".into(),
                match d {
                    Some(s) => Value::String(s.clone()),
                    None => Value::Null,
                },
            );
        }
        if let Some(flag) = imessage_enabled {
            body.insert("imessage_enabled".into(), Value::Bool(flag));
        }
        if let Some(flag) = contact_sharing_enabled {
            body.insert("contact_sharing_enabled".into(), Value::Bool(flag));
        }
        if let Unset::Value(number_id) = imessage_number_id {
            body.insert(
                "imessage_number_id".into(),
                number_id
                    .map(|id| Value::String(id.to_string()))
                    .unwrap_or(Value::Null),
            );
        }
        if claim_imessage_number == Some(true) {
            body.insert("claim_imessage_number".into(), Value::Bool(true));
        }
        if let Some(mode) = imessage_filter_mode {
            body.insert(
                "imessage_filter_mode".into(),
                Value::String(mode.to_string()),
            );
        }
        if let Some(mode) = mail_filter_mode {
            body.insert("mail_filter_mode".into(), Value::String(mode.to_string()));
        }
        if let Some(mode) = phone_filter_mode {
            body.insert("phone_filter_mode".into(), Value::String(mode.to_string()));
        }
        let body = Value::Object(body);
        let path = format!("/{agent_handle}");
        let response = match idempotency_key {
            Some(key) => {
                let headers = [("Idempotency-Key", key)];
                self.http.patch_with_headers(&path, &body, &headers)
            }
            None => self.http.patch(&path, &body),
        };
        let data = response.map_err(map_identity_conflict_error)?;
        AgentIdentityData::from_value(data)
    }

    /// Delete an identity.
    ///
    /// Cascades: flips the linked mailbox to `deleted`, force-finalizes the
    /// linked tunnel to `deleted`, revokes any identity-scoped API keys, and
    /// releases any linked phone number (vendor + local).
    pub fn delete(&self, agent_handle: &str) -> Result<()> {
        self.http.delete(&format!("/{agent_handle}"))
    }

    /// Release the identity's phone number (vendor + local).
    ///
    /// Released at the carrier; the number is not available for reassignment
    /// afterwards.
    pub fn release_phone_number(&self, agent_handle: &str) -> Result<()> {
        self.http.delete(&format!("/{agent_handle}/phone_number"))
    }
}

impl IdentitiesResource {
    /// Fresh WhatsApp sending availability, distinct from configured identity history.
    pub fn get_whatsapp_status(
        &self,
        handle: &str,
    ) -> Result<Option<crate::whatsapp::WhatsAppChannelStatus>> {
        let data = self.http.get(
            &format!("/{}/channel-status", path_segment(handle)),
            crate::http::NO_QUERY,
        )?;
        data.get("whatsapp")
            .filter(|v| !v.is_null())
            .cloned()
            .map(serde_json::from_value)
            .transpose()
            .map_err(Into::into)
    }
}

#[cfg(test)]
mod tests {
    use httpmock::prelude::*;
    use serde_json::json;

    use super::*;
    use crate::client::Inkbox;
    use crate::imessage::types::IdentityIMessageNumber;

    fn client(server: &MockServer) -> std::sync::Arc<Inkbox> {
        Inkbox::builder("test-key")
            .base_url(server.base_url())
            .build()
            .unwrap()
    }

    fn identity_json() -> serde_json::Value {
        json!({
            "id": "11111111-1111-1111-1111-111111111111",
            "organization_id": "org_test",
            "agent_handle": "support-bot",
            "created_at": "2026-07-01T00:00:00+00:00",
            "updated_at": "2026-07-01T00:00:00+00:00",
            "imessage_enabled": true,
            "imessage_number": {
                "id": "22222222-2222-2222-2222-222222222222",
                "number": "+15550001111",
                "type": "dedicated_outbound",
            }
        })
    }

    fn identity_list_detail_json() -> serde_json::Value {
        let mut identity = identity_json();
        let object = identity.as_object_mut().unwrap();
        object.insert(
            "mailbox".into(),
            json!({
                "id": "33333333-3333-3333-3333-333333333333",
                "email_address": "support-bot@inkbox.ai",
                "created_at": "2026-07-01T00:00:00+00:00",
                "updated_at": "2026-07-01T00:00:00+00:00"
            }),
        );
        object.insert(
            "tunnel".into(),
            json!({
                "id": "44444444-4444-4444-4444-444444444444",
                "tunnel_name": "support-bot",
                "agent_identity_id": "11111111-1111-1111-1111-111111111111",
                "tls_mode": "edge",
                "status": "active",
                "public_host": "support-bot.inkboxwire.com",
                "zone": "inkboxwire.com",
                "created_at": "2026-07-01T00:00:00+00:00",
                "updated_at": "2026-07-01T00:00:00+00:00"
            }),
        );
        identity
    }

    #[test]
    fn list_preserves_hydrated_fields() {
        let server = MockServer::start();
        let mock = server.mock(|when, then| {
            when.method(GET).path("/api/v1/identities/");
            then.status(200)
                .json_body(json!([identity_list_detail_json()]));
        });

        let identities = client(&server).identities().list().unwrap();

        mock.assert();
        assert_eq!(
            identities[0].mailbox.as_ref().unwrap().email_address,
            "support-bot@inkbox.ai"
        );
        assert_eq!(
            identities[0].tunnel.as_ref().unwrap().tunnel_name,
            "support-bot"
        );
    }

    #[test]
    fn list_accepts_older_summary_response() {
        let server = MockServer::start();
        let mock = server.mock(|when, then| {
            when.method(GET).path("/api/v1/identities/");
            then.status(200).json_body(json!([identity_json()]));
        });

        let identities = client(&server).identities().list().unwrap();

        mock.assert();
        assert_eq!(identities[0].agent_handle, "support-bot");
        assert!(identities[0].contact_sharing_enabled);
        assert!(identities[0].mailbox.is_none());
        assert!(identities[0].tunnel.is_none());
    }

    #[test]
    fn updates_contact_sharing_without_changing_existing_update_signatures() {
        let server = MockServer::start();
        let mut response = identity_list_detail_json();
        response["contact_sharing_enabled"] = json!(false);
        let mock = server.mock(|when, then| {
            when.method(httpmock::Method::PATCH)
                .path("/api/v1/identities/support-bot")
                .json_body(json!({ "contact_sharing_enabled": false }));
            then.status(200).json_body(response);
        });

        let data = client(&server)
            .identities()
            .set_contact_sharing_enabled("support-bot", false)
            .unwrap();

        mock.assert();
        assert!(!data.contact_sharing_enabled);
    }

    #[test]
    fn url_management_defaults_to_agent_and_updates_with_its_own_call() {
        let server = MockServer::start();
        let mut response = identity_list_detail_json();
        assert_eq!(
            AgentIdentityData::from_value(response.clone())
                .unwrap()
                .url_management,
            crate::identities::UrlManagement::Agent
        );
        response["url_management"] = json!("owner_only");
        let mock = server.mock(|when, then| {
            when.method(httpmock::Method::PATCH)
                .path("/api/v1/identities/support-bot")
                .json_body(json!({ "url_management": "owner_only" }));
            then.status(200).json_body(response);
        });

        let data = client(&server)
            .identities()
            .set_url_management("support-bot", crate::identities::UrlManagement::OwnerOnly)
            .unwrap();

        mock.assert();
        assert_eq!(
            data.url_management,
            crate::identities::UrlManagement::OwnerOnly
        );
    }

    #[test]
    fn create_with_imessage_number_sends_claim_and_parses_detail() {
        let server = MockServer::start();
        let mock = server.mock(|when, then| {
            when.method(POST)
                .path("/api/v1/identities/")
                .json_body(json!({
                    "agent_handle": "support-bot",
                    "imessage_enabled": true,
                    "contact_sharing_enabled": false,
                    "claim_imessage_number": true
                }));
            then.status(201).json_body(identity_json());
        });

        let data = client(&server)
            .identities()
            .create_with_contact_sharing_and_imessage_number(
                "support-bot",
                None,
                Unset::Omit,
                Some(true),
                Some(false),
                None,
                None,
                None,
                None,
                Some(true),
            )
            .unwrap();
        mock.assert();
        let number: IdentityIMessageNumber = data.imessage_number.clone().unwrap();
        assert_eq!(number.r#type, "dedicated_outbound");
    }

    #[test]
    fn create_with_false_claim_is_rejected() {
        let server = MockServer::start();

        let error = client(&server)
            .identities()
            .create_with_imessage_number(
                "support-bot",
                None,
                Unset::Omit,
                None,
                None,
                None,
                None,
                None,
                Some(false),
            )
            .unwrap_err();
        assert!(matches!(
            error,
            crate::error::InkboxError::InvalidArgument(message)
                if message.contains("only accepts true")
        ));
    }

    #[test]
    fn update_with_false_claim_is_rejected() {
        let server = MockServer::start();

        let error = client(&server)
            .identities()
            .update_with_imessage_number(
                "support-bot",
                Unset::Omit,
                Unset::Omit,
                None,
                None,
                None,
                None,
                Unset::Omit,
                Some(false),
                None,
            )
            .unwrap_err();
        assert!(matches!(
            error,
            crate::error::InkboxError::InvalidArgument(message)
                if message.contains("only accepts true")
        ));
    }

    #[test]
    fn update_can_attach_owned_imessage_number() {
        let server = MockServer::start();
        let number_id = Uuid::parse_str("22222222-2222-2222-2222-222222222222").unwrap();
        let mock = server.mock(|when, then| {
            when.method("PATCH")
                .path("/api/v1/identities/support-bot")
                .json_body(json!({ "imessage_number_id": number_id }));
            then.status(200).json_body(identity_json());
        });

        client(&server)
            .identities()
            .update_with_imessage_number(
                "support-bot",
                Unset::Omit,
                Unset::Omit,
                None,
                None,
                None,
                None,
                Unset::Value(Some(number_id)),
                None,
                None,
            )
            .unwrap();
        mock.assert();
    }

    #[test]
    fn update_can_claim_or_clear_imessage_number() {
        let server = MockServer::start();
        let claim = server.mock(|when, then| {
            when.method("PATCH")
                .path("/api/v1/identities/support-bot")
                .header("Idempotency-Key", "identity-claim-123")
                .json_body(json!({
                    "claim_imessage_number": true
                }));
            then.status(200).json_body(identity_json());
        });
        client(&server)
            .identities()
            .update_with_imessage_number(
                "support-bot",
                Unset::Omit,
                Unset::Omit,
                None,
                None,
                None,
                None,
                Unset::Omit,
                Some(true),
                Some("identity-claim-123"),
            )
            .unwrap();
        claim.assert();

        let clear = server.mock(|when, then| {
            when.method("PATCH")
                .path("/api/v1/identities/support-bot")
                .json_body(json!({
                    "imessage_enabled": false,
                    "imessage_number_id": null
                }));
            then.status(200).json_body(identity_json());
        });
        client(&server)
            .identities()
            .update_with_imessage_number(
                "support-bot",
                Unset::Omit,
                Unset::Omit,
                Some(false),
                None,
                None,
                None,
                Unset::Value(None),
                None,
                None,
            )
            .unwrap();
        clear.assert();
    }

    #[test]
    fn update_can_atomically_claim_with_contact_sharing_disabled() {
        let server = MockServer::start();
        let mock = server.mock(|when, then| {
            when.method("PATCH")
                .path("/api/v1/identities/support-bot")
                .header("Idempotency-Key", "identity-claim-contact-sharing-123")
                .json_body(json!({
                    "contact_sharing_enabled": false,
                    "claim_imessage_number": true
                }));
            then.status(200).json_body(identity_json());
        });

        client(&server)
            .identities()
            .update_with_contact_sharing_and_imessage_number(
                "support-bot",
                Unset::Omit,
                Unset::Omit,
                None,
                Some(false),
                None,
                None,
                None,
                Unset::Omit,
                Some(true),
                Some("identity-claim-contact-sharing-123"),
            )
            .unwrap();
        mock.assert();
    }

    #[test]
    fn update_claim_requires_idempotency_key() {
        let server = MockServer::start();
        let error = client(&server)
            .identities()
            .update_with_imessage_number(
                "support-bot",
                Unset::Omit,
                Unset::Omit,
                None,
                None,
                None,
                None,
                Unset::Omit,
                Some(true),
                None,
            )
            .unwrap_err();
        assert!(matches!(
            error,
            crate::error::InkboxError::InvalidArgument(_)
        ));
    }
}
