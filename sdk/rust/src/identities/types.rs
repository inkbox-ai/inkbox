//! Structs/enums mirroring the Inkbox Identities API response models.
//!
//! Faithful port of `inkbox/identities/types.py`. Field names are already
//! snake_case and match the wire JSON, so no serde renames are needed on
//! structs. Timestamps arrive as ISO strings and are kept as `String` (the
//! contract forbids inventing chrono). Optional/absent fields are `Option<T>`
//! with `#[serde(default)]` so older server responses parse cleanly.
//!
//! The shared `FilterMode` / `FilterModeChangeNotice` come from
//! [`crate::mail::types`]; `SmsStatus` from [`crate::phone::types`]; `Tunnel`
//! and `TLSMode` from [`crate::tunnels::types`] (the tunnels domain is ported
//! separately).

use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};
use uuid::Uuid;

use crate::imessage::types::IdentityIMessageNumber;
use crate::mail::types::{FilterMode, FilterModeChangeNotice};
use crate::phone::types::SmsStatus;
use crate::tunnels::types::TunnelSummary;

// ---------------------------------------------------------------------------
// Sentinel ("field omitted" vs explicit `null").
//
// Python uses a single shared `_UNSET = object()` so that identity-based
// `is not _UNSET` checks line up across `client.py`, `agent_identity.py`, and
// `identities/resources/identities.py`. In Rust we model the same three-way
// distinction with the `Unset<T>` enum below (per the porting contract §6):
//
//   * `Unset::Omit`          -> the key is left out of the request body
//   * `Unset::Value(None)`   -> the key is sent as explicit JSON `null`
//   * `Unset::Value(Some(x))`-> the key is sent with value `x`
//
// `Option<Option<T>>` would also work; the named enum reads more clearly at
// the call sites that need to clear a column versus leave it untouched.
// ---------------------------------------------------------------------------

/// Three-state sentinel distinguishing "omit the field" from "send explicit
/// `null`" from "send a value", mirroring the Python `_UNSET` sentinel.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Unset<T> {
    /// Omit the key from the request body entirely (defer to the server).
    Omit,
    /// Send the key. `None` becomes explicit JSON `null` (clears the column).
    Value(Option<T>),
}

// Not derived: `#[derive(Default)]` would add a spurious `T: Default` bound,
// but `Omit` needs none — keep the impl unconstrained over `T`.
#[allow(clippy::derivable_impls)]
impl<T> Default for Unset<T> {
    fn default() -> Self {
        Unset::Omit
    }
}

impl<T> Unset<T> {
    /// True when the field should be omitted from the wire body.
    pub fn is_omit(&self) -> bool {
        matches!(self, Unset::Omit)
    }
}

// ---------------------------------------------------------------------------
// Create-option structs (nested under identity creation).
// ---------------------------------------------------------------------------

/// Optional mailbox payload nested under identity creation.
///
/// # Fields
/// * `email_local_part` (`Option<String>`) - Optional requested local part to
///   use before the sending domain. On the platform domain the server forces
///   it to the agent handle, so this only matters on a custom sending domain.
/// * `sending_domain` (`Unset<String>`) - Optional sending-domain selector by
///   **bare domain name** (not an id). Leave as `Unset::Omit` to inherit the
///   org default; `Unset::Value(None)` forces the platform default; a verified
///   custom-domain name (e.g. `"mail.acme.com"`) binds to it.
#[derive(Debug, Clone)]
pub struct IdentityMailboxCreateOptions {
    pub email_local_part: Option<String>,
    pub sending_domain: Unset<String>,
}

impl Default for IdentityMailboxCreateOptions {
    fn default() -> Self {
        Self {
            email_local_part: None,
            sending_domain: Unset::Omit,
        }
    }
}

impl IdentityMailboxCreateOptions {
    /// Return a JSON object matching the API schema, omitting unset keys.
    pub fn to_wire(&self) -> Value {
        let mut body = Map::new();
        if let Some(local) = &self.email_local_part {
            body.insert("email_local_part".into(), Value::String(local.clone()));
        }
        // `sending_domain` is only emitted when not `Omit`; `Value(None)` sends null.
        if let Unset::Value(domain) = &self.sending_domain {
            body.insert(
                "sending_domain".into(),
                match domain {
                    Some(d) => Value::String(d.clone()),
                    None => Value::Null,
                },
            );
        }
        Value::Object(body)
    }
}

/// Optional nested tunnel spec for identity creation.
///
/// # Fields
/// * `tls_mode` (`Option<String>`) - `"edge"` (default) or `"passthrough"`.
///   Kept as a string to match the wire `.value`; the typed
///   [`crate::tunnels::types::TLSMode`] callers may pass `mode.as_str()`.
#[derive(Debug, Clone, Default)]
pub struct IdentityTunnelCreateOptions {
    pub tls_mode: Option<String>,
}

impl IdentityTunnelCreateOptions {
    /// Return a JSON object matching the API schema, omitting unset keys.
    pub fn to_wire(&self) -> Value {
        let mut body = Map::new();
        if let Some(mode) = &self.tls_mode {
            body.insert("tls_mode".into(), Value::String(mode.clone()));
        }
        Value::Object(body)
    }
}

/// Optional phone-number provisioning payload nested under identity creation.
///
/// # Fields
/// * `r#type` (`String`) - Type of phone number to provision: `"local"`
///   (default for `"US"`/`"CA"`) or `"mobile"` (default for `"GB"`/`"AU"`).
///   When empty (as in [`Default::default`]), `to_wire()` automatically selects
///   `"mobile"` for `"GB"`/`"AU"` and `"local"` otherwise.
/// * `state` (`Option<String>`) - Optional state or province code for US/CA
///   local numbers: a US state by default, or a Canadian province or territory
///   when `country` is `"CA"`. Not used for `"GB"`/`"AU"`.
/// * `country` (`Option<String>`) - Optional country: `"US"` (default),
///   `"CA"`, `"GB"`, or `"AU"`. `None` omits the field.
/// * `incoming_call_action` (`String`) - How to handle inbound calls. Defaults
///   to `"auto_reject"`.
/// * `client_websocket_url` (`Option<String>`) - WebSocket URL for
///   `"auto_accept"` call handling.
/// * `incoming_call_webhook_url` (`Option<String>`) - Webhook URL for
///   `"webhook"` call handling.
/// * `sender_id` (`Option<String>`) - SMS sender for a US local number;
///   `None` uses the organization's default sender.
#[derive(Debug, Clone)]
pub struct IdentityPhoneNumberCreateOptions {
    pub r#type: String,
    pub state: Option<String>,
    pub incoming_call_action: String,
    pub client_websocket_url: Option<String>,
    pub incoming_call_webhook_url: Option<String>,
    pub forwarding_target_type: Option<crate::phone::ForwardingTargetType>,
    pub forwarding_phone_number: Option<String>,
    pub forwarding_sip_uri: Option<String>,
    pub country: Option<String>,
    pub area_code: Option<String>,
    pub sender_id: Option<String>,
}

impl Default for IdentityPhoneNumberCreateOptions {
    fn default() -> Self {
        Self {
            r#type: String::new(),
            state: None,
            incoming_call_action: "auto_reject".to_string(),
            client_websocket_url: None,
            incoming_call_webhook_url: None,
            forwarding_target_type: None,
            forwarding_phone_number: None,
            forwarding_sip_uri: None,
            country: None,
            area_code: None,
            sender_id: None,
        }
    }
}

impl IdentityPhoneNumberCreateOptions {
    /// Return a JSON object matching the API schema, validating the same
    /// invariants the Python `to_wire` raises `ValueError` for.
    pub fn to_wire(&self) -> crate::error::Result<Value> {
        // auto_accept needs a client websocket; webhook needs a webhook URL.
        if self.incoming_call_action == "auto_accept" && self.client_websocket_url.is_none() {
            return Err(crate::error::InkboxError::InvalidArgument(
                "client_websocket_url is required for auto_accept".into(),
            ));
        }
        if self.incoming_call_action == "webhook" && self.incoming_call_webhook_url.is_none() {
            return Err(crate::error::InkboxError::InvalidArgument(
                "incoming_call_webhook_url is required for webhook".into(),
            ));
        }
        if self.incoming_call_action == "forward" && self.forwarding_target_type.is_none() {
            return Err(crate::error::InkboxError::InvalidArgument(
                "forwarding_target_type is required for forward".into(),
            ));
        }
        match self.forwarding_target_type {
            None => {
                if self.forwarding_phone_number.is_some() || self.forwarding_sip_uri.is_some() {
                    return Err(crate::error::InkboxError::InvalidArgument(
                        "forwarding_target_type is required when a forwarding target is set".into(),
                    ));
                }
            }
            Some(crate::phone::ForwardingTargetType::Phone) => {
                if self
                    .forwarding_phone_number
                    .as_deref()
                    .unwrap_or("")
                    .is_empty()
                    || self.forwarding_sip_uri.is_some()
                {
                    return Err(crate::error::InkboxError::InvalidArgument(
                        "phone forwarding requires only forwarding_phone_number".into(),
                    ));
                }
            }
            Some(crate::phone::ForwardingTargetType::Sip) => {
                if self.forwarding_sip_uri.as_deref().unwrap_or("").is_empty()
                    || self.forwarding_phone_number.is_some()
                {
                    return Err(crate::error::InkboxError::InvalidArgument(
                        "SIP forwarding requires only forwarding_sip_uri".into(),
                    ));
                }
            }
        }

        let resolved_type = if self.r#type.is_empty() {
            match self
                .country
                .as_deref()
                .map(str::to_ascii_uppercase)
                .as_deref()
            {
                Some("GB") | Some("AU") => "mobile",
                _ => "local",
            }
        } else {
            self.r#type.as_str()
        };
        let mut body = Map::new();
        body.insert("type".into(), Value::String(resolved_type.to_string()));
        body.insert(
            "incoming_call_action".into(),
            Value::String(self.incoming_call_action.clone()),
        );
        if let Some(state) = &self.state {
            body.insert("state".into(), Value::String(state.clone()));
        }
        if let Some(country) = &self.country {
            body.insert("country".into(), Value::String(country.clone()));
        }
        if let Some(area_code) = &self.area_code {
            body.insert("area_code".into(), Value::String(area_code.clone()));
        }
        if let Some(sender_id) = &self.sender_id {
            body.insert("sender_id".into(), Value::String(sender_id.clone()));
        }
        if let Some(url) = &self.client_websocket_url {
            body.insert("client_websocket_url".into(), Value::String(url.clone()));
        }
        if let Some(url) = &self.incoming_call_webhook_url {
            body.insert(
                "incoming_call_webhook_url".into(),
                Value::String(url.clone()),
            );
        }
        if let Some(target_type) = self.forwarding_target_type {
            body.insert(
                "forwarding_target_type".into(),
                Value::String(target_type.as_str().to_string()),
            );
        }
        if let Some(number) = &self.forwarding_phone_number {
            body.insert(
                "forwarding_phone_number".into(),
                Value::String(number.clone()),
            );
        }
        if let Some(uri) = &self.forwarding_sip_uri {
            body.insert("forwarding_sip_uri".into(), Value::String(uri.clone()));
        }
        Ok(Value::Object(body))
    }
}

/// Vault secret selection on the wire: a single id, a list of ids, or one of
/// the literals `"*"` / `"all"`, mirroring the Python
/// `UUID | str | list[UUID | str] | Literal["*", "all"] | None`.
#[derive(Debug, Clone)]
pub enum VaultSecretIds {
    /// A single secret id (UUID or already-stringified id).
    One(String),
    /// An explicit list of secret ids.
    Many(Vec<String>),
    /// The `"*"` / `"all"` wildcard literals, passed through verbatim.
    Wildcard(String),
}

impl VaultSecretIds {
    /// Render to the JSON shape the server expects (`str` or `list[str]`),
    /// mirroring `vault_secret_ids_to_wire`.
    pub fn to_wire(&self) -> Value {
        match self {
            VaultSecretIds::One(s) => Value::String(s.clone()),
            VaultSecretIds::Wildcard(s) => Value::String(s.clone()),
            VaultSecretIds::Many(v) => Value::Array(v.iter().cloned().map(Value::String).collect()),
        }
    }
}

// ---------------------------------------------------------------------------
// Response models.
// ---------------------------------------------------------------------------

fn default_filter_mode_blacklist() -> FilterMode {
    FilterMode::Blacklist
}

fn default_contact_sharing_enabled() -> bool {
    true
}

/// Who may change an agent's public and inbound URLs.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum UrlManagement {
    /// The agent's own key may change them. The default.
    #[default]
    Agent,
    /// Only an admin API key or a console user may change them.
    OwnerOnly,
}

/// Mailbox channel linked to an agent identity.
///
/// `agent_identity_id` mirrors the same field on [`crate::mail::types::Mailbox`];
/// on the embedded variant it is non-null for live customer mailboxes (1:1
/// invariant) and null only on deleted rows and system mailboxes.
///
/// `sending_domain` is the bare domain the mailbox sends from, derived from
/// `email_address` when the server omits it.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct IdentityMailbox {
    #[serde(default)]
    pub signature_html: Option<String>,
    #[serde(default)]
    pub signature_text: Option<String>,
    #[serde(default)]
    pub signature_enabled: bool,
    pub id: Uuid,
    pub email_address: String,
    /// Defaults to `Blacklist` when the server omits the field.
    #[serde(default = "default_filter_mode_blacklist")]
    pub filter_mode: FilterMode,
    pub created_at: String,
    pub updated_at: String,
    /// Bare domain the mailbox sends from. Server may omit it, in which case it
    /// is derived from the local part of `email_address` (see [`Self::from_value`]).
    #[serde(default)]
    pub sending_domain: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub agent_identity_id: Option<Uuid>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub filter_mode_change_notice: Option<FilterModeChangeNotice>,
}

impl IdentityMailbox {
    /// Backfill `sending_domain` from `email_address` when the server left it
    /// blank, mirroring the Python `_from_dict` partition on `"@"`.
    fn normalize(mut self) -> Self {
        if self.sending_domain.is_empty() {
            if let Some((_, domain)) = self.email_address.split_once('@') {
                self.sending_domain = domain.to_string();
            }
        }
        self
    }

    /// Deserialize from a raw transport value, applying the `sending_domain`
    /// backfill.
    pub(crate) fn from_value(v: Value) -> crate::error::Result<Self> {
        let mailbox: IdentityMailbox = serde_json::from_value(v)?;
        Ok(mailbox.normalize())
    }
}

fn default_sms_status_ready() -> SmsStatus {
    // Older server responses predate `sms_status`; default to READY, matching
    // the Python parser.
    SmsStatus::Ready
}

/// Phone number channel linked to an agent identity.
///
/// `agent_identity_id` mirrors the same field on
/// [`crate::phone::types::PhoneNumber`]; on the embedded variant it always
/// equals the owning identity's ID. SMS-readiness fields (`sms_status`,
/// `sms_error_code`, `sms_error_detail`, `sms_ready_at`) reflect 10DLC / TFV
/// provisioning progress.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct IdentityPhoneNumber {
    pub id: Uuid,
    pub number: String,
    pub r#type: String,
    pub status: String,
    /// Defaults to `ready` when absent (older server responses).
    #[serde(default = "default_sms_status_ready")]
    pub sms_status: SmsStatus,
    pub incoming_call_action: String,
    #[serde(default)]
    pub client_websocket_url: Option<String>,
    #[serde(default)]
    pub incoming_call_webhook_url: Option<String>,
    #[serde(default)]
    pub forwarding_target_type: Option<crate::phone::ForwardingTargetType>,
    #[serde(default)]
    pub forwarding_phone_number: Option<String>,
    #[serde(default)]
    pub forwarding_sip_uri: Option<String>,
    /// Defaults to `blacklist` when absent.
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
    pub activation: Option<crate::phone::types::PhoneNumberActivation>,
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

/// Agent identity returned by list endpoints.
///
/// `imessage_enabled` / `imessage_filter_mode` describe iMessage reachability
/// and filtering. Newer responses also include linked channels and visibility
/// grants; these fields default to empty values for older responses.
///
/// `mail_filter_mode` / `phone_filter_mode` are the whitelist/blacklist modes
/// for this identity's mail and phone contact rules. They live on the identity
/// (set via `identity.update(...)`); the same field on the mailbox /
/// phone-number objects is the deprecated legacy mirror.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AgentIdentitySummary {
    pub id: Uuid,
    pub organization_id: String,
    pub agent_handle: String,
    #[serde(default)]
    pub display_name: Option<String>,
    #[serde(default)]
    pub description: Option<String>,
    #[serde(default)]
    pub email_address: Option<String>,
    pub created_at: String,
    pub updated_at: String,
    /// Defaults to `false` when the server omits the field.
    #[serde(default)]
    pub imessage_enabled: bool,
    /// Whether WhatsApp has been configured, independently of current sending access.
    /// Defaults to `false` when absent from older responses.
    #[serde(default)]
    pub whatsapp_configured: bool,
    /// Whether an attached dedicated iMessage line automatically shares this
    /// identity's name and optional avatar. Defaults to `true` when absent.
    #[serde(default = "default_contact_sharing_enabled")]
    pub contact_sharing_enabled: bool,
    /// Who may change this agent's public and inbound URLs. Defaults to
    /// `agent` when absent.
    #[serde(default)]
    pub url_management: UrlManagement,
    /// Defaults to `blacklist` when absent.
    #[serde(default = "default_filter_mode_blacklist")]
    pub imessage_filter_mode: FilterMode,
    /// Whitelist/blacklist mode for this identity's mail contact rules.
    /// Defaults to `blacklist` when absent.
    #[serde(default = "default_filter_mode_blacklist")]
    pub mail_filter_mode: FilterMode,
    /// Whitelist/blacklist mode for this identity's phone contact rules.
    /// Defaults to `blacklist` when absent.
    #[serde(default = "default_filter_mode_blacklist")]
    pub phone_filter_mode: FilterMode,
    /// Whether this identity has a webhook signing key configured. Status only,
    /// never the secret. Defaults to `false` when the server omits the field.
    #[serde(default)]
    pub signing_key_configured: bool,
    /// When the signing key was created, or `None` if none is configured.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub signing_key_created_at: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub mailbox: Option<IdentityMailbox>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub phone_number: Option<IdentityPhoneNumber>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub imessage_number: Option<IdentityIMessageNumber>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub tunnel: Option<TunnelSummary>,
}

impl AgentIdentitySummary {
    pub(crate) fn from_value(v: Value) -> crate::error::Result<Self> {
        let tunnel = v.get("tunnel").cloned();
        let mut summary: AgentIdentitySummary = serde_json::from_value(v)?;
        if let Some(mailbox) = summary.mailbox.take() {
            summary.mailbox = Some(IdentityMailbox::from_value(serde_json::to_value(mailbox)?)?);
        }
        if let Some(tunnel) = tunnel.filter(|value| !value.is_null()) {
            summary.tunnel = Some(TunnelSummary::from_value(&tunnel)?);
        }
        Ok(summary)
    }
}

/// Agent identity with linked communication channels and tunnel.
///
/// Returned by identity-create and identity-get endpoints. Users normally
/// interact with [`crate::AgentIdentity`] instead. The summary fields are
/// flattened so the wire shape is identical.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AgentIdentityData {
    #[serde(flatten)]
    pub summary: AgentIdentitySummary,
}

impl AgentIdentityData {
    /// Deserialize from a raw transport value, applying the embedded mailbox's
    /// `sending_domain` backfill and tunnel-summary validation.
    pub(crate) fn from_value(v: Value) -> crate::error::Result<Self> {
        Ok(Self {
            summary: AgentIdentitySummary::from_value(v)?,
        })
    }
}

impl std::ops::Deref for AgentIdentityData {
    type Target = AgentIdentitySummary;

    fn deref(&self) -> &Self::Target {
        &self.summary
    }
}

impl std::ops::DerefMut for AgentIdentityData {
    fn deref_mut(&mut self) -> &mut Self::Target {
        &mut self.summary
    }
}

fn default_phone_country() -> String {
    "US".to_owned()
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::{AgentIdentityData, IdentityPhoneNumberCreateOptions};
    use crate::phone::ForwardingTargetType;

    fn identity_with_tunnel(public_host: &str) -> serde_json::Value {
        json!({
            "id": "eeee5555-0000-0000-0000-000000000001",
            "organization_id": "org_test",
            "agent_handle": "sales-agent",
            "display_name": null,
            "description": null,
            "email_address": null,
            "created_at": "2026-03-09T00:00:00Z",
            "updated_at": "2026-03-09T00:00:00Z",
            "mailbox": null,
            "phone_number": null,
            "imessage_number": null,
            "tunnel": {
                "id": "ffff6666-0000-0000-0000-000000000001",
                "tunnel_name": "sales-agent",
                "agent_identity_id": "eeee5555-0000-0000-0000-000000000001",
                "tls_mode": "edge",
                "status": "active",
                "public_host": public_host,
                "zone": "inkboxwire.com",
                "created_at": "2026-03-09T00:00:00Z",
                "updated_at": "2026-03-09T00:00:00Z"
            }
        })
    }

    #[test]
    fn identity_tunnel_uses_summary_validation() {
        let error = AgentIdentityData::from_value(identity_with_tunnel("")).unwrap_err();
        assert!(error.to_string().contains("public_host"));
    }

    #[test]
    fn identity_tunnel_parses_valid_summary() {
        let data =
            AgentIdentityData::from_value(identity_with_tunnel("sales-agent.inkboxwire.com"))
                .unwrap();
        assert_eq!(
            data.tunnel.as_ref().unwrap().public_host,
            "sales-agent.inkboxwire.com"
        );
    }

    #[test]
    fn identity_phone_create_rejects_incoherent_forwarding_targets() {
        let cases = [
            IdentityPhoneNumberCreateOptions {
                incoming_call_action: "forward".into(),
                forwarding_target_type: Some(ForwardingTargetType::Phone),
                ..Default::default()
            },
            IdentityPhoneNumberCreateOptions {
                incoming_call_action: "forward".into(),
                forwarding_target_type: Some(ForwardingTargetType::Sip),
                ..Default::default()
            },
            IdentityPhoneNumberCreateOptions {
                forwarding_phone_number: Some("+14155550100".into()),
                ..Default::default()
            },
            IdentityPhoneNumberCreateOptions {
                incoming_call_action: "forward".into(),
                forwarding_target_type: Some(ForwardingTargetType::Phone),
                forwarding_phone_number: Some("+14155550100".into()),
                forwarding_sip_uri: Some("sip:line@voice.example.com".into()),
                ..Default::default()
            },
        ];

        for options in cases {
            assert!(options.to_wire().is_err());
        }
    }

    #[test]
    fn identity_phone_create_sends_country_and_area_code_only_when_set() {
        let default_wire = IdentityPhoneNumberCreateOptions::default()
            .to_wire()
            .unwrap();
        assert!(default_wire.get("country").is_none());
        assert!(default_wire.get("area_code").is_none());

        let canada = IdentityPhoneNumberCreateOptions {
            state: Some("ON".into()),
            country: Some("CA".into()),
            ..Default::default()
        };
        assert_eq!(
            canada.to_wire().unwrap(),
            json!({
                "type": "local",
                "incoming_call_action": "auto_reject",
                "state": "ON",
                "country": "CA",
            })
        );

        let area_code = IdentityPhoneNumberCreateOptions {
            country: Some("US".into()),
            area_code: Some("415".into()),
            ..Default::default()
        };
        assert_eq!(
            area_code.to_wire().unwrap(),
            json!({
                "type": "local",
                "incoming_call_action": "auto_reject",
                "country": "US",
                "area_code": "415",
            })
        );

        let uk = IdentityPhoneNumberCreateOptions {
            country: Some("GB".into()),
            area_code: Some("740".into()),
            ..Default::default()
        };
        assert_eq!(
            uk.to_wire().unwrap(),
            json!({
                "type": "mobile",
                "incoming_call_action": "auto_reject",
                "country": "GB",
                "area_code": "740",
            })
        );
    }

    #[test]
    fn identity_phone_create_sends_sender_id_only_when_set() {
        let default_wire = IdentityPhoneNumberCreateOptions::default()
            .to_wire()
            .unwrap();
        assert!(default_wire.get("sender_id").is_none());

        let options = IdentityPhoneNumberCreateOptions {
            sender_id: Some("3f6c1b2e-5a4d-4e8f-9b7a-2c1d0e9f8a71".into()),
            ..Default::default()
        };
        assert_eq!(
            options.to_wire().unwrap(),
            json!({
                "type": "local",
                "incoming_call_action": "auto_reject",
                "sender_id": "3f6c1b2e-5a4d-4e8f-9b7a-2c1d0e9f8a71",
            })
        );
    }
}
