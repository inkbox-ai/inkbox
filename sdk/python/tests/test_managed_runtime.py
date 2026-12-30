import asyncio
import json
import os
import subprocess
import sys
import time
from uuid import uuid4

import sqlite3

import pytest

from inkbox import managed_chat
from inkbox.managed_chat import ChatRuntime, Journal, TranscriptUnconfirmed
from inkbox.managed_inbox import MAX_DIAGNOSTICS_BYTES, InboxError, ManagedInbox


def event(activation, number=1, scope=None):
    identifier = "evt_" + f"{number:064x}"
    value = {"id": identifier, "event_type": "message.received", "data": {"body": "Example"},
             "hosted_delivery": {"version": 1, "activation_id": activation,
                                 "event_id": identifier, "starts_agent": True}}
    if scope:
        value["companion"] = {"scope_id": scope}
    return value


def spec(identifier="turn"):
    return {"run_id": identifier, "session_id": "conversation", "harness": "claude_code",
            "prompt": "Example", "deadline_unix_ms": int(time.time() * 1000) + 60000}


def test_inbox_acceptance_survives_process_exit_and_duplicate_projection_refresh(tmp_path):
    activation, path = str(uuid4()), tmp_path / "events" / "inbox.sqlite"
    code = """import json, os, sys
from pathlib import Path
from inkbox.managed_inbox import ManagedInbox
inbox = ManagedInbox(Path(sys.argv[1]), sys.argv[2])
inbox.accept(json.loads(sys.argv[3]))
os._exit(0)
"""
    subprocess.run([sys.executable, "-c", code, str(path), activation, json.dumps(event(activation))], check=True)
    inbox = ManagedInbox(path, activation)
    try:
        receipt = inbox.accept(event(activation))
        refreshed = event(activation) | {"data": {"body": "Refreshed"}}
        assert inbox.accept(refreshed) == receipt
        assert inbox.claim() == (refreshed["id"], refreshed)
        assert inbox.finish(refreshed["id"], completed=True)
        assert inbox.accept(refreshed) == receipt | {"state": "completed"}
        assert inbox.claim() is None
        with pytest.raises(InboxError):
            inbox.accept(event(str(uuid4())))
        if os.name == "posix":
            assert os.stat(path).st_mode & 0o077 == 0
    finally:
        inbox.close()


def test_inbox_accepts_deliveries_up_to_two_mebibytes(tmp_path):
    activation = str(uuid4())
    inbox = ManagedInbox(tmp_path / "inbox.sqlite", activation)
    try:
        large = event(activation) | {"data": {"body": "x" * (1024 * 1024)}}
        assert inbox.accept(large)["state"] == "accepted"
        with pytest.raises(InboxError, match="size limit"):
            inbox.accept(event(activation, 2) | {"data": {"body": "x" * (2 * 1024 * 1024)}})
    finally:
        inbox.close()


def test_inbox_measures_non_ascii_deliveries_in_utf8_bytes(tmp_path):
    activation = str(uuid4())
    inbox = ManagedInbox(tmp_path / "inbox.sqlite", activation)
    try:
        body = "\u00e9" * (800 * 1024)
        large = event(activation) | {"data": {"body": body}}
        assert inbox.accept(large)["state"] == "accepted"
        assert inbox.accept(event(activation) | {"data": {"body": body + "\u00e9"}})["state"] == "accepted"
        assert inbox.claim()[1]["data"]["body"] == body + "\u00e9"
    finally:
        inbox.close()


@pytest.mark.parametrize("proof", [True, False, None, 1])
def test_inbox_restart_requires_positive_proof_before_retrying_admission(tmp_path, proof):
    activation, path = str(uuid4()), tmp_path / "inbox.sqlite"
    inbox = ManagedInbox(path, activation)
    value = event(activation)
    checkpoint = {"position": 7}
    try:
        inbox.accept(value)
        identifier, _ = inbox.claim()
        token = inbox.begin_preparation(identifier)
        with pytest.raises(InboxError):
            inbox.begin_admission(identifier, "wrong", checkpoint)
        inbox.begin_admission(identifier, token, checkpoint)
        with pytest.raises(InboxError):
            inbox.defer(identifier, delay_seconds=0)
        with pytest.raises(InboxError):
            inbox.begin_preparation(identifier)
        with pytest.raises(InboxError):
            inbox.end_preparation(identifier, token)
    finally:
        inbox.close()

    checked = []
    def confirm(event_id, saved):
        checked.append((event_id, saved))
        return proof

    inbox = ManagedInbox(path, activation, confirm_unadmitted=confirm if proof is not None else None)
    try:
        assert checked == ([] if proof is None else [(identifier, checkpoint)])
        assert inbox.claim() == ((identifier, value) if proof is True else None)
    finally:
        inbox.close()
    inbox = ManagedInbox(path, activation, confirm_unadmitted=lambda *_: True)
    try:
        assert inbox.accept(value)["state"] == "unknown"
        assert inbox.claim() is None
    finally:
        inbox.close()


def test_inbox_restart_replays_only_unfinished_preparation(tmp_path):
    activation, path = str(uuid4()), tmp_path / "inbox.sqlite"
    inbox = ManagedInbox(path, activation)
    waiting, started = event(activation), event(activation, 2)
    try:
        inbox.accept(waiting)
        with pytest.raises(InboxError):
            inbox.begin_preparation(waiting["id"])
        first, _ = inbox.claim()
        token = inbox.begin_preparation(first)
        assert inbox.claim() is None
        inbox.accept(started)
        second, _ = inbox.claim()
        inbox.end_preparation(second, inbox.begin_preparation(second))
    finally:
        inbox.close()

    inbox = ManagedInbox(path, activation)
    try:
        assert inbox.accept(started)["state"] == "unknown"
        assert inbox.claim() == (first, waiting)
        current = inbox.begin_preparation(first)
        with pytest.raises(InboxError):
            inbox.end_preparation(first, token)
        inbox.defer(first, delay_seconds=0)
        assert inbox.claim() == (first, waiting)
        with pytest.raises(InboxError):
            inbox.end_preparation(first, current)
        assert inbox.claim() is None
    finally:
        inbox.close()

    inbox = ManagedInbox(path, activation)
    try:
        assert inbox.accept(waiting)["state"] == "unknown"
        assert inbox.claim() is None
    finally:
        inbox.close()


def test_inbox_uncertain_execution_requires_owner_replacement_before_quarantine(tmp_path, monkeypatch):
    activation, path = str(uuid4()), tmp_path / "events" / "inbox.sqlite"
    monkeypatch.setenv("INKBOX_MANAGED_OWNER_ID", "owner-one")
    inbox = ManagedInbox(path, activation)
    receipt = inbox.accept(event(activation))
    inbox.claim()
    inbox.close()
    inbox = ManagedInbox(path, activation)
    try:
        assert inbox.accept(event(activation)) == receipt | {"state": "unknown"}
        assert inbox.claim() is None
        with pytest.raises(InboxError):
            inbox.quarantine(event(activation)["id"])
        monkeypatch.setenv("INKBOX_MANAGED_OWNER_ID", "owner-two")
        assert inbox.quarantine(event(activation)["id"])["quarantined"]
    finally:
        inbox.close()


def test_inbox_failed_outcome_settles_and_reports_latest_failure(tmp_path):
    activation = str(uuid4())
    inbox = ManagedInbox(tmp_path / "inbox.sqlite", activation)
    try:
        assert inbox.latest_failure() is None
        inbox.accept(event(activation))
        identifier, _ = inbox.claim()
        assert inbox.finish(identifier, completed=False, failure="model_quota_exceeded")
        summary = inbox.summary()
        assert summary["unknown"] == summary["unsettled"] == summary["in_flight"] == 0
        assert summary["review_required"] == 0
        failure = inbox.latest_failure()
        assert failure["event_id"] == identifier and failure["code"] == "model_quota_exceeded"
        assert failure["finished_unix_ms"] == inbox.last_completed_unix_ms() > 0
        assert inbox.db.execute("SELECT payload,bytes,settled_at IS NOT NULL FROM deliveries").fetchone() == (None, 0, 1)
        assert not inbox.finish(identifier, completed=False, failure="model_quota_exceeded")
    finally:
        inbox.close()


def test_inbox_latest_failure_clears_only_after_a_later_agent_turn_completes(tmp_path):
    activation = str(uuid4())
    inbox = ManagedInbox(tmp_path / "inbox.sqlite", activation)
    try:
        def run(number, *, starts_agent=True, scope=None, **outcome):
            envelope = event(activation, number, scope)
            envelope["hosted_delivery"]["starts_agent"] = starts_agent
            inbox.accept(envelope)
            identifier, _ = inbox.claim(protocol_only=not starts_agent)
            assert identifier == envelope["id"]
            assert inbox.finish(identifier, **outcome)
            time.sleep(0.01)
            return identifier

        run(1, completed=True)
        failed = run(2, completed=False, failure="model_unavailable")
        assert inbox.latest_failure()["event_id"] == failed
        run(3, starts_agent=False, completed=True)
        run(4, scope="conversation", completed=True)
        run(5, completed=False)
        assert inbox.latest_failure()["event_id"] == failed
        run(6, completed=True)
        assert inbox.latest_failure() is None
        failed = run(7, completed=False, failure="model_quota_exceeded")
        assert inbox.latest_failure()["event_id"] == failed
        # A companion delivery that is itself the agent turn says so explicitly.
        run(8, scope="conversation", completed=True, agent_turn=True)
        assert inbox.latest_failure() is None
        failed = run(9, completed=False, failure="model_auth_failed")
        run(10, completed=True, agent_turn=False)
        assert inbox.latest_failure()["event_id"] == failed
    finally:
        inbox.close()


def test_inbox_sender_rejection_is_not_cleared_by_later_turns(tmp_path):
    activation = str(uuid4())
    inbox = ManagedInbox(tmp_path / "inbox.sqlite", activation)
    try:
        def run(number, **outcome):
            inbox.accept(event(activation, number))
            identifier, _ = inbox.claim()
            assert inbox.finish(identifier, **outcome)
            time.sleep(0.01)
            return identifier

        rejected = run(1, completed=False, failure="native_sender_not_authorized")
        run(2, completed=True)
        assert inbox.latest_failure()["event_id"] == rejected
        failed = run(3, completed=False, failure="model_unavailable")
        assert inbox.latest_failure()["event_id"] == failed
        run(4, completed=True)
        assert inbox.latest_failure()["event_id"] == rejected
        with pytest.raises(InboxError):
            inbox.finish(rejected, completed=True, agent_turn="yes")
    finally:
        inbox.close()


def test_inbox_failed_outcome_does_not_hold_its_conversation(tmp_path):
    activation = str(uuid4())
    inbox = ManagedInbox(tmp_path / "inbox.sqlite", activation)
    try:
        for number in (1, 2, 3):
            inbox.accept(event(activation, number, scope="conversation"))
        assert inbox.claim()[0] == event(activation, 1)["id"]
        assert inbox.finish(event(activation, 1)["id"], completed=False, failure="model_auth_failed")
        assert inbox.claim()[0] == event(activation, 2)["id"]
        assert inbox.finish(event(activation, 2)["id"], completed=False)
        assert inbox.claim() is None
        assert inbox.summary()["pending"] == 0
    finally:
        inbox.close()


def test_inbox_deferred_delivery_holds_its_conversation_until_due(tmp_path, monkeypatch):
    activation = str(uuid4())
    now = [1000.0]
    monkeypatch.setattr("inkbox.managed_inbox.time.time", lambda: now[0])
    inbox = ManagedInbox(tmp_path / "inbox.sqlite", activation)
    try:
        inbox.accept(event(activation, 1, scope="conversation"))
        inbox.accept(event(activation, 2, scope="conversation"))
        inbox.accept(event(activation, 3, scope="other"))
        first = event(activation, 1)["id"]
        assert inbox.claim()[0] == first
        inbox.defer(first, delay_seconds=30)
        assert inbox.claim()[0] == event(activation, 3)["id"]
        assert inbox.claim() is None
        now[0] += 30
        assert inbox.claim()[0] == first
        assert inbox.finish(first, completed=True)
        assert inbox.claim()[0] == event(activation, 2)["id"]
    finally:
        inbox.close()


@pytest.mark.parametrize("outcome", [
    {"completed": False, "failure": "unlisted_code"},
    {"completed": True, "failure": "model_unavailable"},
    {"completed": False, "failure": ["model_unavailable"]},
])
def test_inbox_rejects_invalid_failure_outcomes(tmp_path, outcome):
    activation = str(uuid4())
    inbox = ManagedInbox(tmp_path / "inbox.sqlite", activation)
    try:
        inbox.accept(event(activation))
        identifier, _ = inbox.claim()
        with pytest.raises(InboxError):
            inbox.finish(identifier, **outcome)
        assert inbox.summary()["in_flight"] == 1
        assert inbox.latest_failure() is None
    finally:
        inbox.close()


def test_inbox_vanished_dispatch_stays_unknown_and_unsettled(tmp_path, monkeypatch):
    activation, path = str(uuid4()), tmp_path / "inbox.sqlite"
    monkeypatch.setenv("INKBOX_MANAGED_OWNER_ID", "owner-one")
    inbox = ManagedInbox(path, activation)
    inbox.accept(event(activation))
    inbox.claim()
    assert inbox.summary()["in_flight"] == 1
    inbox.close()
    inbox = ManagedInbox(path, activation)
    try:
        summary = inbox.summary()
        assert (summary["in_flight"], summary["unsettled"], summary["unknown"]) == (0, 1, 1)
        assert inbox.latest_failure() is None
    finally:
        inbox.close()


def test_inbox_summary_separates_in_flight_unsettled_and_review_required(tmp_path, monkeypatch):
    activation = str(uuid4())
    monkeypatch.setenv("INKBOX_MANAGED_OWNER_ID", "owner-one")
    inbox = ManagedInbox(tmp_path / "inbox.sqlite", activation)
    try:
        for number in (1, 2, 3, 4):
            inbox.accept(event(activation, number))
        inbox.finish(inbox.claim()[0], completed=False)
        inbox.finish(inbox.claim()[0], completed=False, failure="model_unavailable")
        inbox.claim()
        assert inbox.summary() == {"pending": 1, "active": 1, "in_flight": 1, "unsettled": 1,
                                   "unknown": 1, "review_required": 0}
        monkeypatch.setenv("INKBOX_MANAGED_OWNER_ID", "owner-two")
        assert inbox.summary() == {"pending": 1, "active": 1, "in_flight": 1, "unsettled": 0,
                                   "unknown": 0, "review_required": 1}
    finally:
        inbox.close()


def test_inbox_adds_failure_column_to_existing_file_in_place(tmp_path):
    activation, path = str(uuid4()), tmp_path / "inbox.sqlite"
    previous = sqlite3.connect(path)
    previous.executescript("""
        CREATE TABLE deliveries (
            activation TEXT NOT NULL, event_id TEXT NOT NULL, receipt TEXT NOT NULL UNIQUE,
            digest TEXT NOT NULL, payload TEXT, bytes INTEGER NOT NULL,
            state TEXT NOT NULL CHECK(state IN ('pending','dispatching','completed','unknown')),
            received REAL NOT NULL, finished REAL, owner_id TEXT, boot_id TEXT, settled_at REAL,
            PRIMARY KEY(activation,event_id)
        );
        CREATE INDEX deliveries_pending ON deliveries(activation,state,received);
    """)
    envelope = event(activation)
    previous.execute("INSERT INTO deliveries(activation,event_id,receipt,digest,payload,bytes,state,received) VALUES(?,?,?,?,?,?,'pending',?)",
                     (activation, envelope["id"], "receipt", "digest", json.dumps(envelope), 1, time.time()))
    previous.commit()
    previous.close()
    os.chmod(path, 0o600)
    inbox = ManagedInbox(path, activation)
    try:
        assert "failure_code" in {row[1] for row in inbox.db.execute("PRAGMA table_info(deliveries)")}
        assert inbox.claim() == (envelope["id"], envelope)
        assert inbox.finish(envelope["id"], completed=False, failure="native_sender_not_authorized")
        assert inbox.latest_failure()["code"] == "native_sender_not_authorized"
    finally:
        inbox.close()


def test_inbox_upgrades_existing_file_with_retry_columns(tmp_path):
    activation, path = str(uuid4()), tmp_path / "inbox.sqlite"
    previous = sqlite3.connect(path)
    previous.executescript("""
        CREATE TABLE deliveries (
            activation TEXT NOT NULL, event_id TEXT NOT NULL, receipt TEXT NOT NULL UNIQUE,
            digest TEXT NOT NULL, payload TEXT, bytes INTEGER NOT NULL,
            state TEXT NOT NULL CHECK(state IN ('pending','dispatching','completed','unknown')),
            received REAL NOT NULL, finished REAL, owner_id TEXT, boot_id TEXT, settled_at REAL,
            failure_code TEXT, agent_turn INTEGER,
            PRIMARY KEY(activation,event_id)
        );
        CREATE INDEX deliveries_pending ON deliveries(activation,state,received);
    """)
    envelope = event(activation)
    previous.execute("INSERT INTO deliveries(activation,event_id,receipt,digest,payload,bytes,state,received) VALUES(?,?,?,?,?,?,'pending',?)",
                     (activation, envelope["id"], "receipt", "digest", json.dumps(envelope), 1, time.time()))
    previous.commit()
    previous.close()
    os.chmod(path, 0o600)
    inbox = ManagedInbox(path, activation)
    try:
        assert inbox.db.execute("SELECT attempts,not_before,diagnostics FROM deliveries").fetchone() == (0, None, None)
        assert inbox.claim() == (envelope["id"], envelope)
        assert inbox.finish(envelope["id"], completed=False, failure="native_dispatch_failed")
        assert inbox.latest_failure()["code"] == "native_dispatch_failed"
    finally:
        inbox.close()
    ManagedInbox(path, activation).close()


def test_inbox_defer_returns_delivery_to_pending_until_due(tmp_path, monkeypatch):
    activation, path = str(uuid4()), tmp_path / "inbox.sqlite"
    now = [1000.0]
    monkeypatch.setattr("inkbox.managed_inbox.time.time", lambda: now[0])
    inbox = ManagedInbox(path, activation)
    try:
        inbox.accept(event(activation, 1))
        inbox.accept(event(activation, 2))
        first, _ = inbox.claim()
        assert inbox.defer(first, delay_seconds=30, diagnostics={"error": "starting"}) == 1
        assert inbox.diagnostics(first) == {"error": "starting"}
        assert inbox.summary()["pending"] == 2
        second, _ = inbox.claim()
        assert second != first
        assert inbox.claim() is None
        now[0] += 30
        assert inbox.claim()[0] == first
        assert inbox.defer(first, delay_seconds=0) == 2
        assert inbox.diagnostics(first) == {"error": "starting"}
    finally:
        inbox.close()
    inbox = ManagedInbox(path, activation)
    try:
        assert inbox.claim()[0] == first
        with pytest.raises(InboxError):
            inbox.defer(event(activation, 3)["id"], delay_seconds=1)
        for delay in (-1, float("nan"), float("inf"), True, "1"):
            with pytest.raises(InboxError):
                inbox.defer(first, delay_seconds=delay)
        assert inbox.summary()["in_flight"] == 1
    finally:
        inbox.close()


def test_inbox_rejects_diagnostics_over_the_size_limit(tmp_path):
    activation = str(uuid4())
    inbox = ManagedInbox(tmp_path / "inbox.sqlite", activation)
    try:
        inbox.accept(event(activation))
        identifier, _ = inbox.claim()
        fits = {"m": "x" * (MAX_DIAGNOSTICS_BYTES - len('{"m":""}'))}
        too_large = {"m": "x" * (MAX_DIAGNOSTICS_BYTES - len('{"m":""}') + 1)}
        for invalid in (too_large, {"m": "\u00e9" * MAX_DIAGNOSTICS_BYTES}, ["list"], {"m": float("nan")}, {"m": object()}):
            with pytest.raises(ValueError):
                inbox.defer(identifier, delay_seconds=1, diagnostics=invalid)
            with pytest.raises(ValueError):
                inbox.finish(identifier, completed=False, diagnostics=invalid)
        assert inbox.diagnostics(identifier) is None
        assert inbox.summary()["in_flight"] == 1
        assert inbox.defer(identifier, delay_seconds=0, diagnostics=fits) == 1
        assert inbox.diagnostics(identifier) == fits
    finally:
        inbox.close()


def test_inbox_finish_stores_diagnostics(tmp_path):
    activation = str(uuid4())
    inbox = ManagedInbox(tmp_path / "inbox.sqlite", activation)
    try:
        inbox.accept(event(activation, 1))
        inbox.accept(event(activation, 2))
        failed, _ = inbox.claim()
        assert inbox.finish(failed, completed=False, failure="native_dispatch_failed",
                            diagnostics={"error_type": "RuntimeError", "attempts": 5})
        assert inbox.diagnostics(failed) == {"error_type": "RuntimeError", "attempts": 5}
        assert inbox.db.execute("SELECT payload,settled_at IS NOT NULL FROM deliveries WHERE event_id=?",
                                (failed,)).fetchone() == (None, 1)
        completed, _ = inbox.claim()
        assert inbox.finish(completed, completed=True)
        assert inbox.diagnostics(completed) is None
        assert inbox.diagnostics("evt_missing") is None
    finally:
        inbox.close()


def test_chat_journal_does_not_replay_after_restart(tmp_path):
    path = tmp_path / "chat.sqlite"
    original = spec()
    journal = Journal(path, "owner-one")
    assert journal.accept(original)
    journal.close()
    journal = Journal(path, "owner-one")
    try:
        assert journal.get("turn")["state"] == "outcome_unknown"
        assert not journal.get("turn")["children_complete"]
        assert not journal.accept(original)
        with pytest.raises(ValueError):
            journal.accept(spec("next-turn"))
    finally:
        journal.close()
    journal = Journal(path, "owner-two")
    try:
        assert journal.get("turn")["children_complete"]
        assert journal.accept(spec("next-turn"))
    finally:
        journal.close()


def test_chat_retries_execute_once_and_status_does_not_extend_activity(tmp_path):
    async def scenario():
        calls = []
        async def run(value, emit, ask):
            calls.append(value)
            emit("message.delta", {"text": "Example response"})
            return {"text": "Example response", "session_id": "native-one"}
        async def cancel(_):
            pass
        runtime = ChatRuntime(tmp_path / "chat.sqlite", "owner", run, cancel)
        command = {"action": "chat_start", "spec": spec()}
        try:
            await runtime.control(command)
            await runtime.control(command)
            await asyncio.gather(*list(runtime.tasks.values()))
            await runtime.control(command)
            result = await runtime.control({"action": "chat_events", "run_id": "turn", "after": 0})
            assert len(calls) == 1
            assert result["receipt"]["state"] == "succeeded"
            assert result["receipt"]["native_session_id"] == "native-one"
            completed = runtime.journal.last_completed_unix_ms()
            runtime.journal.activity()
            assert runtime.journal.last_completed_unix_ms() == completed > 0
            assert [e["sequence"] for e in result["events"]] == list(range(1, len(result["events"]) + 1))
        finally:
            await runtime.close()
    asyncio.run(scenario())


def test_late_approval_cannot_revive_uncertain_execution(tmp_path):
    async def scenario():
        callbacks = []
        async def run(value, emit, ask):
            callbacks.append(ask)
            raise RuntimeError("synthetic transport failure")
        async def cancel(_):
            pass
        runtime = ChatRuntime(tmp_path / "chat.sqlite", "owner", run, cancel)
        try:
            await runtime.control({"action": "chat_start", "spec": spec()})
            await asyncio.gather(*list(runtime.tasks.values()))
            before = runtime.journal.get("turn")
            assert before["state"] == "outcome_unknown"
            assert await callbacks[0]({"kind": "approval", "title": "Late request", "decisions": ["approve_once", "deny"]}) == {"cancelled": True}
            assert runtime.journal.get("turn") == before
        finally:
            await runtime.close()
    asyncio.run(scenario())


def test_cancelled_question_answer_resumes_the_running_turn(tmp_path):
    async def scenario():
        seen = {}
        async def run(value, emit, ask):
            seen["answer"] = await ask({"kind": "question", "fields": [
                {"id": "0", "label": "Which?", "required": True, "type": "text"}]})
            seen["state"] = runtime.journal.get("turn")["state"]
            return {"text": "Example response"}
        async def cancel(_):
            pass
        runtime = ChatRuntime(tmp_path / "chat.sqlite", "owner", run, cancel)
        try:
            await runtime.control({"action": "chat_start", "spec": spec()})
            while not runtime.answers:
                await asyncio.sleep(0.01)
            request = runtime.journal.get("turn")["requests"][0]
            await runtime.control({"action": "chat_respond", "run_id": "turn", "request_id": request["id"],
                                   "version": request["version"],
                                   "response": {"kind": "question", "cancelled": True}})
            await asyncio.gather(*list(runtime.tasks.values()))
            events = (await runtime.control({"action": "chat_events", "run_id": "turn", "after": 0}))["events"]
            return seen, runtime.journal.get("turn"), events
        finally:
            await runtime.close()
    seen, receipt, events = asyncio.run(scenario())
    assert seen == {"answer": {"cancelled": True}, "state": "running"}
    assert receipt["state"] == "succeeded"
    kinds = [(e["kind"], e["payload"].get("status")) for e in events]
    submitted = kinds.index(("interaction.updated", "submitted"))
    assert kinds[submitted + 1] == ("turn.updated", "running")


def run_failing_turn(tmp_path, run):
    cancelled = []
    async def scenario():
        async def cancel(session):
            cancelled.append(session)
        runtime = ChatRuntime(tmp_path / "chat.sqlite", "owner", run, cancel)
        try:
            await runtime.control({"action": "chat_start", "spec": spec()})
            await asyncio.gather(*list(runtime.tasks.values()), return_exceptions=True)
            return runtime.journal.get("turn")
        finally:
            await runtime.close()
    return asyncio.run(scenario()), cancelled


def test_unconfirmed_transcript_is_recorded_with_its_own_code_and_stage(tmp_path):
    async def run(value, emit, ask):
        emit("message.delta", {"text": "Example response"})
        managed_chat.set_stage("transcript_fence")
        raise TranscriptUnconfirmed()
    receipt, _ = run_failing_turn(tmp_path, run)
    assert not issubclass(TranscriptUnconfirmed, TimeoutError)
    assert receipt["state"] == "outcome_unknown"
    assert receipt["error_code"] == "transcript_unconfirmed"
    assert receipt["stage"] == "transcript_fence"


def test_plain_timeout_from_a_run_is_still_an_interruption(tmp_path):
    async def run(value, emit, ask):
        raise TimeoutError()
    receipt, cancelled = run_failing_turn(tmp_path, run)
    assert receipt["state"] == "outcome_unknown"
    assert receipt["error_code"] == "execution_interrupted"
    assert "stage" not in receipt
    assert cancelled


def test_interrupted_receipt_reports_the_latest_stage_from_child_tasks(tmp_path):
    async def run(value, emit, ask):
        managed_chat.set_stage("awaiting_model")
        await asyncio.create_task(asyncio.to_thread(managed_chat.set_stage, "tool_running"))
        raise RuntimeError("synthetic transport failure")
    receipt, _ = run_failing_turn(tmp_path, run)
    assert receipt["error_code"] == "execution_interrupted"
    assert receipt["stage"] == "tool_running"


def test_stage_does_not_leak_between_runs(tmp_path):
    async def scenario():
        async def run(value, emit, ask):
            if value["run_id"] == "first":
                managed_chat.set_stage("approval_resolving")
            raise RuntimeError("synthetic transport failure")
        async def cancel(_):
            pass
        runtime = ChatRuntime(tmp_path / "chat.sqlite", "owner", run, cancel, settled=lambda _: asyncio.sleep(0, True))
        try:
            for identifier in ("first", "second"):
                await runtime.control({"action": "chat_start", "spec": spec(identifier)})
                await asyncio.gather(*list(runtime.tasks.values()))
            return runtime.journal.get("first"), runtime.journal.get("second")
        finally:
            await runtime.close()
    first, second = asyncio.run(scenario())
    assert first["stage"] == "approval_resolving"
    assert second["state"] == "outcome_unknown" and "stage" not in second


@pytest.mark.parametrize("stage", ["", "running", "TOOL_RUNNING", None, 1])
def test_set_stage_rejects_unknown_stages(stage):
    with pytest.raises(ValueError):
        managed_chat.set_stage(stage)


def test_set_stage_outside_a_run_is_ignored():
    for stage in sorted(managed_chat.STAGES):
        managed_chat.set_stage(stage)


@pytest.mark.parametrize('kind', ['chat', 'inbox'])
def test_journal_ownership_is_exclusive_and_released_on_close(tmp_path, kind):
    path = tmp_path / 'receipts' / 'journal.sqlite'
    owner = str(uuid4())
    factory = Journal if kind == 'chat' else ManagedInbox
    journal = factory(path, owner)
    code = '''import sys
from pathlib import Path
from inkbox.managed_chat import Journal
from inkbox.managed_inbox import ManagedInbox
factory = Journal if sys.argv[1] == "chat" else ManagedInbox
try:
    journal = factory(Path(sys.argv[2]), sys.argv[3])
except OSError:
    sys.exit(23)
journal.close()
'''
    try:
        assert subprocess.run([sys.executable, '-c', code, kind, str(path), owner]).returncode == 23
    finally:
        journal.close()
    subprocess.run([sys.executable, '-c', code, kind, str(path), owner], check=True)


def test_windows_lock_uses_nonblocking_byte_lock_and_closes_on_failure(monkeypatch):
    from types import SimpleNamespace
    from unittest.mock import Mock

    from inkbox import _file_lock

    platform = SimpleNamespace(name='nt', O_CREAT=1, O_RDWR=2,
                               open=Mock(return_value=42), close=Mock())
    native = SimpleNamespace(LK_NBLCK=2, locking=Mock())
    monkeypatch.setattr(_file_lock, 'os', platform)
    monkeypatch.setitem(sys.modules, 'msvcrt', native)
    path = Mock(is_symlink=Mock(return_value=False))
    assert _file_lock.lock_file(path) == 42
    native.locking.assert_called_once_with(42, 2, 1)
    platform.close.assert_not_called()
    native.locking.side_effect = OSError('busy')
    with pytest.raises(OSError, match='busy'):
        _file_lock.lock_file(path)
    platform.close.assert_called_once_with(42)


def test_failure_code_reads_native_status_messages():
    from inkbox.managed_chat import failure_code

    url = ", url: http://127.0.0.1:8080/v1/responses"
    assert failure_code({"message": "unexpected status 403 Forbidden: model key invalid" + url}) == "model_key_invalid"
    assert failure_code({"message": "unexpected status 429 Too Many Requests: model_rate_limited" + url}) == "model_rate_limited"
    assert failure_code({"message": "unexpected status 403 Forbidden: access denied" + url}) is None


def test_question_answers_accept_an_exact_cancellation():
    from inkbox.managed_chat import validate_answer

    question = {"kind": "question", "fields": [{"id": "0", "label": "Which?", "required": True, "type": "text"}]}
    validate_answer(question, {"kind": "question", "cancelled": True})
    for response in (
        {"kind": "question", "cancelled": False},
        {"kind": "question", "cancelled": True, "answers": {}},
        {"kind": "approval", "cancelled": True},
    ):
        with pytest.raises(ValueError):
            validate_answer(question, response)


@pytest.mark.parametrize("code", [
    "native_session_failed", "native_interrupted", "native_tool_failed",
    "native_permission_failed", "native_adapter_error", "native_output_limit",
])
def test_failed_turn_preserves_explicit_native_code(tmp_path, code):
    async def run(value, emit, ask):
        return {"failed": True, "error_code": code}
    receipt, _ = run_failing_turn(tmp_path, run)
    assert receipt["state"] == "failed"
    assert receipt["error_code"] == code
    with sqlite3.connect(tmp_path / "chat.sqlite") as db:
        event = db.execute("SELECT event FROM chat_events ORDER BY sequence DESC LIMIT 1").fetchone()[0]
        assert json.loads(event)["payload"]["blocker"]["code"] == "execution_failed"
        assert code not in event


@pytest.mark.parametrize("result", [
    {"failed": True, "error_code": "private detail"},
    {"failed": True, "message": "native_tool_failed"},
    {"failed": True, "error_code": {"code": "native_adapter_error"}},
    {"failed": True, "cancelled": True, "error_code": "native_session_failed"},
    {"error_code": "native_session_failed"},
])
def test_native_code_is_only_accepted_on_an_explicit_failure(tmp_path, result):
    async def run(value, emit, ask):
        return result
    receipt, _ = run_failing_turn(tmp_path, run)
    assert receipt["error_code"] is None
    assert receipt["state"] == ("cancelled" if result.get("cancelled") else "failed" if result.get("failed") else "succeeded")


@pytest.mark.parametrize("code", ["recipient_not_opted_in", "recipient_opted_out"])
def test_sms_consent_refusal_settles_without_hiding_other_failures(tmp_path, code):
    activation = str(uuid4())
    inbox = ManagedInbox(tmp_path / "inbox.sqlite", activation)
    try:
        refused = event(activation, 2)
        refused["event_type"] = "text.received"
        for value in (event(activation), refused, event(activation, 3)):
            inbox.accept(value)
        first, _ = inbox.claim()
        assert inbox.finish(first, completed=False, failure="model_auth_failed")
        identifier, _ = inbox.claim()
        assert identifier == refused["id"]
        assert inbox.finish(identifier, completed=False, failure=code)
        assert inbox.summary()["unsettled"] == inbox.summary()["review_required"] == 0
        assert inbox.latest_failure()["event_id"] == first
        assert inbox.db.execute("SELECT failure_code, payload, settled_at IS NOT NULL FROM deliveries "
                                "WHERE event_id=?", (identifier,)).fetchone() == (code, None, 1)
        assert inbox.accept(refused)["state"] == "unknown"
        next_id, _ = inbox.claim()
        assert next_id == event(activation, 3)["id"]
        assert inbox.finish(next_id, completed=True)
        assert inbox.latest_failure() is None
        assert inbox.claim() is None
    finally:
        inbox.close()
