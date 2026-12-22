//! Identity-keyed phone contact rules (per-agent-identity allow/block rules +
//! org-wide list).
//!
//! Phone (voice + SMS) rules live on the **agent identity**, addressed by
//! `agent_handle`, mirroring the iMessage rule shape. The legacy per-number
//! resource ([`crate::phone::resources::contact_rules::PhoneContactRulesResource`])
//! is kept as a deprecated wrapper.
//!
//! Permissions can be configured before assigning a number and also govern
//! iMessage. Mutations require admin credentials.
//!
//! Transport note: rides the api-root transport (`{base}/api/v1`) so it
//! addresses both `/identities/{handle}/phone-contact-rules` and the org-wide
//! `/phone/contact-rules` with full paths. It must NOT ride the
//! `/phone`-prefixed transport.

use std::sync::Arc;

use serde_json::{Map, Value};

use crate::error::Result;
use crate::http::HttpTransport;
use crate::phone::types::{PhoneIdentityContactRule, PhoneRuleAction, PhoneRuleMatchType};

const ORG_BASE: &str = "/phone/contact-rules";
crate::contact_rules::directional_rule_methods!(
    PhoneIdentityContactRulesResource,
    PhoneIdentityContactRule,
    PhoneRuleAction,
    PhoneRuleMatchType,
    "agent_identity_id",
    &str
);

/// Build the per-identity contact-rule path, optionally addressing one rule.
fn rule_path(agent_handle: &str, rule_id: Option<&str>) -> String {
    let base = format!("/identities/{agent_handle}/phone-contact-rules");
    match rule_id {
        None => base,
        Some(id) => format!("{base}/{id}"),
    }
}

/// Unwrap a list response that is either `{"items": [...]}` or a bare array,
/// matching the Python `data["items"] if ... else data` fallback.
fn extract_items(data: Value) -> Result<Vec<PhoneIdentityContactRule>> {
    let items = match data {
        Value::Object(mut map) => match map.remove("items") {
            Some(items) => items,
            None => Value::Object(map),
        },
        other => other,
    };
    Ok(serde_json::from_value(items)?)
}

/// Allow/block phone rules scoped to agent identities (voice + SMS).
pub struct PhoneIdentityContactRulesResource {
    http: Arc<HttpTransport>,
}

impl PhoneIdentityContactRulesResource {
    pub fn new(http: Arc<HttpTransport>) -> Self {
        Self { http }
    }

    /// List permitted rules, including for unprovisioned identities.
    pub fn list(
        &self,
        agent_handle: &str,
        action: Option<PhoneRuleAction>,
        match_type: Option<PhoneRuleMatchType>,
        limit: Option<i64>,
        offset: Option<i64>,
    ) -> Result<Vec<PhoneIdentityContactRule>> {
        let mut params: Vec<(&str, String)> = Vec::new();
        if let Some(a) = action {
            params.push(("action", a.as_str().to_string()));
        }
        if let Some(m) = match_type {
            params.push(("match_type", m.as_str().to_string()));
        }
        if let Some(l) = limit {
            params.push(("limit", l.to_string()));
        }
        if let Some(o) = offset {
            params.push(("offset", o.to_string()));
        }
        let data = self.http.get(&rule_path(agent_handle, None), &params)?;
        extract_items(data)
    }

    /// Get a single rule by id.
    pub fn get(&self, agent_handle: &str, rule_id: &str) -> Result<PhoneIdentityContactRule> {
        let data = self.http.get(
            &rule_path(agent_handle, Some(rule_id)),
            crate::http::NO_QUERY,
        )?;
        Ok(serde_json::from_value(data)?)
    }

    /// Create a rule for an agent identity. Use [`Self::update`] to change its
    /// allow/block action.
    ///
    /// Requires admin credentials; channel provisioning is not required.
    ///
    /// Returns [`crate::error::InkboxError::DuplicateContactRule`] on 409 when a
    /// non-deleted rule with the same `(match_type, match_target)` already exists.
    ///
    /// `match_target` is an E.164 phone number, or a WhatsApp username when
    /// `match_type` is [`PhoneRuleMatchType::WhatsappUsername`]. Username rules
    /// apply to WhatsApp only.
    pub fn create(
        &self,
        agent_handle: &str,
        action: PhoneRuleAction,
        match_target: &str,
        match_type: PhoneRuleMatchType,
    ) -> Result<PhoneIdentityContactRule> {
        let mut body = Map::new();
        body.insert("action".into(), action.as_str().into());
        body.insert("match_type".into(), match_type.as_str().into());
        body.insert("match_target".into(), match_target.into());
        let data = self.http.post(
            &rule_path(agent_handle, None),
            Some(&body),
            crate::http::NO_QUERY,
        )?;
        Ok(serde_json::from_value(data)?)
    }

    /// Update `action` (admin-only).
    pub fn update(
        &self,
        agent_handle: &str,
        rule_id: &str,
        action: PhoneRuleAction,
    ) -> Result<PhoneIdentityContactRule> {
        let mut body = Map::new();
        body.insert("action".into(), action.as_str().into());
        let data = self
            .http
            .patch(&rule_path(agent_handle, Some(rule_id)), &body)?;
        Ok(serde_json::from_value(data)?)
    }

    /// Delete a rule (admin-only).
    pub fn delete(&self, agent_handle: &str, rule_id: &str) -> Result<()> {
        self.http.delete(&rule_path(agent_handle, Some(rule_id)))
    }

    /// Org-wide list of phone contact rules (admin-only).
    ///
    /// # Arguments
    /// * `agent_identity_id` - Narrow to a single agent identity by id.
    /// * `action` - Filter by `allow` or `block`.
    /// * `match_type` - Filter by `exact_number` or `whatsapp_username`.
    /// * `limit` / `offset` - Pagination controls.
    pub fn list_all(
        &self,
        agent_identity_id: Option<&str>,
        action: Option<PhoneRuleAction>,
        match_type: Option<PhoneRuleMatchType>,
        limit: Option<i64>,
        offset: Option<i64>,
    ) -> Result<Vec<PhoneIdentityContactRule>> {
        let mut params: Vec<(&str, String)> = Vec::new();
        if let Some(id) = agent_identity_id {
            params.push(("agent_identity_id", id.to_string()));
        }
        if let Some(a) = action {
            params.push(("action", a.as_str().to_string()));
        }
        if let Some(m) = match_type {
            params.push(("match_type", m.as_str().to_string()));
        }
        if let Some(l) = limit {
            params.push(("limit", l.to_string()));
        }
        if let Some(o) = offset {
            params.push(("offset", o.to_string()));
        }
        let data = self.http.get(ORG_BASE, &params)?;
        extract_items(data)
    }
}
