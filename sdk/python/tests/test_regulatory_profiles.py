from unittest.mock import MagicMock

import pytest

from inkbox import Inkbox
from inkbox.regulatory_profiles import RegulatoryProfilesResource

PROFILE = {
    "country": "GB",
    "configured": True,
    "status": "action_required",
    "can_purchase": False,
    "requires_reupload": True,
    "submitted_at": "2026-12-01T00:00:00Z",
    "approved_at": None,
    "expires_at": None,
    "review_comments": None,
    "requirements": [{
        "requirement_id": "proof-of-address", "label": "Proof of address", "field_type": "document",
        "status": "declined", "rejection_reason": None,
    }],
    "proof_of_address_document": None,
    "identity_document": None,
    "form": None,
    "updated_at": "2026-12-02T00:00:00Z",
}
UNCONFIGURED = {
    "country": "AU", "configured": False, "status": None, "can_purchase": False, "requires_reupload": False,
    "submitted_at": None, "approved_at": None, "expires_at": None, "review_comments": None,
    "requirements": [], "updated_at": None,
}


def test_list_returns_status_for_every_supported_country():
    http = MagicMock()
    http.get.return_value = {"profiles": [PROFILE, UNCONFIGURED]}
    profiles = RegulatoryProfilesResource(http).list()["profiles"]
    http.get.assert_called_once_with("/compliance/regulatory-profiles")
    assert [(item["country"], item["configured"], item["can_purchase"]) for item in profiles] == [
        ("GB", True, False), ("AU", False, False),
    ]
    assert profiles[0]["review_comments"] is None
    assert profiles[0]["requirements"][0]["rejection_reason"] is None


def test_get_normalizes_the_country_and_rejects_unsupported_ones():
    http = MagicMock()
    http.get.return_value = PROFILE
    resource = RegulatoryProfilesResource(http)
    assert resource.get(" gb ")["status"] == "action_required"
    http.get.assert_called_once_with("/compliance/regulatory-profiles/GB")
    resource.get("AU")
    http.get.assert_called_with("/compliance/regulatory-profiles/AU")
    for country in ("US", "", "GB/../AU"):
        with pytest.raises(ValueError):
            resource.get(country)
    assert http.get.call_count == 2


def test_client_exposes_regulatory_profiles():
    with Inkbox(api_key="synthetic-test-key") as inkbox:
        assert isinstance(inkbox.regulatory_profiles, RegulatoryProfilesResource)
