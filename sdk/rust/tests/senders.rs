//! SMS senders, sender fields on numbers, and per-sender opt-ins.

use httpmock::prelude::*;
use inkbox::phone::{SenderKind, SenderNumberSelection, SenderStatus, SHARED_SENDER_ID};
use inkbox::Inkbox;
use serde_json::{json, Value};

fn client(server: &MockServer) -> std::sync::Arc<Inkbox> {
    Inkbox::builder("synthetic-test-key")
        .base_url(server.base_url())
        .build()
        .unwrap()
}

fn shared_sender() -> Value {
    json!({
        "id": "inkbox", "kind": "shared", "name": "Inkbox shared sender",
        "description": "Shared with other Inkbox customers.", "status": "approved",
        "status_reason": null, "is_default": false, "phone_number_count": 3,
        "max_phone_numbers": null, "opt_in_methods": ["keyword"],
        "opt_in_keywords": ["START"], "opt_out_keywords": ["STOP"],
        "business": null, "campaign": null, "created_at": null, "updated_at": null
    })
}

fn registered_sender(status: &str) -> Value {
    json!({
        "id": "4b2001a0-28b1-d22a-dfdc-8619b18694da", "kind": "registered",
        "name": "My Company", "description": null, "status": status,
        "status_reason": null, "is_default": true, "phone_number_count": 5,
        "max_phone_numbers": 49, "opt_in_methods": ["keyword", "api"],
        "opt_in_keywords": ["START"], "opt_out_keywords": ["STOP"],
        "business": {"tcr_brand_id": "BEXAMPL", "status": "PENDING"},
        "campaign": {"campaign_id": "4b3001a1-0000-0000-0000-000000000000",
                     "tcr_campaign_id": "CEXAMPL", "status": "PENDING"},
        "created_at": "2026-10-01T12:00:00Z", "updated_at": "2026-12-01T12:00:00Z"
    })
}

fn phone_number(extra: Value) -> Value {
    let mut number = json!({
        "id": "aaaa1111-0000-0000-0000-000000000001",
        "number": "+12125550123",
        "type": "local",
        "status": "active",
        "sms_status": "ready",
        "incoming_call_action": "auto_reject",
        "created_at": "2026-03-09T00:00:00Z",
        "updated_at": "2026-03-09T00:00:00Z"
    });
    for (key, value) in extra.as_object().unwrap() {
        number[key] = value.clone();
    }
    number
}

fn opt_in() -> Value {
    json!({
        "id": "aaaa1111-0000-0000-0000-000000000020", "organization_id": "org_test",
        "receiver_number": "+15551234567", "status": "opted_in", "source": "api",
        "opted_in_at": "2026-05-15T12:00:00Z", "opted_out_at": null,
        "created_at": "2026-05-15T12:00:00Z", "updated_at": "2026-05-15T12:00:00Z",
        "sender_id": "3f6c1b2e-5a4d-4e8f-9b7a-2c1d0e9f8a71"
    })
}

#[test]
fn list_get_and_set_default() {
    let server = MockServer::start();
    let list = server.mock(|when, then| {
        when.method(GET)
            .path("/api/v1/compliance/senders")
            .query_param("limit", "10");
        then.status(200).json_body(json!([
            shared_sender(),
            registered_sender("action_required")
        ]));
    });
    let get = server.mock(|when, then| {
        when.method(GET)
            .path("/api/v1/compliance/senders/4b2001a0-28b1-d22a-dfdc-8619b18694da");
        let mut detail = registered_sender("future_state");
        detail["business"] = json!({"tcr_brand_id": null, "status": null});
        detail["business_details"] = json!({"displayName": "My Company"});
        detail["campaign_details"] = Value::Null;
        then.status(200).json_body(detail);
    });
    let set_default = server.mock(|when, then| {
        when.method(PUT)
            .path("/api/v1/compliance/senders/default")
            .json_body(json!({"sender_id": "inkbox"}));
        then.status(200).json_body(shared_sender());
    });
    let inkbox = client(&server);

    let senders = inkbox.senders().list(Some(10), None).unwrap();
    let found = inkbox
        .senders()
        .get("4b2001a0-28b1-d22a-dfdc-8619b18694da")
        .unwrap();
    let default = inkbox.senders().set_default(SHARED_SENDER_ID).unwrap();

    list.assert();
    get.assert();
    set_default.assert();
    assert_eq!(senders[0].kind, SenderKind::Shared);
    assert_eq!(senders[0].max_phone_numbers, None);
    assert!(senders[0].business.is_none());
    assert!(senders[1].business_details.is_none());
    assert_eq!(
        senders[1].business.as_ref().unwrap().status.as_deref(),
        Some("PENDING")
    );
    assert_eq!(senders[1].status, SenderStatus::ActionRequired);
    assert_eq!(senders[1].max_phone_numbers, Some(49));
    assert_eq!(
        senders[1]
            .campaign
            .as_ref()
            .unwrap()
            .tcr_campaign_id
            .as_deref(),
        Some("CEXAMPL")
    );
    assert_eq!(found.status, SenderStatus::Unknown("future_state".into()));
    assert_eq!(found.status.as_str(), "future_state");
    assert_eq!(
        serde_json::to_value(&found).unwrap()["status"],
        "future_state"
    );
    let kind: SenderKind = serde_json::from_value(json!("future_kind")).unwrap();
    assert_eq!(kind, SenderKind::Unknown("future_kind".into()));
    assert_eq!(serde_json::to_value(&kind).unwrap(), "future_kind");
    assert_eq!(SenderKind::Registered.as_str(), "registered");
    assert_eq!(found.business.as_ref().unwrap().status, None);
    assert_eq!(
        found.business_details,
        Some(json!({"displayName": "My Company"}))
    );
    assert_eq!(found.campaign_details, None);
    assert_eq!(default.id, "inkbox");
}

#[test]
fn move_numbers_by_ids_and_from_sender() {
    let server = MockServer::start();
    let by_ids = server.mock(|when, then| {
        when.method(POST)
            .path("/api/v1/compliance/senders/8d2e4f60-1c3b-4a5e-b7d9-0f1e2a3b4c5d/numbers")
            .json_body(json!({"acknowledge_sms_pause": false, "phone_number_ids": ["n1", "n2"]}));
        then.status(200).json_body(json!({"results": [
            {"phone_number_id": "n1", "moved": true, "error": null,
             "message": "Texting resumes once the carriers finish moving the number.",
             "sms_resumes_at": "2026-12-02T12:00:00Z"},
            {"phone_number_id": "n2", "moved": false, "error": null, "message": null,
             "sms_resumes_at": null}
        ]}));
    });
    let from_sender = server.mock(|when, then| {
        when.method(POST)
            .path("/api/v1/compliance/senders/inkbox/numbers")
            .json_body(json!({"acknowledge_sms_pause": true, "from_sender_id": "3f6c1b2e-5a4d-4e8f-9b7a-2c1d0e9f8a71"}));
        then.status(200).json_body(json!({"results": []}));
    });
    let both = server.mock(|when, then| {
        when.method(POST)
            .path("/api/v1/compliance/senders/inkbox/numbers")
            .json_body(json!({
                "acknowledge_sms_pause": false,
                "phone_number_ids": ["n1"],
                "from_sender_id": "3f6c1b2e-5a4d-4e8f-9b7a-2c1d0e9f8a71"
            }));
        then.status(200).json_body(json!({"results": [
            {"phone_number_id": "n1", "moved": true, "error": null, "message": null,
             "sms_resumes_at": null}
        ]}));
    });
    let inkbox = client(&server);

    let results = inkbox
        .senders()
        .move_numbers(
            "8d2e4f60-1c3b-4a5e-b7d9-0f1e2a3b4c5d",
            SenderNumberSelection::PhoneNumbers(vec!["n1".into(), "n2".into()]),
            false,
        )
        .unwrap();
    let none = inkbox
        .senders()
        .move_numbers(
            "inkbox",
            SenderNumberSelection::FromSender("3f6c1b2e-5a4d-4e8f-9b7a-2c1d0e9f8a71".into()),
            true,
        )
        .unwrap();

    let narrowed = inkbox
        .senders()
        .move_numbers(
            "inkbox",
            SenderNumberSelection::PhoneNumbersOnSender {
                phone_number_ids: vec!["n1".into()],
                from_sender_id: "3f6c1b2e-5a4d-4e8f-9b7a-2c1d0e9f8a71".into(),
            },
            false,
        )
        .unwrap();

    by_ids.assert();
    from_sender.assert();
    both.assert();
    assert!(results[0].moved);
    assert!(results[0].message.is_some());
    assert!(!results[1].moved);
    assert_eq!(results[1].sms_resumes_at, None);
    assert!(none.is_empty());
    assert!(narrowed[0].moved);
}

#[test]
fn numbers_filter_provision_and_move_by_sender() {
    let server = MockServer::start();
    let list = server.mock(|when, then| {
        when.method(GET)
            .path("/api/v1/phone/numbers")
            .query_param("sender_id", "3f6c1b2e-5a4d-4e8f-9b7a-2c1d0e9f8a71");
        then.status(200).json_body(json!([phone_number(json!({
            "sms_status": "pending", "sms_error_code": "sender_not_approved",
            "sender_id": "3f6c1b2e-5a4d-4e8f-9b7a-2c1d0e9f8a71", "sender_status": "in_review"
        }))]));
    });
    let provision = server.mock(|when, then| {
        when.method(POST)
            .path("/api/v1/phone/numbers")
            .json_body(json!({
                "agent_handle": "sales-agent", "type": "local", "sender_id": "3f6c1b2e-5a4d-4e8f-9b7a-2c1d0e9f8a71"
            }));
        then.status(201)
            .json_body(phone_number(json!({"sender_id": "3f6c1b2e-5a4d-4e8f-9b7a-2c1d0e9f8a71"})));
    });
    let move_number = server.mock(|when, then| {
        when.method(PUT)
            .path("/api/v1/phone/numbers/aaaa1111-0000-0000-0000-000000000001/sender")
            .json_body(json!({"sender_id": "inkbox", "acknowledge_sms_pause": true}));
        then.status(200).json_body(phone_number(json!({
            "sender_id": "inkbox", "sms_resumes_at": "2026-03-10T00:00:00Z"
        })));
    });
    let inkbox = client(&server);

    let numbers = inkbox
        .phone_numbers()
        .list_by_sender("3f6c1b2e-5a4d-4e8f-9b7a-2c1d0e9f8a71")
        .unwrap();
    let provisioned = inkbox
        .phone_numbers()
        .provision_with_sender(
            "sales-agent",
            "",
            None,
            None,
            None,
            Some("3f6c1b2e-5a4d-4e8f-9b7a-2c1d0e9f8a71"),
        )
        .unwrap();
    let moved = inkbox
        .phone_numbers()
        .move_to_sender("aaaa1111-0000-0000-0000-000000000001", "inkbox", true)
        .unwrap();

    list.assert();
    provision.assert();
    move_number.assert();
    assert_eq!(numbers[0].sender_status, Some(SenderStatus::InReview));
    assert_eq!(
        provisioned.sender_id.as_deref(),
        Some("3f6c1b2e-5a4d-4e8f-9b7a-2c1d0e9f8a71")
    );
    assert_eq!(
        moved.sms_resumes_at.as_deref(),
        Some("2026-03-10T00:00:00Z")
    );
}

#[test]
fn sender_and_number_ids_are_encoded_in_paths() {
    let server = MockServer::start();
    let get = server.mock(|when, then| {
        when.method(GET)
            .path("/api/v1/compliance/senders/a%2Fb%3Fc");
        then.status(200).json_body(shared_sender());
    });
    let move_numbers = server.mock(|when, then| {
        when.method(POST)
            .path("/api/v1/compliance/senders/a%2Fb%3Fc/numbers");
        then.status(200).json_body(json!({"results": []}));
    });
    let move_number = server.mock(|when, then| {
        when.method(PUT)
            .path("/api/v1/phone/numbers/a%2Fb%3Fc/sender");
        then.status(200)
            .json_body(phone_number(json!({"sender_id": "inkbox"})));
    });
    let inkbox = client(&server);

    inkbox.senders().get("a/b?c").unwrap();
    inkbox
        .senders()
        .move_numbers(
            "a/b?c",
            SenderNumberSelection::PhoneNumbers(vec!["n1".into()]),
            false,
        )
        .unwrap();
    inkbox
        .phone_numbers()
        .move_to_sender("a/b?c", "inkbox", false)
        .unwrap();

    get.assert();
    move_numbers.assert();
    move_number.assert();
}

#[test]
fn check_availability_sends_sender_id_only_when_given() {
    let server = MockServer::start();
    let with_sender = server.mock(|when, then| {
        when.method(GET)
            .path("/api/v1/phone/numbers/availability")
            .query_param("area_code", "415")
            .query_param("country", "US")
            .query_param("sender_id", "3f6c1b2e-5a4d-4e8f-9b7a-2c1d0e9f8a71");
        then.status(200)
            .json_body(json!({"country": "US", "area_code": "415", "available": false}));
    });
    let without_sender = server.mock(|when, then| {
        when.method(GET)
            .path("/api/v1/phone/numbers/availability")
            .query_param("area_code", "212")
            .matches(|request| {
                request.query_params.as_ref().map_or(true, |params| {
                    params.iter().all(|(key, _)| key != "sender_id")
                })
            });
        then.status(200)
            .json_body(json!({"country": "US", "area_code": "212", "available": true}));
    });
    let inkbox = client(&server);

    let registered = inkbox
        .phone_numbers()
        .check_availability_with_sender("415", None, Some("3f6c1b2e-5a4d-4e8f-9b7a-2c1d0e9f8a71"))
        .unwrap();
    let default = inkbox
        .phone_numbers()
        .check_availability_with_sender("212", None, None)
        .unwrap();

    with_sender.assert();
    without_sender.assert();
    assert!(!registered.available);
    assert!(default.available);
}

#[test]
fn older_number_responses_leave_sender_fields_empty() {
    let number: inkbox::phone::PhoneNumber =
        serde_json::from_value(phone_number(json!({}))).unwrap();
    assert_eq!(number.sender_id, None);
    assert_eq!(number.sender_status, None);
    assert_eq!(number.sms_resumes_at, None);
}

#[test]
fn opt_ins_send_sender_id_as_query() {
    let server = MockServer::start();
    let list = server.mock(|when, then| {
        when.method(GET)
            .path("/api/v1/phone/sms-opt-ins")
            .query_param("sender_id", "3f6c1b2e-5a4d-4e8f-9b7a-2c1d0e9f8a71");
        then.status(200).json_body(json!([opt_in()]));
    });
    let get = server.mock(|when, then| {
        when.method(GET)
            .path("/api/v1/phone/sms-opt-ins/+15551234567")
            .query_param("sender_id", "inkbox");
        then.status(200).json_body(opt_in());
    });
    let write_in = server.mock(|when, then| {
        when.method(POST)
            .path("/api/v1/phone/sms-opt-ins/+15551234567/opt-in")
            .query_param("sender_id", "3f6c1b2e-5a4d-4e8f-9b7a-2c1d0e9f8a71");
        then.status(200).json_body(opt_in());
    });
    let write_out = server.mock(|when, then| {
        when.method(POST)
            .path("/api/v1/phone/sms-opt-ins/+15551234567/opt-out")
            .query_param("sender_id", "inkbox");
        then.status(200).json_body(opt_in());
    });
    let inkbox = client(&server);
    let opt_ins = inkbox.sms_opt_ins();

    let rows = opt_ins
        .list_with_sender(
            None,
            None,
            None,
            Some("3f6c1b2e-5a4d-4e8f-9b7a-2c1d0e9f8a71"),
        )
        .unwrap();
    opt_ins
        .get_with_sender("+15551234567", Some("inkbox"))
        .unwrap();
    opt_ins
        .opt_in_with_sender("+15551234567", Some("3f6c1b2e-5a4d-4e8f-9b7a-2c1d0e9f8a71"))
        .unwrap();
    opt_ins
        .opt_out_with_sender("+15551234567", Some("inkbox"))
        .unwrap();

    list.assert();
    get.assert();
    write_in.assert();
    write_out.assert();
    assert_eq!(
        rows[0].sender_id.as_deref(),
        Some("3f6c1b2e-5a4d-4e8f-9b7a-2c1d0e9f8a71")
    );
}
