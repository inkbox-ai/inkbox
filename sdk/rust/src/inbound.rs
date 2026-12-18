//! Inbound sources for hosted agents. Each source has a public URL that
//! accepts requests from an external service, optionally verifies the
//! sender's signature, and delivers each request to the agent as an
//! `inbound.received` event.

use std::collections::HashMap;
use std::sync::Arc;

use base64::engine::general_purpose::STANDARD as BASE64;
use base64::Engine;
use serde::{Deserialize, Serialize};
use serde_json::{json, Map, Value};

use crate::error::Result;
use crate::http::{HttpTransport, NO_QUERY};
use crate::identities::types::Unset;
use crate::identities::ExecutionGrant;
use crate::organization_domains::path_segment;

/// Signature settings to verify the sender (HMAC). Unset fields take the server defaults.
///
/// `format`: `whole` (the header value is the signature), `prefix` (the value after
/// `format_value`, for example `sha256=`) or `list` (every item under key `format_value`
/// in a list such as `t=1,v1=ab` or `v1,ab v1,cd`; any match passes).
/// `signed_content` is a template of what was signed and must contain `{body}`; it may also
/// use `{timestamp}`, `{header:Name}` and fixed text. `secret_encoding` `base64` decodes the
/// secret first, ignoring a leading `whsec_`. `timestamp_from` is `header` (header
/// `timestamp_value`) or `list` (key `timestamp_value` in the signature header);
/// `max_age_seconds` rejects requests whose timestamp is further from now.
#[derive(Clone, Debug, Default, Serialize)]
pub struct InboundSignatureInput {
    pub secret: String,
    pub header: String,
    /// `text` or `base64`.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub secret_encoding: Option<String>,
    /// `whole`, `prefix` or `list`.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub format: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub format_value: Option<String>,
    /// `sha256`, `sha1` or `sha512`.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub algorithm: Option<String>,
    /// `hex` or `base64`.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub encoding: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub signed_content: Option<String>,
    /// `none`, `header` or `list`.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub timestamp_from: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub timestamp_value: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub max_age_seconds: Option<u32>,
}

impl InboundSignatureInput {
    pub fn new(secret: impl Into<String>, header: impl Into<String>) -> Self {
        Self {
            secret: secret.into(),
            header: header.into(),
            ..Default::default()
        }
    }
}

/// Signature settings as returned; the secret is never returned.
#[derive(Clone, Debug, Deserialize)]
pub struct InboundSignature {
    pub secret_encoding: String,
    pub header: String,
    pub format: String,
    #[serde(default)]
    pub format_value: Option<String>,
    pub algorithm: String,
    pub encoding: String,
    pub signed_content: String,
    pub timestamp_from: String,
    #[serde(default)]
    pub timestamp_value: Option<String>,
    #[serde(default)]
    pub max_age_seconds: Option<u32>,
}

/// What a sample request is checked against.
#[derive(Clone, Copy, Debug)]
pub enum InboundSignatureCheckTarget<'a> {
    Settings(&'a InboundSignatureInput),
    Source(&'a str),
}

#[derive(Clone, Debug, PartialEq, Eq, Deserialize)]
pub struct InboundSignatureCheck {
    pub verified: bool,
    #[serde(default)]
    pub reason: Option<String>,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "lowercase")]
pub enum InboundHandler {
    Agent {
        #[serde(default, skip_serializing_if = "Option::is_none")]
        instructions: Option<String>,
    },
    Script {
        command: String,
    },
}

/// The external request as received. Hop-by-hop, cookie and authorization headers are removed.
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct InboundRequest {
    pub method: String,
    #[serde(default)]
    pub query: HashMap<String, String>,
    #[serde(default)]
    pub headers: HashMap<String, String>,
    pub content_type: Option<String>,
    pub body: String,
    /// `utf8` or `base64`.
    pub body_encoding: String,
}

#[derive(Clone, Debug, Deserialize)]
pub struct InboundSource {
    pub execution_grant: Option<ExecutionGrant>,
    pub resolved_addresses: Option<Vec<String>>,
    pub id: String,
    pub name: String,
    pub url: String,
    #[serde(default)]
    pub signature: Option<InboundSignature>,
    pub handler: InboundHandler,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Clone, Debug, Deserialize)]
pub struct InboundEvent {
    pub id: String,
    pub source_id: String,
    pub received_at: String,
    /// `pending`, `delivered` or `failed`.
    pub status: String,
    pub attempts: u32,
    #[serde(default)]
    pub last_error: Option<String>,
    pub signature_verified: bool,
    #[serde(default)]
    pub content_type: Option<String>,
    pub size_bytes: u64,
    /// Only returned by `get_event`.
    #[serde(default)]
    pub request: Option<InboundRequest>,
}

#[derive(Clone, Debug, Deserialize)]
pub struct InboundEventPage {
    pub events: Vec<InboundEvent>,
    #[serde(default)]
    pub next_cursor: Option<String>,
}

/// Partial source update. Omitted fields are unchanged; `signature: Unset::Value(None)` removes verification.
#[derive(Clone, Debug, Default)]
pub struct InboundSourceUpdate {
    pub execution_grant: Option<ExecutionGrant>,
    pub name: Option<String>,
    pub handler: Option<InboundHandler>,
    pub signature: Unset<InboundSignatureInput>,
}

/// Manage an identity's inbound sources and events. The identity must be hosted.
pub struct InboundResource {
    http: Arc<HttpTransport>,
}

impl InboundResource {
    pub(crate) fn new(http: Arc<HttpTransport>) -> Self {
        Self { http }
    }

    fn path(handle: &str, parts: &[&str]) -> String {
        let mut path = format!("/{}/inbound", path_segment(handle));
        for part in parts {
            path.push('/');
            path.push_str(&path_segment(part));
        }
        path
    }

    pub fn create_source(
        &self,
        handle: &str,
        name: &str,
        handler: &InboundHandler,
        signature: Option<&InboundSignatureInput>,
    ) -> Result<InboundSource> {
        self.create_source_with_grant(handle, name, handler, signature, None)
    }

    pub fn create_source_with_grant(
        &self,
        handle: &str,
        name: &str,
        handler: &InboundHandler,
        signature: Option<&InboundSignatureInput>,
        grant: Option<&ExecutionGrant>,
    ) -> Result<InboundSource> {
        let mut body = json!({ "name": name, "signature": signature, "handler": handler });
        if let Some(grant) = grant {
            grant.validate()?;
            body["execution_grant"] = serde_json::to_value(grant)?;
        }
        Ok(serde_json::from_value(self.http.post(
            &Self::path(handle, &[]),
            Some(&body),
            NO_QUERY,
        )?)?)
    }

    pub fn list_sources(&self, handle: &str) -> Result<Vec<InboundSource>> {
        #[derive(Deserialize)]
        struct Sources {
            sources: Vec<InboundSource>,
        }
        let data: Sources =
            serde_json::from_value(self.http.get(&Self::path(handle, &[]), NO_QUERY)?)?;
        Ok(data.sources)
    }

    pub fn get_source(&self, handle: &str, source_id: &str) -> Result<InboundSource> {
        Ok(serde_json::from_value(
            self.http.get(&Self::path(handle, &[source_id]), NO_QUERY)?,
        )?)
    }

    pub fn update_source(
        &self,
        handle: &str,
        source_id: &str,
        update: &InboundSourceUpdate,
    ) -> Result<InboundSource> {
        let mut body = Map::new();
        if let Some(grant) = &update.execution_grant {
            grant.validate()?;
            body.insert("execution_grant".into(), serde_json::to_value(grant)?);
        }
        if let Some(name) = &update.name {
            body.insert("name".into(), json!(name));
        }
        if let Some(handler) = &update.handler {
            body.insert("handler".into(), serde_json::to_value(handler)?);
        }
        if let Unset::Value(signature) = &update.signature {
            body.insert("signature".into(), serde_json::to_value(signature)?);
        }
        Ok(serde_json::from_value(self.http.patch(
            &Self::path(handle, &[source_id]),
            &Value::Object(body),
        )?)?)
    }

    pub fn delete_source(&self, handle: &str, source_id: &str) -> Result<()> {
        self.http.delete(&Self::path(handle, &[source_id]))
    }

    /// Issue a new URL; the previous URL stops accepting requests.
    pub fn rotate_source(&self, handle: &str, source_id: &str) -> Result<InboundSource> {
        Ok(serde_json::from_value(self.http.post::<Value>(
            &Self::path(handle, &[source_id, "rotate"]),
            None,
            NO_QUERY,
        )?)?)
    }

    /// Check a sample request against signature settings or a saved source's; nothing is stored.
    /// A body that is not UTF-8 is sent base64-encoded.
    pub fn check_signature(
        &self,
        handle: &str,
        target: InboundSignatureCheckTarget<'_>,
        headers: &HashMap<String, String>,
        body: &[u8],
    ) -> Result<InboundSignatureCheck> {
        let mut request = match std::str::from_utf8(body) {
            Ok(text) => json!({ "headers": headers, "body": text }),
            Err(_) => {
                json!({ "headers": headers, "body": BASE64.encode(body), "body_encoding": "base64" })
            }
        };
        match target {
            InboundSignatureCheckTarget::Settings(signature) => {
                request["signature"] = serde_json::to_value(signature)?
            }
            InboundSignatureCheckTarget::Source(source_id) => {
                request["source_id"] = json!(source_id)
            }
        }
        Ok(serde_json::from_value(self.http.post(
            &Self::path(handle, &["signature-check"]),
            Some(&request),
            NO_QUERY,
        )?)?)
    }

    pub fn list_events(
        &self,
        handle: &str,
        source_id: &str,
        limit: Option<u32>,
        cursor: Option<&str>,
    ) -> Result<InboundEventPage> {
        let mut query = Vec::new();
        if let Some(limit) = limit {
            query.push(("limit", limit.to_string()));
        }
        if let Some(cursor) = cursor {
            query.push(("cursor", cursor.to_owned()));
        }
        Ok(serde_json::from_value(self.http.get(
            &Self::path(handle, &[source_id, "events"]),
            &query,
        )?)?)
    }

    /// Includes the received `request`.
    pub fn get_event(&self, handle: &str, source_id: &str, event_id: &str) -> Result<InboundEvent> {
        Ok(serde_json::from_value(self.http.get(
            &Self::path(handle, &[source_id, "events", event_id]),
            NO_QUERY,
        )?)?)
    }

    /// Deliver the event to the agent again.
    pub fn replay_event(
        &self,
        handle: &str,
        source_id: &str,
        event_id: &str,
    ) -> Result<InboundEvent> {
        Ok(serde_json::from_value(self.http.post::<Value>(
            &Self::path(handle, &[source_id, "events", event_id, "replay"]),
            None,
            NO_QUERY,
        )?)?)
    }

    /// Report that the agent could not process a delivery. Requires the identity's own API key.
    ///
    /// `delivery_id` is the `delivery_id` of the `inbound.received` payload. The server answers
    /// 409 `stale_delivery` when the event has since been delivered again.
    pub fn report_inbound_event_result(
        &self,
        handle: &str,
        source_id: &str,
        event_id: &str,
        error: &str,
        delivery_id: &str,
    ) -> Result<()> {
        self.http.post(
            &Self::path(handle, &[source_id, "events", event_id, "result"]),
            Some(&json!({ "status": "failed", "error": error, "delivery_id": delivery_id })),
            NO_QUERY,
        )?;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use httpmock::prelude::*;
    use serde_json::json;

    use super::*;
    use crate::client::Inkbox;

    fn client(server: &MockServer) -> std::sync::Arc<Inkbox> {
        Inkbox::builder("test-key")
            .base_url(server.base_url())
            .build()
            .unwrap()
    }

    fn source_json() -> Value {
        json!({
            "id": "inbsrc_1", "name": "payments", "url": "https://agent.example.test/inbound/token",
            "signature": {
                "secret_encoding": "text", "header": "x-signature", "format": "prefix", "format_value": "sha256=",
                "algorithm": "sha256", "encoding": "hex", "signed_content": "{body}", "timestamp_from": "none",
                "timestamp_value": null, "max_age_seconds": null
            },
            "handler": {"type": "script", "command": "./run.sh"},
            "created_at": "2026-01-01T00:00:00Z", "updated_at": "2026-01-01T00:00:00Z"
        })
    }

    fn event_json() -> Value {
        json!({
            "id": "inbev_1", "source_id": "inbsrc_1", "received_at": "2026-01-01T00:00:00Z",
            "status": "failed", "attempts": 2, "last_error": "timeout", "signature_verified": true,
            "content_type": "application/json", "size_bytes": 2
        })
    }

    #[test]
    fn manages_sources() {
        let server = MockServer::start();
        let base = "/api/v1/identities/agent/inbound";
        let create = server.mock(|when, then| {
            when.method(POST).path(base).json_body(json!({
                "name": "payments",
                "signature": {
                    "secret": "synthetic-secret", "header": "webhook-signature", "secret_encoding": "base64",
                    "format": "list", "format_value": "v1", "encoding": "base64",
                    "signed_content": "{header:webhook-id}.{timestamp}.{body}", "timestamp_from": "header",
                    "timestamp_value": "webhook-timestamp", "max_age_seconds": 300
                },
                "handler": {"type": "agent"}
            }));
            then.status(201).json_body(source_json());
        });
        let list = server.mock(|when, then| {
            when.method(GET).path(base);
            then.status(200)
                .json_body(json!({"sources": [source_json()]}));
        });
        let update = server.mock(|when, then| {
            when.method(httpmock::Method::PATCH)
                .path(format!("{base}/inbsrc_1"))
                .json_body(json!({"name": "renamed", "signature": null}));
            then.status(200).json_body(source_json());
        });
        let rotate = server.mock(|when, then| {
            when.method(POST).path(format!("{base}/inbsrc_1/rotate"));
            then.status(200).json_body(source_json());
        });
        let delete = server.mock(|when, then| {
            when.method(DELETE).path(format!("{base}/inbsrc_1"));
            then.status(204);
        });

        let inbound = client(&server);
        let inbound = inbound.inbound();
        let signature = InboundSignatureInput {
            secret_encoding: Some("base64".into()),
            format: Some("list".into()),
            format_value: Some("v1".into()),
            encoding: Some("base64".into()),
            signed_content: Some("{header:webhook-id}.{timestamp}.{body}".into()),
            timestamp_from: Some("header".into()),
            timestamp_value: Some("webhook-timestamp".into()),
            max_age_seconds: Some(300),
            ..InboundSignatureInput::new("synthetic-secret", "webhook-signature")
        };
        let source = inbound
            .create_source(
                "agent",
                "payments",
                &InboundHandler::Agent { instructions: None },
                Some(&signature),
            )
            .unwrap();
        assert_eq!(
            source.handler,
            InboundHandler::Script {
                command: "./run.sh".into()
            }
        );
        let saved = source.signature.unwrap();
        assert_eq!(
            (saved.format.as_str(), saved.format_value.as_deref()),
            ("prefix", Some("sha256="))
        );
        assert_eq!(inbound.list_sources("agent").unwrap().len(), 1);
        inbound
            .update_source(
                "agent",
                "inbsrc_1",
                &InboundSourceUpdate {
                    name: Some("renamed".into()),
                    signature: Unset::Value(None),
                    ..Default::default()
                },
            )
            .unwrap();
        inbound.rotate_source("agent", "inbsrc_1").unwrap();
        inbound.delete_source("agent", "inbsrc_1").unwrap();
        for mock in [create, list, update, rotate, delete] {
            mock.assert();
        }
    }

    #[test]
    fn creates_and_clears_a_correspondence_grant() {
        let server = MockServer::start();
        let grant = ExecutionGrant {
            contacts: vec!["example".into()],
            addresses: vec![],
            operations: vec![crate::identities::ExecutionOperation::Read],
            reviewed_addresses: Some(vec!["example@example.test".into()]),
        };
        let base = "/api/v1/identities/agent/inbound";
        let reviewed = json!({
            "contacts":["example"], "addresses":[], "operations":["read"],
            "reviewed_addresses":["example@example.test"]
        });
        let create = server.mock(|when, then| {
            when.method(POST).path(base).json_body(json!({
                "name": "job", "handler": {"type":"agent"}, "signature": null, "execution_grant": reviewed
            }));
            let mut response = source_json();
            response["execution_grant"] = json!({"contacts":["example"],"addresses":[],"operations":["read"]});
            then.status(201).json_body(response);
        });
        let conflict = server.mock(|when, then| {
            when.method(httpmock::Method::PATCH)
                .path(format!("{base}/source"))
                .json_body(json!({"execution_grant":reviewed}));
            then.status(409)
                .json_body(json!({"detail":"Contact destinations changed."}));
        });
        let clear = server.mock(|when, then| {
            when.method(httpmock::Method::PATCH)
                .path(format!("{base}/source"))
                .json_body(
                    json!({"execution_grant":{"contacts":[],"addresses":[],"operations":[]}}),
                );
            then.status(200).json_body(source_json());
        });
        let client = client(&server);
        let inbound = client.inbound();
        let source = inbound
            .create_source_with_grant(
                "agent",
                "job",
                &InboundHandler::Agent { instructions: None },
                None,
                Some(&grant),
            )
            .unwrap();
        assert_eq!(source.execution_grant.unwrap().contacts, grant.contacts);
        let update = InboundSourceUpdate {
            execution_grant: Some(grant),
            ..Default::default()
        };
        assert!(matches!(
            inbound.update_source("agent", "source", &update),
            Err(crate::InkboxError::Api {
                status_code: 409,
                ..
            })
        ));
        conflict.assert_hits(1);
        inbound
            .update_source(
                "agent",
                "source",
                &InboundSourceUpdate {
                    execution_grant: Some(ExecutionGrant::default()),
                    ..Default::default()
                },
            )
            .unwrap();
        create.assert();
        clear.assert();
    }

    #[test]
    fn checks_sample_requests() {
        let server = MockServer::start();
        let path = "/api/v1/identities/agent/inbound/signature-check";
        let settings = server.mock(|when, then| {
            when.method(POST).path(path).json_body(json!({
                "headers": {"X-Sig": "00"}, "body": "{}",
                "signature": {"secret": "s", "header": "X-Sig"}
            }));
            then.status(200)
                .json_body(json!({"verified": false, "reason": "Signature does not match"}));
        });
        let source = server.mock(|when, then| {
            when.method(POST).path(path).json_body(json!({
                "headers": {}, "body": "/w==", "body_encoding": "base64", "source_id": "inbsrc_1"
            }));
            then.status(200)
                .json_body(json!({"verified": true, "reason": null}));
        });
        let client = client(&server);
        let inbound = client.inbound();
        let signature = InboundSignatureInput::new("s", "X-Sig");
        let headers = HashMap::from([("X-Sig".to_string(), "00".to_string())]);
        let result = inbound
            .check_signature(
                "agent",
                InboundSignatureCheckTarget::Settings(&signature),
                &headers,
                b"{}",
            )
            .unwrap();
        assert_eq!(result.reason.as_deref(), Some("Signature does not match"));
        assert!(
            inbound
                .check_signature(
                    "agent",
                    InboundSignatureCheckTarget::Source("inbsrc_1"),
                    &HashMap::new(),
                    &[0xff],
                )
                .unwrap()
                .verified
        );
        settings.assert();
        source.assert();
    }

    #[test]
    fn manages_events() {
        let server = MockServer::start();
        let base = "/api/v1/identities/agent/inbound/inbsrc_1/events";
        let list = server.mock(|when, then| {
            when.method(GET)
                .path(base)
                .query_param("limit", "10")
                .query_param("cursor", "c");
            then.status(200)
                .json_body(json!({"events": [event_json()], "next_cursor": null}));
        });
        let mut detail = event_json();
        detail["request"] = json!({
            "method": "POST", "query": {}, "headers": {"content-type": "application/json"},
            "content_type": "application/json", "body": "{}", "body_encoding": "utf8"
        });
        let get = server.mock(|when, then| {
            when.method(GET).path(format!("{base}/inbev_1"));
            then.status(200).json_body(detail);
        });
        let replay = server.mock(|when, then| {
            when.method(POST).path(format!("{base}/inbev_1/replay"));
            then.status(202).json_body(event_json());
        });
        let result = server.mock(|when, then| {
            when.method(POST)
                .path(format!("{base}/inbev_1/result"))
                .json_body(
                    json!({"status": "failed", "error": "exit 1", "delivery_id": "inbdel_1"}),
                );
            then.status(204);
        });

        let client = client(&server);
        let inbound = client.inbound();
        let page = inbound
            .list_events("agent", "inbsrc_1", Some(10), Some("c"))
            .unwrap();
        assert!(page.next_cursor.is_none() && page.events[0].request.is_none());
        let event = inbound.get_event("agent", "inbsrc_1", "inbev_1").unwrap();
        assert_eq!(event.request.unwrap().body_encoding, "utf8");
        assert_eq!(
            inbound
                .replay_event("agent", "inbsrc_1", "inbev_1")
                .unwrap()
                .attempts,
            2
        );
        inbound
            .report_inbound_event_result("agent", "inbsrc_1", "inbev_1", "exit 1", "inbdel_1")
            .unwrap();
        for mock in [list, get, replay, result] {
            mock.assert();
        }
    }

    #[test]
    fn parses_inbound_received_payload() {
        let payload: crate::webhooks::InboundReceivedWebhookPayload =
            serde_json::from_value(json!({
                "id": "evt_1", "event_type": "inbound.received", "timestamp": "2026-01-01T00:00:00Z",
                "data": {
                    "event_id": "inbev_1", "delivery_id": "dlv_1", "received_at": "2026-01-01T00:00:00Z",
                    "source": {"id": "inbsrc_1", "name": "payments", "instructions": null},
                    "handler": {"type": "agent"}, "signature_verified": true,
                    "request": {"method": "POST", "query": {}, "headers": {}, "content_type": null,
                                "body": "AA==", "body_encoding": "base64"}
                }
            }))
            .unwrap();
        assert_eq!(
            payload.data.handler,
            InboundHandler::Agent { instructions: None }
        );
        assert_eq!(payload.data.request.body_encoding, "base64");
        assert_eq!(payload.data.delivery_id, "dlv_1");
    }
}
