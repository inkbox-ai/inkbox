use httpmock::prelude::*;
use inkbox::{Inkbox, InkboxError};
use serde_json::{json, Value};
use uuid::Uuid;
fn fixture() -> Value {
    serde_json::from_str(include_str!(
        "../../../tests/fixtures/whatsapp-group-connections.json"
    ))
    .unwrap()
}
fn client(server: &MockServer) -> std::sync::Arc<Inkbox> {
    Inkbox::builder("test-only")
        .base_url(server.base_url())
        .build()
        .unwrap()
}
fn uuid(value: &Value) -> Uuid {
    Uuid::parse_str(value.as_str().unwrap()).unwrap()
}
#[test]
fn create_sends_only_the_agent_and_returns_the_number_and_code() {
    let f = fixture();
    let server = MockServer::start();
    let owner = uuid(&f["identity_id"]);
    let code = f["code"].as_str().unwrap();
    let create = server.mock(|when, then| {
        when.method(POST)
            .path("/api/v1/whatsapp/group-connections")
            .json_body(json!({"agent_identity_id": owner}))
            .matches(|request| {
                !request.headers.as_ref().is_some_and(|headers| {
                    headers
                        .iter()
                        .any(|(name, _)| name.eq_ignore_ascii_case("idempotency-key"))
                })
            });
        then.status(201).json_body(f["pending"].clone());
    });
    let c = client(&server);
    let result = c.whatsapp().create_group_connection(&owner).unwrap();
    assert_eq!(result.id, uuid(&f["pending"]["id"]));
    assert_eq!(result.agent_identity_id, owner);
    assert_eq!(result.organization_id, "org_example");
    assert_eq!(result.number, "+15555550190");
    assert_eq!(result.code.as_deref(), Some(code));
    assert_eq!(result.status, "pending");
    assert_eq!(result.expires_at, "2026-10-01T12:10:00Z");
    assert!(result.release_reason.is_none() && result.conversation_id.is_none());
    assert!(result.group_name.is_none() && result.linked_at.is_none());
    assert!(result.released_at.is_none());
    assert_eq!(result.created_at, "2026-10-01T12:00:00Z");
    assert_eq!(result.updated_at, "2026-10-01T12:00:00Z");
    let again = c.whatsapp().create_group_connection(&owner).unwrap();
    assert_eq!(again.id, result.id);
    assert_eq!(again.number, result.number);
    assert_eq!(again.code, result.code);
    create.assert_hits(2);
}
#[test]
fn get_list_change_number_and_delete_preserve_wire_shapes() {
    let f = fixture();
    let server = MockServer::start();
    let owner = uuid(&f["identity_id"]);
    let id = uuid(&f["pending"]["id"]);
    let get = server.mock(|when, then| {
        when.method(GET)
            .path(format!("/api/v1/whatsapp/group-connections/{id}"));
        then.status(200).json_body(f["active"].clone());
    });
    let filtered = server.mock(|when, then| {
        when.method(GET)
            .path("/api/v1/whatsapp/group-connections")
            .query_param("agent_identity_id", owner.to_string());
        then.status(200)
            .json_body(json!([f["pending"], f["active"]]));
    });
    let change = server.mock(|when, then| {
        when.method(POST).path(format!(
            "/api/v1/whatsapp/group-connections/{id}/change-number"
        ));
        then.status(200).json_body(f["changed"].clone());
    });
    let delete = server.mock(|when, then| {
        when.method(DELETE)
            .path(format!("/api/v1/whatsapp/group-connections/{id}"));
        then.status(204);
    });
    let c = client(&server);
    let active = c.whatsapp().get_group_connection(&id).unwrap();
    assert_eq!(active.status, "active");
    assert_eq!(active.group_name.as_deref(), Some("Project garden"));
    assert_eq!(
        active.conversation_id,
        Some(uuid(&f["active"]["conversation_id"]))
    );
    assert_eq!(active.linked_at.as_deref(), Some("2026-10-01T12:03:00Z"));
    assert!(active.code.is_none());
    let rows = c.whatsapp().list_group_connections(Some(&owner)).unwrap();
    assert_eq!(
        rows.iter()
            .map(|row| row.status.as_str())
            .collect::<Vec<_>>(),
        ["pending", "active"]
    );
    let changed = c.whatsapp().change_group_connection_number(&id).unwrap();
    assert_eq!(changed.id, id);
    assert_eq!(changed.number, f["changed"]["number"].as_str().unwrap());
    assert_eq!(changed.expires_at, "2026-10-01T12:15:00Z");
    assert_eq!(changed.code.as_deref(), f["code"].as_str());
    c.whatsapp().delete_group_connection(&id).unwrap();
    get.assert();
    filtered.assert();
    change.assert();
    delete.assert();
}
#[test]
fn list_without_a_filter_and_released_reads_and_quota_errors_are_readable() {
    let f = fixture();
    let server = MockServer::start();
    let owner = uuid(&f["identity_id"]);
    let all = server.mock(|when, then| {
        when.method(GET)
            .path("/api/v1/whatsapp/group-connections")
            .matches(|request| request.query_params.as_ref().map_or(true, |q| q.is_empty()));
        then.status(200).json_body(json!([f["pending"]]));
    });
    let id = uuid(&f["expired"]["id"]);
    let get = server.mock(|when, then| {
        when.method(GET)
            .path(format!("/api/v1/whatsapp/group-connections/{id}"));
        then.status(200).json_body(f["expired"].clone());
    });
    let quota = server.mock(|when, then| {
        when.method(POST).path("/api/v1/whatsapp/group-connections");
        then.status(409)
            .json_body(json!({"detail": f["quota_error"]}));
    });
    let c = client(&server);
    let rows = c.whatsapp().list_group_connections(None).unwrap();
    assert_eq!(rows.len(), 1);
    assert_eq!(rows[0].status, "pending");
    let released = c.whatsapp().get_group_connection(&id).unwrap();
    assert_eq!(released.status, "released");
    assert_eq!(released.release_reason.as_deref(), Some("expired"));
    assert_eq!(
        released.released_at.as_deref(),
        Some("2026-10-01T12:12:00Z")
    );
    assert!(released.code.is_none());
    let error = c.whatsapp().create_group_connection(&owner).unwrap_err();
    match error {
        InkboxError::Api {
            status_code,
            detail,
            ..
        } => {
            assert_eq!(status_code, 409);
            let detail = detail.as_object().unwrap();
            assert_eq!(detail["error"], "whatsapp_group_quota_exceeded");
            assert_eq!(detail["policy_key"], "whatsapp.groups_per_agent_identity");
            assert_eq!(detail["limit"], 1);
        }
        other => panic!("unexpected error: {other}"),
    }
    all.assert();
    get.assert();
    quota.assert_hits(1);
}
#[test]
fn create_and_change_number_keep_the_rate_limit_error_and_retry_after() {
    let f = fixture();
    let server = MockServer::start();
    let owner = uuid(&f["identity_id"]);
    let id = uuid(&f["pending"]["id"]);
    let limited = server.mock(|when, then| {
        when.method(POST)
            .path_contains("/api/v1/whatsapp/group-connections");
        then.status(429)
            .header("Retry-After", "3600")
            .json_body(json!({"detail": f["rate_limit_error"]}));
    });
    let c = client(&server);
    let errors = [
        c.whatsapp().create_group_connection(&owner).unwrap_err(),
        c.whatsapp()
            .change_group_connection_number(&id)
            .unwrap_err(),
    ];
    for error in errors {
        assert_eq!(error.retry_after_seconds(), Some(3600));
        match error {
            InkboxError::Api {
                status_code,
                detail,
                ..
            } => {
                assert_eq!(status_code, 429);
                let detail = detail.as_object().unwrap();
                assert_eq!(detail["error"], "whatsapp_group_connection_rate_limited");
                assert_eq!(
                    detail["policy_key"],
                    "whatsapp.group_connection_requests_per_agent_identity_per_24h"
                );
                assert_eq!(detail["limit"], 10);
            }
            other => panic!("unexpected error: {other}"),
        }
    }
    limited.assert_hits(2);
}
#[test]
fn media_upload_forwards_the_group_conversation() {
    let f = fixture();
    let server = MockServer::start();
    let owner = uuid(&f["identity_id"]);
    let conversation = uuid(&f["active"]["conversation_id"]);
    let media = json!({"id": "40000000-0000-4000-8000-000000000004", "filename": "a.png",
        "content_type": "image/png", "size": 3, "status": "ready", "url": null});
    let grouped = server.mock(|when, then| {
        when.method(POST)
            .path("/api/v1/whatsapp/media")
            .query_param("agent_identity_id", owner.to_string())
            .query_param("conversation_id", conversation.to_string())
            .matches(|request| {
                !request
                    .query_params
                    .as_ref()
                    .is_some_and(|query| query.iter().any(|(name, _)| name == "recipient_number"))
            });
        then.status(201).json_body(media.clone());
    });
    let plain = server.mock(|when, then| {
        when.method(POST)
            .path("/api/v1/whatsapp/media")
            .matches(|request| {
                !request
                    .query_params
                    .as_ref()
                    .is_some_and(|query| query.iter().any(|(name, _)| name == "conversation_id"))
            });
        then.status(201).json_body(media.clone());
    });
    let c = client(&server);
    c.whatsapp()
        .upload_media_for_conversation(
            b"png".to_vec(),
            "a.png",
            Some("image/png"),
            Some(&owner),
            Some(&conversation),
        )
        .unwrap();
    c.whatsapp()
        .upload_media_for_conversation(b"png".to_vec(), "a.png", None, Some(&owner), None)
        .unwrap();
    grouped.assert_hits(1);
    plain.assert_hits(1);
}
