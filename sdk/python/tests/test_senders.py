"""
sdk/python/tests/test_senders.py

Tests for SendersResource.
"""

from unittest.mock import MagicMock

import pytest

from inkbox import Inkbox
from inkbox.phone.resources.senders import SendersResource
from inkbox.phone.types import SHARED_SENDER_ID, SenderKind, SenderStatus

SHARED_SENDER = {
    "id": "inkbox",
    "kind": "shared",
    "name": "Inkbox shared sender",
    "description": "Shared with other Inkbox customers.",
    "status": "approved",
    "status_reason": None,
    "is_default": False,
    "phone_number_count": 3,
    "max_phone_numbers": None,
    "opt_in_methods": ["keyword"],
    "opt_in_keywords": ["START"],
    "opt_out_keywords": ["STOP"],
    "business": None,
    "campaign": None,
    "created_at": None,
    "updated_at": None,
}

REGISTERED_SENDER = {
    "id": "4b2001a0-28b1-d22a-dfdc-8619b18694da",
    "kind": "registered",
    "name": "My Company",
    "description": None,
    "status": "action_required",
    "status_reason": "Enter the verification code.",
    "is_default": True,
    "phone_number_count": 5,
    "max_phone_numbers": 49,
    "opt_in_methods": ["keyword", "api"],
    "opt_in_keywords": ["START", "YES"],
    "opt_out_keywords": ["STOP"],
    "business": {"tcr_brand_id": "BEXAMPL", "status": "PENDING"},
    "campaign": {
        "campaign_id": "4b3001a1-0000-0000-0000-000000000000",
        "tcr_campaign_id": "CEXAMPL",
        "status": "PENDING",
    },
    "created_at": "2026-10-01T12:00:00Z",
    "updated_at": "2026-12-01T12:00:00Z",
}


@pytest.fixture
def http() -> MagicMock:
    return MagicMock()


def test_list_parses_shared_and_registered_senders(http: MagicMock) -> None:
    http.get.return_value = [SHARED_SENDER, REGISTERED_SENDER]

    senders = SendersResource(http).list(limit=10)

    http.get.assert_called_once_with(
        "/compliance/senders", params={"limit": 10, "offset": None}
    )
    shared, registered = senders
    assert shared.id == SHARED_SENDER_ID
    assert shared.kind is SenderKind.SHARED
    assert shared.max_phone_numbers is None
    assert shared.business is None and shared.created_at is None
    assert registered.status is SenderStatus.ACTION_REQUIRED
    assert registered.is_default is True
    assert registered.max_phone_numbers == 49
    assert registered.business is not None
    assert registered.business.tcr_brand_id == "BEXAMPL"
    assert registered.business.status == "PENDING"
    assert registered.business_details is None
    assert registered.campaign is not None
    assert registered.campaign.tcr_campaign_id == "CEXAMPL"
    assert registered.created_at is not None


def test_unknown_status_and_kind_are_kept_as_strings(http: MagicMock) -> None:
    http.get.return_value = {**REGISTERED_SENDER, "status": "future_state", "kind": "future_kind"}

    sender = SendersResource(http).get("4b2001a0-28b1-d22a-dfdc-8619b18694da")

    http.get.assert_called_once_with(
        "/compliance/senders/4b2001a0-28b1-d22a-dfdc-8619b18694da"
    )
    assert sender.status == "future_state"
    assert sender.kind == "future_kind"


def test_get_parses_registration_records(http: MagicMock) -> None:
    http.get.return_value = {
        **REGISTERED_SENDER,
        "business": {"tcr_brand_id": None, "status": None},
        "business_details": {"displayName": "My Company", "entityType": "SOLE_PROPRIETOR"},
        "campaign_details": None,
    }

    sender = SendersResource(http).get("4b2001a0-28b1-d22a-dfdc-8619b18694da")

    assert sender.business is not None
    assert sender.business.status is None and sender.business.tcr_brand_id is None
    assert sender.business_details == {"displayName": "My Company", "entityType": "SOLE_PROPRIETOR"}
    assert sender.campaign_details is None


def test_set_default_puts_sender_id(http: MagicMock) -> None:
    http.put.return_value = {**SHARED_SENDER, "is_default": True}

    sender = SendersResource(http).set_default("inkbox")

    http.put.assert_called_once_with(
        "/compliance/senders/default", json={"sender_id": "inkbox"}
    )
    assert sender.is_default is True


def test_move_numbers_by_ids_and_from_sender(http: MagicMock) -> None:
    http.post.return_value = {
        "results": [
            {
                "phone_number_id": "aaaa1111-0000-0000-0000-000000000001",
                "moved": True,
                "error": None,
                "message": "Texting resumes once the carriers finish moving the number.",
                "sms_resumes_at": "2026-12-02T12:00:00Z",
            },
            {
                "phone_number_id": "aaaa1111-0000-0000-0000-000000000002",
                "moved": False,
                "error": None,
                "message": None,
                "sms_resumes_at": None,
            },
        ]
    }
    resource = SendersResource(http)

    results = resource.move_numbers(
        "8d2e4f60-1c3b-4a5e-b7d9-0f1e2a3b4c5d",
        phone_number_ids=["aaaa1111-0000-0000-0000-000000000001", "aaaa1111-0000-0000-0000-000000000002"],
    )

    http.post.assert_called_once_with(
        "/compliance/senders/8d2e4f60-1c3b-4a5e-b7d9-0f1e2a3b4c5d/numbers",
        json={
            "acknowledge_sms_pause": False,
            "phone_number_ids": [
                "aaaa1111-0000-0000-0000-000000000001",
                "aaaa1111-0000-0000-0000-000000000002",
            ],
        },
    )
    assert results[0].moved is True
    assert results[0].error is None
    assert results[0].message is not None
    assert results[0].sms_resumes_at is not None
    assert results[1].moved is False
    assert results[1].sms_resumes_at is None

    http.post.return_value = {"results": []}
    assert resource.move_numbers("inkbox", from_sender_id="3f6c1b2e-5a4d-4e8f-9b7a-2c1d0e9f8a71", acknowledge_sms_pause=True) == []
    http.post.assert_called_with(
        "/compliance/senders/inkbox/numbers",
        json={"acknowledge_sms_pause": True, "from_sender_id": "3f6c1b2e-5a4d-4e8f-9b7a-2c1d0e9f8a71"},
    )

    resource.move_numbers(
        "inkbox",
        phone_number_ids=["aaaa1111-0000-0000-0000-000000000001"],
        from_sender_id="3f6c1b2e-5a4d-4e8f-9b7a-2c1d0e9f8a71",
    )
    http.post.assert_called_with(
        "/compliance/senders/inkbox/numbers",
        json={
            "acknowledge_sms_pause": False,
            "phone_number_ids": ["aaaa1111-0000-0000-0000-000000000001"],
            "from_sender_id": "3f6c1b2e-5a4d-4e8f-9b7a-2c1d0e9f8a71",
        },
    )


def test_sender_id_is_encoded_in_the_path(http: MagicMock) -> None:
    http.get.return_value = SHARED_SENDER
    http.post.return_value = {"results": []}
    resource = SendersResource(http)

    resource.get("a/b?c")
    resource.move_numbers("a/b?c", phone_number_ids=["aaaa1111-0000-0000-0000-000000000001"])

    http.get.assert_called_once_with("/compliance/senders/a%2Fb%3Fc")
    assert http.post.call_args.args[0] == "/compliance/senders/a%2Fb%3Fc/numbers"


def test_move_numbers_needs_ids_or_source(http: MagicMock) -> None:
    resource = SendersResource(http)
    with pytest.raises(ValueError):
        resource.move_numbers("inkbox")
    http.post.assert_not_called()


def test_client_exposes_senders() -> None:
    with Inkbox(api_key="synthetic-test-key") as inkbox:
        assert isinstance(inkbox.senders, SendersResource)
