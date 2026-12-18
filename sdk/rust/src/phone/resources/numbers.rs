//! Phone number CRUD, provisioning, release, and transcript search.

use std::sync::Arc;

use serde_json::{Map, Value};

use crate::error::Result;
use crate::http::HttpTransport;
use crate::organization_domains::path_segment;
use crate::phone::types::{
    AreaCodeAvailability, FilterMode, ForwardingTargetType, PhoneNumber, PhoneTranscript,
};

const BASE: &str = "/numbers";

pub struct PhoneNumbersResource {
    http: Arc<HttpTransport>,
}

impl PhoneNumbersResource {
    pub fn get_with_options(
        &self,
        phone_number_id: &str,
    ) -> Result<crate::identities::DirectionalChannel<PhoneNumber>> {
        Ok(serde_json::from_value(self.http.get(
            &format!("/numbers/{phone_number_id}"),
            crate::http::NO_QUERY,
        )?)?)
    }

    pub fn list_with_options(
        &self,
    ) -> Result<Vec<crate::identities::DirectionalChannel<PhoneNumber>>> {
        crate::contact_rules::parse_list(self.http.get("/numbers", crate::http::NO_QUERY)?)
    }
    pub fn new(http: Arc<HttpTransport>) -> Self {
        Self { http }
    }

    /// List all phone numbers for your organisation.
    pub fn list(&self) -> Result<Vec<PhoneNumber>> {
        let data = self.http.get(BASE, crate::http::NO_QUERY)?;
        Ok(serde_json::from_value(data)?)
    }

    /// List the phone numbers on one SMS sender (`"inkbox"` for the shared
    /// sender).
    pub fn list_by_sender(&self, sender_id: &str) -> Result<Vec<PhoneNumber>> {
        let params = [("sender_id", sender_id.to_string())];
        let data = self.http.get(BASE, &params)?;
        Ok(serde_json::from_value(data)?)
    }

    /// Get a phone number by ID.
    pub fn get(&self, phone_number_id: &str) -> Result<PhoneNumber> {
        let data = self
            .http
            .get(&format!("{BASE}/{phone_number_id}"), crate::http::NO_QUERY)?;
        Ok(serde_json::from_value(data)?)
    }

    /// Update phone number settings.
    ///
    /// Pass only the fields you want to change; omitted fields (outer `None`)
    /// are left as-is. For the nullable string fields, `Some(None)` sends an
    /// explicit JSON `null` to clear the field, while `Some(Some(v))` sets it —
    /// mirroring the Python `_UNSET` sentinel vs an explicit `None` value.
    ///
    /// # Arguments
    /// * `incoming_call_action` - `"auto_accept"`, `"auto_reject"`,
    ///   `"webhook"`, `"hosted_agent"`, or `"forward"`.
    /// * `client_websocket_url` - WebSocket URL (wss://) for audio bridging.
    /// * `incoming_call_webhook_url` - Webhook URL called for incoming calls when
    ///   action is `"webhook"`.
    /// * `filter_mode` - `whitelist` or `blacklist`. Admin-only on the server;
    ///   agent-scoped keys receive 403. Governs both inbound voice and SMS.
    ///
    /// # Returns
    /// The updated phone number. When `filter_mode` was supplied and actually
    /// changed, `filter_mode_change_notice` is populated.
    pub fn update(
        &self,
        phone_number_id: &str,
        incoming_call_action: Option<Option<&str>>,
        client_websocket_url: Option<Option<&str>>,
        incoming_call_webhook_url: Option<Option<&str>>,
        filter_mode: Option<FilterMode>,
    ) -> Result<PhoneNumber> {
        self.update_with_forwarding(
            phone_number_id,
            incoming_call_action,
            client_websocket_url,
            incoming_call_webhook_url,
            filter_mode,
            None,
            None,
            None,
        )
    }

    #[allow(clippy::too_many_arguments)]
    /// Update phone-number settings, including an optional forwarding target.
    ///
    /// The three forwarding arguments use outer `None` to preserve a saved
    /// field and `Some(None)` to clear it. Clear a target while switching the
    /// incoming-call action away from `forward` in the same request.
    pub fn update_with_forwarding(
        &self,
        phone_number_id: &str,
        incoming_call_action: Option<Option<&str>>,
        client_websocket_url: Option<Option<&str>>,
        incoming_call_webhook_url: Option<Option<&str>>,
        filter_mode: Option<FilterMode>,
        forwarding_target_type: Option<Option<ForwardingTargetType>>,
        forwarding_phone_number: Option<Option<&str>>,
        forwarding_sip_uri: Option<Option<&str>>,
    ) -> Result<PhoneNumber> {
        let mut body = Map::new();
        // Each nullable-string field: outer None omits, Some(None) -> JSON null,
        // Some(Some(v)) -> the value.
        if let Some(v) = incoming_call_action {
            body.insert("incoming_call_action".into(), str_or_null(v));
        }
        if let Some(v) = client_websocket_url {
            body.insert("client_websocket_url".into(), str_or_null(v));
        }
        if let Some(v) = incoming_call_webhook_url {
            body.insert("incoming_call_webhook_url".into(), str_or_null(v));
        }
        if let Some(mode) = filter_mode {
            let mode = match mode {
                FilterMode::Whitelist => "whitelist",
                FilterMode::Blacklist => "blacklist",
            };
            body.insert("filter_mode".into(), mode.into());
        }
        if let Some(value) = forwarding_target_type {
            body.insert(
                "forwarding_target_type".into(),
                value
                    .map(|target| Value::String(target.as_str().to_owned()))
                    .unwrap_or(Value::Null),
            );
        }
        if let Some(value) = forwarding_phone_number {
            body.insert("forwarding_phone_number".into(), str_or_null(value));
        }
        if let Some(value) = forwarding_sip_uri {
            body.insert("forwarding_sip_uri".into(), str_or_null(value));
        }
        let data = self
            .http
            .patch(&format!("{BASE}/{phone_number_id}"), &body)?;
        Ok(serde_json::from_value(data)?)
    }

    /// Provision a new US phone number and link it to an agent identity.
    ///
    /// Use [`provision_with_country`](Self::provision_with_country) to
    /// request a Canadian, UK (`GB`), or Australian (`AU`) number.
    ///
    /// # Arguments
    /// * `agent_handle` - Handle of the agent identity to assign this number to.
    /// * `type_` - Number type to provision. US numbers are `"local"`.
    /// * `state` - US state abbreviation (e.g. `"NY"`) to request a number in
    ///   that state.
    ///
    /// # Returns
    /// The provisioned phone number.
    pub fn provision(
        &self,
        agent_handle: &str,
        type_: &str,
        state: Option<&str>,
    ) -> Result<PhoneNumber> {
        self.provision_with_country(agent_handle, type_, state, None)
    }

    /// Check whether numbers are available in a specific 3-digit area code or mobile prefix.
    ///
    /// # Arguments
    /// * `area_code` - 3-digit area code for `"US"`/`"CA"` (e.g. `"415"`, `"416"`)
    ///   or 3-digit mobile prefix for `"GB"` (`7xx`) / `"AU"` (`4xx`).
    /// * `country` - `"US"` (default when `None`), `"CA"`, `"GB"`, or `"AU"`.
    pub fn check_availability(
        &self,
        area_code: &str,
        country: Option<&str>,
    ) -> Result<AreaCodeAvailability> {
        self.check_availability_with_sender(area_code, country, None)
    }

    /// Check availability for the SMS sender a new number would join.
    ///
    /// Takes the same arguments as
    /// [`check_availability`](Self::check_availability) plus `sender_id`: pass
    /// the value you will give
    /// [`provision_with_sender`](Self::provision_with_sender). `None` uses the
    /// organization's default sender and omits the parameter.
    pub fn check_availability_with_sender(
        &self,
        area_code: &str,
        country: Option<&str>,
        sender_id: Option<&str>,
    ) -> Result<AreaCodeAvailability> {
        let mut params: Vec<(&str, String)> = vec![
            ("area_code", area_code.to_string()),
            ("country", country.unwrap_or("US").to_string()),
        ];
        if let Some(sender_id) = sender_id {
            params.push(("sender_id", sender_id.to_string()));
        }
        let data = self.http.get(&format!("{BASE}/availability"), &params)?;
        Ok(serde_json::from_value(data)?)
    }

    /// Provision a new phone number in a given country and link it to an
    /// agent identity.
    ///
    /// # Arguments
    /// * `agent_handle` - Handle of the agent identity to assign this number to.
    /// * `type_` - Number type to provision: `"local"` (`"US"`/`"CA"`) or
    ///   `"mobile"` (`"GB"`/`"AU"`).
    /// * `state` - State or province code to request a number in: a US state
    ///   (e.g. `"NY"`) by default, or a Canadian province or territory
    ///   (e.g. `"ON"`) when `country` is `"CA"`. Pass `None` for `"GB"`/`"AU"`.
    /// * `country` - `"US"` (default when `None`), `"CA"`, `"GB"`, or `"AU"`.
    ///   UK and Australian mobile numbers require submitted country verification
    ///   in the console and may return `status = "pending"` with `activation`
    ///   details until carrier review completes. `None` omits the field.
    ///
    /// # Returns
    /// The provisioned phone number.
    pub fn provision_with_country(
        &self,
        agent_handle: &str,
        type_: &str,
        state: Option<&str>,
        country: Option<&str>,
    ) -> Result<PhoneNumber> {
        self.provision_with_options(agent_handle, type_, state, country, None)
    }

    /// Provision a new phone number with optional country, state/province, or
    /// 3-digit area code / mobile prefix filter.
    ///
    /// Cannot be combined with `state`.
    pub fn provision_with_options(
        &self,
        agent_handle: &str,
        type_: &str,
        state: Option<&str>,
        country: Option<&str>,
        area_code: Option<&str>,
    ) -> Result<PhoneNumber> {
        self.provision_with_sender(agent_handle, type_, state, country, area_code, None)
    }

    /// Provision a new phone number on an SMS sender.
    ///
    /// Takes the same arguments as
    /// [`provision_with_options`](Self::provision_with_options) plus
    /// `sender_id`, the sender for a US local number (`None` uses the
    /// organization's default sender). A number on a sender that is not
    /// approved yet waits (`sms_error_code = "sender_not_approved"`) and starts
    /// texting once it is. Ignored for numbers other than US
    /// local. Refused with 404 `sms_sender_not_found`, or 409
    /// `sms_sender_incomplete` or `sms_sender_full`.
    pub fn provision_with_sender(
        &self,
        agent_handle: &str,
        type_: &str,
        state: Option<&str>,
        country: Option<&str>,
        area_code: Option<&str>,
        sender_id: Option<&str>,
    ) -> Result<PhoneNumber> {
        let resolved_type = if type_.is_empty() {
            match country.map(|c| c.trim().to_ascii_uppercase()).as_deref() {
                Some("GB") | Some("AU") => "mobile",
                _ => "local",
            }
        } else {
            type_
        };
        let mut body = Map::new();
        body.insert("agent_handle".into(), agent_handle.into());
        body.insert("type".into(), resolved_type.into());
        if let Some(s) = state {
            body.insert("state".into(), s.into());
        }
        if let Some(c) = country {
            body.insert("country".into(), c.into());
        }
        if let Some(ac) = area_code {
            body.insert("area_code".into(), ac.into());
        }
        if let Some(sender) = sender_id {
            body.insert("sender_id".into(), sender.into());
        }
        let data = self.http.post(BASE, Some(&body), crate::http::NO_QUERY)?;
        Ok(serde_json::from_value(data)?)
    }

    /// Move a US local number to another SMS sender. Requires an admin API key.
    ///
    /// A number that has been texting pauses for about 24 hours while
    /// carriers switch it over; `sms_resumes_at` on the result says when
    /// texting resumes. On a target sender that is not approved yet, it
    /// resumes only after the sender is approved and that 24-hour switch-over
    /// is complete; a number that has never been able to text starts once the
    /// sender is approved. Calls are unaffected. Opt-ins and opt-outs stay with
    /// the old sender; nothing is copied to the new one.
    ///
    /// Set `acknowledge_sms_pause` to accept that a number that can text now
    /// pauses: about 24 hours while carriers switch it over, or, on a target
    /// sender that is not approved yet, until it is approved and that 24-hour
    /// switch-over is complete; without it that move is refused with 409
    /// `sms_pause_not_acknowledged`. Other refusals are 409
    /// `sms_sender_move_in_progress`, `sms_sender_full`,
    /// `sms_sender_incomplete` and `sms_sender_not_editable` (numbers other
    /// than US local always use the shared sender). A number that is not yours,
    /// or is released, is refused with 404 `phone_number_not_found`; an unknown
    /// sender with 404 `sms_sender_not_found`.
    pub fn move_to_sender(
        &self,
        phone_number_id: &str,
        sender_id: &str,
        acknowledge_sms_pause: bool,
    ) -> Result<PhoneNumber> {
        let body = serde_json::json!({
            "sender_id": sender_id,
            "acknowledge_sms_pause": acknowledge_sms_pause,
        });
        let data = self.http.put(
            &format!("{BASE}/{}/sender", path_segment(phone_number_id)),
            &body,
        )?;
        Ok(serde_json::from_value(data)?)
    }

    /// Release a phone number.
    pub fn release(&self, phone_number_id: &str) -> Result<()> {
        self.release_with_expected_status(phone_number_id, None)
    }

    /// Release a phone number or cancel a pending international order with an optional status guard (`"pending"` or `"active"`).
    pub fn release_with_expected_status(
        &self,
        phone_number_id: &str,
        expected_status: Option<&str>,
    ) -> Result<()> {
        match expected_status {
            Some(status) => self.http.delete(&format!(
                "{BASE}/{phone_number_id}?expected_status={status}"
            )),
            None => self.http.delete(&format!("{BASE}/{phone_number_id}")),
        }
    }

    /// Full-text search across transcripts for a phone number.
    ///
    /// # Arguments
    /// * `q` - Search query string.
    /// * `party` - Filter by speaker: `"local"` or `"remote"`.
    /// * `limit` - Maximum number of results (1-200).
    pub fn search_transcripts(
        &self,
        phone_number_id: &str,
        q: &str,
        party: Option<&str>,
        limit: i64,
    ) -> Result<Vec<PhoneTranscript>> {
        // Python passes `party=None` through; the transport drops None-valued
        // params, so we only push `party` when present.
        let mut params: Vec<(&str, String)> =
            vec![("q", q.to_string()), ("limit", limit.to_string())];
        if let Some(p) = party {
            params.push(("party", p.to_string()));
        }
        let data = self
            .http
            .get(&format!("{BASE}/{phone_number_id}/search"), &params)?;
        Ok(serde_json::from_value(data)?)
    }
}

/// Map an `Option<&str>` to a JSON string or an explicit JSON `null`.
fn str_or_null(v: Option<&str>) -> Value {
    match v {
        Some(s) => Value::String(s.to_string()),
        None => Value::Null,
    }
}
