use httpmock::{prelude::*, Method::PATCH};
use inkbox::computers::{
    ComputerCreate, ComputerExec, ComputerHarness, ComputerPortSetting, ComputerUpdate,
};
use inkbox::identities::Unset;
use serde_json::json;

fn client(server: &MockServer) -> std::sync::Arc<inkbox::Inkbox> {
    inkbox::Inkbox::builder("synthetic-key")
        .base_url(server.base_url())
        .build()
        .unwrap()
}

fn machine() -> serde_json::Value {
    json!({
        "id": "m1", "organization_id": "org", "identity_id": "i1", "template_id": "base",
        "name": "box", "tier": "small", "vcpus": 2, "memory_mib": 4096, "disk_bytes": 12000000000u64,
        "desired": "running", "observed": "running", "version": 1, "sleep_mode": "always_on",
        "idle_timeout_seconds": 600, "last_activity_at": "2026-12-01T00:00:00Z",
        "default_port": null, "ports": [], "ports_version": 0
    })
}

fn settled(state: &str) -> serde_json::Value {
    json!({"id": "op", "machine_id": "m1", "kind": "exec", "state": state, "error_code": null,
        "created_at": "2026-12-01T00:00:00Z", "updated_at": "2026-12-01T00:00:00Z"})
}

#[test]
fn pi_is_a_hosted_harness_in_the_capability_catalog() {
    let catalog: inkbox::computers::HostingCapabilities =
        serde_json::from_str(include_str!("../../../contracts/hosting-capabilities.json")).unwrap();
    assert!(catalog
        .items
        .iter()
        .any(|item| matches!(item.harness, ComputerHarness::Pi) && item.available));
}

#[test]
fn create_names_the_owner_only_when_given_and_always_sends_a_key() {
    let server = MockServer::start();
    let org = server.mock(|when, then| {
        when.method(POST)
            .path("/api/v1/computers/machines")
            .header("Idempotency-Key", "create-once")
            .json_body(json!({"name": "box", "template_id": "base", "shape_id": "v1-cpu2-ram8gb", "identity_id": "i1"}));
        then.status(202)
            .json_body(json!({"machine": machine(), "operation_id": "op"}));
    });
    let agent = server.mock(|when, then| {
        when.method(POST)
            .path("/api/v1/computers/machines")
            .header_exists("Idempotency-Key")
            .json_body(
                json!({"name": "mine", "template_id": "base", "shape_id": "v1-cpu2-ram8gb"}),
            );
        then.status(202)
            .json_body(json!({"machine": machine(), "operation_id": "op2"}));
    });
    let inkbox = client(&server);
    let computers = inkbox.computers();
    let mut input = ComputerCreate {
        name: "box".into(),
        template_id: "base".into(),
        shape_id: "v1-cpu2-ram8gb".into(),
        identity_id: Some("i1".into()),
    };
    let created = computers.create(&input, Some("create-once")).unwrap();
    assert_eq!(created.machine.identity_id.as_deref(), Some("i1"));
    input.name = "mine".into();
    input.identity_id = None;
    assert_eq!(computers.create(&input, None).unwrap().operation_id, "op2");
    org.assert();
    agent.assert();
}

#[test]
fn reads_updates_and_lifecycle_use_the_machine_routes() {
    let server = MockServer::start();
    let list = server.mock(|when, then| {
        when.method(GET)
            .path("/api/v1/computers/machines")
            .query_param("after", "m0")
            .query_param("limit", "10");
        then.status(200).json_body(json!({"items": [machine()]}));
    });
    let get = server.mock(|when, then| {
        when.method(GET).path("/api/v1/computers/machines/m1");
        then.status(200).json_body(machine());
    });
    let clear = server.mock(|when, then| {
        when.method(PATCH)
            .path("/api/v1/computers/machines/m1")
            .json_body(json!({"expected_ports_version": 0, "ports": [{"port": 8080, "public": false}], "default_port": null}));
        then.status(200).json_body(json!({"id": "m1", "version": 2, "ports_version": 1, "default_port": null,
            "ports": [{"port": 8080, "public": false, "token": "pt_once"}]}));
    });
    let rename = server.mock(|when, then| {
        when.method(PATCH)
            .path("/api/v1/computers/machines/m1")
            .json_body(json!({"expected_version": 2, "name": "renamed"}));
        then.status(200).json_body(json!({"id": "m1", "version": 3, "ports_version": 1, "default_port": null, "ports": []}));
    });
    let start = server.mock(|when, then| {
        when.method(POST)
            .path("/api/v1/computers/machines/m1/actions/start")
            .header("Idempotency-Key", "s");
        then.status(202)
            .json_body(json!({"operation_id": "op-start"}));
    });
    let stop = server.mock(|when, then| {
        when.method(POST)
            .path("/api/v1/computers/machines/m1/actions/stop");
        then.status(202)
            .json_body(json!({"operation_id": "op-stop"}));
    });
    let delete = server.mock(|when, then| {
        when.method(DELETE)
            .path("/api/v1/computers/machines/m1")
            .header_exists("Idempotency-Key");
        then.status(202)
            .json_body(json!({"operation_id": "op-delete"}));
    });
    let inkbox = client(&server);
    let computers = inkbox.computers();
    assert_eq!(computers.list(Some("m0"), Some(10)).unwrap()[0].id, "m1");
    assert_eq!(
        computers.get("m1").unwrap().template_id.as_deref(),
        Some("base")
    );
    let updated = computers
        .update(
            "m1",
            &ComputerUpdate {
                expected_ports_version: Some(0),
                ports: Some(vec![ComputerPortSetting {
                    port: 8080,
                    public: false,
                }]),
                default_port: Unset::Value(None),
                ..Default::default()
            },
        )
        .unwrap();
    assert_eq!(updated.ports[0].token.as_deref(), Some("pt_once"));
    computers
        .update(
            "m1",
            &ComputerUpdate {
                expected_version: Some(2),
                name: Some("renamed".into()),
                ..Default::default()
            },
        )
        .unwrap();
    assert_eq!(
        computers.start("m1", Some("s")).unwrap().operation_id,
        "op-start"
    );
    assert_eq!(computers.stop("m1", None).unwrap().operation_id, "op-stop");
    assert_eq!(
        computers.delete("m1", None).unwrap().operation_id,
        "op-delete"
    );
    for mock in [list, get, clear, rename, start, stop, delete] {
        mock.assert();
    }
}

#[test]
fn exec_waits_for_the_result_and_joins_streamed_output() {
    let server = MockServer::start();
    let started = server.mock(|when, then| {
        when.method(POST)
            .path("/api/v1/computers/machines/m1/execs")
            .json_body(
                json!({"argv": ["/bin/sh", "-c", "echo hi"], "env": {}, "cwd": "/",
                "timeout_ms": 300000, "output_limit_bytes": 1048576}),
            );
        then.status(202)
            .json_body(json!({"id": "e1", "operation_id": "op"}));
    });
    let operation = server.mock(|when, then| {
        when.method(GET).path("/api/v1/computers/operations/op");
        then.status(200).json_body(settled("succeeded"));
    });
    let receipt = |state: &str| {
        json!({"exec_id": "e1", "state": state, "exit_code": if state == "exited" { json!(3) } else { json!(null) },
        "signal": null, "stdout_bytes": 6, "stderr_bytes": 1, "stdout_truncated": false, "stderr_truncated": false})
    };
    let inspect = server.mock(|when, then| {
        when.method(GET).path("/api/v1/computers/execs/e1");
        then.status(200)
            .json_body(json!({"id": "e1", "receipt": receipt("exited"), "terminal": true}));
    });
    let first = json!({"type": "exec", "receipt": receipt("running"),
        "stdout": {"data_base64": "aGVs", "next_offset": 3}, "stderr": {"data_base64": "", "next_offset": 0}});
    let second = json!({"type": "exec", "receipt": receipt("exited"),
        "stdout": {"data_base64": "bG8K", "next_offset": 6}, "stderr": {"data_base64": "IQ==", "next_offset": 1}});
    let events = server.mock(|when, then| {
        when.method(GET).path("/api/v1/computers/execs/e1/events");
        then.status(200)
            .header("content-type", "text/event-stream")
            .body(format!(
                "id: 1\nevent: exec\ndata: {first}\n\n: keepalive\n\nid: 2\nevent: exec\ndata: {second}\n\n"
            ));
    });
    let result = client(&server)
        .computers()
        .exec("m1", &ComputerExec::shell("echo hi"), None)
        .unwrap();
    assert_eq!(result.stdout, "hello\n");
    assert_eq!(result.stderr, "!");
    assert_eq!(result.state, "exited");
    assert_eq!(result.exit_code, Some(3));
    for mock in [started, operation, inspect, events] {
        mock.assert();
    }
}

#[test]
fn exec_that_never_starts_reports_failed() {
    let server = MockServer::start();
    server.mock(|when, then| {
        when.method(POST)
            .path("/api/v1/computers/machines/m1/execs");
        then.status(202)
            .json_body(json!({"id": "e1", "operation_id": "op"}));
    });
    server.mock(|when, then| {
        when.method(GET).path("/api/v1/computers/operations/op");
        then.status(200).json_body(settled("failed"));
    });
    let inspect = server.mock(|when, then| {
        when.method(GET).path("/api/v1/computers/execs/e1");
        then.status(200).json_body(json!({"terminal": true}));
    });
    let result = client(&server)
        .computers()
        .exec(
            "m1",
            &ComputerExec::argv(vec!["/bin/true".into()]),
            Some("k"),
        )
        .unwrap();
    assert_eq!(result.state, "failed");
    assert!(result.stdout.is_empty());
    inspect.assert_hits(0);
}

#[test]
fn exec_with_an_uncertain_dispatch_reports_outcome_unknown() {
    for (state, code) in [
        ("outcome_unknown", "worker_replaced"),
        ("failed", "outcome_unknown"),
    ] {
        let server = MockServer::start();
        server.mock(|when, then| {
            when.method(POST)
                .path("/api/v1/computers/machines/m1/execs");
            then.status(202)
                .json_body(json!({"id": "e1", "operation_id": "op"}));
        });
        let mut operation = settled(state);
        operation["error_code"] = json!(code);
        server.mock(|when, then| {
            when.method(GET).path("/api/v1/computers/operations/op");
            then.status(200).json_body(operation);
        });
        let result = client(&server)
            .computers()
            .exec("m1", &ComputerExec::shell("make"), None)
            .unwrap();
        assert_eq!(result.state, "outcome_unknown");
    }
}

#[test]
fn exec_trusts_the_terminal_receipt_and_flags_output_it_could_not_read() {
    for (receipt, state, exit_code, streams) in [
        (
            json!({"state": "exited", "exit_code": 0, "stdout_bytes": 5}),
            "exited",
            Some(0),
            3,
        ),
        (
            json!({"state": "outcome_unknown"}),
            "outcome_unknown",
            None,
            1,
        ),
    ] {
        let server = MockServer::start();
        server.mock(|when, then| {
            when.method(POST)
                .path("/api/v1/computers/machines/m1/execs");
            then.status(202)
                .json_body(json!({"id": "e1", "operation_id": "op"}));
        });
        server.mock(|when, then| {
            when.method(GET).path("/api/v1/computers/operations/op");
            then.status(200).json_body(settled("succeeded"));
        });
        server.mock(|when, then| {
            when.method(GET).path("/api/v1/computers/execs/e1");
            then.status(200)
                .json_body(json!({"id": "e1", "receipt": receipt, "terminal": true}));
        });
        let short = json!({"receipt": {"state": "exited", "exit_code": 0, "stdout_bytes": 5},
            "stdout": {"data_base64": "aGU=", "next_offset": 2}});
        let events = server.mock(|when, then| {
            when.method(GET).path("/api/v1/computers/execs/e1/events");
            then.status(200)
                .header("content-type", "text/event-stream")
                .body(format!("id: 1\nevent: exec\ndata: {short}\n\n"));
        });
        let result = client(&server)
            .computers()
            .exec("m1", &ComputerExec::shell("make"), None)
            .unwrap();
        assert_eq!(result.state, state);
        assert_eq!(result.exit_code, exit_code);
        assert_eq!(result.stdout, "he");
        assert_eq!(result.stdout_truncated, streams == 3);
        events.assert_hits(streams);
    }
}

#[test]
fn files_read_every_chunk_and_writes_wait_for_their_operation() {
    let server = MockServer::start();
    let head = server.mock(|when, then| {
        when.method(GET)
            .path("/api/v1/computers/machines/m1/files")
            .query_param("path", "/tmp/a")
            .query_param("offset", "0");
        then.status(200)
            .header("x-eof", "false")
            .header("x-next-offset", "3")
            .body("abc");
    });
    let tail = server.mock(|when, then| {
        when.method(GET)
            .path("/api/v1/computers/machines/m1/files")
            .query_param("offset", "3");
        then.status(200)
            .header("x-eof", "true")
            .header("x-next-offset", "5")
            .body("de");
    });
    let write = server.mock(|when, then| {
        when.method(PUT)
            .path("/api/v1/computers/machines/m1/files")
            .query_param("path", "/tmp/b")
            .query_param("mode", "384")
            .header("content-type", "application/octet-stream")
            .header_exists("Idempotency-Key")
            .body("payload");
        then.status(202).json_body(json!({"operation_id": "op"}));
    });
    let operation = server.mock(|when, then| {
        when.method(GET).path("/api/v1/computers/operations/op");
        then.status(200).json_body(settled("succeeded"));
    });
    let inkbox = client(&server);
    let computers = inkbox.computers();
    assert_eq!(computers.read_file("m1", "/tmp/a").unwrap(), b"abcde");
    let written = computers
        .write_file("m1", "/tmp/b", b"payload".to_vec(), None, None)
        .unwrap();
    assert_eq!(written.state, "succeeded");
    for mock in [head, tail, write, operation] {
        mock.assert();
    }
}

#[test]
fn snapshots_and_forks_send_versioned_bodies() {
    let server = MockServer::start();
    let snapshot = server.mock(|when, then| {
        when.method(POST)
            .path("/api/v1/computers/machines/m1/snapshots")
            .json_body(json!({"expected_version": 4}));
        then.status(202)
            .json_body(json!({"operation_id": "op", "version": 5, "snapshot_id": "s1"}));
    });
    let fork = server.mock(|when, then| {
        when.method(POST)
            .path("/api/v1/computers/machines/m1/forks")
            .json_body(
                json!({"snapshot_id": "s1", "destination_name": "copy", "expected_version": 5}),
            );
        then.status(202)
            .json_body(json!({"workflow_id": "w", "machine_id": "m2", "operation_id": "op2"}));
    });
    let inkbox = client(&server);
    let computers = inkbox.computers();
    let started = computers.create_snapshot("m1", 4, None).unwrap();
    assert_eq!(started.snapshot_id, "s1");
    assert_eq!(
        computers
            .fork("m1", "s1", "copy", 5, None)
            .unwrap()
            .machine_id,
        "m2"
    );
    snapshot.assert();
    fork.assert();
}

#[test]
fn quarantined_forks_activate_with_their_published_generation() {
    let server = MockServer::start();
    server.mock(|when, then| {
        when.method(GET).path("/api/v1/computers/machines/m2");
        let mut child = machine();
        child["id"] = json!("m2");
        child["observed"] = json!("quarantined");
        child["version"] = json!(2);
        child["activation_generation"] = json!("g7");
        then.status(200).json_body(child);
    });
    let activate = server.mock(|when, then| {
        when.method(POST)
            .path("/api/v1/computers/machines/m2/actions/activate")
            .header("Idempotency-Key", "a")
            .json_body(json!({"expected_version": 2, "generation": "g7", "acknowledge_copied_secrets": true}));
        then.status(202)
            .json_body(json!({"operation_id": "op", "version": 3, "snapshot_id": null}));
    });
    let inkbox = client(&server);
    let computers = inkbox.computers();
    let child = computers.get("m2").unwrap();
    let generation = child.activation_generation.unwrap();
    let started = computers
        .activate("m2", &generation, child.version, Some("a"))
        .unwrap();
    assert_eq!(started.version, 3);
    activate.assert();
}

#[test]
fn computer_error_codes_surface_on_the_error() {
    let server = MockServer::start();
    server.mock(|when, then| {
        when.method(POST)
            .path("/api/v1/computers/machines/m1/forks");
        then.status(409)
            .json_body(json!({"error": {"code": "hosted_computer",
            "message": "hosted computer", "retryable": false, "request_id": "r"}}));
    });
    let inkbox = client(&server);
    let error = inkbox
        .computers()
        .fork("m1", "s1", "copy", 1, None)
        .unwrap_err();
    assert!(error.to_string().contains("hosted_computer"), "{error}");
}

#[test]
fn paused_owner_surfaces_identity_paused() {
    let server = MockServer::start();
    server.mock(|when, then| {
        when.method(POST).path("/api/v1/computers/machines");
        then.status(409)
            .json_body(json!({"error": {"code": "identity_paused",
            "message": "identity paused", "retryable": false, "request_id": "r"}}));
    });
    let inkbox = client(&server);
    let input = ComputerCreate {
        name: "box".into(),
        template_id: "t1".into(),
        shape_id: "s1".into(),
        identity_id: Some("i1".into()),
    };
    let error = inkbox.computers().create(&input, None).unwrap_err();
    assert!(error.to_string().contains("identity_paused"), "{error}");
}

#[test]
fn owner_only_url_errors_are_recognized_in_both_error_shapes() {
    let server = MockServer::start();
    server.mock(|when, then| {
        when.method(PATCH).path("/api/v1/computers/machines/m1");
        then.status(403)
            .json_body(json!({"error": {"code": "url_management_owner_only",
            "message": "url management owner only", "retryable": false, "request_id": "r"}}));
    });
    server.mock(|when, then| {
        when.method(PATCH).path("/api/v1/computers/machines/m2");
        then.status(403)
            .json_body(json!({"detail": {"error": "url_management_owner_only"}}));
    });
    server.mock(|when, then| {
        when.method(PATCH).path("/api/v1/computers/machines/m3");
        then.status(403)
            .json_body(json!({"error": {"code": "forbidden"}}));
    });
    let inkbox = client(&server);
    let computers = inkbox.computers();
    let update = ComputerUpdate {
        expected_ports_version: Some(0),
        ports: Some(vec![]),
        ..Default::default()
    };
    for id in ["m1", "m2"] {
        let error = computers.update(id, &update).unwrap_err();
        assert!(error.is_url_management_owner_only(), "{id}: {error}");
    }
    let other = computers.update("m3", &update).unwrap_err();
    assert!(!other.is_url_management_owner_only());
    assert!(other.to_string().contains("forbidden"));
}

#[test]
fn command_pages_keep_their_cursors_and_cancellation_is_asynchronous() {
    let server = MockServer::start();
    server.mock(|when, then| {
        when.method(GET).path("/api/v1/computers/machines/m/execs").query_param("after","e").query_param("limit","2");
        then.status(200).json_body(json!({"items":[{"id":"job","started_at":"2026-01-01T00:00:00Z","state":"running","command_sha256":null}],"next_cursor":"job"}));
    });
    server.mock(|when, then| {
        when.method(GET).path("/api/v1/computers/execs/job/events").query_param("snapshot","true").query_param("after","7");
        then.status(200).json_body(json!({"events":[],"terminal":false,"receipt":null,"more_output":false,"next_cursor":7}));
    });
    server.mock(|when, then| {
        when.method(POST).path("/api/v1/computers/execs/job/cancel");
        then.status(202).json_body(json!({"operation_id":"op"}));
    });
    let inkbox = client(&server);
    let api = inkbox.computers();
    let page = api.list_execs("m", Some("e"), Some(2)).unwrap();
    assert_eq!(page.next_cursor.as_deref(), Some("job"));
    let snapshot = api.exec_events(&page.items[0].id, 7).unwrap();
    assert!(!snapshot.terminal);
    assert_eq!(snapshot.next_cursor, 7);
    assert_eq!(api.cancel_exec("job").unwrap().operation_id, "op");
}

#[test]
fn versioned_files_preserve_bytes_and_delete_only_the_inspected_version() {
    let server = MockServer::start();
    let files = "/api/v1/computers/machines/m/files";
    server.mock(|when,then|{
        when.method(POST).path(format!("{files}/transfers")).json_body(json!({"action":"inspect","transfer_id":"t","path":"/a","disk_generation":"initial"}));
        then.status(200).json_body(json!({"size_bytes":3,"version":"v"}));
    });
    server.mock(|when, then| {
        when.method(GET)
            .path(format!("{files}/transfers/t"))
            .query_param("version", "v")
            .query_param("offset", "1")
            .query_param("disk_generation", "initial");
        then.status(200).body(vec![0u8, 255]);
    });
    server.mock(|when, then| {
        when.method(PUT)
            .path(format!("{files}/transfers/t"))
            .query_param("offset", "0")
            .body("abc");
        then.status(200).json_body(json!({"next_offset":3}));
    });
    server.mock(|when,then|{
        when.method(POST).path(format!("{files}/transfers")).header("idempotency-key","publish").json_body(json!({"action":"publish","transfer_id":"t","path":"/a","disk_generation":"initial","size_bytes":3,"sha256":"a".repeat(64)}));
        then.status(202).json_body(json!({"operation_id":"created"}));
    });
    server.mock(|when, then| {
        when.method(DELETE)
            .path(files)
            .header("idempotency-key", "remove")
            .json_body(
                json!({"transfer_id":"t","path":"/a","disk_generation":"initial","version":"v"}),
            );
        then.status(202)
            .json_body(json!({"operation_id":"deleted"}));
    });
    let inkbox = client(&server);
    let api = inkbox.computers();
    let file = inkbox::computers::ComputerFileTransfer {
        transfer_id: "t".into(),
        path: "/a".into(),
        disk_generation: "initial".into(),
    };
    let info = api.inspect_file("m", &file).unwrap();
    assert_eq!(
        api.read_file_chunk("m", &file, &info.version, 1).unwrap(),
        [0, 255]
    );
    assert_eq!(
        api.write_file_chunk("m", &file, 0, b"abc".to_vec())
            .unwrap(),
        3
    );
    assert_eq!(
        api.publish_file("m", &file, 3, &"a".repeat(64), Some("publish"))
            .unwrap()
            .operation_id,
        "created"
    );
    assert_eq!(
        api.delete_file("m", &file, &info.version, Some("remove"))
            .unwrap()
            .operation_id,
        "deleted"
    );
    server.mock(|when,then|{
        when.method(POST).path(format!("{files}/transfers")).header("idempotency-key","restore").json_body(json!({"action":"restore","transfer_id":"t","path":"/a","disk_generation":"initial","version":"v"}));
        then.status(202).json_body(json!({"operation_id":"restored"}));
    });
    assert_eq!(
        api.restore_file("m", &file, &info.version, Some("restore"))
            .unwrap()
            .operation_id,
        "restored"
    );
}
