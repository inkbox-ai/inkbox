"""
inkbox/phone/resources/senders.py

SMS senders: the businesses your US local numbers text as.

Every organization has the shared sender (``"inkbox"``). Registered senders
are created and edited in the Inkbox Console; this resource lists them,
sets the default for new numbers, and moves numbers between them.
"""

from __future__ import annotations

from collections.abc import Iterable
from typing import TYPE_CHECKING, Any
from uuid import UUID

from inkbox.phone.types import Sender, SenderNumberMoveResult

if TYPE_CHECKING:
    from inkbox._http import HttpTransport

_BASE = "/compliance/senders"


class SendersResource:
    """List SMS senders, set the default, and move numbers between them."""

    def __init__(self, http: HttpTransport) -> None:
        self._http = http

    def list(
        self,
        *,
        limit: int | None = None,
        offset: int | None = None,
    ) -> list[Sender]:
        """List the organization's senders, shared sender first.

        Args:
            limit: Max senders to return.
            offset: Number of senders to skip for pagination.
        """
        data = self._http.get(_BASE, params={"limit": limit, "offset": offset})
        return [Sender._from_dict(s) for s in data]

    def get(self, sender_id: str) -> Sender:
        """Get one sender.

        Args:
            sender_id: The sender's ID, or ``"inkbox"`` for the shared sender.
                Unknown IDs raise a 404 ``sms_sender_not_found``.
        """
        data = self._http.get(f"{_BASE}/{sender_id}")
        return Sender._from_dict(data)

    def set_default(self, sender_id: str) -> Sender:
        """Set the sender new numbers join when provisioning names none.

        Existing numbers do not move. Only the shared sender or an approved
        sender can be the default; others return 409
        ``sms_sender_not_approved``. Requires an admin API key.

        Args:
            sender_id: The sender's ID, or ``"inkbox"`` for the shared sender.

        Returns:
            The new default sender.
        """
        data = self._http.put(f"{_BASE}/default", json={"sender_id": sender_id})
        return Sender._from_dict(data)

    def move_numbers(
        self,
        sender_id: str,
        *,
        phone_number_ids: Iterable[UUID | str] | None = None,
        from_sender_id: str | None = None,
        acknowledge_sms_pause: bool = False,
    ) -> list[SenderNumberMoveResult]:
        """Move several numbers to a sender. Requires an admin API key.

        Pass either ``phone_number_ids`` or ``from_sender_id`` (every number
        on that sender). Each number moves as with
        ``inkbox.phone_numbers.move_to_sender`` and is reported separately.

        Args:
            sender_id: The target sender's ID, or ``"inkbox"``.
            phone_number_ids: The numbers to move.
            from_sender_id: Move every number on this sender instead.
            acknowledge_sms_pause: Accept that numbers that can text now stop
                until the target sender is approved. Without it such moves are
                refused with ``sms_pause_not_acknowledged``.

        Returns:
            One result per number.
        """
        if (phone_number_ids is None) == (from_sender_id is None):
            raise ValueError("pass exactly one of phone_number_ids or from_sender_id")
        body: dict[str, Any] = {"acknowledge_sms_pause": acknowledge_sms_pause}
        if phone_number_ids is not None:
            body["phone_number_ids"] = [str(i) for i in phone_number_ids]
        else:
            body["from_sender_id"] = from_sender_id
        data = self._http.post(f"{_BASE}/{sender_id}/numbers", json=body)
        rows = data.get("results", []) if isinstance(data, dict) else data
        return [SenderNumberMoveResult._from_dict(r) for r in rows]
