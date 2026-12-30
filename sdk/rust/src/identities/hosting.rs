//! Hosted-agent configuration. Removal preserves the identity and its channels.
use super::types::Unset;
use serde::{Deserialize, Serialize};

/// The event or task message whose hosted delivery should be refreshed.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum HostedConversationSource<'a> {
    Event {
        event_id: &'a str,
    },
    TaskMessage {
        task_id: &'a str,
        message_id: &'a str,
    },
}

/// The limit that blocked setup when `last_error` is `hosting_quota_exceeded`.
#[derive(Clone, Debug, Deserialize, PartialEq, Eq)]
pub struct HostingQuotaBlocker {
    pub resource: String,
    pub usage: u64,
    pub limit: u64,
}

#[derive(Clone, Copy, Debug, Default, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum ExecutionMode {
    #[default]
    Persistent,
    Ephemeral,
}

pub(crate) fn validate_model(model: &str) -> crate::error::Result<()> {
    if !(1..=64).contains(&model.len())
        || !model
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b"._-".contains(&b))
    {
        return Err(crate::InkboxError::InvalidArgument(
            "Expected a model ID of 1 to 64 ASCII letters, digits, dots, underscores or hyphens"
                .into(),
        ));
    }
    Ok(())
}

pub(crate) fn valid_ids(ids: &[String]) -> bool {
    ids.iter()
        .all(|id| !id.is_empty() && id.trim() == id && !id.contains(char::is_control))
        && ids.iter().collect::<std::collections::HashSet<_>>().len() == ids.len()
}

#[derive(Clone, Debug, Deserialize)]
pub struct HostingExecutionTool {
    pub name: String,
    pub status: String,
}

#[derive(Clone, Debug, Deserialize)]
pub struct HostingExecution {
    pub id: String,
    pub trigger: String,
    pub state: String,
    pub created_at: String,
    pub finished_at: Option<String>,
    pub duration_ms: Option<u64>,
    pub queue_ms: Option<u64>,
    pub reason: Option<String>,
    pub tools: Vec<HostingExecutionTool>,
    pub mail_message_id: Option<String>,
}

#[derive(Clone, Debug, Deserialize)]
pub struct HostingExecutionPage {
    pub items: Vec<HostingExecution>,
    pub next_before: Option<String>,
    pub temporary_vcpu_seconds_24h: Option<u64>,
}

#[derive(Clone, Debug, Deserialize)]
pub struct HostingConfiguration {
    #[serde(default)]
    pub execution_mode: ExecutionMode,
    #[serde(default)]
    pub ephemeral_available: bool,
    #[serde(default)]
    pub ephemeral_trigger_events: Vec<String>,
    #[serde(default)]
    pub ephemeral_mcp_server_ids: Vec<String>,
    pub mode: String,
    pub identity_id: String,
    pub machine_id: Option<String>,
    pub harness: Option<String>,
    #[serde(default = "default_model")]
    pub default_model: String,
    pub tier: Option<String>,
    pub shape_id: Option<String>,
    pub state: String,
    pub generation: u64,
    pub applied_generation: u64,
    pub instructions: String,
    pub trigger_events: Vec<String>,
    #[serde(default)]
    pub default_trigger_events: Vec<String>,
    pub follow_defaults: bool,
    pub credential_binding_id: Option<String>,
    pub idle_timeout_seconds: u32,
    #[serde(default = "default_idle_stop")]
    pub idle_stop_enabled: bool,
    pub last_error: Option<String>,
    #[serde(default)]
    pub quota_blocker: Option<HostingQuotaBlocker>,
    pub updated_at: Option<String>,
    /// The agent's public URL.
    #[serde(default)]
    pub url: Option<String>,
    /// How Inkbox events reach the agent: `internal`, or `tunnel` over the identity's tunnel.
    #[serde(default = "default_delivery")]
    pub delivery: String,
}

/// Agent URL, default port and per-port access.
#[derive(Clone, Debug, Deserialize)]
pub struct HostingPorts {
    #[serde(default)]
    pub url: Option<String>,
    #[serde(default)]
    pub default_port: Option<u16>,
    #[serde(default)]
    pub ports: Vec<HostingPort>,
    #[serde(default)]
    pub version: u64,
}

#[derive(Clone, Debug, Deserialize)]
pub struct HostingPort {
    pub port: u16,
    pub public: bool,
    #[serde(default)]
    pub url: Option<String>,
    /// `url` with a `?_token=` access token; keep private.
    #[serde(default)]
    pub token_url: Option<String>,
}

#[derive(Clone, Debug, Serialize)]
pub struct HostingPortSetting {
    pub port: u16,
    pub public: bool,
}

/// Partial update; omitted fields are unchanged. `Unset::Value(None)` clears the default port.
#[derive(Clone, Debug, Serialize)]
pub struct HostingPortsUpdate {
    /// The `version` you read; a stale one gets 409 `stale_version`.
    pub version: u64,
    #[serde(
        skip_serializing_if = "Unset::is_omit",
        serialize_with = "serialize_port"
    )]
    pub default_port: Unset<u16>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub ports: Option<Vec<HostingPortSetting>>,
}

/// Generation-checked partial command. Omitted settings are preserved;
/// enabled defaults to activate/retry, false removes hosting. Only the credential
/// binding accepts explicit null. Empty events disable triggers; the reset
/// shortcuts restore event/instruction defaults.
#[derive(Clone, Debug, Default, Serialize)]
pub struct HostingUpdate {
    pub expected_generation: u64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub execution_mode: Option<ExecutionMode>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub ephemeral_mcp_server_ids: Option<Vec<String>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub reviewed_mcp_versions: Option<std::collections::BTreeMap<String, u64>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub enabled: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub harness: Option<String>,
    /// Default for messages and events. Each scheduled run uses the saved default when it starts.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub default_model: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub catalog_revision: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    /// Legacy `medium` label; it does not set the allocation (use `shape_id`).
    pub tier: Option<String>,
    /// Initial allocation; resize existing computers through the workspace.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub shape_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub instructions: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub trigger_events: Option<Vec<String>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub follow_defaults: Option<bool>,
    #[serde(
        skip_serializing_if = "Unset::is_omit",
        serialize_with = "serialize_binding"
    )]
    /// `Unset::Value(None)` selects model usage billed by Inkbox.
    pub credential_binding_id: Unset<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    /// Accepted values: 60, 180, 300, 900, 1800 or 3600 seconds. New agents default to 60.
    pub idle_timeout_seconds: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    /// `Some(false)` keeps the agent always on; `Some(true)` stops it when idle.
    pub idle_stop_enabled: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub reset_instructions: Option<bool>,
}

fn serialize_port<S: serde::Serializer>(
    value: &Unset<u16>,
    serializer: S,
) -> Result<S::Ok, S::Error> {
    match value {
        Unset::Omit | Unset::Value(None) => serializer.serialize_none(),
        Unset::Value(Some(port)) => serializer.serialize_u16(*port),
    }
}

fn serialize_binding<S: serde::Serializer>(
    value: &Unset<String>,
    serializer: S,
) -> Result<S::Ok, S::Error> {
    match value {
        Unset::Omit | Unset::Value(None) => serializer.serialize_none(),
        Unset::Value(Some(value)) => serializer.serialize_str(value),
    }
}

#[derive(Clone, Debug, Deserialize)]
pub struct HostingDelivery {
    pub id: String,
    pub event: String,
    pub state: String,
    pub attempts: u32,
    pub received_at: String,
    pub last_error: Option<String>,
    pub retryable: bool,
}

#[derive(Clone, Debug, Deserialize)]
pub struct HostingDeliveries {
    pub items: Vec<HostingDelivery>,
}

fn default_idle_stop() -> bool {
    true
}

fn default_delivery() -> String {
    "tunnel".into()
}

fn default_model() -> String {
    "gpt-6.1-terra".into()
}
