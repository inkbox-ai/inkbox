use inkbox::identities::{HostingUpdate, Unset};
use serde_json::json;

#[test]
fn provider_capabilities_and_keys_preserve_provider_and_retry_identity() {
    use httpmock::prelude::*;
    use inkbox::computers::{ComputerHarness, HostingAdmission, ModelKeyInput, ModelProvider};
    let server = MockServer::start();
    let capability = server.mock(|when, then| {
        when.method(GET)
            .path("/api/v1/computers/hosting/capabilities")
            .query_param("include_pi", "true");
        then.status(200).json_body(
            serde_json::from_str::<serde_json::Value>(include_str!(
                "../../../contracts/hosting-capabilities.json"
            ))
            .unwrap(),
        );
    });
    let admission = server.mock(|when, then| {
        when.method(POST).path("/api/v1/computers/hosting/admission").json_body(json!({"harness":"claude_code","shape_id":"v1-cpu2-ram8gb","credential_binding_id":"key","default_model":"claude-sonnet-5-5"}));
        then.status(200).json_body(json!({"allowed":true}));
    });
    let create = server.mock(|when, then| {
        when.method(POST).path("/api/v1/computers/secret-bindings").header("Idempotency-Key","create-once")
            .json_body(json!({"provider":"anthropic","name":"Example","api_key":"synthetic-provider-key"}));
        then.status(201).json_body(json!({"id":"key","provider":"anthropic","name":"Example","display_suffix":"-key","version":1,"revoked":false}));
    });
    let rotate = server.mock(|when, then| {
        when.method(PUT).path("/api/v1/computers/secret-bindings/key").json_body(json!({"provider":"anthropic","name":"Example","api_key":"synthetic-provider-key","expected_version":1}));
        then.status(200).json_body(json!({"id":"key","version":2,"revoked":false}));
    });
    let revoke = server.mock(|when, then| {
        when.method(DELETE)
            .path("/api/v1/computers/secret-bindings/key");
        then.status(200)
            .json_body(json!({"id":"key","version":3,"revoked":true}));
    });
    let client = inkbox::Inkbox::builder("synthetic-key")
        .base_url(server.base_url())
        .build()
        .unwrap();
    let catalog = client.computers().hosting_capabilities().unwrap();
    assert!(matches!(
        catalog.items[0].harness,
        ComputerHarness::ClaudeCode
    ));
    assert!(!catalog.items[0].scoped_model_operations);
    assert!(!catalog.items[1].available);
    assert!(client
        .computers()
        .hosting_admission(&HostingAdmission {
            harness: ComputerHarness::ClaudeCode,
            tier: None,
            shape_id: Some("v1-cpu2-ram8gb".into()),
            credential_binding_id: Some("key".into()),
            default_model: Some("claude-sonnet-5-5".into())
        })
        .unwrap());
    let input = ModelKeyInput {
        provider: ModelProvider::Anthropic,
        name: "Example".into(),
        api_key: "synthetic-provider-key".into(),
    };
    assert!(matches!(
        client
            .computers()
            .create_model_key(&input, "create-once")
            .unwrap()
            .provider,
        ModelProvider::Anthropic
    ));
    assert_eq!(
        client
            .computers()
            .rotate_model_key("key", &input, 1)
            .unwrap()
            .version,
        2
    );
    assert!(client.computers().revoke_model_key("key").unwrap().revoked);
    for request in [capability, admission, create, rotate, revoke] {
        request.assert_hits(1);
    }
}

#[test]
fn shapes_keep_version_numeric_allocations_and_unavailable_choices() {
    use httpmock::prelude::*;
    let server = MockServer::start();
    let request = server.mock(|when, then| {
        when.method(GET).path("/api/v1/computers/shapes");
        then.status(200)
            .header("Content-Type", "application/json")
            .body(include_str!("../../../contracts/computer-shapes.json"));
    });
    let client = inkbox::Inkbox::builder("synthetic-key")
        .base_url(server.base_url())
        .build()
        .unwrap();
    let catalog = client.computers().shapes().unwrap();
    assert_eq!(catalog.version, 1);
    assert_eq!(catalog.items[1].memory_mib, 32768);
    assert!(!catalog.items[1].available);
    request.assert_hits(1);
    let update = HostingUpdate {
        expected_generation: 0,
        shape_id: Some(catalog.items[0].id.clone()),
        ..Default::default()
    };
    assert_eq!(
        serde_json::to_value(update).unwrap(),
        json!({"expected_generation":0,"shape_id":"v1-cpu1-ram4gb"})
    );
}

#[test]
fn persistent_default_model_survives_requests_and_responses() {
    let update = HostingUpdate {
        expected_generation: 1,
        default_model: Some("gpt-6-luna".into()),
        ..Default::default()
    };
    assert_eq!(
        serde_json::to_value(update).unwrap(),
        json!({"expected_generation":1,"default_model":"gpt-6-luna"})
    );
    let response: inkbox::identities::HostingConfiguration = serde_json::from_value(json!({
        "mode":"inkbox","identity_id":"identity","state":"ready","generation":2,"applied_generation":2,
        "default_model":"gpt-6-luna","instructions":"","trigger_events":[],"follow_defaults":true,"idle_timeout_seconds":600
    })).unwrap();
    assert!(response.ephemeral_trigger_events.is_empty());
    assert_eq!(response.default_model, "gpt-6-luna");
}

#[test]
fn reads_default_trigger_events_and_quota_blocker() {
    let response: inkbox::identities::HostingConfiguration = serde_json::from_value(json!({
        "mode":"inkbox","identity_id":"identity","state":"error","generation":1,"applied_generation":0,
        "instructions":"","trigger_events":[],"follow_defaults":true,"idle_timeout_seconds":60,
        "default_trigger_events":["message.received","computer.failed"],
        "last_error":"hosting_quota_exceeded","quota_blocker":{"resource":"machines","usage":1,"limit":1}
    })).unwrap();
    assert_eq!(
        response.default_trigger_events,
        ["message.received", "computer.failed"]
    );
    assert_eq!(
        response.quota_blocker,
        Some(inkbox::identities::HostingQuotaBlocker {
            resource: "machines".into(),
            usage: 1,
            limit: 1
        })
    );
}

#[test]
fn updates_preserve_empty_selection_and_distinguish_credits_from_omission() {
    let mut update = HostingUpdate {
        expected_generation: 2,
        trigger_events: Some(vec![]),
        ..Default::default()
    };
    assert_eq!(
        serde_json::to_value(&update).unwrap(),
        json!({"expected_generation":2,"trigger_events":[]})
    );
    update.credential_binding_id = Unset::Value(None);
    assert_eq!(
        serde_json::to_value(&update).unwrap(),
        json!({"expected_generation":2,"trigger_events":[],"credential_binding_id":null})
    );
    update.credential_binding_id = Unset::Value(Some("key".into()));
    assert_eq!(
        serde_json::to_value(&update).unwrap()["credential_binding_id"],
        "key"
    );
}

#[test]
fn templates_preserve_selected_defaults_and_nullable_metadata() {
    use httpmock::prelude::*;
    let server = MockServer::start();
    let request = server.mock(|when, then| {
        when.method(GET)
            .path("/api/v1/computers/templates")
            .query_param("include_all_harnesses", "true")
            .query_param("include_pi", "true");
        then.status(200)
            .header("Content-Type", "application/json")
            .body(include_str!("../../../contracts/computer-templates.json"));
    });
    let client = inkbox::Inkbox::builder("synthetic-key")
        .base_url(server.base_url())
        .build()
        .unwrap();
    let result = client.computers().templates().unwrap();
    let selected = result.hosted_defaults.codex.unwrap();
    assert_eq!(selected.id, "codex-current");
    assert_eq!(selected.total_disk_bytes, 12000000000);
    assert!(result.hosted_defaults.hermes.is_none());
    assert!(result.items[0].software.os.is_none());
    request.assert_hits(1);
}

#[test]
fn authoritative_server_hosting_fixture() {
    let wire: serde_json::Value =
        serde_json::from_str(include_str!("../../../contracts/hosted-workspace-v1.json")).unwrap();
    let response: inkbox::identities::HostingConfiguration =
        serde_json::from_value(wire["hosting"].clone()).unwrap();
    assert_eq!(response.default_model, wire["hosting"]["default_model"]);
    let update = HostingUpdate {
        expected_generation: 1,
        default_model: Some("gpt-6-luna".into()),
        trigger_events: Some(vec![]),
        credential_binding_id: Unset::Value(None),
        ..Default::default()
    };
    assert_eq!(
        serde_json::to_value(update).unwrap(),
        wire["hosting_update"]
    );
}

#[test]
fn refresh_hosted_conversation_requires_an_event_or_a_task_message() {
    use httpmock::prelude::*;
    use inkbox::identities::HostedConversationSource::{Event, TaskMessage};
    let server = MockServer::start();
    let client = inkbox::Inkbox::builder("synthetic-key")
        .base_url(server.base_url())
        .build()
        .unwrap();
    let ids = client.identities();
    let response = json!({"hosted_delivery": {"conversation": {}}});
    for (source, body) in [
        (
            Event { event_id: "event" },
            json!({"activation_id":"active","event_id":"event"}),
        ),
        (
            TaskMessage {
                task_id: "task",
                message_id: "message",
            },
            json!({"activation_id":"active","task_id":"task","message_id":"message"}),
        ),
    ] {
        let request = server.mock(|when, then| {
            when.method(POST)
                .path("/api/v1/identities/a%2Fb/hosting/conversation-context")
                .json_body(body);
            then.status(200).json_body(response.clone());
        });
        assert_eq!(
            ids.refresh_hosted_conversation("a/b", "active", source)
                .unwrap(),
            response
        );
        request.assert_hits(1);
    }
    for (activation, source) in [
        (" ", Event { event_id: "event" }),
        ("active", Event { event_id: "" }),
        (
            "active",
            TaskMessage {
                task_id: " ",
                message_id: "message",
            },
        ),
        (
            "active",
            TaskMessage {
                task_id: "task",
                message_id: "",
            },
        ),
    ] {
        assert!(matches!(
            ids.refresh_hosted_conversation("a/b", activation, source),
            Err(inkbox::InkboxError::InvalidArgument(_))
        ));
    }
}

#[test]
fn hosting_url_and_ports_subresource() {
    use httpmock::prelude::*;
    use inkbox::identities::{HostingPortSetting, HostingPortsUpdate};
    let server = MockServer::start();
    let config = json!({
        "mode": "inkbox", "identity_id": "identity", "state": "running", "generation": 1,
        "applied_generation": 1, "instructions": "", "trigger_events": [], "follow_defaults": true,
        "credential_binding_id": null, "idle_timeout_seconds": 60, "last_error": null, "updated_at": null,
        "machine_id": null, "harness": null, "tier": null, "shape_id": null,
        "url": "https://agent.example.test", "delivery": "internal"
    });
    let view = json!({
        "url": "https://agent.example.test", "default_port": 3000, "version": 4,
        "ports": [
            {"port": 3000, "public": false, "url": "https://agent.example.test",
             "token_url": "https://agent.example.test?_token=t"},
            {"port": 8080, "public": true, "url": null, "token_url": null}
        ]
    });
    let get_hosting = server.mock(|when, then| {
        when.method(GET).path("/api/v1/identities/agent/hosting");
        then.status(200).json_body(config.clone());
    });
    let get_ports = server.mock(|when, then| {
        when.method(GET)
            .path("/api/v1/identities/agent/hosting/ports");
        then.status(200).json_body(view.clone());
    });
    let update = server.mock(|when, then| {
        when.method(httpmock::Method::PATCH)
            .path("/api/v1/identities/agent/hosting/ports")
            .json_body(json!({"version": 4, "default_port": null, "ports": [{"port": 8080, "public": true}]}));
        then.status(200).json_body(view.clone());
    });
    let rotate = server.mock(|when, then| {
        when.method(POST)
            .path("/api/v1/identities/agent/hosting/ports/3000/token");
        then.status(200).json_body(view.clone());
    });
    let client = inkbox::Inkbox::builder("synthetic-key")
        .base_url(server.base_url())
        .build()
        .unwrap();
    let ids = client.identities();
    let hosting = ids.get_hosting("agent").unwrap();
    assert_eq!(hosting.url.as_deref(), Some("https://agent.example.test"));
    assert_eq!(hosting.delivery, "internal");
    let ports = ids.get_hosting_ports("agent").unwrap();
    assert_eq!((ports.default_port, ports.version), (Some(3000), 4));
    assert!(ports.ports[0]
        .token_url
        .as_deref()
        .unwrap()
        .ends_with("?_token=t"));
    assert!(ports.ports[1].url.is_none() && ports.ports[1].token_url.is_none());
    ids.update_hosting_ports(
        "agent",
        &HostingPortsUpdate {
            version: ports.version,
            default_port: Unset::Value(None),
            ports: Some(vec![HostingPortSetting {
                port: 8080,
                public: true,
            }]),
        },
    )
    .unwrap();
    ids.rotate_hosting_port_token("agent", 3000).unwrap();
    get_hosting.assert();
    get_ports.assert();
    update.assert();
    rotate.assert();
    assert_eq!(
        serde_json::to_value(HostingPortsUpdate {
            version: 4,
            default_port: Unset::Omit,
            ports: None
        })
        .unwrap(),
        json!({"version": 4})
    );

    let mut legacy = config;
    legacy.as_object_mut().unwrap().remove("url");
    legacy.as_object_mut().unwrap().remove("delivery");
    let legacy: inkbox::identities::HostingConfiguration = serde_json::from_value(legacy).unwrap();
    assert!(legacy.url.is_none());
    assert_eq!(legacy.delivery, "tunnel");
}

#[test]
fn create_tunnel_for_existing_identity() {
    use httpmock::prelude::*;
    let server = MockServer::start();
    let create = server.mock(|when, then| {
        when.method(POST).path("/api/v1/identities/agent/tunnel");
        then.status(201).json_body(json!({
            "id": "00000000-0000-0000-0000-000000000001", "organization_id": "org_example",
            "tunnel_name": "agent", "agent_identity_id": "00000000-0000-0000-0000-000000000000",
            "tls_mode": "edge", "cert_pem": null, "cert_fingerprint_sha256": null,
            "cert_expires_at": null, "status": "active", "last_connected_at": null,
            "last_connected_ip_addr": null, "last_disconnected_at": null,
            "currently_connected": false, "public_host": "agent.example.test",
            "zone": "example.test", "metadata": {},
            "created_at": "2026-01-01T00:00:00Z", "updated_at": "2026-01-01T00:00:00Z"
        }));
    });
    let client = inkbox::Inkbox::builder("synthetic-key")
        .base_url(server.base_url())
        .build()
        .unwrap();
    let tunnel = client.identities().create_tunnel("agent").unwrap();
    create.assert();
    assert_eq!(tunnel.tunnel_name, "agent");
    assert_eq!(tunnel.public_host, "agent.example.test");
}

#[test]
fn create_hosted_identity_sends_flag_and_has_no_tunnel() {
    use httpmock::prelude::*;
    let server = MockServer::start();
    let create = server.mock(|when, then| {
        when.method(POST)
            .path("/api/v1/identities/")
            .json_body(json!({"agent_handle": "agent", "hosted": true}));
        then.status(201).json_body(json!({
            "id": "00000000-0000-0000-0000-000000000000", "organization_id": "org_example",
            "agent_handle": "agent", "created_at": "2026-01-01T00:00:00Z",
            "updated_at": "2026-01-01T00:00:00Z", "tunnel": null
        }));
    });
    let client = inkbox::Inkbox::builder("synthetic-key")
        .base_url(server.base_url())
        .build()
        .unwrap();
    let identity = client.create_hosted_identity("agent").unwrap();
    create.assert();
    assert!(identity.tunnel().is_none());
}

#[test]
fn create_hosted_sends_mailbox_options() {
    use httpmock::prelude::*;
    use inkbox::identities::IdentityMailboxCreateOptions;
    let server = MockServer::start();
    let create = server.mock(|when, then| {
        when.method(POST)
            .path("/api/v1/identities/")
            .json_body(json!({
                "agent_handle": "agent", "hosted": true,
                "mailbox": {"email_local_part": "support"}
            }));
        then.status(201).json_body(json!({
            "id": "00000000-0000-0000-0000-000000000000", "organization_id": "org_example",
            "agent_handle": "agent", "created_at": "2026-01-01T00:00:00Z",
            "updated_at": "2026-01-01T00:00:00Z", "tunnel": null
        }));
    });
    let client = inkbox::Inkbox::builder("synthetic-key")
        .base_url(server.base_url())
        .build()
        .unwrap();
    let mailbox = IdentityMailboxCreateOptions {
        email_local_part: Some("support".into()),
        ..Default::default()
    };
    let identity = client
        .create_hosted_identity_with("agent", None, Some(&mailbox), None, None)
        .unwrap();
    create.assert();
    assert!(identity.tunnel().is_none());
}

#[test]
fn execution_mode_round_trip() {
    use httpmock::prelude::*;
    use inkbox::identities::ExecutionMode;
    let server = MockServer::start();
    let hosting = server.mock(|when, then| {
        when.method(PUT).path("/api/v1/identities/example/hosting").json_body(json!({
            "execution_mode":"ephemeral", "ephemeral_mcp_server_ids":["one"], "reviewed_mcp_versions":{"one":2}, "idle_timeout_seconds":180,
            "expected_generation":1
        }));
        then.status(200).json_body(json!({
            "mode":"inkbox", "identity_id":"example", "state":"ready", "generation":2, "applied_generation":2,
            "instructions":"", "trigger_events":[], "follow_defaults":true, "idle_timeout_seconds":180,
            "execution_mode":"ephemeral", "ephemeral_available":true, "ephemeral_trigger_events":["message.received"]
        }));
    });
    let recent = server.mock(|when, then| {
        when.method(GET).path("/api/v1/identities/example/hosting/executions")
            .header("X-API-Key", "synthetic-admin-key")
            .query_param("limit","20").query_param("before","00000000-0000-4000-8000-000000000001");
        then.status(200).json_body(json!({"items":[{
            "id":"example", "state":"completed", "trigger":"message", "created_at":"2026-01-01T00:00:00Z",
            "duration_ms":21, "queue_ms":0, "tools":[{"name":"lookup","status":"ok"}]
        }], "next_before":"next"}));
    });
    let client = inkbox::Inkbox::builder("synthetic-admin-key")
        .base_url(server.base_url())
        .build()
        .unwrap();
    let mut update = HostingUpdate {
        expected_generation: 1,
        execution_mode: Some(ExecutionMode::Ephemeral),
        ephemeral_mcp_server_ids: Some(vec!["one".into()]),
        reviewed_mcp_versions: Some([("one".into(), 2)].into()),
        idle_timeout_seconds: Some(180),
        ..Default::default()
    };
    let view = client
        .identities()
        .update_hosting("example", &update)
        .unwrap();
    assert_eq!(view.execution_mode, ExecutionMode::Ephemeral);
    assert!(view.ephemeral_available);
    assert_eq!(view.ephemeral_trigger_events, ["message.received"]);
    assert_eq!(view.idle_timeout_seconds, 180);
    update.reviewed_mcp_versions = Some([("one".into(), 0)].into());
    assert!(matches!(
        client.identities().update_hosting("example", &update),
        Err(inkbox::InkboxError::InvalidArgument(_))
    ));
    update.reviewed_mcp_versions = None;
    update.idle_timeout_seconds = Some(181);
    assert!(matches!(
        client.identities().update_hosting("example", &update),
        Err(inkbox::InkboxError::InvalidArgument(_))
    ));
    let page = client
        .identities()
        .list_hosting_executions("example", 20, Some("00000000-0000-4000-8000-000000000001"))
        .unwrap();
    assert_eq!(page.next_before.as_deref(), Some("next"));
    assert_eq!(page.items[0].tools[0].status, "ok");
    assert_eq!(page.temporary_vcpu_seconds_24h, None);
    assert_eq!(page.items[0].finished_at, None);
    assert_eq!(page.items[0].mail_message_id, None);
    for mock in [hosting, recent] {
        mock.assert_hits(1);
    }
}

#[test]
fn recent_execution_page_preserves_usage_and_visible_message() {
    let page: inkbox::identities::HostingExecutionPage = serde_json::from_value(json!({
        "items": [{
            "id":"one", "trigger":"message.received", "state":"completed", "created_at":"2026-01-01T00:00:00Z",
            "mail_message_id":"mail-1", "finished_at":"2026-01-01T00:00:01Z", "tools":[]
        }], "temporary_vcpu_seconds_24h":0
    }))
    .unwrap();
    assert_eq!(page.temporary_vcpu_seconds_24h, Some(0));
    assert_eq!(
        page.items[0].finished_at.as_deref(),
        Some("2026-01-01T00:00:01Z")
    );
    assert_eq!(page.items[0].mail_message_id.as_deref(), Some("mail-1"));
}

#[test]
fn discover_existing_agent_and_manage_mixed_provider_keys() {
    use httpmock::prelude::*;
    use inkbox::computers::{HostingTarget, ModelKeyInput, ModelProvider};
    use inkbox::identities::ExecutionMode;
    let server = MockServer::start();
    let keys: serde_json::Value =
        serde_json::from_str(include_str!("../../../contracts/model-keys-v2.json")).unwrap();
    let catalog = server.mock(|when, then| {
        when.method(GET)
            .path("/api/v1/computers/hosting/capabilities")
            .query_param("version", "2")
            .query_param("include_pi", "true")
            .query_param("execution_mode", "ephemeral")
            .query_param("identity_id", "agent");
        then.status(200).body(include_str!(
            "../../../contracts/hosting-capabilities-v2.json"
        ));
    });
    let list = server.mock(|when, then| {
        when.method(GET)
            .path("/api/v1/computers/secret-bindings")
            .query_param("version", "2");
        then.status(200).json_body(keys.clone());
    });
    let inspect = server.mock(|when, then| {
        when.method(GET)
            .path("/api/v1/computers/secret-bindings/router")
            .query_param("version", "2");
        then.status(200).json_body(keys["items"][0].clone());
    });
    let create = server.mock(|when, then| {
        when.method(POST)
            .path("/api/v1/computers/secret-bindings")
            .header("Idempotency-Key", "once")
            .json_body(json!({"name":"Router","provider":"openrouter","api_key":"synthetic"}));
        then.status(201).json_body(keys["items"][0].clone());
    });
    let rotate = server.mock(|when, then| {
        when.method(PUT).path("/api/v1/computers/secret-bindings/router")
            .json_body(json!({"name":"Router","provider":"openrouter","api_key":"synthetic","expected_version":1}));
        then.status(200).json_body(json!({"id":"router","version":2,"revoked":false}));
    });
    let client = inkbox::Inkbox::builder("synthetic-key")
        .base_url(server.base_url())
        .build()
        .unwrap();
    let computers = client.computers();
    let result = computers
        .hosting_capabilities_for(
            ExecutionMode::Ephemeral,
            Some(HostingTarget::Identity("agent")),
        )
        .unwrap();
    assert_eq!(result.catalog_revision.as_deref(), Some("catalog-example"));
    assert_eq!(result.execution_mode, Some(ExecutionMode::Ephemeral));
    let item = &result.items[0];
    assert!(item.scoped_model_operations);
    assert_eq!(item.default_model.as_deref(), Some("claude-sonnet-5-6"));
    let router = &item.providers[3];
    assert!(matches!(router.id, ModelProvider::Openrouter));
    assert_eq!(router.routes[0].model_author.as_deref(), Some("anthropic"));
    assert_eq!(router.routes[1].model_author.as_deref(), Some("google"));
    assert_eq!(
        router.default_model.as_deref(),
        Some("or-anthropic-claude-sonnet-5.6")
    );
    assert_eq!(
        router.routes[0].funding,
        ["organization_key", "inkbox_credits"]
    );
    assert_eq!(router.routes[1].funding, ["organization_key"]);
    assert!(matches!(&item.providers[4].id, ModelProvider::Unknown(id) if id == "future"));
    let mixed = computers.model_keys().unwrap();
    assert!(mixed[1].revoked);
    assert!(matches!(&mixed[2].provider, ModelProvider::Unknown(id) if id == "future"));
    assert!(matches!(mixed[3].provider, ModelProvider::Anthropic));
    assert!(matches!(
        computers.model_key("router").unwrap().provider,
        ModelProvider::Openrouter
    ));
    let mut input = ModelKeyInput {
        name: "Router".into(),
        provider: ModelProvider::Openrouter,
        api_key: "synthetic".into(),
    };
    computers.create_model_key(&input, "once").unwrap();
    computers.rotate_model_key("router", &input, 1).unwrap();
    input.provider = mixed[2].provider.clone();
    assert!(serde_json::to_value(&input).is_err());
    assert!(computers.create_model_key(&input, "twice").is_err());
    assert!(computers.rotate_model_key("router", &input, 2).is_err());
    for request in [catalog, list, inspect, create, rotate] {
        request.assert_hits(1);
    }
}

#[test]
fn admission_and_creation_preserve_legacy_and_new_ids_or_leave_resolution_to_server() {
    use httpmock::prelude::*;
    use inkbox::computers::{ComputerHarness, HostingAdmission};
    for model in [
        None,
        Some("gpt-6.1-terra"),
        Some("claude-sonnet-5-5"),
        Some("or-anthropic-claude-sonnet-5.6"),
        Some("future_1.0"),
    ] {
        let server = MockServer::start();
        let mut body = json!({"harness":"hermes","catalog_revision":"catalog-example"});
        let binding = if model == Some("or-anthropic-claude-sonnet-5.6") {
            body["credential_binding_id"] = json!("router");
            Some("router".to_string())
        } else {
            None
        };
        if let Some(id) = model {
            body["default_model"] = json!(id);
        }
        let admission = server.mock(|when, then| {
            when.method(POST)
                .path("/api/v1/computers/hosting/admission")
                .json_body(body.clone());
            then.status(200).json_body(json!({"allowed":true}));
        });
        body["expected_generation"] = json!(0);
        let resolved = model.unwrap_or("claude-sonnet-5-6");
        let configure = server.mock(|when, then| {
            when.method(PUT).path("/api/v1/identities/agent/hosting").json_body(body.clone());
            then.status(200).json_body(json!({
                "mode":"inkbox","identity_id":"agent","state":"ready","generation":1,"applied_generation":1,
                "default_model":resolved,"instructions":"","trigger_events":[],"follow_defaults":true,"idle_timeout_seconds":60
            }));
        });
        let client = inkbox::Inkbox::builder("synthetic-key")
            .base_url(server.base_url())
            .build()
            .unwrap();
        assert!(client
            .computers()
            .hosting_admission_with_revision(
                &HostingAdmission {
                    harness: ComputerHarness::Hermes,
                    tier: None,
                    shape_id: None,
                    credential_binding_id: binding.clone(),
                    default_model: model.map(str::to_owned)
                },
                Some("catalog-example")
            )
            .unwrap());
        let update = HostingUpdate {
            harness: Some("hermes".into()),
            default_model: model.map(str::to_owned),
            credential_binding_id: if binding.is_some() {
                Unset::Value(binding)
            } else {
                Unset::Omit
            },
            catalog_revision: Some("catalog-example".into()),
            ..Default::default()
        };
        assert_eq!(
            client
                .identities()
                .update_hosting("agent", &update)
                .unwrap()
                .default_model,
            resolved
        );
        admission.assert_hits(1);
        configure.assert_hits(1);
    }
}
