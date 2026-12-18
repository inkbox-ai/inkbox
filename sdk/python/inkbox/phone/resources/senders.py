"""
inkbox/phone/resources/senders.py

SMS senders: the businesses your US local numbers text as.

Every organization has the shared sender (``"inkbox"``). This resource lists
senders, sets the default for new numbers, and moves numbers between them.
It does not create, rename, resubmit or delete senders: registered senders
are created and edited in the Inkbox Console.
"""

from __future__ import annotations

from collections.abc import Iterable
from typing import TYPE_CHECKING, Any
from urllib.parse import quote
from uuid import UUID

from inkbox.phone.types import Sender, SenderNumberMoveResult

if TYPE_CHECKING:
    from inkbox._http import HttpTransport

_BASE = "/compliance/senders"


class SendersResource:
    """List SMS senders, set the default, and move numbers between them.

    Creating, renaming, resubmitting and deleting senders is done in the
    Inkbox Console, not through this SDK.
    """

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
        """Get one sender, with its full registration records
        (``business_details``, ``campaign_details``).

        Args:
            sender_id: The sender's ID, or ``"inkbox"`` for the shared sender.
                Unknown IDs raise a 404 ``sms_sender_not_found``.
        """
        data = self._http.get(f"{_BASE}/{quote(sender_id, safe='')}")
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
        """Move several numbers to a sender, all or nothing. Requires an admin API key.

        Pass ``phone_number_ids``, ``from_sender_id``, or both. With both,
        every listed number must be on ``from_sender_id``; if any is not, the
        request fails with 404 ``phone_number_not_found`` and none move.
        Each number moves as with
        ``inkbox.phone_numbers.move_to_sender``; if any cannot, the request
        fails and none move. A number that is not yours, or is released, is
        refused with 404 ``phone_number_not_found``.

        Args:
            sender_id: The target sender's ID, or ``"inkbox"``.
            phone_number_ids: The numbers to move.
            from_sender_id: Move the numbers on this sender; with
                ``phone_number_ids``, the sender every listed number must be on.
            acknowledge_sms_pause: Accept that numbers that can text now
                pause: about 24 hours while carriers switch them over, or, on a
                target sender that is not approved yet, until it is approved
                and that 24-hour switch-over is complete. Without it such a
                move is refused with 409 ``sms_pause_not_acknowledged``.

        Returns:
            One result per selected number.
        """
        if phone_number_ids is None and from_sender_id is None:
            raise ValueError("pass phone_number_ids, from_sender_id, or both")
        body: dict[str, Any] = {"acknowledge_sms_pause": acknowledge_sms_pause}
        if phone_number_ids is not None:
            body["phone_number_ids"] = [str(i) for i in phone_number_ids]
        if from_sender_id is not None:
            body["from_sender_id"] = from_sender_id
        data = self._http.post(f"{_BASE}/{quote(sender_id, safe='')}/numbers", json=body)
        return [SenderNumberMoveResult._from_dict(r) for r in data["results"]]
