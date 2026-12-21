"""Review address associations with an organization-wide admin API key."""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass
from typing import TYPE_CHECKING, Any, Literal
from uuid import UUID

if TYPE_CHECKING:
    from inkbox._http import HttpTransport


@dataclass(frozen=True)
class ContactLinkRef:
    """The exact address and version reviewed for confirmation."""

    contact_id: UUID
    kind: Literal["email", "phone", "slack"]
    value: str
    version: str


@dataclass(frozen=True)
class ContactLink(ContactLinkRef):
    contact_name: str
    trusted: bool
    reason: str
    confirmable: bool


@dataclass
class ContactLinkPage:
    items: list[ContactLink]
    next_cursor: str | None


@dataclass
class ContactLinkOutcome:
    contact_id: UUID
    kind: Literal["email", "phone", "slack"]
    value: str
    status: Literal["confirmed", "already_trusted", "skipped", "conflict"]
    reason: str


@dataclass
class ContactLinkConfirmation:
    confirmed: int
    already_trusted: int
    skipped: int
    conflicts: int
    results: list[ContactLinkOutcome]


class ContactLinksResource:
    """Admin-only review and confirmation of cross-channel contact links."""

    def __init__(self, http: HttpTransport) -> None:
        self._http = http

    def list(
        self,
        *,
        contact_id: UUID | str | None = None,
        cursor: str | None = None,
        limit: int = 100,
    ) -> ContactLinkPage:
        """Review one page. Follow next_cursor with the same contact filter."""
        if type(limit) is not int or not 1 <= limit <= 200:
            raise ValueError("limit must be an integer between 1 and 200")
        params: dict[str, Any] = {"limit": limit}
        if contact_id is not None:
            params["contact_id"] = str(contact_id)
        if cursor is not None:
            params["cursor"] = cursor
        data = self._http.get("/contacts/links", params=params)
        return ContactLinkPage(
            items=[
                ContactLink(
                    UUID(row["contact_id"]),
                    row["kind"],
                    row["value"],
                    row["version"],
                    row["contact_name"],
                    row["trusted"],
                    row["reason"],
                    row["confirmable"],
                )
                for row in data["items"]
            ],
            next_cursor=data.get("next_cursor"),
        )

    def confirm(self, links: Sequence[ContactLinkRef]) -> ContactLinkConfirmation:
        """Confirm only the reviewed versions. Inspect each result for conflicts."""
        if not 1 <= len(links) <= 200:
            raise ValueError("Provide 1 to 200 reviewed links")
        body = {
            "links": [
                {
                    "contact_id": str(link.contact_id),
                    "kind": link.kind,
                    "value": link.value,
                    "version": link.version,
                }
                for link in links
            ]
        }
        data = self._http.post("/contacts/links/confirm", json=body)
        return ContactLinkConfirmation(
            confirmed=data["confirmed"],
            already_trusted=data["already_trusted"],
            skipped=data["skipped"],
            conflicts=data["conflicts"],
            results=[
                ContactLinkOutcome(
                    UUID(row["contact_id"]),
                    row["kind"],
                    row["value"],
                    row["status"],
                    row["reason"],
                )
                for row in data["results"]
            ],
        )
