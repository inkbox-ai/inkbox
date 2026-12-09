use httpmock::prelude::*;
use inkbox::{Inkbox, InkboxError};
use serde_json::json;

fn profile() -> serde_json::Value {
    json!({
        "country": "GB", "configured": true, "status": "action_required",
        "can_purchase": false, "requires_reupload": true,
        "submitted_at": "2026-12-01T00:00:00Z", "approved_at": null, "expires_at": null,
        "review_comments": null,
        "requirements": [{"requirement_id": "proof-of-address", "label": "Proof of address",
            "field_type": "document", "status": "declined", "rejection_reason": null}],
        "proof_of_address_document": null, "identity_document": null, "form": null,
        "updated_at": "2026-12-02T00:00:00Z"
    })
}

#[test]
fn list_returns_status_for_every_supported_country() {
    let server = MockServer::start();
    let client = Inkbox::builder("synthetic")
        .base_url(server.base_url())
        .build()
        .unwrap();
    let list = server.mock(|when, then| {
        when.method(GET)
            .path("/api/v1/compliance/regulatory-profiles");
        then.status(200).json_body(json!({"profiles": [
            profile(),
            {"country": "AU", "configured": false, "status": null, "can_purchase": false,
             "requires_reupload": false},
        ]}));
    });
    let profiles = client.regulatory_profiles().list().unwrap().profiles;
    list.assert();
    assert_eq!(profiles[0].country, "GB");
    assert_eq!(profiles[0].status.as_deref(), Some("action_required"));
    assert!(profiles[0].requires_reupload);
    assert_eq!(profiles[0].review_comments, None);
    assert_eq!(profiles[0].requirements[0].status, "declined");
    assert_eq!(profiles[0].requirements[0].rejection_reason, None);
    assert_eq!(profiles[1].country, "AU");
    assert!(!profiles[1].configured);
    assert!(!profiles[1].can_purchase);
    assert!(profiles[1].requirements.is_empty());
}

#[test]
fn get_normalizes_the_country_and_rejects_unsupported_ones() {
    let server = MockServer::start();
    let client = Inkbox::builder("synthetic")
        .base_url(server.base_url())
        .build()
        .unwrap();
    let get = server.mock(|when, then| {
        when.method(GET)
            .path("/api/v1/compliance/regulatory-profiles/GB");
        then.status(200).json_body(profile());
    });
    let found = client.regulatory_profiles().get(" gb ").unwrap();
    get.assert();
    assert!(found.configured);
    assert_eq!(found.updated_at.as_deref(), Some("2026-12-02T00:00:00Z"));
    for country in ["US", "", "GB/../AU"] {
        assert!(matches!(
            client.regulatory_profiles().get(country),
            Err(InkboxError::InvalidArgument(_))
        ));
    }
    get.assert_hits(1);
}
