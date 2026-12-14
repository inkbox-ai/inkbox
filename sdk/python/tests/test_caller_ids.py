"""
sdk/python/tests/test_caller_ids.py

Tests for ``CallerIdsResource`` (Python SDK).
"""

from unittest.mock import MagicMock
from uuid import UUID

import pytest

from inkbox import Inkbox
from inkbox.phone.resources.caller_ids import CallerIdsResource
from inkbox.phone.types import CallerId, CallerIdList, CallerIdStatus


CALLER_ID_ID = "aaaa1111-0000-0000-0000-000000000030"

PENDING_DICT = {
    "id": CALLER_ID_ID,
    "phone_number": "+14155550102",
    "status": "pending",
    "verified_at": None,
    "code_expires_at": "2026-12-14T12:10:00Z",
    "created_at": "2026-12-14T12:00:00Z",
    "updated_at": "2026-12-14T12:00:00Z",
}

VERIFIED_DICT = {
    **PENDING_DICT,
    "status": "verified",
    "verified_at": "2026-12-14T12:02:00Z",
    "code_expires_at": None,
    "updated_at": "2026-12-14T12:02:00Z",
}


@pytest.fixture
def transport():
    t = MagicMock()
    t.get = MagicMock()
    t.post = MagicMock()
    t.delete = MagicMock()
    return t


class TestCallerIdsResource:
    def test_create_sends_the_number_and_returns_pending(self, transport):
        transport.post.return_value = PENDING_DICT
        resource = CallerIdsResource(transport)

        caller_id = resource.create("+14155550102")

        transport.post.assert_called_once_with(
            "/caller-ids",
            json={"phone_number": "+14155550102"},
        )
        assert isinstance(caller_id, CallerId)
        assert caller_id.id == UUID(CALLER_ID_ID)
        assert caller_id.phone_number == "+14155550102"
        assert caller_id.status is CallerIdStatus.PENDING
        assert caller_id.verified_at is None
        assert caller_id.code_expires_at is not None

    def test_list_returns_caller_ids_and_plan_limit(self, transport):
        transport.get.return_value = {
            "caller_ids": [VERIFIED_DICT, {**PENDING_DICT, "code_expires_at": None}],
            "limit": 10,
        }
        resource = CallerIdsResource(transport)

        listing = resource.list()

        transport.get.assert_called_once_with("/caller-ids")
        assert isinstance(listing, CallerIdList)
        assert listing.limit == 10
        assert [c.status for c in listing.caller_ids] == [
            CallerIdStatus.VERIFIED,
            CallerIdStatus.PENDING,
        ]
        assert listing.caller_ids[0].verified_at is not None

    def test_list_empty_on_a_plan_without_caller_ids(self, transport):
        transport.get.return_value = {"caller_ids": [], "limit": 0}

        listing = CallerIdsResource(transport).list()

        assert listing.caller_ids == []
        assert listing.limit == 0

    @pytest.mark.parametrize("caller_id_id", [CALLER_ID_ID, UUID(CALLER_ID_ID)])
    def test_get_by_id(self, transport, caller_id_id):
        transport.get.return_value = VERIFIED_DICT
        resource = CallerIdsResource(transport)

        caller_id = resource.get(caller_id_id)

        transport.get.assert_called_once_with(f"/caller-ids/{CALLER_ID_ID}")
        assert caller_id.status is CallerIdStatus.VERIFIED

    def test_verify_sends_the_code_as_a_string(self, transport):
        transport.post.return_value = VERIFIED_DICT
        resource = CallerIdsResource(transport)

        caller_id = resource.verify(CALLER_ID_ID, "012345")

        transport.post.assert_called_once_with(
            f"/caller-ids/{CALLER_ID_ID}/verify",
            json={"code": "012345"},
        )
        assert caller_id.status is CallerIdStatus.VERIFIED
        assert caller_id.code_expires_at is None

    def test_delete_returns_none(self, transport):
        transport.delete.return_value = None
        resource = CallerIdsResource(transport)

        assert resource.delete(CALLER_ID_ID) is None

        transport.delete.assert_called_once_with(f"/caller-ids/{CALLER_ID_ID}")

    def test_missing_optional_timestamps_parse_as_none(self):
        """``verified_at`` and ``code_expires_at`` may be absent, not just null."""
        slim = {
            k: v
            for k, v in PENDING_DICT.items()
            if k not in ("verified_at", "code_expires_at")
        }

        caller_id = CallerId._from_dict(slim)

        assert caller_id.verified_at is None
        assert caller_id.code_expires_at is None


def test_client_exposes_caller_ids_on_the_phone_transport():
    client = Inkbox(api_key="sk-test")

    assert isinstance(client.caller_ids, CallerIdsResource)
    assert client.caller_ids._http is client._phone_http
