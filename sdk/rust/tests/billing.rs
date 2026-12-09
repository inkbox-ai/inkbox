use httpmock::prelude::*;
use inkbox::Inkbox;
use serde_json::json;
use uuid::Uuid;

#[test]
fn billing_keeps_decimal_rates_and_purchase_identity() {
    let server = MockServer::start();
    let client = Inkbox::builder("synthetic")
        .base_url(server.base_url())
        .build()
        .unwrap();
    let pricing = server.mock(|when, then| {
        when.method(GET).path("/api/v1/billing/pricing");
        then.status(200).json_body(json!({"prices": [{
            "code": "call_seconds_outbound", "name": "Outbound calls", "kind": "usage",
            "unit": "second", "currency": "usd", "published_amount": "0.0005",
            "amount": null, "pricing_state": "unknown"
        }]}));
    });
    let rates = client.billing().pricing().unwrap();
    assert_eq!(rates.prices[0].published_amount, "0.0005");
    assert_eq!(rates.prices[0].amount, None);
    pricing.assert();

    let request_key = Uuid::new_v4();
    let purchase = server.mock(|when, then| {
        when.method(POST)
            .path("/api/v1/billing/calling-countries")
            .json_body(
                json!({"country_code":"FR", "quote":"signed-example", "request_key":request_key}),
            );
        then.status(202).json_body(
            json!({"countries":[], "agreements":[], "included_country_codes":["US","CA"]}),
        );
    });
    for _ in 0..2 {
        client
            .billing()
            .purchase_country("FR", "signed-example", request_key)
            .unwrap();
    }
    purchase.assert_hits(2);
}

#[test]
fn multiple_countries_share_one_purchase_request() {
    let server = MockServer::start();
    let client = Inkbox::builder("synthetic")
        .base_url(server.base_url())
        .build()
        .unwrap();
    let quote = server.mock(|when, then| {
        when.method(POST)
            .path("/api/v1/billing/calling-countries/quote")
            .json_body(json!({"country_codes":["FR","JP"]}));
        then.status(200)
            .json_body(json!({"quote":"accepted", "expires_at":2000000000,
            "monthly_amount":"75", "country_amount_cents":3750, "invoice_total_cents":3750,
            "amount_due_cents":3750, "currency":"usd", "renewal_at":null}));
    });
    assert_eq!(
        client
            .billing()
            .quote_countries(&["FR", "JP"])
            .unwrap()
            .amount_due_cents,
        3750
    );
    quote.assert();
    let request_key = Uuid::new_v4();
    let purchase = server.mock(|when, then| {
        when.method(POST)
            .path("/api/v1/billing/calling-countries")
            .json_body(
                json!({"country_codes":["FR","JP"], "quote":"accepted", "request_key":request_key}),
            );
        then.status(202).json_body(
            json!({"countries":[], "agreements":[], "included_country_codes":["US","CA"]}),
        );
    });
    for _ in 0..2 {
        client
            .billing()
            .purchase_countries(&["FR", "JP"], "accepted", request_key)
            .unwrap();
    }
    purchase.assert_hits(2);
}

#[test]
fn line_bundle_purchase_has_stable_request_identity() {
    use inkbox::billing::BundleCode;
    let server = MockServer::start();
    let client = Inkbox::builder("synthetic")
        .base_url(server.base_url())
        .build()
        .unwrap();
    let key = Uuid::new_v4();
    let purchase = server.mock(|when, then| {
        when.method(POST).path("/api/v1/billing/line-bundles")
            .json_body(json!({"code":"voip_line_bundle", "quote":"accepted", "request_key":key}));
        then.status(202).json_body(json!({"offers":[], "agreements":[], "voice_seconds_remaining":900,"messages_remaining":150}));
    });
    for _ in 0..2 {
        let result = client
            .billing()
            .purchase_line_bundle(BundleCode::VoipLineBundle, "accepted", key)
            .unwrap();
        assert_eq!(result.messages_remaining, 150);
    }
    purchase.assert_hits(2);
}

#[test]
fn usage_alert_explicit_disable_and_delete() {
    let server = MockServer::start();
    let client = Inkbox::builder("synthetic")
        .base_url(server.base_url())
        .build()
        .unwrap();
    let id = Uuid::new_v4();
    let payload = json!({"id":id,"metric":"identities","threshold":90,"enabled":false,"mailbox_id":null,"is_default":false});
    let save = server.mock(|when, then| {
        when.method(PUT)
            .path(format!("/api/v1/billing/usage-alerts/{id}"))
            .json_body(
                json!({"metric":"identities","threshold":90,"enabled":false,"mailbox_id":null}),
            );
        then.status(200).json_body(payload.clone());
    });
    let input = inkbox::billing::UsageAlertInput {
        metric: "identities".into(),
        threshold: 90,
        enabled: false,
        mailbox_id: None,
    };
    assert!(
        !client
            .billing()
            .save_usage_alert(&id, &input)
            .unwrap()
            .settings
            .enabled
    );
    save.assert();
    let delete = server.mock(|when, then| {
        when.method(DELETE)
            .path(format!("/api/v1/billing/usage-alerts/{id}"));
        then.status(204);
    });
    client.billing().delete_usage_alert(&id).unwrap();
    delete.assert();
}

#[test]
fn usage_alerts_read_cent_thresholds_and_locked_spending_limits() {
    let server = MockServer::start();
    let client = Inkbox::builder("synthetic")
        .base_url(server.base_url())
        .build()
        .unwrap();
    let spend = Uuid::new_v4();
    let limit = Uuid::new_v4();
    let older = Uuid::new_v4();
    server.mock(|when, then| {
        when.method(GET).path("/api/v1/billing/usage-alerts");
        then.status(200).json_body(json!([
            {"id":spend,"metric":"overage_spend","threshold":12_345_u32,"enabled":true,"mailbox_id":null,"is_default":false,"locked":false},
            {"id":limit,"metric":"overage","threshold":100,"enabled":true,"mailbox_id":null,"is_default":true,"locked":true},
            {"id":older,"metric":"sms","threshold":90,"enabled":true,"mailbox_id":null,"is_default":true},
        ]));
    });
    let alerts = client.billing().usage_alerts().unwrap();
    assert_eq!(alerts[0].settings.threshold, 12_345);
    assert!(!alerts[0].locked);
    assert!(alerts[1].locked);
    assert!(!alerts[2].locked);
}

#[test]
fn line_bundle_end_dates_deserialize_when_present_null_or_absent() {
    use inkbox::billing::BundleCode;
    let server = MockServer::start();
    let client = Inkbox::builder("synthetic")
        .base_url(server.base_url())
        .build()
        .unwrap();
    let agreement = |id: Uuid| {
        json!({"id":id, "code":"personal_imessage_line_bundle", "name":"iMessage line",
        "line_kind":"imessage", "monthly_amount":"50", "status":"active",
        "paid_through":"2026-12-31T00:00:00Z", "cancel_at_period_end":true, "change_pending":false})
    };
    let (ending, open_ended, legacy) = (Uuid::new_v4(), Uuid::new_v4(), Uuid::new_v4());
    let mut ending_body = agreement(ending);
    ending_body["ends_at"] = json!("2026-12-31T00:00:00Z");
    let mut open_ended_body = agreement(open_ended);
    open_ended_body["ends_at"] = json!(null);
    let list = server.mock(|when, then| {
        when.method(GET).path("/api/v1/billing/line-bundles");
        then.status(200).json_body(
            json!({"offers":[], "agreements":[ending_body, open_ended_body, agreement(legacy)],
            "voice_seconds_remaining":0, "messages_remaining":0}),
        );
    });
    let bundles = client.billing().line_bundles().unwrap();
    assert_eq!(
        bundles.agreements[0].ends_at.as_deref(),
        Some("2026-12-31T00:00:00Z")
    );
    assert_eq!(bundles.agreements[1].ends_at, None);
    assert_eq!(bundles.agreements[2].ends_at, None);
    list.assert();

    let quote_body = json!({"code":"personal_imessage_line_bundle", "name":"iMessage line",
        "quote":"accepted", "expires_at":2000000000, "monthly_amount":"50",
        "bundle_amount_cents":5000, "amount_due_cents":5000, "invoice_total_cents":5000,
        "currency":"usd", "voice_seconds":0, "messages":1000,
        "period_end":"2026-12-31T00:00:00Z", "ends_at":"2026-12-31T00:00:00Z"});
    let mut quote_mock = server.mock(|when, then| {
        when.method(POST).path("/api/v1/billing/line-bundles/quote");
        then.status(200).json_body(quote_body.clone());
    });
    let quote = client
        .billing()
        .quote_line_bundle(BundleCode::PersonalImessageLineBundle)
        .unwrap();
    assert_eq!(quote.ends_at.as_deref(), Some("2026-12-31T00:00:00Z"));
    quote_mock.delete();
    let mut renewing_quote = quote_body.clone();
    renewing_quote["ends_at"] = json!(null);
    server.mock(|when, then| {
        when.method(POST).path("/api/v1/billing/line-bundles/quote");
        then.status(200).json_body(renewing_quote);
    });
    let quote = client
        .billing()
        .quote_line_bundle(BundleCode::PersonalImessageLineBundle)
        .unwrap();
    assert_eq!(quote.ends_at, None);
}

#[test]
fn uk_and_au_line_bundles_parse_and_are_sent_by_code() {
    use inkbox::billing::BundleCode;
    let server = MockServer::start();
    let client = Inkbox::builder("synthetic")
        .base_url(server.base_url())
        .build()
        .unwrap();
    let offer = |code: &str, line_kind: &str, amount: &str| {
        json!({"code":code, "name":"Line", "line_kind":line_kind, "monthly_amount":amount,
        "voice_seconds":1800, "messages":300})
    };
    let list = server.mock(|when, then| {
        when.method(GET).path("/api/v1/billing/line-bundles");
        then.status(200).json_body(json!({"offers":[
            offer("voip_line_bundle", "voip", "10"),
            offer("uk_voip_line_bundle", "uk_voip", "25"),
            offer("au_voip_line_bundle", "au_voip", "30"),
            offer("personal_imessage_line_bundle", "imessage", "150"),
        ], "agreements":[], "voice_seconds_remaining":0, "messages_remaining":0}));
    });
    let bundles = client.billing().line_bundles().unwrap();
    let codes: Vec<BundleCode> = bundles.offers.iter().map(|offer| offer.code).collect();
    assert_eq!(
        codes,
        [
            BundleCode::VoipLineBundle,
            BundleCode::UkVoipLineBundle,
            BundleCode::AuVoipLineBundle,
            BundleCode::PersonalImessageLineBundle,
        ]
    );
    assert_eq!(bundles.offers[1].line_kind, "uk_voip");
    assert_eq!(bundles.offers[2].line_kind, "au_voip");
    list.assert();

    for (code, wire) in [
        (BundleCode::VoipLineBundle, "voip_line_bundle"),
        (BundleCode::UkVoipLineBundle, "uk_voip_line_bundle"),
        (BundleCode::AuVoipLineBundle, "au_voip_line_bundle"),
        (
            BundleCode::PersonalImessageLineBundle,
            "personal_imessage_line_bundle",
        ),
    ] {
        assert_eq!(code.as_str(), wire);
        assert_eq!(code.to_string(), wire);
        assert_eq!(serde_json::to_value(code).unwrap(), json!(wire));
    }

    let key = Uuid::new_v4();
    let purchase = server.mock(|when, then| {
        when.method(POST)
            .path("/api/v1/billing/line-bundles")
            .json_body(
                json!({"code":"uk_voip_line_bundle", "quote":"accepted", "request_key":key}),
            );
        then.status(202)
            .json_body(json!({"offers":[], "agreements":[],
            "voice_seconds_remaining":1800, "messages_remaining":300}));
    });
    client
        .billing()
        .purchase_line_bundle(BundleCode::UkVoipLineBundle, "accepted", key)
        .unwrap();
    purchase.assert();
}

#[test]
fn unknown_line_bundle_code_and_line_kind_still_deserialize() {
    use inkbox::billing::BundleCode;
    let server = MockServer::start();
    let client = Inkbox::builder("synthetic")
        .base_url(server.base_url())
        .build()
        .unwrap();
    let agreement_id = Uuid::new_v4();
    server.mock(|when, then| {
        when.method(GET).path("/api/v1/billing/line-bundles");
        then.status(200).json_body(json!({"offers":[
            {"code":"future_line_bundle", "name":"Future line", "line_kind":"future_kind",
             "monthly_amount":"40", "voice_seconds":1800, "messages":300},
            {"code":"au_voip_line_bundle", "name":"Australian mobile line", "line_kind":"au_voip",
             "monthly_amount":"30", "voice_seconds":1800, "messages":300},
        ], "agreements":[
            {"id":agreement_id, "code":"future_line_bundle", "name":"Future line",
             "line_kind":"future_kind", "monthly_amount":"40", "status":"active",
             "paid_through":null, "cancel_at_period_end":false, "change_pending":false},
        ], "voice_seconds_remaining":0, "messages_remaining":0}));
    });
    let bundles = client.billing().line_bundles().unwrap();
    assert_eq!(bundles.offers[0].code, BundleCode::Unknown);
    assert_eq!(bundles.offers[0].line_kind, "future_kind");
    assert_eq!(bundles.offers[1].code, BundleCode::AuVoipLineBundle);
    assert_eq!(bundles.agreements[0].id, agreement_id);
    assert_eq!(bundles.agreements[0].code, BundleCode::Unknown);
    assert_eq!(bundles.agreements[0].line_kind, "future_kind");
    assert_eq!(BundleCode::Unknown.to_string(), "unknown");
}
