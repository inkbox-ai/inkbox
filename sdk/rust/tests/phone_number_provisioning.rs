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

#[test]
fn provision_with_options_sends_area_code() {
    let server = MockServer::start();
    let provision = server.mock(|when, then| {
        when.method(POST)
            .path("/api/v1/phone/numbers")
            .json_body(json!({
                "agent_handle": "sales-agent",
                "type": "local",
                "country": "US",
                "area_code": "415"
            }));
        then.status(201)
            .json_body(phone_number("+14155550123", "CA", "US"));
    });

    let number = client(&server)
        .phone_numbers()
        .provision_with_options("sales-agent", "local", None, Some("US"), Some("415"))
        .unwrap();

    provision.assert();
    assert_eq!(number.number, "+14155550123");
}

#[test]
fn check_availability_queries_endpoint() {
    let server = MockServer::start();
    let availability = server.mock(|when, then| {
        when.method(GET)
            .path("/api/v1/phone/numbers/availability")
            .query_param("area_code", "416")
            .query_param("country", "CA");
        then.status(200).json_body(json!({
            "country": "CA",
            "area_code": "416",
            "available": true
        }));
    });

    let res = client(&server)
        .phone_numbers()
        .check_availability("416", Some("CA"))
        .unwrap();

    availability.assert();
    assert!(res.available);
    assert_eq!(res.area_code, "416");
    assert_eq!(res.country, "CA");
}

#[test]
fn agent_identity_provision_phone_number_with_options_forwards_area_code() {
    let server = MockServer::start();
    let initial_identity = server.mock(|when, then| {
        when.method(GET).path("/api/v1/identities/sales-agent");
        then.status(200).json_body(json!({
            "id": "eeee5555-0000-0000-0000-000000000001",
            "organization_id": "org_test",
            "agent_handle": "sales-agent",
            "display_name": null,
            "description": null,
            "email_address": null,
            "created_at": "2026-03-09T00:00:00Z",
            "updated_at": "2026-03-09T00:00:00Z",
            "mailbox": null,
            "phone_number": phone_number("+14155550123", "CA", "US"),
            "imessage_number": null,
            "tunnel": null
        }));
    });
    let provision = server.mock(|when, then| {
        when.method(POST)
            .path("/api/v1/phone/numbers")
            .json_body(json!({
                "agent_handle": "sales-agent",
                "type": "local",
                "country": "US",
                "area_code": "415"
            }));
        then.status(201)
            .json_body(phone_number("+14155550123", "CA", "US"));
    });

    let ink = client(&server);
    let identity = ink.get_identity("sales-agent").unwrap();
    let phone = identity
        .provision_phone_number_with_options("local", None, Some("US"), Some("415"))
        .unwrap();

    provision.assert();
    assert!(initial_identity.hits() >= 2);
    assert_eq!(phone.number, "+14155550123");
}
