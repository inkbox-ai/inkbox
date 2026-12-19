"""Control-plane receipt recovery must serialize with signed webhook admission."""
from uuid import uuid4

import pytest

from inkbox.managed_inbox import InboxError, ManagedInbox


def test_lookup_fences_late_acceptance_and_preserves_the_winner(tmp_path):
    activation, event = str(uuid4()), 'evt_' + 'a' * 64
    command = dict(action='delivery_receipt', activation_id=activation, event_id=event, attempt=2)
    envelope = dict(id=event, data={'private': 'original'},
                    hosted_delivery=dict(version=1, activation_id=activation, event_id=event, starts_agent=True))
    expected = dict(version=1, activation_id=activation, event_id=event, attempt=2)
    path = tmp_path / 'inbox.sqlite'
    inbox = ManagedInbox(path, activation)
    try:
        for patch in (dict(activation_id=str(uuid4())), dict(event_id='bad'), dict(attempt=True),
                      dict(attempt=1), dict(extra=True), dict(action='deliver')):
            with pytest.raises(InboxError):
                inbox.reconcile_delivery(command | patch)
        assert inbox.reconcile_delivery(command) == dict(expected, fenced=True)
        assert inbox.reconcile_delivery(command) == dict(expected, fenced=True)
        assert inbox.claim() is None
        inbox.close()
        inbox = ManagedInbox(path, activation)
        with pytest.raises(InboxError):
            inbox.accept(envelope)
        assert inbox.reconcile_delivery(dict(command, attempt=3)) == dict(expected, attempt=3, fenced=True)
        with pytest.raises(InboxError):
            inbox.reconcile_delivery(command)
        with pytest.raises(InboxError):
            inbox.accept(dict(envelope, hosted_attempt=2))
        receipt = inbox.accept(dict(envelope, hosted_attempt=3))
        before = inbox.db.total_changes
        found = dict(expected, attempt=4, receipt_id=receipt['receipt_id'])
        assert inbox.reconcile_delivery(dict(command, attempt=4)) == found
        assert inbox.db.total_changes == before
        assert inbox.claim() == (event, envelope)
        assert inbox.reconcile_delivery(dict(command, attempt=4)) == found
        inbox.finish(event, completed=True)
        inbox.close()
        inbox = ManagedInbox(path, activation)
        assert inbox.reconcile_delivery(dict(command, attempt=4)) == found
        assert inbox.claim() is None
    finally:
        inbox.close()
