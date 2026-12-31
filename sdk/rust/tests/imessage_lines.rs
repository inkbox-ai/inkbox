use httpmock::prelude::*;
use inkbox::imessage::{
    IMessage, IMessageAssignment, IMessageConnection, IMessageConnectionSearchOptions,
    IMessageConversation, IMessageConversationSummary, IMessageLine,
};
use inkbox::webhooks::PhoneIncomingCallWebhookPayload;
use inkbox::{Inkbox, InkboxError};
use serde_json::{json, Value};
use uuid::Uuid;

fn fixture() -> Value {
    serde_json::from_str(include_str!("../../../tests/fixtures/imessage-lines.json")).unwrap()
}

fn client(server: &MockServer) -> std::sync::Arc<Inkbox> {
    Inkbox::builder("test-only")
        .base_url(server.base_url())
        .build()
        .unwrap()
}

#[test]
fn one_atomic_claim_per_attempt_and_same_line_for_both_changes() {
    let f = fixture();
    let server = MockServer::start();
    let get = server.mock(|when, then| {
        when.method(GET).path("/api/v1/imessage/lines");
        then.json_body(f["inventory"].clone());
    });
    let claim = server.mock(|when, then| {
        when.method(POST)
            .path("/api/v1/imessage/lines")
            .header("Idempotency-Key", "claim")
            .json_body(json!({"quantity": 1}));
        then.status(201).json_body(f["added"].clone());
    });
    let spare = &f["inventory"]["lines"][1];
    let id = Uuid::parse_str(spare["id"].as_str().unwrap()).unwrap();
    let patch = |line_type: &str, result: &Value| {
        server.mock(|when, then| {
            when.method(httpmock::Method::PATCH)
                .path(format!("/api/v1/imessage/lines/{id}"))
                .json_body(json!({"line_type":line_type}));
            then.json_body(result.clone());
        })
    };
    let share = patch("organization_shared", &f["shared"]);
    let stop = patch("dedicated", spare);
    let c = client(&server);
    let api = c.imessages();
    let list = api.list_lines().unwrap();
    assert_eq!(list.inkbox_shared.agent_count, 1);
    assert_eq!(list.lines[1].agent_identity_id, None);
    for _ in 0..2 {
        assert_eq!(
            api.add_lines(1, "claim").unwrap().lines[0].id,
            list.lines[0].id
        );
    }
    for (quantity, key) in [(0, "claim"), (11, "claim"), (1, "")] {
        assert!(matches!(
            api.add_lines(quantity, key),
            Err(InkboxError::InvalidArgument(_))
        ));
    }
    let shared = api.share_line(&id).unwrap();
    assert_eq!(shared.line_type.as_deref(), Some("organization_shared"));
    assert_eq!(
        api.stop_sharing_line(&shared.id)
            .unwrap()
            .line_type
            .as_deref(),
        Some("dedicated")
    );
    get.assert();
    claim.assert_hits(2);
    share.assert();
    stop.assert();
}

#[test]
fn failed_claims_are_not_repeated() {
    let server = MockServer::start();
    let c = client(&server);
    for status in [402, 403, 409, 503] {
        let key = format!("request-{status}");
        let failed = server.mock(|when, then| {
            when.method(POST)
                .path("/api/v1/imessage/lines")
                .header("Idempotency-Key", key.as_str())
                .json_body(json!({"quantity":10}));
            then.status(status)
                .json_body(json!({"detail":{"error":"line_error","message":"Cannot add lines."}}));
        });
        assert!(c.imessages().add_lines(10, &key).is_err());
        failed.assert();
    }
}

#[test]
fn exact_addresses_and_one_ended_connection() {
    let f = fixture();
    let ended = &f["page"]["items"][2];
    let id = Uuid::parse_str(ended["id"].as_str().unwrap()).unwrap();
    let server = MockServer::start();
    let search = server.mock(|when, then| {
        when.method(GET)
            .path("/api/v1/imessage/connections")
            .query_param("participants", "+12025550101")
            .query_param("participants", "pat@example.com")
            .query_param("include_ended", "true");
        then.json_body(f["page"].clone());
    });
    let read = server.mock(|when, then| {
        when.method(GET)
            .path(format!("/api/v1/imessage/connections/{id}"));
        then.json_body(ended.clone());
    });
    let c = client(&server);
    let api = c.imessages();
    let mut options = IMessageConnectionSearchOptions {
        participants: Some(vec!["+12025550101".into(), "pat@example.com".into()]),
        include_ended: Some(true),
        ..Default::default()
    };
    api.search_connections(&options).unwrap();
    let row = api.get_connection(&id).unwrap();
    assert_eq!(row.end_reason.as_deref(), Some("line_unshared"));
    options.participants = Some(vec![]);
    assert!(matches!(
        api.search_connections(&options),
        Err(InkboxError::InvalidArgument(_))
    ));
    search.assert();
    read.assert();
}

#[test]
fn connection_filters_counts_and_opaque_cursor() {
    let f = fixture();
    let server = MockServer::start();
    let agent = f["future"]["agent_identity_id"].as_str().unwrap();
    let search = server.mock(|when, then| {
        when.method(GET)
            .path("/api/v1/imessage/connections")
            .query_param("agent_identity_id", agent)
            .query_param("q", "+1 (202)")
            .query_param("include_ended", "true")
            .query_param("sort", "oldest")
            .query_param("limit", "4")
            .query_param("cursor", "page+/=");
        then.json_body(f["page"].clone());
    });
    let counts = server.mock(|when, then| {
        when.method(GET).path("/api/v1/imessage/connections/counts");
        then.json_body(f["counts"].clone());
    });
    let c = client(&server);
    let api = c.imessages();
    let mut options = IMessageConnectionSearchOptions {
        include_ended: Some(true),
        sort: Some("oldest".into()),
        limit: Some(4),
        agent_identity_id: Some(Uuid::parse_str(agent).unwrap()),
        cursor: Some("page+/=".into()),
        ..Default::default()
    };
    assert!(matches!(
        api.search_connections(&options),
        Err(InkboxError::InvalidArgument(_))
    ));
    options.q = Some("+1 (202)".into());
    let page = api.search_connections(&options).unwrap();
    assert_eq!(page.next_cursor.as_deref(), Some("page+/="));
    assert_eq!(page.connected_count, Some(2));
    assert_eq!(page.items[1].status.as_deref(), Some("pending"));
    assert_eq!(page.items[2].end_reason.as_deref(), Some("line_unshared"));
    assert!(!page.items[2].can_disconnect);
    assert!(page.items[3].end_reason.is_none());
    assert_eq!(
        api.get_connection_counts().unwrap().agents[0].group_count,
        1
    );
    search.assert();
    counts.assert();
}

#[test]
fn old_and_unknown_line_fields_are_readable() {
    let f = fixture();
    let reaction: inkbox::imessage::IMessageReaction =
        serde_json::from_value(f["reaction"].clone()).unwrap();
    let event: inkbox::webhooks::IMessageWebhookReaction =
        serde_json::from_value(f["reaction"].clone()).unwrap();
    assert!(reaction.local_number.is_none());
    assert_eq!(reaction.line_type.as_deref(), Some("inkbox_shared"));
    assert_eq!(event.line_type, reaction.line_type);
    let row: IMessageConnection = serde_json::from_value(f["future"].clone()).unwrap();
    assert_eq!(row.local_number, None);
    assert_eq!(row.line_type.as_deref(), Some("future_line"));
    assert_eq!(row.status.as_deref(), Some("future_status"));
    assert_eq!(row.end_reason.as_deref(), Some("future_reason"));
    let mut line = f["shared"].clone();
    line["status"] = json!("future");
    line.as_object_mut().unwrap().remove("line_type");
    let parsed: IMessageLine = serde_json::from_value(line).unwrap();
    assert_eq!(parsed.line_type, None);
    assert_eq!(parsed.status.as_deref(), Some("future"));
    let mut raw: Value = serde_json::from_str(include_str!(
        "../../../tests/fixtures/imessage_sender_addresses.json"
    ))
    .unwrap();
    for key in ["message", "assignment", "conversation"] {
        raw[key]["local_number"] = json!("+12025550101");
        raw[key]["line_type"] = json!("inkbox_shared");
    }
    let message: IMessage = serde_json::from_value(raw["message"].clone()).unwrap();
    let assignment: IMessageAssignment = serde_json::from_value(raw["assignment"].clone()).unwrap();
    let conversation: IMessageConversation =
        serde_json::from_value(raw["conversation"].clone()).unwrap();
    let summary: IMessageConversationSummary =
        serde_json::from_value(raw["conversation"].clone()).unwrap();
    assert_eq!(message.local_number.as_deref(), Some("+12025550101"));
    assert_eq!(assignment.line_type.as_deref(), Some("inkbox_shared"));
    assert_eq!(conversation.local_number, message.local_number);
    assert_eq!(summary.line_type, assignment.line_type);
}

#[test]
fn incoming_call_allows_a_missing_number_independently_of_type() {
    let mut raw: Value = serde_json::from_str(include_str!(
        "../../../tests/fixtures/webhook_payloads/phone_incoming_call.json"
    ))
    .unwrap();
    raw["line_type"] = json!("future");
    raw["origin"] = json!("shared_imessage_number");
    for number in [json!("+12025550101"), Value::Null] {
        raw["local_phone_number"] = number.clone();
        let call: PhoneIncomingCallWebhookPayload = serde_json::from_value(raw.clone()).unwrap();
        assert_eq!(call.local_phone_number.as_deref(), number.as_str());
        assert_eq!(call.line_type.as_deref(), Some("future"));
    }
    raw.as_object_mut().unwrap().remove("local_phone_number");
    let call: PhoneIncomingCallWebhookPayload = serde_json::from_value(raw).unwrap();
    assert!(call.local_phone_number.is_none());
}
