import json
from pathlib import Path
from uuid import uuid4

import pytest

from inkbox.conversation import prepare_conversation, validate_conversation
from inkbox.managed_inbox import InboxError, ManagedInbox

WIRE = json.loads((Path(__file__).resolve().parents[3] / "contracts/conversation-v1.json").read_text(encoding="utf-8"))
BASE = WIRE["bundle"]
MESSAGE = BASE["history"][0]


@pytest.mark.parametrize("case", WIRE["cases"], ids=lambda case: case["name"])
def test_shared_examples(case):
    bundle = dict(BASE, mode=case["mode"])
    result = prepare_conversation(bundle, known_ids=case["known"], budget=case.get("budget", 8000))
    truncated = case.get("truncated", False)
    assert result == {
        "history": [next(m for m in BASE["history"] if m["id"] == i) for i in case["ids"]],
        "session_key": WIRE["session_keys"][case["mode"]],
        "temporary": WIRE["omission"] if truncated else "",
        "truncated": truncated,
    }


def test_notes_and_scope():
    result = prepare_conversation({**BASE, **WIRE["enrichment"]})
    assert result["temporary"] == WIRE["temporary"]
    assert prepare_conversation(dict(BASE, truncated=True))["temporary"] == WIRE["omission"]
    for key in ("organization_id", "identity_id", "activation_id", "scope_revision", "channel", "conversation_id"):
        assert prepare_conversation({**BASE, key: "other"})["session_key"] != result["session_key"]
    assert prepare_conversation(dict(BASE, execution_id="next", trigger_id="next"))["session_key"] == result["session_key"]
    recent = [dict(channel="call", id=str(n), at=f"2026-01-01T10:00:00.00000{n}Z") for n in range(6)]
    notes = prepare_conversation(dict(BASE, recent=recent))["temporary"]
    assert json.loads(notes.split(": ", 1)[1]) == recent[:0:-1]


def test_window_before_known_and_exact_budget():
    rows = [dict(MESSAGE, id=str(n)) for n in range(31)]
    assert prepare_conversation(dict(BASE, history=rows[:30]))["history"] == rows[:30]
    result = prepare_conversation(dict(BASE, history=rows), known_ids=[("30", "2")])
    assert result["truncated"] and result["history"] == rows[1:30]
    message = dict(MESSAGE, text="🌱")
    message["text"] += "x" * (8000 - len(json.dumps([message], separators=(",", ":"), ensure_ascii=False).encode()))
    assert prepare_conversation(dict(BASE, history=[message]))["history"] == [message]
    message["text"] += "x"
    result = prepare_conversation(dict(BASE, history=[message]), budget=9000)
    assert result["history"] == [] and result["temporary"] == WIRE["omission"]


def test_rejects_invalid_inputs():
    for patch in WIRE["invalid"]:
        with pytest.raises(ValueError):
            validate_conversation({**BASE, **patch})
    for patch in WIRE["invalid_messages"]:
        with pytest.raises(ValueError):
            prepare_conversation(dict(BASE, history=[{**MESSAGE, **patch}]))
    for known in WIRE["invalid_known"]:
        with pytest.raises(ValueError):
            prepare_conversation(BASE, known_ids=known)
    for budget in WIRE["invalid_budgets"]:
        with pytest.raises(ValueError):
            prepare_conversation(BASE, budget=budget)
    with pytest.raises(ValueError):
        prepare_conversation(dict(BASE, history=[MESSAGE, dict(MESSAGE, text="changed")]))


def test_owner_inbox_binds_delivery_and_does_not_store_hints(tmp_path):
    activation = str(uuid4())
    event = "evt_" + "0" * 64
    bundle = dict(BASE, **WIRE["enrichment"], mode="persistent", activation_id=activation, trigger_id=event)
    metadata = dict(version=1, starts_agent=True, event_id=event, activation_id=activation, conversation=bundle)
    envelope = dict(id=event, hosted_delivery=metadata)
    inbox = ManagedInbox(tmp_path / "inbox.sqlite", activation)
    try:
        for patch in ({"mode": "ephemeral"}, {"trigger_id": "other"}, {"activation_id": "other"}, {"facts": [{}]}):
            with pytest.raises(InboxError):
                inbox.accept(dict(envelope, hosted_delivery=dict(metadata, conversation={**bundle, **patch})))
        assert inbox.lookup_receipt(envelope) is None
        assert inbox.claim() is None
        receipt = inbox.accept(envelope)
        writes = inbox.db.total_changes
        changed = dict(bundle, scope_revision="other", history=[])
        retry = dict(envelope, hosted_delivery=dict(metadata, conversation=changed))
        assert inbox.lookup_receipt(retry) == receipt
        assert inbox.lookup_receipt(dict(envelope, data={"other": "projection"})) == receipt
        with pytest.raises(InboxError):
            inbox.lookup_receipt(dict(envelope, event_type="different"))
        assert inbox.db.total_changes == writes
        assert inbox.accept(retry) == receipt
        for key in ("identity_id", "organization_id", "execution_id", "conversation_id", "channel"):
            with pytest.raises(InboxError):
                inbox.accept(dict(envelope, hosted_delivery=dict(metadata, conversation={**changed, key: "other"})))
        bundle["history"] = [MESSAGE]
        assert inbox.accept(envelope) == receipt
        stored = inbox.db.execute("SELECT payload FROM deliveries").fetchone()[0]
        assert all(value not in stored for value in ("Example fact", "Line one", "call-1"))
        claimed_id, claimed = inbox.claim()
        assert claimed_id == event
        assert claimed["hosted_delivery"]["conversation"] == validate_conversation(bundle)
        inbox.close()
        inbox = ManagedInbox(tmp_path / "inbox.sqlite", activation)
        assert inbox.lookup_receipt(retry)["receipt_id"] == receipt["receipt_id"]
        assert inbox.accept(retry)["receipt_id"] == receipt["receipt_id"]
        assert inbox.claim() is None
    finally:
        inbox.close()


async def test_authenticated_event_binding_keeps_temporary_context_out_of_live_event():
    from unittest.mock import AsyncMock

    from inkbox.conversation_delivery import InvalidConversation, run_isolated

    trigger = "evt_" + "f" * 64
    bundle = dict(BASE, trigger_id=trigger, execution_id=str(uuid4()))
    message = dict(id="live", conversation_id=bundle["conversation_id"], text="Current message")
    payload = dict(id=trigger, event_type="imessage.received", data=dict(message=message),
                   hosted_delivery=dict(version=1, activation_id=bundle["activation_id"], event_id=trigger,
                                        starts_agent=True, conversation=bundle))
    binding = {key: bundle[key] for key in ("activation_id", "identity_id", "organization_id", "execution_id", "scope_revision")}
    broker = AsyncMock(return_value={"tools": [{"name": "reply"}]})
    run = AsyncMock()
    with pytest.raises(InvalidConversation):
        await run_isolated(payload, run_turn=run, broker=broker, **dict(binding, identity_id="different"))
    broker.assert_not_awaited()
    await run_isolated(payload, run_turn=run, broker=broker, **binding)
    request, invoke = run.await_args.args
    assert request["live"] == {key: payload[key] for key in ("id", "event_type", "data")}
    assert "temporary" not in request["live"] and BASE["history"][0]["text"] in request["context"]
    assert request["tools"] == ["reply"]
    with pytest.raises(InvalidConversation):
        await invoke("late", "reply", {})
    broker.assert_awaited_once()


@pytest.mark.parametrize("state", ["failed", "completed", "input_required"])
async def test_task_pages_and_retry_only_before_final_effect(state):
    import asyncio

    from inkbox.conversation_delivery import InvalidConversation, run_isolated

    trigger = "evt_" + "c" * 64
    bundle = dict(BASE, channel="a2a", conversation_id="task", trigger_id=trigger, execution_id=str(uuid4()))
    caller = dict(identity_id="caller", organization_id="org")
    data = dict(task_id="task", context_id="context", state="working", caller=caller, sender=caller)
    payload = dict(id=trigger, event_type="a2a.task.message", data=data,
                   hosted_delivery=dict(version=1, activation_id=bundle["activation_id"], event_id=trigger,
                                        starts_agent=True, conversation=bundle))
    binding = {key: bundle[key] for key in ("activation_id", "identity_id", "organization_id", "execution_id", "scope_revision")}
    results = iter([{"error": "invalid_arguments", "reason": "string_too_long", "field": "text"},
                    {"error": "temporarily_unavailable", "retryable": True},
                    {"error": "unknown", "retryable": True}])
    args = dict(task_id="task", state=state, text="Answer")
    page = dict(task_id="task", cursor="😀" * 128)

    async def broker(_, name, arguments):
        if name == "mcp":
            return {"tools": [{"name": "task_reply"}, {"name": "task_read"}]}
        if name == "task_read":
            return arguments
        await asyncio.sleep(0)
        return next(results)

    async def run(_, invoke):
        for reason, patch in [
            ("missing", {}), ("string_too_short", {"text": ""}), ("string_type", {"text": None}),
            ("string_pattern_mismatch", {"text": " \t\n"}),
        ]:
            bad = dict(task_id="task", state=state, **patch)
            assert await invoke(reason, "task_reply", bad) == {
                "error": "invalid_arguments", "reason": reason, "field": "text",
            }
            with pytest.raises(InvalidConversation):
                await invoke(reason, "task_reply", args)
        assert (await invoke("space", "task_reply", dict(args, state="working", text=" ")))["error"] == "invalid_arguments"
        first = asyncio.create_task(invoke("first", "task_reply", dict(args, text="x" * 8001)))
        await asyncio.sleep(0)
        with pytest.raises(InvalidConversation):
            await invoke("concurrent", "task_reply", args)
        assert (await first)["error"] == "invalid_arguments"
        with pytest.raises(InvalidConversation):
            await invoke("first", "task_reply", args)
        for bad in (dict(page, task_id="other", cursor=None), dict(page, offset=2)):
            with pytest.raises(InvalidConversation):
                await invoke("bad", "task_read", bad)
        for reason, cursor in [
            ("string_type", None), ("string_too_short", ""), ("string_pattern_mismatch", " \t\n"),
            ("string_too_long", "x" * 129),
        ]:
            call_id = "cursor-" + reason
            assert await invoke(call_id, "task_read", dict(page, cursor=cursor)) == {
                "error": "invalid_arguments", "reason": reason, "field": "cursor",
            }
            with pytest.raises(InvalidConversation):
                await invoke(call_id, "task_read", page)
        assert await invoke("start", "task_read", {"task_id": "task"}) == {"task_id": "task"}
        assert await invoke("read", "task_read", page) == page
        assert (await invoke("second", "task_reply", args))["retryable"]
        assert (await invoke("third", "task_reply", args))["error"] == "unknown"
        with pytest.raises(InvalidConversation):
            await invoke("fourth", "task_reply", args)

    await run_isolated(payload, run_turn=run, broker=broker, **binding)


@pytest.mark.parametrize("event,channel", [
    ("message.bounced", "email"), ("message.failed", "email"),
    ("text.delivery_failed", "sms"), ("slack.message_send_failed", "slack"),
    ("whatsapp.delivery_failed", "whatsapp"), ("imessage.delivered", "imessage"),
    ("imessage.delivery_failed", "imessage"), ("imessage.reaction_received", "imessage"),
])
async def test_isolated_feedback_matches_only_the_original_message(event, channel):
    from unittest.mock import AsyncMock

    from inkbox.conversation_delivery import InvalidConversation, bind_delivery, run_isolated

    trigger = "evt_" + "f" * 64
    bundle = dict(BASE, trigger_id=trigger, channel=channel, execution_id=str(uuid4()), live_ids=["live"])
    feedback = dict(message_id="live", conversation_id=bundle["conversation_id"])
    if event == "imessage.reaction_received":
        feedback.update(reaction_id="react", reactor="Alex", reaction="custom", custom_emoji="🌱")
    elif channel != "slack":
        feedback.update(peer="Alex", text="🌱" * 4096)
    metadata = dict(version=1, activation_id=bundle["activation_id"], event_id=trigger,
                    starts_agent=True, conversation=bundle)
    payload = dict(id=trigger, event_type=event, data=dict(feedback=feedback), hosted_delivery=metadata)
    binding = {key: bundle[key] for key in ("activation_id", "identity_id", "organization_id", "execution_id", "scope_revision")}
    broker = AsyncMock(return_value={"tools": [{"name": "history"}, {"name": "task_reply"}]})
    run = AsyncMock()
    for bad in (
        dict(payload, event_type="computer.failed"),
        dict(payload, companion={}),
        dict(payload, data=dict(feedback=feedback, sender="provider")),
        *(dict(payload, data=dict(feedback={**feedback, **patch})) for patch in (
            {"message_id": "other"}, {"conversation_id": "other"}, {"text": "x" * 4097},
            {"peer": 1}, {"raw": "provider body"}, {"reactor": ""},
        )),
        *(dict(payload, hosted_delivery=dict(metadata, conversation={**bundle, **patch})) for patch in (
            {"channel": "call"}, {"live_ids": ["other", "live"]},
        )),
    ):
        with pytest.raises(InvalidConversation):
            await run_isolated(bad, run_turn=run, broker=broker, **binding)
    with pytest.raises(InvalidConversation):
        bind_delivery(dict(payload, hosted_delivery=dict(metadata, conversation=dict(bundle, mode="persistent"))),
                      mode="persistent", identity_id=bundle["identity_id"], activation_id=bundle["activation_id"])
    broker.assert_not_awaited()
    run.assert_not_awaited()
    await run_isolated(payload, run_turn=run, broker=broker, **binding)
    request, _ = run.await_args.args
    assert request["live"] == dict(id=trigger, event_type=event, data=dict(feedback=feedback))
    assert request["tools"] == ["history"]
    broker.assert_awaited_once()
