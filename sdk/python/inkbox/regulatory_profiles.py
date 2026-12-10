"""Read-only status of UK (GB) and Australia (AU) phone regulatory profiles."""

from typing import TYPE_CHECKING, Any, Literal, TypedDict, cast

if TYPE_CHECKING:
    from inkbox._http import HttpTransport


RegulatoryProfileCountry = Literal["GB", "AU"]


class RegulatoryRequirementStatus(TypedDict):
    requirement_id: str
    label: str
    field_type: str
    status: str
    rejection_reason: str | None
    """Always None for API keys; the Inkbox Console shows it under Phone → Compliance."""


class RegulatoryProfile(TypedDict):
    country: RegulatoryProfileCountry
    configured: bool
    """False until a profile has been submitted for this country."""
    status: str | None
    can_purchase: bool
    """True once numbers in this country can be provisioned."""
    requires_reupload: bool
    """True when documents must be submitted again in the Inkbox Console."""
    submitted_at: str | None
    approved_at: str | None
    expires_at: str | None
    review_comments: list[str]
    """Always empty for API keys; the Inkbox Console shows them under Phone → Compliance."""
    requirements: list[RegulatoryRequirementStatus]
    updated_at: str | None


class RegulatoryProfilesResponse(TypedDict):
    profiles: list[RegulatoryProfile]


def _parse_profile(data: Any) -> RegulatoryProfile:
    profile = cast(RegulatoryProfile, data)
    if profile.get("review_comments") is None:
        profile["review_comments"] = []
    return profile


class RegulatoryProfilesResource:
    """Check whether the organization can provision UK and Australia numbers.

    Profiles are submitted and edited by a signed-in user in the Inkbox Console
    under Phone → Compliance. API keys read status only: applicant details,
    uploaded documents and review notes are not returned.
    """

    def __init__(self, http: "HttpTransport") -> None:
        self._http = http

    def list(self) -> RegulatoryProfilesResponse:
        """Return one entry per supported country, submitted or not."""
        data = self._http.get("/compliance/regulatory-profiles")
        return {"profiles": [_parse_profile(item) for item in data["profiles"]]}

    def get(self, country: str) -> RegulatoryProfile:
        """Return the profile status for ``GB`` or ``AU`` (case-insensitive)."""
        code = country.strip().upper()
        if code not in ("GB", "AU"):
            raise ValueError("country must be 'GB' or 'AU'")
        return _parse_profile(self._http.get(f"/compliance/regulatory-profiles/{code}"))
