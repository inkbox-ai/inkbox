//! Phone number provisioning request bodies.

use httpmock::prelude::*;
use inkbox::Inkbox;
use serde_json::{json, Value};

fn client(server: &MockServer) -> std::sync::Arc<Inkbox> {
    Inkbox::builder("synthetic-test-key")
        .base_url(server.base_url())
        .build()
        .unwrap()
}

fn phone_number(number: &str, state: &str, country: &str) -> Value {
    json!({
        "id": "aaaa1111-0000-0000-0000-000000000001",
        "number": number,
        "type": "local",
        "status": "active",
        "sms_status": "ready",
        "incoming_call_action": "auto_reject",
        "state": state,
        "country": country,
        "created_at": "2026-03-09T00:00:00Z",
        "updated_at": "2026-03-09T00:00:00Z"
    })
}

#[test]
fn provision_omits_country() {
    let server = MockServer::start();
    let provision = server.mock(|when, then| {
        when.method(POST)
            .path("/api/v1/phone/numbers")
            .json_body(json!({"agent_handle": "sales-agent", "type": "local", "state": "NY"}));
        then.status(201)
            .json_body(phone_number("+12125550123", "NY", "US"));
    });

    let number = client(&server)
        .phone_numbers()
        .provision("sales-agent", "local", Some("NY"))
        .unwrap();

    provision.assert();
    assert_eq!(number.country, "US");
}

#[test]
fn provision_with_country_omits_country_when_none() {
    let server = MockServer::start();
    let provision = server.mock(|when, then| {
        when.method(POST)
            .path("/api/v1/phone/numbers")
            .json_body(json!({"agent_handle": "sales-agent", "type": "local"}));
        then.status(201)
            .json_body(phone_number("+12125550123", "NY", "US"));
    });

    client(&server)
        .phone_numbers()
        .provision_with_country("sales-agent", "local", None, None)
        .unwrap();

    provision.assert();
}

#[test]
fn provision_with_country_sends_country_and_province() {
    let server = MockServer::start();
    let provision = server.mock(|when, then| {
        when.method(POST)
            .path("/api/v1/phone/numbers")
            .json_body(json!({
                "agent_handle": "sales-agent",
                "type": "local",
                "state": "ON",
                "country": "CA"
            }));
        then.status(201)
            .json_body(phone_number("+14165550123", "ON", "CA"));
    });

    let number = client(&server)
        .phone_numbers()
        .provision_with_country("sales-agent", "local", Some("ON"), Some("CA"))
        .unwrap();

    provision.assert();
    assert_eq!(number.country, "CA");
    assert_eq!(number.state.as_deref(), Some("ON"));
}
