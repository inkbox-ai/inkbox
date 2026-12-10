from unittest.mock import MagicMock
from uuid import UUID

from inkbox.billing import BillingResource


def test_decimal_prices_and_retry_identity_are_preserved():
    http = MagicMock()
    resource = BillingResource(http)
    http.get.return_value = {"prices": [{"amount": "0.0005"}, {"amount": None}]}
    assert resource.pricing()["prices"] == [{"amount": "0.0005"}, {"amount": None}]
    key = UUID("a3f22fcb-d805-4811-830c-2c61c3da5316")
    for _ in range(2):
        resource.purchase_country("FR", quote="accepted", request_key=key)
    assert http.post.call_args_list[0] == http.post.call_args_list[1]
    assert http.post.call_args.kwargs["json"] == {"country_code": "FR", "quote": "accepted", "request_key": str(key)}


def test_cancel_and_resume_use_the_existing_agreement():
    http = MagicMock()
    resource = BillingResource(http)
    identifier = UUID("a3f22fcb-d805-4811-830c-2c61c3da5316")
    resource.cancel_country(identifier)
    assert http.post.call_args.args == (f"/billing/calling-countries/{identifier}/cancel",)
    resource.resume_country(identifier)
    assert http.post.call_args.args == (f"/billing/calling-countries/{identifier}/resume",)


def test_multiple_destinations_share_one_purchase_and_retry_identity():
    http = MagicMock()
    resource = BillingResource(http)
    countries = ["FR", "JP"]
    resource.quote_countries(countries)
    http.post.assert_called_once_with("/billing/calling-countries/quote", json={"country_codes": countries})
    http.post.reset_mock()
    key = UUID("a3f22fcb-d805-4811-830c-2c61c3da5316")
    for _ in range(2):
        resource.purchase_countries(countries, quote="accepted", request_key=key)
    assert http.post.call_args_list[0] == http.post.call_args_list[1]
    assert http.post.call_args.kwargs["json"] == {"country_codes": countries, "quote": "accepted", "request_key": str(key)}


def test_line_bundle_purchase_retry_and_lifecycle_paths():
    http = MagicMock()
    resource = BillingResource(http)
    resource.line_bundles()
    http.get.assert_called_with("/billing/line-bundles")
    resource.quote_line_bundle("personal_imessage_line_bundle")
    http.post.assert_called_with("/billing/line-bundles/quote", json={"code":"personal_imessage_line_bundle"})
    key = UUID("a3f22fcb-d805-4811-830c-2c61c3da5316")
    for _ in range(2):
        resource.purchase_line_bundle("voip_line_bundle", quote="accepted", request_key=key)
    assert http.post.call_args_list[-1] == http.post.call_args_list[-2]
    resource.cancel_line_bundle(key)
    assert http.post.call_args.args == (f"/billing/line-bundles/{key}/cancel",)
    resource.resume_line_bundle(key)
    assert http.post.call_args.args == (f"/billing/line-bundles/{key}/resume",)


def test_line_bundle_end_dates_are_returned_when_present_or_null():
    http = MagicMock()
    resource = BillingResource(http)
    http.get.return_value = {"offers": [], "voice_seconds_remaining": 0, "messages_remaining": 0, "agreements": [
        {"id": "a3f22fcb-d805-4811-830c-2c61c3da5316", "ends_at": "2026-12-31T00:00:00Z"},
        {"id": "b7cde7d9-cf46-53c3-84fd-259a878c9874", "ends_at": None},
    ]}
    agreements = resource.line_bundles()["agreements"]
    assert agreements[0].get("ends_at") == "2026-12-31T00:00:00Z"
    assert agreements[1].get("ends_at") is None
    http.post.return_value = {"period_end": "2026-12-31T00:00:00Z", "ends_at": "2026-12-31T00:00:00Z"}
    assert resource.quote_line_bundle("voip_line_bundle").get("ends_at") == "2026-12-31T00:00:00Z"
    http.post.return_value = {"period_end": "2026-12-31T00:00:00Z", "ends_at": None}
    assert resource.quote_line_bundle("voip_line_bundle").get("ends_at") is None


def test_usage_alert_disable_and_restore_default():
    http = MagicMock()
    resource = BillingResource(http)
    rule_id = UUID("a3f22fcb-d805-4811-830c-2c61c3da5316")
    http.get.return_value = [{"id": str(rule_id), "is_default": True, "threshold": 90}]
    assert resource.usage_alerts()[0]["is_default"]
    override_id = UUID("0febc912-0085-4384-bfa2-0cd2c8b7c0ab")
    http.put.return_value = {"id": str(override_id), "is_default": False}
    saved = resource.save_usage_alert(rule_id, metric="identities", threshold=90, enabled=False)
    http.put.assert_called_once_with(f"/billing/usage-alerts/{rule_id}", json={
        "metric": "identities", "threshold": 90, "enabled": False, "mailbox_id": None,
    })
    resource.delete_usage_alert(saved["id"])
    http.delete.assert_called_once_with(f"/billing/usage-alerts/{override_id}")


def test_overage_spend_alert_saves_cents():
    http = MagicMock()
    resource = BillingResource(http)
    rule_id = UUID("a3f22fcb-d805-4811-830c-2c61c3da5316")
    http.get.return_value = [{"id": str(rule_id), "metric": "overage", "threshold": 100, "locked": True}]
    assert resource.usage_alerts()[0]["locked"]
    resource.save_usage_alert(rule_id, metric="overage_spend", threshold=5_000)
    http.put.assert_called_once_with(f"/billing/usage-alerts/{rule_id}", json={
        "metric": "overage_spend", "threshold": 5_000, "enabled": True, "mailbox_id": None,
    })


def test_uk_and_au_line_bundles_are_read_and_sent_and_unknown_codes_pass_through():
    http = MagicMock()
    resource = BillingResource(http)

    def offer(code, line_kind, monthly_amount):
        return {
            "code": code, "name": "Line", "line_kind": line_kind, "monthly_amount": monthly_amount,
            "voice_seconds": 1800, "messages": 300,
        }

    http.get.return_value = {"agreements": [], "voice_seconds_remaining": 0, "messages_remaining": 0, "offers": [
        offer("uk_voip_line_bundle", "uk_voip", "25"),
        offer("au_voip_line_bundle", "au_voip", "30"),
        offer("future_line_bundle", "future_kind", "40"),
    ]}
    offers = resource.line_bundles()["offers"]
    assert [(item["code"], item["line_kind"]) for item in offers] == [
        ("uk_voip_line_bundle", "uk_voip"), ("au_voip_line_bundle", "au_voip"), ("future_line_bundle", "future_kind"),
    ]
    resource.quote_line_bundle("uk_voip_line_bundle")
    http.post.assert_called_with("/billing/line-bundles/quote", json={"code": "uk_voip_line_bundle"})
    key = UUID("a3f22fcb-d805-4811-830c-2c61c3da5316")
    resource.purchase_line_bundle("au_voip_line_bundle", quote="accepted", request_key=key)
    assert http.post.call_args.kwargs["json"] == {
        "code": "au_voip_line_bundle", "quote": "accepted", "request_key": str(key),
    }
