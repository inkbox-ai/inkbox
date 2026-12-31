//! Computers, hosted-computer observations, admission and model keys.
use crate::{
    error::{InkboxError, Result},
    http::{validate_idempotency_key, HttpTransport, NO_QUERY},
    identities::{ExecutionMode, Unset},
    organization_domains::path_segment,
};
use base64::Engine;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::{
    collections::BTreeMap,
    sync::Arc,
    time::{Duration, Instant},
};

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum ComputerHarness {
    Codex,
    Hermes,
    #[serde(rename = "claude_code")]
    ClaudeCode,
    Opencode,
    Deepseek,
    Openclaw,
    Pi,
}
#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum ModelProvider {
    Openai,
    Anthropic,
    Deepseek,
    Openrouter,
    /// Preserve new providers in responses without allowing them in writes.
    #[serde(untagged, skip_serializing)]
    Unknown(String),
}
#[derive(Clone, Debug, Deserialize)]
pub struct HostingRoute {
    pub id: String,
    pub label: String,
    pub model_author: Option<String>,
    pub protocol: String,
    pub funding: Vec<String>,
    pub context_tokens: u64,
    pub output_tokens: u64,
}
#[derive(Clone, Debug, Deserialize)]
pub struct HostingProviderCapability {
    pub id: ModelProvider,
    pub models: Vec<String>,
    /// Default with this provider's organization key.
    pub default_model: Option<String>,
    #[serde(default)]
    pub routes: Vec<HostingRoute>,
    pub funding: Vec<String>,
}
#[derive(Clone, Debug, Deserialize)]
pub struct HostingCapability {
    pub harness: ComputerHarness,
    pub available: bool,
    pub shape_ids: Vec<String>,
    /// Only true permits cross-provider Chat overrides with credits.
    #[serde(default)]
    pub scoped_model_operations: bool,
    pub providers: Vec<HostingProviderCapability>,
    pub image: Option<String>,
    /// Default with Inkbox credits.
    pub default_model: Option<String>,
}
#[derive(Clone, Debug, Deserialize)]
pub struct HostingCapabilities {
    pub version: u32,
    pub items: Vec<HostingCapability>,
    pub catalog_revision: Option<String>,
    pub execution_mode: Option<ExecutionMode>,
}
#[derive(Clone, Copy, Debug)]
pub enum HostingTarget<'a> {
    Machine(&'a str),
    Identity(&'a str),
}
#[derive(Clone, Debug, Serialize)]
pub struct HostingAdmission {
    pub harness: ComputerHarness,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub tier: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub shape_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub credential_binding_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub default_model: Option<String>,
}
#[derive(Clone, Debug, Deserialize)]
pub struct ModelKey {
    pub id: String,
    pub name: String,
    pub provider: ModelProvider,
    pub display_suffix: Option<String>,
    pub version: u64,
    pub revoked: bool,
    pub created_at: Option<String>,
    pub updated_at: Option<String>,
}
#[derive(Serialize)]
pub struct ModelKeyInput {
    pub provider: ModelProvider,
    pub name: String,
    pub api_key: String,
}
#[derive(Clone, Debug, Deserialize)]
pub struct ModelKeyChange {
    pub id: String,
    pub version: u64,
    pub revoked: bool,
}
#[derive(Clone, Debug, Deserialize)]
pub struct ComputerSoftware {
    pub harness_version: Option<String>,
    pub harness_release: Option<String>,
    pub os: Option<String>,
    pub os_version: Option<String>,
    pub model_gateway: Option<String>,
}
#[derive(Clone, Debug, Deserialize)]
pub struct ComputerTemplate {
    pub id: String,
    pub total_disk_bytes: u64,
    pub requested_free_bytes: u64,
    pub harness: Option<ComputerHarness>,
    pub software: ComputerSoftware,
    pub capabilities: Vec<String>,
    pub compatible_shape_ids: Option<Vec<String>>,
}
#[derive(Clone, Debug, Deserialize)]
pub struct HostedTemplateDefaults {
    pub codex: Option<ComputerTemplate>,
    pub hermes: Option<ComputerTemplate>,
    pub claude_code: Option<ComputerTemplate>,
    pub opencode: Option<ComputerTemplate>,
    pub deepseek: Option<ComputerTemplate>,
    pub openclaw: Option<ComputerTemplate>,
    pub pi: Option<ComputerTemplate>,
}
#[derive(Clone, Debug, Deserialize)]
pub struct ComputerTemplates {
    pub items: Vec<ComputerTemplate>,
    pub hosted_defaults: HostedTemplateDefaults,
}

#[derive(Clone, Debug, Deserialize)]
pub struct ComputerShape {
    pub id: String,
    pub vcpus: u32,
    pub memory_mib: u64,
    pub architecture: String,
    pub available: bool,
}
#[derive(Clone, Debug, Deserialize)]
pub struct ComputerShapes {
    pub version: u32,
    pub items: Vec<ComputerShape>,
}

#[derive(Clone, Debug, Deserialize)]
pub struct MetricSummary {
    pub unit: String,
    pub average: Option<f64>,
    pub maximum: Option<f64>,
    pub samples: u64,
    pub last_sample_at: Option<String>,
}
#[derive(Clone, Debug, Deserialize)]
pub struct UsagePoint {
    pub at: String,
    pub values: BTreeMap<String, MetricSummary>,
}
#[derive(Clone, Debug, Deserialize)]
pub struct UsageHistory {
    pub machine_id: String,
    pub source: String,
    pub from: String,
    pub to: String,
    pub resolution_seconds: u32,
    pub sample_interval_seconds: u32,
    pub missing_intervals: String,
    pub items: Vec<UsagePoint>,
}
#[derive(Clone, Debug, Deserialize)]
pub struct Conversation {
    pub id: String,
    pub label: String,
}
#[derive(Clone, Debug, Deserialize)]
pub struct ConversationList {
    pub machine_id: String,
    pub status: String,
    pub conversations: Vec<Conversation>,
    pub truncated: Option<bool>,
}
#[derive(Clone, Debug, Deserialize)]
pub struct ConversationMessage {
    pub id: String,
    pub role: String,
    pub text: String,
    pub truncated: bool,
}
#[derive(Clone, Debug, Deserialize)]
pub struct ConversationHistory {
    pub machine_id: String,
    pub status: String,
    pub session_id: Option<String>,
    #[serde(default)]
    pub messages: Vec<ConversationMessage>,
    pub next_before: Option<String>,
}
#[derive(Clone, Debug, Deserialize)]
pub struct SessionRun {
    pub id: String,
    pub state: String,
    pub terminal: bool,
    pub created_at: String,
}

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq, Eq)]
pub struct ComputerPortSetting {
    pub port: u16,
    pub public: bool,
}
#[derive(Clone, Debug, Deserialize)]
pub struct ComputerPort {
    pub port: u16,
    pub public: bool,
    /// Returned once, when this update made the port private or issued its token.
    #[serde(default)]
    pub token: Option<String>,
}
#[derive(Clone, Debug, Deserialize)]
pub struct Computer {
    pub id: String,
    pub organization_id: String,
    /// The agent identity that owns the computer.
    #[serde(default)]
    pub identity_id: Option<String>,
    #[serde(default)]
    pub template_id: Option<String>,
    pub name: String,
    pub tier: String,
    pub vcpus: u32,
    pub memory_mib: u64,
    pub disk_bytes: u64,
    pub disk_generation: Option<String>,
    pub desired: String,
    pub observed: String,
    pub version: i64,
    pub sleep_mode: String,
    pub idle_timeout_seconds: u32,
    pub last_activity_at: String,
    #[serde(default)]
    pub default_port: Option<u16>,
    #[serde(default)]
    pub ports: Vec<ComputerPortSetting>,
    #[serde(default)]
    pub ports_version: i64,
    #[serde(default)]
    pub software: Option<Value>,
    /// Set on a quarantined fork once it is ready to activate.
    #[serde(default)]
    pub activation_generation: Option<String>,
}
#[derive(Clone, Debug, Deserialize)]
pub struct ComputerCreated {
    pub machine: Computer,
    pub operation_id: String,
}
#[derive(Clone, Debug, Deserialize)]
pub struct ComputerExecSummary {
    pub id: String,
    pub started_at: String,
    pub state: String,
    pub command_sha256: Option<String>,
}
#[derive(Clone, Debug, Deserialize)]
pub struct ComputerExecPage {
    pub items: Vec<ComputerExecSummary>,
    pub next_cursor: Option<String>,
}
#[derive(Clone, Debug, Deserialize)]
pub struct ComputerExecStatus {
    pub id: String,
    pub machine_id: String,
    pub terminal: bool,
    pub receipt: Option<Value>,
}
#[derive(Clone, Debug, Deserialize)]
pub struct ComputerExecEvent {
    pub seq: u64,
    pub event: Value,
}
#[derive(Clone, Debug, Deserialize)]
pub struct ComputerExecSnapshot {
    pub events: Vec<ComputerExecEvent>,
    pub terminal: bool,
    pub receipt: Option<Value>,
    pub more_output: bool,
    pub next_cursor: u64,
}
#[derive(Clone, Debug, Serialize)]
pub struct ComputerFileTransfer {
    pub transfer_id: String,
    pub path: String,
    pub disk_generation: String,
}
impl ComputerFileTransfer {
    fn chunk_path(&self, id: &str) -> String {
        format!(
            "{}/files/transfers/{}",
            machine_path(id),
            path_segment(&self.transfer_id)
        )
    }
    fn query(&self, offset: u64) -> Vec<(&'static str, String)> {
        vec![
            ("path", self.path.clone()),
            ("disk_generation", self.disk_generation.clone()),
            ("offset", offset.to_string()),
        ]
    }
}
#[derive(Clone, Debug, Deserialize)]
pub struct ComputerFileInfo {
    pub version: String,
    pub size_bytes: u64,
}
#[derive(Clone, Debug, Deserialize)]
pub struct ComputerOperationStarted {
    pub operation_id: String,
}
#[derive(Clone, Debug, Deserialize)]
pub struct ComputerOperation {
    pub response: Option<Value>,
    pub id: String,
    pub machine_id: String,
    pub kind: String,
    /// `queued`, `dispatching`, `succeeded`, `failed` or `outcome_unknown`.
    pub state: String,
    pub error_code: Option<String>,
    pub created_at: String,
    pub updated_at: String,
}
#[derive(Clone, Debug, Deserialize)]
pub struct ComputerUpdated {
    pub id: String,
    pub version: i64,
    pub ports_version: i64,
    pub default_port: Option<u16>,
    pub ports: Vec<ComputerPort>,
}
#[derive(Clone, Debug)]
pub struct ComputerExecResult {
    pub id: String,
    /// `exited`, `cancelled`, `timed_out`, `failed` or `outcome_unknown`.
    pub state: String,
    pub exit_code: Option<i32>,
    pub signal: Option<i32>,
    pub stdout: String,
    pub stderr: String,
    pub stdout_truncated: bool,
    pub stderr_truncated: bool,
}
#[derive(Clone, Debug, Deserialize)]
pub struct ComputerSnapshot {
    pub id: String,
    pub source_machine_id: String,
    pub consistency: String,
    pub state: String,
    pub created_at: String,
}
#[derive(Clone, Debug, Deserialize)]
pub struct ComputerSnapshotStarted {
    pub operation_id: String,
    pub version: i64,
    pub snapshot_id: String,
}
#[derive(Clone, Debug, Deserialize)]
pub struct ComputerActivationStarted {
    pub operation_id: String,
    pub version: i64,
}
#[derive(Clone, Debug, Deserialize)]
pub struct ComputerFork {
    pub workflow_id: String,
    pub machine_id: String,
    pub operation_id: String,
}

/// A new computer. An agent key creates for itself and may omit
/// `identity_id`; an organization key must name the owning agent.
#[derive(Clone, Debug, Serialize)]
pub struct ComputerCreate {
    pub name: String,
    pub template_id: String,
    pub shape_id: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub identity_id: Option<String>,
}

/// A name change needs `expected_version`; a port change needs
/// `expected_ports_version`. `default_port: Unset::Value(None)` clears it.
#[derive(Clone, Debug, Default, Serialize)]
pub struct ComputerUpdate {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub expected_version: Option<i64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub name: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub expected_ports_version: Option<i64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub ports: Option<Vec<ComputerPortSetting>>,
    #[serde(
        skip_serializing_if = "Unset::is_omit",
        serialize_with = "serialize_port"
    )]
    pub default_port: Unset<u16>,
}
fn serialize_port<S: serde::Serializer>(
    value: &Unset<u16>,
    serializer: S,
) -> std::result::Result<S::Ok, S::Error> {
    match value {
        Unset::Omit | Unset::Value(None) => serializer.serialize_none(),
        Unset::Value(Some(port)) => serializer.serialize_u16(*port),
    }
}

/// A command for [`ComputersResource::exec`]. Output beyond
/// `output_limit_bytes` per stream is truncated.
#[derive(Clone, Debug)]
pub struct ComputerExec {
    /// The first item is an absolute path.
    pub argv: Vec<String>,
    pub cwd: String,
    pub env: BTreeMap<String, String>,
    pub timeout_seconds: u64,
    pub output_limit_bytes: u32,
}
impl ComputerExec {
    /// Run `command` through `/bin/sh -c`.
    pub fn shell(command: impl Into<String>) -> Self {
        Self::argv(vec!["/bin/sh".into(), "-c".into(), command.into()])
    }
    pub fn argv(argv: Vec<String>) -> Self {
        Self {
            argv,
            cwd: "/".into(),
            env: BTreeMap::new(),
            timeout_seconds: 300,
            output_limit_bytes: 1_048_576,
        }
    }
}

const POLL: Duration = Duration::from_secs(1);
const SETTLED: [&str; 3] = ["succeeded", "failed", "outcome_unknown"];

fn key_header(key: Option<&str>) -> Result<String> {
    let key = key.map_or_else(|| uuid::Uuid::new_v4().to_string(), str::to_owned);
    validate_idempotency_key(&key)?;
    Ok(key)
}

fn machine_path(id: &str) -> String {
    format!("/computers/machines/{}", path_segment(id))
}

fn decode(chunk: &Value) -> Vec<u8> {
    chunk["data_base64"]
        .as_str()
        .and_then(|data| base64::engine::general_purpose::STANDARD.decode(data).ok())
        .unwrap_or_default()
}

fn sse_events(body: &str) -> Result<Vec<Value>> {
    let mut events = Vec::new();
    for frame in body.replace("\r\n", "\n").split("\n\n") {
        let data: Vec<&str> = frame
            .lines()
            .filter_map(|line| line.strip_prefix("data:"))
            .map(|part| part.strip_prefix(' ').unwrap_or(part))
            .collect();
        if !data.is_empty() {
            events.push(serde_json::from_str(&data.join("\n"))?);
        }
    }
    Ok(events)
}

pub struct ComputersResource {
    http: Arc<HttpTransport>,
}
impl ComputersResource {
    pub(crate) fn new(http: Arc<HttpTransport>) -> Self {
        Self { http }
    }
    /// Read current hosted defaults without reserving capacity.
    pub fn templates(&self) -> Result<ComputerTemplates> {
        Ok(serde_json::from_value(self.http.get(
            "/computers/templates",
            &[
                ("include_all_harnesses", "true".into()),
                ("include_pi", "true".into()),
            ],
        )?)?)
    }
    /// Read supported allocations without reserving capacity.
    pub fn shapes(&self) -> Result<ComputerShapes> {
        Ok(serde_json::from_value(
            self.http.get("/computers/shapes", NO_QUERY)?,
        )?)
    }
    pub fn hosting_capabilities(&self) -> Result<HostingCapabilities> {
        self.hosting_capabilities_for(ExecutionMode::Persistent, None)
    }
    /// Discover creation defaults or the choices for one existing agent.
    pub fn hosting_capabilities_for(
        &self,
        mode: ExecutionMode,
        target: Option<HostingTarget<'_>>,
    ) -> Result<HostingCapabilities> {
        let mode = match mode {
            ExecutionMode::Persistent => "persistent",
            ExecutionMode::Ephemeral => "ephemeral",
        };
        let mut query = vec![
            ("include_pi", "true".into()),
            ("version", "2".into()),
            ("execution_mode", mode.into()),
        ];
        match target {
            Some(HostingTarget::Machine(id)) => query.push(("machine_id", id.into())),
            Some(HostingTarget::Identity(id)) => query.push(("identity_id", id.into())),
            None => {}
        }
        Ok(serde_json::from_value(
            self.http.get("/computers/hosting/capabilities", &query)?,
        )?)
    }
    /// Check the selected configuration without reserving capacity.
    pub fn hosting_admission(&self, input: &HostingAdmission) -> Result<bool> {
        self.hosting_admission_with_revision(input, None)
    }
    /// Check the same catalog revision used to select the model.
    pub fn hosting_admission_with_revision(
        &self,
        input: &HostingAdmission,
        catalog_revision: Option<&str>,
    ) -> Result<bool> {
        if let Some(model) = &input.default_model {
            crate::identities::hosting::validate_model(model)?;
        }
        #[derive(Deserialize)]
        struct Response {
            allowed: bool,
        }
        let mut body = serde_json::to_value(input)?;
        if let Some(revision) = catalog_revision {
            body["catalog_revision"] = revision.into();
        }
        let response: Response = serde_json::from_value(self.http.post(
            "/computers/hosting/admission",
            Some(&body),
            NO_QUERY,
        )?)?;
        Ok(response.allowed)
    }
    pub fn model_keys(&self) -> Result<Vec<ModelKey>> {
        #[derive(Deserialize)]
        struct Response {
            items: Vec<ModelKey>,
        }
        let response: Response = serde_json::from_value(
            self.http
                .get("/computers/secret-bindings", &[("version", "2".into())])?,
        )?;
        Ok(response.items)
    }
    pub fn model_key(&self, id: &str) -> Result<ModelKey> {
        Ok(serde_json::from_value(self.http.get(
            &format!("/computers/secret-bindings/{}", path_segment(id)),
            &[("version", "2".into())],
        )?)?)
    }
    pub fn create_model_key(
        &self,
        input: &ModelKeyInput,
        idempotency_key: &str,
    ) -> Result<ModelKey> {
        validate_idempotency_key(idempotency_key)?;
        let body = serde_json::to_value(input)?;
        Ok(serde_json::from_value(self.http.post_with_headers(
            "/computers/secret-bindings",
            Some(&body),
            NO_QUERY,
            &[("Idempotency-Key", idempotency_key)],
        )?)?)
    }
    pub fn rotate_model_key(
        &self,
        id: &str,
        input: &ModelKeyInput,
        expected_version: u64,
    ) -> Result<ModelKeyChange> {
        let mut body = serde_json::to_value(input)?;
        body["expected_version"] = expected_version.into();
        Ok(serde_json::from_value(self.http.put(
            &format!("/computers/secret-bindings/{}", path_segment(id)),
            &body,
        )?)?)
    }
    pub fn revoke_model_key(&self, id: &str) -> Result<ModelKeyChange> {
        Ok(serde_json::from_value(self.http.delete_with_response(
            &format!("/computers/secret-bindings/{}", path_segment(id)),
        )?)?)
    }
    pub fn usage_history(&self, machine: &str, window: &str) -> Result<UsageHistory> {
        Ok(serde_json::from_value(self.http.get(
            &format!(
                "/computers/machines/{}/usage/history",
                path_segment(machine)
            ),
            &[("window", window.to_owned())],
        )?)?)
    }
    pub fn conversations(&self, machine: &str) -> Result<ConversationList> {
        Ok(serde_json::from_value(self.http.get(
            &format!(
                "/computers/machines/{}/conversations",
                path_segment(machine)
            ),
            NO_QUERY,
        )?)?)
    }
    pub fn conversation(
        &self,
        machine: &str,
        session: &str,
        before: Option<&str>,
    ) -> Result<ConversationHistory> {
        let mut query = vec![("session_id", session.to_owned())];
        if let Some(value) = before {
            query.push(("before", value.to_owned()));
        }
        Ok(serde_json::from_value(self.http.get(
            &format!(
                "/computers/machines/{}/conversations",
                path_segment(machine)
            ),
            &query,
        )?)?)
    }
    pub fn session_runs(&self, session: &str) -> Result<Vec<SessionRun>> {
        #[derive(Deserialize)]
        struct Page {
            items: Vec<SessionRun>,
        }
        let page: Page = serde_json::from_value(self.http.get(
            &format!("/computers/sessions/{}/runs", path_segment(session)),
            NO_QUERY,
        )?)?;
        Ok(page.items)
    }
    /// Create a computer owned by an agent. It counts against the
    /// organization's computer limit. A paused owner agent returns 409
    /// `identity_paused`. The computer is created stopped: once
    /// `observed` is `stopped`, call `start` before `exec` or file calls.
    pub fn create(
        &self,
        input: &ComputerCreate,
        idempotency_key: Option<&str>,
    ) -> Result<ComputerCreated> {
        self.create_with_expected_disk_bytes(input, None, idempotency_key)
    }
    pub fn create_with_expected_disk_bytes(
        &self,
        input: &ComputerCreate,
        expected_disk_bytes: Option<u64>,
        idempotency_key: Option<&str>,
    ) -> Result<ComputerCreated> {
        let mut body = json!(input);
        if let Some(bytes) = expected_disk_bytes {
            body["expected_disk_bytes"] = json!(bytes);
        }
        let key = key_header(idempotency_key)?;
        Ok(serde_json::from_value(self.http.post_with_headers(
            "/computers/machines",
            Some(&body),
            NO_QUERY,
            &[("Idempotency-Key", &key)],
        )?)?)
    }
    /// List computers visible to the caller, ordered by ID; pass the last ID as `after`.
    pub fn list(&self, after: Option<&str>, limit: Option<u32>) -> Result<Vec<Computer>> {
        #[derive(Deserialize)]
        struct Page {
            items: Vec<Computer>,
        }
        let mut query = Vec::new();
        if let Some(after) = after {
            query.push(("after", after.to_owned()));
        }
        query.push(("limit", limit.unwrap_or(50).to_string()));
        let page: Page = serde_json::from_value(self.http.get("/computers/machines", &query)?)?;
        Ok(page.items)
    }
    pub fn get(&self, id: &str) -> Result<Computer> {
        Ok(serde_json::from_value(
            self.http.get(&machine_path(id), NO_QUERY)?,
        )?)
    }
    /// Rename a computer or set its ports. Private ports return their new token once.
    pub fn update(&self, id: &str, input: &ComputerUpdate) -> Result<ComputerUpdated> {
        Ok(serde_json::from_value(
            self.http.patch(&machine_path(id), input)?,
        )?)
    }
    pub fn start(
        &self,
        id: &str,
        idempotency_key: Option<&str>,
    ) -> Result<ComputerOperationStarted> {
        self.action(id, "start", idempotency_key)
    }
    pub fn stop(
        &self,
        id: &str,
        idempotency_key: Option<&str>,
    ) -> Result<ComputerOperationStarted> {
        self.action(id, "stop", idempotency_key)
    }
    fn action(
        &self,
        id: &str,
        action: &str,
        idempotency_key: Option<&str>,
    ) -> Result<ComputerOperationStarted> {
        let key = key_header(idempotency_key)?;
        Ok(serde_json::from_value(self.http.post_with_headers(
            &format!("{}/actions/{action}", machine_path(id)),
            Some(&json!({})),
            NO_QUERY,
            &[("Idempotency-Key", &key)],
        )?)?)
    }
    /// Delete a computer and its disk. A hosted agent's computer returns 409
    /// `hosted_computer`; remove hosting instead.
    pub fn delete(
        &self,
        id: &str,
        idempotency_key: Option<&str>,
    ) -> Result<ComputerOperationStarted> {
        let key = key_header(idempotency_key)?;
        Ok(serde_json::from_value(
            self.http.delete_with_response_and_headers(
                &machine_path(id),
                &[("Idempotency-Key", &key)],
            )?,
        )?)
    }
    pub fn delete_if_unchanged(
        &self,
        id: &str,
        expected_version: i64,
        expected_disk_generation: &str,
        idempotency_key: Option<&str>,
    ) -> Result<ComputerOperationStarted> {
        let key = key_header(idempotency_key)?;
        Ok(serde_json::from_value(
            self.http.delete_with_response_params_and_headers(
                &machine_path(id),
                &[
                    ("expected_version", expected_version.to_string()),
                    (
                        "expected_disk_generation",
                        expected_disk_generation.to_owned(),
                    ),
                ],
                &[("Idempotency-Key", &key)],
            )?,
        )?)
    }
    pub fn list_execs(
        &self,
        id: &str,
        after: Option<&str>,
        limit: Option<u32>,
    ) -> Result<ComputerExecPage> {
        let mut query = vec![("limit", limit.unwrap_or(50).to_string())];
        if let Some(after) = after {
            query.push(("after", after.to_owned()));
        }
        Ok(serde_json::from_value(
            self.http
                .get(&format!("{}/execs", machine_path(id)), &query)?,
        )?)
    }
    pub fn get_exec(&self, exec_id: &str) -> Result<ComputerExecStatus> {
        Ok(serde_json::from_value(self.http.get(
            &format!("/computers/execs/{}", path_segment(exec_id)),
            NO_QUERY,
        )?)?)
    }
    /// Read available events without waiting for the command to finish.
    pub fn exec_events(&self, exec_id: &str, after: u64) -> Result<ComputerExecSnapshot> {
        Ok(serde_json::from_value(self.http.get(
            &format!("/computers/execs/{}/events", path_segment(exec_id)),
            &[("snapshot", "true".into()), ("after", after.to_string())],
        )?)?)
    }
    /// Request cancellation. Check get_exec for the final outcome.
    pub fn cancel_exec(&self, exec_id: &str) -> Result<ComputerOperationStarted> {
        Ok(serde_json::from_value(self.http.post::<Value>(
            &format!("/computers/execs/{}/cancel", path_segment(exec_id)),
            None,
            NO_QUERY,
        )?)?)
    }
    pub fn operation(&self, id: &str) -> Result<ComputerOperation> {
        Ok(serde_json::from_value(self.http.get(
            &format!("/computers/operations/{}", path_segment(id)),
            NO_QUERY,
        )?)?)
    }
    fn settle(&self, id: &str, deadline: Instant) -> Result<ComputerOperation> {
        loop {
            let operation = self.operation(id)?;
            if SETTLED.contains(&operation.state.as_str()) {
                return Ok(operation);
            }
            if Instant::now() > deadline {
                return Err(InkboxError::Timeout(format!(
                    "operation {id} did not finish"
                )));
            }
            std::thread::sleep(POLL);
        }
    }
    /// Run a command on a running computer and wait for it to finish. Output beyond the
    /// limit, or output that could not be read in full, is marked truncated.
    /// `outcome_unknown` means the command may have run.
    pub fn exec(
        &self,
        id: &str,
        input: &ComputerExec,
        idempotency_key: Option<&str>,
    ) -> Result<ComputerExecResult> {
        #[derive(Deserialize)]
        struct Started {
            id: String,
            operation_id: String,
        }
        let key = key_header(idempotency_key)?;
        let spec = json!({
            "argv": input.argv,
            "env": input.env,
            "cwd": input.cwd,
            "timeout_ms": input.timeout_seconds * 1000,
            "output_limit_bytes": input.output_limit_bytes,
        });
        let started: Started = serde_json::from_value(self.http.post_with_headers(
            &format!("{}/execs", machine_path(id)),
            Some(&spec),
            NO_QUERY,
            &[("Idempotency-Key", &key)],
        )?)?;
        let mut result = ComputerExecResult {
            id: started.id.clone(),
            state: "outcome_unknown".into(),
            exit_code: None,
            signal: None,
            stdout: String::new(),
            stderr: String::new(),
            stdout_truncated: false,
            stderr_truncated: false,
        };
        let deadline = Instant::now() + Duration::from_secs(input.timeout_seconds + 60);
        let operation = self.settle(&started.operation_id, deadline)?;
        if operation.state != "succeeded" {
            // An uncertain dispatch may still have run the command.
            if operation.state == "failed"
                && operation.error_code.as_deref() != Some("outcome_unknown")
            {
                result.state = "failed".into();
            }
            return Ok(result);
        }
        let exec_path = format!("/computers/execs/{}", path_segment(&started.id));
        let receipt = loop {
            let current = self.http.get(&exec_path, NO_QUERY)?;
            if current["terminal"] == Value::Bool(true) {
                break current["receipt"].clone();
            }
            if Instant::now() > deadline {
                return Err(InkboxError::Timeout(format!(
                    "exec {} did not finish",
                    started.id
                )));
            }
            std::thread::sleep(POLL);
        };
        let want_out = receipt["stdout_bytes"].as_u64().unwrap_or(0) as usize;
        let want_err = receipt["stderr_bytes"].as_u64().unwrap_or(0) as usize;
        let (mut stdout, mut stderr) = (Vec::new(), Vec::new());
        // The event stream can end early; reread it a bounded number of times.
        for _ in 0..3 {
            let body = self
                .http
                .event_stream(&format!("{exec_path}/events"), None)?
                .text()?;
            stdout.clear();
            stderr.clear();
            for event in sse_events(&body)? {
                stdout.extend(decode(&event["stdout"]));
                stderr.extend(decode(&event["stderr"]));
            }
            if stdout.len() >= want_out && stderr.len() >= want_err {
                break;
            }
        }
        if let Some(state) = receipt["state"].as_str() {
            result.state = state.into();
        }
        result.exit_code = receipt["exit_code"].as_i64().map(|v| v as i32);
        result.signal = receipt["signal"].as_i64().map(|v| v as i32);
        result.stdout_truncated =
            receipt["stdout_truncated"].as_bool().unwrap_or(false) || stdout.len() < want_out;
        result.stderr_truncated =
            receipt["stderr_truncated"].as_bool().unwrap_or(false) || stderr.len() < want_err;
        result.stdout = String::from_utf8_lossy(&stdout).into_owned();
        result.stderr = String::from_utf8_lossy(&stderr).into_owned();
        Ok(result)
    }
    /// Read a whole file from a running computer.
    pub fn read_file(&self, id: &str, path: &str) -> Result<Vec<u8>> {
        let mut data = Vec::new();
        let mut offset = 0u64;
        loop {
            let (chunk, headers) = self.http.get_raw(
                &format!("{}/files", machine_path(id)),
                "application/octet-stream",
                &[
                    ("path", path.to_owned()),
                    ("offset", offset.to_string()),
                    ("max_bytes", "5000000".into()),
                ],
            )?;
            let header = |name: &str| {
                headers
                    .get(name)
                    .and_then(|value| value.to_str().ok())
                    .map(str::to_owned)
            };
            let empty = chunk.is_empty();
            data.extend(chunk);
            if empty || header("x-eof").as_deref() == Some("true") {
                return Ok(data);
            }
            offset = header("x-next-offset")
                .and_then(|value| value.parse().ok())
                .ok_or_else(|| InkboxError::InvalidArgument("missing x-next-offset".into()))?;
        }
    }
    /// Write up to 5 MB to an absolute path on a running computer and wait
    /// for the write to settle. `mode` defaults to `0o600`.
    pub fn write_file(
        &self,
        id: &str,
        path: &str,
        content: Vec<u8>,
        mode: Option<u32>,
        idempotency_key: Option<&str>,
    ) -> Result<ComputerOperation> {
        let key = key_header(idempotency_key)?;
        let started: ComputerOperationStarted = serde_json::from_value(self.http.put_bytes(
            &format!("{}/files", machine_path(id)),
            content,
            &[
                ("path", path.to_owned()),
                ("mode", mode.unwrap_or(0o600).to_string()),
            ],
            &[("Idempotency-Key", &key)],
        )?)?;
        self.settle(
            &started.operation_id,
            Instant::now() + Duration::from_secs(120),
        )
    }
    /// Reuse the transfer ID and returned version for reads or deletion.
    pub fn inspect_file(&self, id: &str, file: &ComputerFileTransfer) -> Result<ComputerFileInfo> {
        let mut body = json!(file);
        body["action"] = json!("inspect");
        Ok(serde_json::from_value(self.http.post(
            &format!("{}/files/transfers", machine_path(id)),
            Some(&body),
            NO_QUERY,
        )?)?)
    }
    pub fn abort_file_transfer(&self, id: &str, file: &ComputerFileTransfer) -> Result<bool> {
        #[derive(Deserialize)]
        struct Abort {
            aborted: bool,
        }
        let mut body = json!(file);
        body["action"] = json!("abort");
        let result: Abort = serde_json::from_value(self.http.post(
            &format!("{}/files/transfers", machine_path(id)),
            Some(&body),
            NO_QUERY,
        )?)?;
        Ok(result.aborted)
    }
    pub fn read_file_chunk(
        &self,
        id: &str,
        file: &ComputerFileTransfer,
        version: &str,
        offset: u64,
    ) -> Result<Vec<u8>> {
        let mut query = file.query(offset);
        query.push(("version", version.to_owned()));
        self.http
            .get_bytes(&file.chunk_path(id), "application/octet-stream", &query)
    }
    /// Returns the next offset for staging.
    pub fn write_file_chunk(
        &self,
        id: &str,
        file: &ComputerFileTransfer,
        offset: u64,
        content: Vec<u8>,
    ) -> Result<u64> {
        #[derive(Deserialize)]
        struct Staged {
            next_offset: u64,
        }
        let result: Staged = serde_json::from_value(self.http.put_bytes(
            &file.chunk_path(id),
            content,
            &file.query(offset),
            &[],
        )?)?;
        Ok(result.next_offset)
    }
    /// Publish staged bytes only if the destination does not exist.
    pub fn publish_file(
        &self,
        id: &str,
        file: &ComputerFileTransfer,
        size_bytes: u64,
        sha256: &str,
        idempotency_key: Option<&str>,
    ) -> Result<ComputerOperationStarted> {
        let key = key_header(idempotency_key)?;
        let mut body = json!(file);
        body["action"] = json!("publish");
        body["size_bytes"] = json!(size_bytes);
        body["sha256"] = json!(sha256);
        Ok(serde_json::from_value(self.http.post_with_headers(
            &format!("{}/files/transfers", machine_path(id)),
            Some(&body),
            NO_QUERY,
            &[("Idempotency-Key", &key)],
        )?)?)
    }
    pub fn delete_file(
        &self,
        id: &str,
        file: &ComputerFileTransfer,
        version: &str,
        idempotency_key: Option<&str>,
    ) -> Result<ComputerOperationStarted> {
        let key = key_header(idempotency_key)?;
        let mut body = json!(file);
        body["version"] = json!(version);
        Ok(serde_json::from_value(self.http.delete_json(
            &format!("{}/files", machine_path(id)),
            &body,
            &[("Idempotency-Key", &key)],
        )?)?)
    }
    /// Recover a disputed file with its deletion details and a new idempotency key.
    pub fn restore_file(
        &self,
        id: &str,
        file: &ComputerFileTransfer,
        version: &str,
        idempotency_key: Option<&str>,
    ) -> Result<ComputerOperationStarted> {
        let key = key_header(idempotency_key)?;
        let mut body = json!(file);
        body["action"] = json!("restore");
        body["version"] = json!(version);
        Ok(serde_json::from_value(self.http.post_with_headers(
            &format!("{}/files/transfers", machine_path(id)),
            Some(&body),
            NO_QUERY,
            &[("Idempotency-Key", &key)],
        )?)?)
    }
    pub fn snapshots(&self, id: &str) -> Result<Vec<ComputerSnapshot>> {
        #[derive(Deserialize)]
        struct Page {
            items: Vec<ComputerSnapshot>,
        }
        let page: Page = serde_json::from_value(
            self.http
                .get(&format!("{}/snapshots", machine_path(id)), NO_QUERY)?,
        )?;
        Ok(page.items)
    }
    /// Snapshot a stopped or sleeping computer's disk; it is usable once its state is `ready`.
    pub fn create_snapshot(
        &self,
        id: &str,
        expected_version: i64,
        idempotency_key: Option<&str>,
    ) -> Result<ComputerSnapshotStarted> {
        let key = key_header(idempotency_key)?;
        Ok(serde_json::from_value(self.http.post_with_headers(
            &format!("{}/snapshots", machine_path(id)),
            Some(&json!({ "expected_version": expected_version })),
            NO_QUERY,
            &[("Idempotency-Key", &key)],
        )?)?)
    }
    /// Create a new computer from a ready snapshot, owned by the same agent.
    /// It counts against the organization's computer limit and starts
    /// quarantined: poll `get` until `activation_generation` is set, then
    /// `activate` it. Hosted agents' computers return 409 `hosted_computer`.
    pub fn fork(
        &self,
        id: &str,
        snapshot_id: &str,
        name: &str,
        expected_version: i64,
        idempotency_key: Option<&str>,
    ) -> Result<ComputerFork> {
        let key = key_header(idempotency_key)?;
        Ok(serde_json::from_value(self.http.post_with_headers(
            &format!("{}/forks", machine_path(id)),
            Some(&json!({
                "snapshot_id": snapshot_id,
                "destination_name": name,
                "expected_version": expected_version,
            })),
            NO_QUERY,
            &[("Idempotency-Key", &key)],
        )?)?)
    }
    /// Activate a quarantined fork; it stays stopped until started. Pass its
    /// `activation_generation` and `version`. Files the source held, including
    /// any secrets, are copied as they were.
    pub fn activate(
        &self,
        id: &str,
        generation: &str,
        expected_version: i64,
        idempotency_key: Option<&str>,
    ) -> Result<ComputerActivationStarted> {
        let key = key_header(idempotency_key)?;
        Ok(serde_json::from_value(self.http.post_with_headers(
            &format!("{}/actions/activate", machine_path(id)),
            Some(&json!({
                "expected_version": expected_version,
                "generation": generation,
                "acknowledge_copied_secrets": true,
            })),
            NO_QUERY,
            &[("Idempotency-Key", &key)],
        )?)?)
    }
}
