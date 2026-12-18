"""
inkbox/phone/resources/sms_opt_ins.py

SMS opt-in / opt-out registry, kept per SMS sender.

Each sender has its own consent list; on the shared sender (``"inkbox"``)
the list covers all of the organization's shared-sender numbers. Reads
(``list``, ``get``) are available to any admin or JWT caller. Writes are
admin-only. Opt-ins can be recorded only on an approved registered sender:
the shared sender accepts opt-ins by keyword only (409
``sms_sender_keyword_only``) and an unapproved sender returns 409
``sms_sender_not_approved``. Opt-outs can be recorded on any sender.
Records stay with their sender when a number moves; when a registered sender
is deleted, its opt-outs move to the shared sender and its opt-ins end.
"""

from __future__ import annotations

from typing import TYPE_CHECKING, Any

from inkbox.phone.types import SmsOptIn, SmsOptInStatus

if TYPE_CHECKING:
    from inkbox._http import HttpTransport

_BASE = "/sms-opt-ins"


def _path(receiver_number: str | None = None, action: str | None = None) -> str:
    if receiver_number is None:
        return _BASE
    if action is None:
        return f"{_BASE}/{receiver_number}"
    return f"{_BASE}/{receiver_number}/{action}"


class SmsOptInsResource:
    """Per-sender SMS opt-in / opt-out state."""

    def __init__(self, http: HttpTransport) -> None:
        self._http = http

    def list(
        self,
        *,
        status: SmsOptInStatus | str | None = None,
        limit: int | None = None,
        offset: int | None = None,
        sender_id: str | None = None,
    ) -> list[SmsOptIn]:
        """List the calling org's SMS opt-in rows, newest-updated first.

        Args:
            status: Filter to ``opted_in`` or ``opted_out``. Omit for both.
            limit: Max rows to return (1-200; server rejects values above 200).
            offset: Number of rows to skip for pagination.
            sender_id: Only rows for this sender. Omit for every sender.
        """
        params: dict[str, Any] = {}
        if status is not None:
            params["status"] = (
                status.value if isinstance(status, SmsOptInStatus) else status
            )
        if limit is not None:
            params["limit"] = limit
        if offset is not None:
            params["offset"] = offset
        if sender_id is not None:
            params["sender_id"] = sender_id
        data = self._http.get(_path(), params=params)
        return [SmsOptIn._from_dict(r) for r in data]

    def get(self, receiver_number: str, *, sender_id: str | None = None) -> SmsOptIn:
        """Get the opt-in row for one E.164 recipient.

        Without ``sender_id`` this reads the organization's one registered
        sender; with several, the API returns 400 ``sender_id_required``.
        Raises :class:`InkboxAPIError` with status 404 if no row exists.
        """
        if sender_id is None:
            data = self._http.get(_path(receiver_number))
        else:
            data = self._http.get(_path(receiver_number), params={"sender_id": sender_id})
        return SmsOptIn._from_dict(data)

    def opt_in(self, receiver_number: str, *, sender_id: str | None = None) -> SmsOptIn:
        """Mark a recipient as opted in on an approved registered sender (admin-only).

        Without ``sender_id`` this uses the organization's one registered
        sender: with none the API returns 409 ``customer_campaign_required``,
        with several 400 ``sender_id_required``. The opt-in replaces an
        earlier opt-out on that sender, including one the recipient texted.
        Server records an audit event with ``source=api``.
        """
        if sender_id is None:
            data = self._http.post(_path(receiver_number, "opt-in"))
        else:
            data = self._http.post(
                _path(receiver_number, "opt-in"), params={"sender_id": sender_id}
            )
        return SmsOptIn._from_dict(data)

    def opt_out(self, receiver_number: str, *, sender_id: str | None = None) -> SmsOptIn:
        """Mark a recipient as opted out (admin-only).

        Without ``sender_id`` the opt-out applies to every sender of the
        organization. Any sender accepts opt-outs, including the shared one.
        """
        if sender_id is None:
            data = self._http.post(_path(receiver_number, "opt-out"))
        else:
            data = self._http.post(
                _path(receiver_number, "opt-out"), params={"sender_id": sender_id}
            )
        return SmsOptIn._from_dict(data)
