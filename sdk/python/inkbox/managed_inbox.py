"""Bounded durable acceptance for supervised webhook delivery.

Every dispatched delivery ends in one of three outcomes:

- completed: the turn finished.
- failed: the turn ended with a known error from ``FAILURE_CODES`` and nothing
  is still running. The delivery is settled at once and is never replayed.
- unknown: the process vanished or the turn ended without a classified error,
  so its external effects cannot be established. The delivery stays unsettled,
  holding its conversation, until it is reviewed after the execution stops.

A dispatch that the agent never accepted can instead be deferred: the delivery
returns to pending and is claimed again once its retry delay has passed.
"""
from __future__ import annotations

import hashlib
import json
import math
import os
import re
import sqlite3
import stat
import time
from collections.abc import Callable
from contextlib import contextmanager
from pathlib import Path
from uuid import UUID, uuid4

from ._file_lock import lock_file
from .conversation import validate_conversation

MAX_BYTES = 32 * 1024 * 1024
MAX_EVENTS = 4096
MAX_DELIVERY_BYTES = 2 * 1024 * 1024
RECEIPT_RETENTION = 7 * 86400
# A recipient's consent applies to one destination. Settle the refusal without
# obscuring any active agent-wide failure in latest_failure().
_SMS_REFUSALS = ('recipient_not_opted_in', 'recipient_opted_out')
FAILURE_CODES = frozenset({
    *_SMS_REFUSALS,
    'native_sender_not_authorized',
    'model_quota_exceeded',
    'model_auth_failed',
    'model_unavailable',
    'native_dispatch_failed',
})
# Failures a later completed agent turn clears; a sender rejection stays until it is replaced.
_RECOVERABLE = ('model_quota_exceeded', 'model_auth_failed', 'model_unavailable', 'native_dispatch_failed')
MAX_DIAGNOSTICS_BYTES = 4096


class InboxError(ValueError):
    pass


class InboxFull(RuntimeError):
    pass


class ManagedInbox:
    def __init__(self, path: Path, activation_id: str, *,
                 confirm_unadmitted: Callable[[str, dict], bool] | None = None):
        self.activation_id = str(UUID(activation_id))
        # Optional request hints disappear after claim or restart.
        self._hints: dict[str, dict] = {}
        path.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
        info = path.parent.lstat()
        if not stat.S_ISDIR(info.st_mode) or (
            hasattr(os, 'getuid') and (info.st_uid != os.getuid() or info.st_mode & 0o077)
        ):
            raise InboxError("Private inbox directory required")
        self.lock = lock_file(Path(str(path) + '.lock'))
        self.db = None
        try:
            if path.is_symlink():
                raise InboxError("Private inbox file required")
            descriptor = os.open(path, os.O_CREAT | os.O_RDWR | getattr(os, 'O_NOFOLLOW', 0), 0o600)
            try:
                info = os.fstat(descriptor)
                if not stat.S_ISREG(info.st_mode) or (
                    hasattr(os, 'getuid') and (info.st_uid != os.getuid() or info.st_mode & 0o077)
                ):
                    raise InboxError("Private inbox file required")
            finally:
                os.close(descriptor)
            self.db = sqlite3.connect(path, timeout=3, isolation_level=None)
            self.db.execute('PRAGMA journal_mode=DELETE')
            self.db.execute('PRAGMA synchronous=FULL')
            self.db.executescript('''
                CREATE TABLE IF NOT EXISTS deliveries (
                    activation TEXT NOT NULL, event_id TEXT NOT NULL, receipt TEXT NOT NULL UNIQUE,
                    digest TEXT NOT NULL, payload TEXT, bytes INTEGER NOT NULL,
                    state TEXT NOT NULL CHECK(state IN ('pending','dispatching','completed','unknown')),
                    received REAL NOT NULL, finished REAL,
                    PRIMARY KEY(activation,event_id)
                );
                CREATE TABLE IF NOT EXISTS delivery_fences (
                    activation TEXT NOT NULL, event_id TEXT NOT NULL, attempt INTEGER NOT NULL,
                    updated REAL NOT NULL, PRIMARY KEY(activation,event_id)
                );
                CREATE INDEX IF NOT EXISTS delivery_fence_age ON delivery_fences(updated);
                CREATE INDEX IF NOT EXISTS deliveries_pending ON deliveries(activation,state,received);
            ''')
            columns = {row[1] for row in self.db.execute('PRAGMA table_info(deliveries)')}
            if 'owner_id' not in columns:
                self.db.execute('ALTER TABLE deliveries ADD COLUMN owner_id TEXT')
            for name, kind in (('boot_id', 'TEXT'), ('settled_at', 'REAL'), ('failure_code', 'TEXT'), ('agent_turn', 'INTEGER'),
                               ('source_digest', 'TEXT'), ('preparation', 'TEXT'), ('admission_check', 'TEXT'),
                               ('attempts', 'INTEGER NOT NULL DEFAULT 0'), ('not_before', 'REAL'), ('diagnostics', 'TEXT')):
                if name not in columns:
                    self.db.execute(f'ALTER TABLE deliveries ADD COLUMN {name} {kind}')
            self.db.execute("UPDATE deliveries SET boot_id=? WHERE boot_id IS NULL AND state!='completed'", (boot_id(),))
            # Only an explicitly fenced, effect-free wait can be replayed.
            self.db.execute("UPDATE deliveries SET state='pending',preparation=NULL "
                            "WHERE state='dispatching' AND preparation IS NOT NULL AND admission_check IS NULL")
            # A handoff may already have committed in another ledger. Only its
            # owner can prove the previous writer is fenced and never committed.
            if confirm_unadmitted is not None:
                checks = self.db.execute(
                    "SELECT event_id,admission_check FROM deliveries WHERE activation=? "
                    "AND state='dispatching' AND admission_check IS NOT NULL", (self.activation_id,)).fetchall()
                for event_id, check in checks:
                    if confirm_unadmitted(event_id, json.loads(check)) is True:
                        self.db.execute("UPDATE deliveries SET state='pending',admission_check=NULL "
                                        "WHERE activation=? AND event_id=?", (self.activation_id, event_id))
            # A vanished process cannot establish whether its external effects completed.
            self.db.execute("UPDATE deliveries SET state='unknown',admission_check=NULL WHERE state='dispatching'")
        except BaseException:
            self.close()
            raise

    def close(self):
        self._hints.clear()
        if self.db is not None:
            self.db.close()
            self.db = None
        if self.lock is not None:
            os.close(self.lock)
            self.lock = None

    @contextmanager
    def transaction(self):
        self.db.execute('BEGIN IMMEDIATE')
        try:
            yield
            self.db.execute('COMMIT')
        except BaseException:
            self.db.execute('ROLLBACK')
            raise

    def accept(self, envelope: dict) -> dict:
        receipt = self._delivery(envelope, lookup=False)
        assert receipt is not None
        return receipt

    def lookup_receipt(self, envelope: dict) -> dict | None:
        """Look up a verified delivery without queuing it or updating its contents."""
        return self._delivery(envelope, lookup=True)

    def reconcile_delivery(self, command: dict) -> dict:
        """Private owner control only. Return acceptance or fence delayed requests.

        The controller authenticates the owner and machine. The inbox binds
        that request to its own activation. A miss is proof only after the
        fence commits under the same write lock used by accept().
        """
        if (not isinstance(command, dict)
                or set(command) != {'action', 'activation_id', 'event_id', 'attempt'}
                or command['action'] != 'delivery_receipt'
                or command['activation_id'] != self.activation_id
                or not isinstance(command['event_id'], str)
                or not re.fullmatch(r'evt_[a-f0-9]{64}', command['event_id'])
                or type(command['attempt']) is not int or not 2 <= command['attempt'] <= 2147483647):
            raise InboxError('Invalid receipt request')
        event, attempt = command['event_id'], command['attempt']
        result = dict(version=1, activation_id=self.activation_id, event_id=event, attempt=attempt)
        with self.transaction():
            row = self.db.execute('SELECT receipt FROM deliveries WHERE activation=? AND event_id=?',
                                  (self.activation_id, event)).fetchone()
            if row is not None:
                return dict(result, receipt_id=row[0])
            now = time.time()
            self.db.execute('DELETE FROM delivery_fences WHERE updated<?', (now - RECEIPT_RETENTION,))
            change = self.db.execute(
                'INSERT INTO delivery_fences(activation,event_id,attempt,updated) VALUES(?,?,?,?) '
                'ON CONFLICT(activation,event_id) DO UPDATE SET attempt=excluded.attempt,updated=excluded.updated '
                'WHERE excluded.attempt>=delivery_fences.attempt', (self.activation_id, event, attempt, now))
            if not change.rowcount:
                raise InboxError('Stale receipt request')
            return dict(result, fenced=True)

    def _delivery(self, envelope: dict, *, lookup: bool) -> dict | None:
        # The attempt is signed transport metadata. Keep it out of stored
        # messages, routing digests and the native handler's payload.
        attempt = envelope.get('hosted_attempt', 1)
        if type(attempt) is not int or not 1 <= attempt <= 2147483647:
            raise InboxError('Invalid delivery attempt')
        if 'hosted_attempt' in envelope:
            envelope = dict(envelope)
            del envelope['hosted_attempt']
        metadata = envelope.get('hosted_delivery')
        if (not isinstance(metadata, dict)
                or set(metadata) - {'conversation'} != {'version', 'activation_id', 'event_id', 'starts_agent'}
                or type(metadata['version']) is not int or metadata['version'] != 1
                or type(metadata['starts_agent']) is not bool
                or metadata['activation_id'] != self.activation_id
                or not isinstance(metadata['event_id'], str)
                or not re.fullmatch(r'evt_[a-f0-9]{64}', metadata['event_id'])
                or envelope.get('id') != metadata['event_id']):
            raise InboxError('Invalid delivery identity')
        payload = json.dumps(envelope, sort_keys=True, separators=(',', ':'), allow_nan=False, ensure_ascii=False)
        size = len(payload.encode())
        if size > MAX_DELIVERY_BYTES:
            raise InboxError('Delivery exceeds size limit')
        hints = {}
        extra = 0
        routing = metadata
        if 'conversation' in metadata:
            try:
                bundle = validate_conversation(metadata['conversation'])
            except ValueError:
                raise InboxError('Invalid conversation') from None
            if (bundle['mode'] != 'persistent' or bundle['activation_id'] != self.activation_id
                    or bundle['trigger_id'] != metadata['event_id']):
                raise InboxError('Mismatched conversation')
            hints = {key: bundle[key] for key in ('facts', 'memories', 'recent')}
            stored = {**bundle, **{key: [] for key in hints}}
            envelope = {**envelope, 'hosted_delivery': {**metadata, 'conversation': stored}}
            binding = {k: v for k, v in stored.items() if k not in (*hints, 'history', 'truncated')}
            routing = {**metadata, 'conversation': binding}
            payload = json.dumps(envelope, sort_keys=True, separators=(',', ':'), allow_nan=False, ensure_ascii=False)
            extra = size - len(payload.encode())
        # Rehydrated attachment URLs and source projections can change on retry.
        content = {'event_type': envelope.get('event_type'), 'hosted_delivery': routing}
        digest = hashlib.sha256(json.dumps(content, sort_keys=True, separators=(',', ':'), allow_nan=False).encode()).hexdigest()
        source_digest = None
        if 'conversation' in metadata:
            # A changed scope cannot replace an accepted conversation. The same
            # signed source can still recover its receipt after a lost response.
            source = {**content, 'hosted_delivery': {
                **metadata, 'conversation': {key: value for key, value in binding.items() if key != 'scope_revision'},
            }}
            source_digest = hashlib.sha256(json.dumps(source, sort_keys=True, separators=(',', ':')).encode()).hexdigest()
        if lookup:
            row = self.db.execute(
                'SELECT receipt,state,digest,source_digest FROM deliveries WHERE activation=? AND event_id=?',
                (self.activation_id, metadata['event_id']),
            ).fetchone()
            if row is None:
                return None
            if row[2] != digest and (not source_digest or row[3] != source_digest):
                raise InboxError('Conflicting delivery content')
            return self.receipt(metadata['event_id'], row[0], row[1])
        with self.transaction():
            fence = self.db.execute('SELECT attempt FROM delivery_fences WHERE activation=? AND event_id=?',
                                    (self.activation_id, metadata['event_id'])).fetchone()
            if fence and attempt < fence[0]:
                raise InboxError('Fenced delivery attempt')
            self.db.execute("DELETE FROM deliveries WHERE (state='completed' OR settled_at IS NOT NULL) AND finished<?",
                            (time.time() - RECEIPT_RETENTION,))
            row = self.db.execute('SELECT receipt,state,digest,bytes,payload,source_digest FROM deliveries WHERE activation=? AND event_id=?',
                                  (self.activation_id, metadata['event_id'])).fetchone()
            if row is not None:
                if row[2] != digest:
                    if source_digest and row[5] == source_digest:
                        return self.receipt(metadata['event_id'], row[0], row[1])
                    raise InboxError('Conflicting delivery content')
                if row[1] == 'pending':
                    # Refresh source projections, never the routing/scope identity.
                    refreshed = json.loads(row[4])
                    for field in ('data', 'timestamp', 'hosted_delivery'):
                        if field in envelope:
                            refreshed[field] = envelope[field]
                    payload = json.dumps(refreshed, sort_keys=True, separators=(',', ':'), allow_nan=False, ensure_ascii=False)
                    size = len(payload.encode()) + extra
                    used = self.db.execute("SELECT coalesce(sum(bytes),0) FROM deliveries WHERE state != 'completed' AND settled_at IS NULL").fetchone()[0]
                    if size > MAX_DELIVERY_BYTES or used - row[3] + size > MAX_BYTES:
                        raise InboxFull('Delivery inbox is full')
                    self.db.execute("UPDATE deliveries SET payload=?,bytes=? WHERE activation=? AND event_id=? AND state='pending'",
                                    (payload, size, self.activation_id, metadata['event_id']))
                    if hints:
                        self._hints[metadata['event_id']] = hints
                return self.receipt(metadata['event_id'], row[0], row[1])
            count, used = self.db.execute("SELECT count(*),coalesce(sum(bytes),0) FROM deliveries WHERE state != 'completed' AND settled_at IS NULL").fetchone()
            if count >= MAX_EVENTS or used + size > MAX_BYTES:
                raise InboxFull('Delivery inbox is full')
            receipt = uuid4().hex
            self.db.execute('INSERT INTO deliveries(activation,event_id,receipt,digest,payload,bytes,state,received,finished,source_digest) VALUES(?,?,?,?,?,?,?,?,NULL,?)',
                            (self.activation_id, metadata['event_id'], receipt, digest, payload, size, 'pending', time.time(), source_digest))
            if hints:
                self._hints[metadata['event_id']] = hints
            return self.receipt(metadata['event_id'], receipt, 'pending')

    def claim(self, *, protocol_only: bool = False) -> tuple[str, dict] | None:
        """Claim the oldest pending delivery that is due, or return None."""
        with self.transaction():
            row = self.db.execute("SELECT d.event_id,d.payload FROM deliveries d WHERE d.activation=?1 AND d.state='pending' AND (d.not_before IS NULL OR d.not_before<=?2) AND json_extract(d.payload, '$.hosted_delivery.starts_agent')=?3 AND (json_extract(d.payload, '$.hosted_delivery.starts_agent')=0 OR NOT EXISTS(SELECT 1 FROM deliveries busy WHERE busy.activation=d.activation AND busy.settled_at IS NULL AND (busy.state IN ('dispatching','unknown') OR (busy.state='pending' AND busy.not_before>?2)) AND json_extract(busy.payload,'$.companion.scope_id')=json_extract(d.payload,'$.companion.scope_id'))) ORDER BY d.received,d.event_id LIMIT 1",
                                  (self.activation_id, time.time(), not protocol_only)).fetchone()
            if row is None:
                return None
            self.db.execute("UPDATE deliveries SET state='dispatching',boot_id=?,owner_id=? WHERE activation=? AND event_id=?",
                            (boot_id(), os.getenv('INKBOX_MANAGED_OWNER_ID'), self.activation_id, row[0]))
            payload = json.loads(row[1])
            hints = self._hints.pop(row[0], None)
            if hints:
                payload['hosted_delivery']['conversation'].update(hints)
            return row[0], payload

    def begin_preparation(self, event_id: str) -> str:
        """Mark a claimed delivery replayable while waiting for agent admission.

        Only enter before any effects. End preparation with the returned token
        before admitting work or causing effects. A crash during preparation
        returns the original delivery to pending on restart.
        """
        token = uuid4().hex
        with self.transaction():
            updated = self.db.execute(
                "UPDATE deliveries SET preparation=? WHERE activation=? AND event_id=? "
                "AND state='dispatching' AND preparation IS NULL AND admission_check IS NULL", (token, self.activation_id, event_id))
            if updated.rowcount != 1:
                raise InboxError('Delivery is not available for preparation')
        return token

    def end_preparation(self, event_id: str, token: str) -> None:
        """Fence replay before dispatch. A stale waiter must never proceed."""
        self._fence_preparation(event_id, token, None)

    def begin_admission(self, event_id: str, token: str, checkpoint: dict) -> None:
        """Fence preparation and save a bounded check for a durable admission.

        On restart, only a literal True from confirm_unadmitted(event_id,
        checkpoint) permits replay. Use only when a new owner can prove the
        previous writer can no longer commit and no effects occurred.
        """
        if not isinstance(checkpoint, dict):
            raise InboxError('Admission checkpoint must be a JSON object')
        self._fence_preparation(event_id, token, encode_diagnostics(checkpoint))

    def _fence_preparation(self, event_id: str, token: str, check: str | None) -> None:
        with self.transaction():
            updated = self.db.execute(
                "UPDATE deliveries SET preparation=NULL,admission_check=? WHERE activation=? AND event_id=? "
                "AND state='dispatching' AND preparation=?", (check, self.activation_id, event_id, token))
            if updated.rowcount != 1:
                raise InboxError('Delivery preparation no longer owned')

    def finish(self, event_id: str, *, completed: bool, failure: str | None = None,
               agent_turn: bool | None = None, diagnostics: dict | None = None) -> bool:
        """Record a dispatched delivery's outcome.

        Pass ``failure`` (one of ``FAILURE_CODES``, only with ``completed=False``)
        when the turn ended with a known error; otherwise ``completed=False``
        leaves the outcome unknown. ``agent_turn`` says whether the delivery ran an
        agent turn; by default it is inferred from the envelope (``starts_agent``
        and no companion handoff). ``diagnostics`` replaces the stored diagnostics
        when given.
        """
        if type(completed) is not bool or (failure is not None and (
                completed or type(failure) is not str or failure not in FAILURE_CODES)) or (
                agent_turn is not None and type(agent_turn) is not bool):
            raise InboxError('Invalid delivery outcome')
        details = encode_diagnostics(diagnostics)
        now, drop = time.time(), completed or failure is not None
        with self.transaction():
            # SET reads the pre-update payload, so agent_turn survives the payload drop.
            row = self.db.execute("UPDATE deliveries SET state=?,preparation=NULL,admission_check=NULL,finished=?,settled_at=?,failure_code=?,agent_turn=COALESCE(?,json_extract(payload,'$.hosted_delivery.starts_agent')=1 AND json_extract(payload,'$.companion') IS NULL),payload=CASE WHEN ? THEN NULL ELSE payload END,bytes=CASE WHEN ? THEN 0 ELSE bytes END,not_before=NULL,diagnostics=COALESCE(?,diagnostics) WHERE activation=? AND event_id=? AND state='dispatching'",
                                  ('completed' if completed else 'unknown', now, now if failure else None, failure,
                                   None if agent_turn is None else int(agent_turn), drop, drop, details,
                                   self.activation_id, event_id))
            return row.rowcount == 1

    def defer(self, event_id: str, *, delay_seconds: float, diagnostics: dict | None = None) -> int:
        """Return a claimed delivery to pending, not claimable for ``delay_seconds``.

        Increments and returns the delivery's attempt count. ``diagnostics``
        replaces the stored diagnostics when given.
        """
        if type(delay_seconds) not in (int, float) or not math.isfinite(delay_seconds) or delay_seconds < 0:
            raise InboxError('Invalid retry delay')
        details = encode_diagnostics(diagnostics)
        with self.transaction():
            updated = self.db.execute("UPDATE deliveries SET state='pending',preparation=NULL,attempts=attempts+1,not_before=?,diagnostics=COALESCE(?,diagnostics) WHERE activation=? AND event_id=? AND state='dispatching' AND admission_check IS NULL",
                                      (time.time() + delay_seconds, details, self.activation_id, event_id))
            if updated.rowcount != 1:
                raise InboxError('Only in-flight deliveries may be deferred')
            return self.db.execute('SELECT attempts FROM deliveries WHERE activation=? AND event_id=?',
                                   (self.activation_id, event_id)).fetchone()[0]

    def diagnostics(self, event_id: str) -> dict | None:
        """The diagnostics last stored for a delivery, or None."""
        row = self.db.execute('SELECT diagnostics FROM deliveries WHERE activation=? AND event_id=?',
                              (self.activation_id, event_id)).fetchone()
        return json.loads(row[0]) if row and row[0] is not None else None

    def latest_failure(self) -> dict | None:
        """The most recent failed delivery still in effect, or None.

        A model failure ends once a later delivery that ran an agent turn completed;
        protocol events and companion handoffs complete without running a turn, so
        they do not clear it. A sender rejection is not cleared by later turns.
        SMS consent refusals are retained only on the individual delivery.
        """
        row = self.db.execute("SELECT event_id,failure_code,finished FROM deliveries f WHERE activation=? AND failure_code IS NOT NULL"
                              f" AND failure_code NOT IN ({','.join('?' * len(_SMS_REFUSALS))})"
                              f" AND (failure_code NOT IN ({','.join('?' * len(_RECOVERABLE))})"
                              " OR NOT EXISTS(SELECT 1 FROM deliveries s WHERE s.activation=f.activation AND s.state='completed'"
                              " AND s.agent_turn=1 AND s.finished>f.finished)) ORDER BY finished DESC,event_id DESC LIMIT 1",
                              (self.activation_id, *_SMS_REFUSALS, *_RECOVERABLE)).fetchone()
        return {'event_id': row[0], 'code': row[1], 'finished_unix_ms': int(row[2] * 1000)} if row else None

    def quarantine(self, event_id: str) -> dict:
        with self.transaction():
            row = self.db.execute("SELECT receipt,state,boot_id,settled_at,owner_id FROM deliveries WHERE activation=? AND event_id=?",
                                  (self.activation_id, event_id)).fetchone()
            if row is None or row[1] != 'unknown':
                raise InboxError('Only unknown outcomes may be quarantined')
            if row[3] is None:
                if not execution_stopped(row[2], row[4]):
                    raise InboxError('Cold restart required to confirm the previous execution has stopped')
                self.db.execute("UPDATE deliveries SET settled_at=?,finished=?,payload=NULL,bytes=0 WHERE activation=? AND event_id=?",
                                (time.time(), time.time(), self.activation_id, event_id))
            return {'event_id': event_id, 'quarantined': True}

    def last_completed_unix_ms(self) -> int:
        """Completion watermark; reading status must not extend the idle window."""
        value = self.db.execute(
            "SELECT COALESCE(MAX(finished),0) FROM deliveries WHERE activation=?",
            (self.activation_id,),
        ).fetchone()[0]
        return int(value * 1000)

    def summary(self) -> dict:
        """Delivery counts.

        ``in_flight`` deliveries may still be executing. ``unsettled`` ones have
        an unknown outcome from an execution that may not have stopped;
        ``review_required`` ones have an unknown outcome from an execution that
        has stopped. ``active`` equals ``in_flight`` and ``unknown`` equals
        ``unsettled``. Failed deliveries are settled and not counted.
        """
        counts = dict(self.db.execute('SELECT state,count(*) FROM deliveries WHERE activation=? AND settled_at IS NULL GROUP BY state',
                                      (self.activation_id,)))
        review = self.review_required()
        pending = self.db.execute("SELECT count(*) FROM deliveries d WHERE d.activation=? AND d.state='pending' AND (json_extract(d.payload,'$.hosted_delivery.starts_agent')=0 OR NOT EXISTS(SELECT 1 FROM deliveries busy WHERE busy.activation=d.activation AND busy.state='unknown' AND busy.settled_at IS NULL AND json_extract(busy.payload,'$.companion.scope_id')=json_extract(d.payload,'$.companion.scope_id')))", (self.activation_id,)).fetchone()[0]
        in_flight, unsettled = counts.get('dispatching', 0), counts.get('unknown', 0) - review
        return {'pending': pending, 'active': in_flight, 'in_flight': in_flight,
                'unsettled': unsettled, 'unknown': unsettled, 'review_required': review}

    def review_required(self) -> int:
        rows = self.db.execute("SELECT boot_id,owner_id FROM deliveries WHERE activation=? AND state='unknown' AND settled_at IS NULL", (self.activation_id,))
        return sum(execution_stopped(boot, owner) for boot, owner in rows)

    def receipt(self, event_id: str, receipt: str, state: str) -> dict:
        return {'version': 1, 'activation_id': self.activation_id, 'event_id': event_id,
                'receipt_id': receipt, 'state': state if state in {'completed', 'unknown'} else 'accepted'}


def encode_diagnostics(value: dict | None) -> str | None:
    if value is None:
        return None
    if not isinstance(value, dict):
        raise InboxError('Diagnostics must be a JSON object')
    try:
        encoded = json.dumps(value, sort_keys=True, separators=(',', ':'), allow_nan=False, ensure_ascii=False)
    except (TypeError, ValueError) as error:
        raise InboxError('Diagnostics must be a JSON object') from error
    if len(encoded.encode()) > MAX_DIAGNOSTICS_BYTES:
        raise InboxError('Diagnostics exceed size limit')
    return encoded


def boot_id():
    try:
        return str(UUID(Path('/proc/sys/kernel/random/boot_id').read_text().strip()))
    except (OSError, ValueError):
        return None


def execution_stopped(previous_boot, previous_owner=None):
    current_boot = boot_id()
    current_owner = os.getenv('INKBOX_MANAGED_OWNER_ID')
    return bool((current_boot and previous_boot and current_boot != previous_boot)
                or (current_owner and previous_owner and current_owner != previous_owner))
