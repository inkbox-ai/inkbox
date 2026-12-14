"""
inkbox/phone/resources/caller_ids.py

Verified caller IDs: phone numbers your organization controls, outside
Inkbox, that its outbound calls can present.

A number is verified with a one-time code texted to it. US and Canada
numbers only, and the number must be able to receive texts. Caller IDs
belong to the organization, not to one identity.
"""

from __future__ import annotations

from typing import TYPE_CHECKING
from uuid import UUID

from inkbox.phone.types import CallerId, CallerIdList

if TYPE_CHECKING:
    from inkbox._http import HttpTransport

_BASE = "/caller-ids"


class CallerIdsResource:
    """Add, verify, list, and remove your organization's caller IDs."""

    def __init__(self, http: HttpTransport) -> None:
        self._http = http

    def create(self, phone_number: str) -> CallerId:
        """Start verifying a number by texting it a one-time code.

        Call this again with the same number to send a new code while the
        caller ID is still pending. The code lasts 10 minutes; the returned
        ``code_expires_at`` says when it stops working.

        The API error's ``detail`` names the reason when it refuses, for
        example ``caller_id_country_not_supported`` (422),
        ``caller_id_number_not_eligible`` (422, the number is already an
        Inkbox line), ``caller_id_already_verified`` (409),
        ``caller_id_quota_exceeded`` (402, plan cap reached), or
        ``caller_id_verification_rate_limited`` (429).

        Args:
            phone_number: The number to verify, in E.164 (``+14155550102``).

        Returns:
            The pending caller ID.
        """
        data = self._http.post(_BASE, json={"phone_number": phone_number})
        return CallerId._from_dict(data)

    def list(self) -> CallerIdList:
        """List the organization's caller IDs, newest first, with the plan cap.

        Returns:
            The caller IDs and ``limit``, the number the plan allows.
        """
        data = self._http.get(_BASE)
        return CallerIdList._from_dict(data)

    def get(self, caller_id_id: UUID | str) -> CallerId:
        """Get one caller ID.

        Args:
            caller_id_id: UUID of the caller ID.
        """
        data = self._http.get(f"{_BASE}/{caller_id_id}")
        return CallerId._from_dict(data)

    def verify(self, caller_id_id: UUID | str, code: str) -> CallerId:
        """Submit the code texted to the number.

        A code accepts 5 submissions. The API error's ``detail`` names the
        reason when it refuses: ``caller_id_invalid_code`` (400, with
        ``attempts_remaining``), ``caller_id_code_expired`` (410),
        ``caller_id_too_many_attempts`` (429), or
        ``caller_id_no_pending_verification`` (409). For the last three,
        request a new code with :meth:`create`.

        Args:
            caller_id_id: UUID of the caller ID.
            code: The code from the text, 4 to 8 digits.

        Returns:
            The verified caller ID.
        """
        data = self._http.post(
            f"{_BASE}/{caller_id_id}/verify",
            json={"code": code},
        )
        return CallerId._from_dict(data)

    def delete(self, caller_id_id: UUID | str) -> None:
        """Remove a caller ID.

        Any identity whose Voice AI default was this number goes back to
        presenting its line's own number.

        Args:
            caller_id_id: UUID of the caller ID.
        """
        self._http.delete(f"{_BASE}/{caller_id_id}")
