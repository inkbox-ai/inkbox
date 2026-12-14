//! Verified caller IDs: phone numbers your organization controls, outside
//! Inkbox, that its outbound calls can present.
//!
//! A number is verified with a one-time code texted to it. US and Canada
//! numbers only, and the number must be able to receive texts. Caller IDs
//! belong to the organization, not to one identity.

use std::sync::Arc;

use serde_json::json;

use crate::error::Result;
use crate::http::HttpTransport;
use crate::phone::types::{CallerId, CallerIdList};

const BASE: &str = "/caller-ids";

/// Add, verify, list, and remove your organization's caller IDs.
pub struct CallerIdsResource {
    http: Arc<HttpTransport>,
}

impl CallerIdsResource {
    pub fn new(http: Arc<HttpTransport>) -> Self {
        Self { http }
    }

    /// Start verifying a number by texting it a one-time code.
    ///
    /// Call this again with the same number to send a new code while the
    /// caller ID is still pending. The code lasts 10 minutes; the returned
    /// `code_expires_at` says when it stops working.
    ///
    /// The API error's detail names the reason when it refuses, for example
    /// `caller_id_country_not_supported` (422),
    /// `caller_id_number_not_eligible` (422, the number is already an Inkbox
    /// line), `caller_id_already_verified` (409), `caller_id_quota_exceeded`
    /// (402, plan cap reached), or `caller_id_verification_rate_limited`
    /// (429).
    ///
    /// # Arguments
    /// * `phone_number` - The number to verify, in E.164 (`+14155550102`).
    ///
    /// # Returns
    /// The pending caller ID.
    pub fn create(&self, phone_number: &str) -> Result<CallerId> {
        let body = json!({ "phone_number": phone_number });
        let data = self.http.post(BASE, Some(&body), crate::http::NO_QUERY)?;
        Ok(serde_json::from_value(data)?)
    }

    /// List the organization's caller IDs, newest first, with the plan's
    /// `limit`.
    pub fn list(&self) -> Result<CallerIdList> {
        let data = self.http.get(BASE, crate::http::NO_QUERY)?;
        Ok(serde_json::from_value(data)?)
    }

    /// Get one caller ID.
    ///
    /// # Arguments
    /// * `caller_id_id` - UUID of the caller ID.
    pub fn get(&self, caller_id_id: &str) -> Result<CallerId> {
        let data = self
            .http
            .get(&format!("{BASE}/{caller_id_id}"), crate::http::NO_QUERY)?;
        Ok(serde_json::from_value(data)?)
    }

    /// Submit the code texted to the number.
    ///
    /// A code accepts 5 submissions. The API error's detail names the reason
    /// when it refuses: `caller_id_invalid_code` (400, with
    /// `attempts_remaining`), `caller_id_code_expired` (410),
    /// `caller_id_too_many_attempts` (429), or
    /// `caller_id_no_pending_verification` (409). For the last three, request
    /// a new code with [`create`](Self::create).
    ///
    /// # Arguments
    /// * `caller_id_id` - UUID of the caller ID.
    /// * `code` - The code from the text, 4 to 8 digits.
    ///
    /// # Returns
    /// The verified caller ID.
    pub fn verify(&self, caller_id_id: &str, code: &str) -> Result<CallerId> {
        let body = json!({ "code": code });
        let data = self.http.post(
            &format!("{BASE}/{caller_id_id}/verify"),
            Some(&body),
            crate::http::NO_QUERY,
        )?;
        Ok(serde_json::from_value(data)?)
    }

    /// Remove a caller ID.
    ///
    /// Any identity whose Voice AI default was this number goes back to
    /// presenting its line's own number.
    ///
    /// # Arguments
    /// * `caller_id_id` - UUID of the caller ID.
    pub fn delete(&self, caller_id_id: &str) -> Result<()> {
        self.http.delete(&format!("{BASE}/{caller_id_id}"))
    }
}

#[cfg(test)]
mod tests {
    use httpmock::prelude::*;
    use serde_json::json;

    use crate::client::Inkbox;
    use crate::error::InkboxError;
    use crate::phone::types::CallerIdStatus;

    const CALLER_ID_ID: &str = "aaaa1111-0000-0000-0000-000000000030";

    fn client(server: &MockServer) -> std::sync::Arc<Inkbox> {
        Inkbox::builder("test-key")
            .base_url(server.base_url())
            .build()
            .unwrap()
    }

    fn pending_json() -> serde_json::Value {
        json!({
            "id": CALLER_ID_ID,
            "phone_number": "+14155550102",
            "status": "pending",
            "verified_at": null,
            "code_expires_at": "2026-12-14T12:10:00Z",
            "created_at": "2026-12-14T12:00:00Z",
            "updated_at": "2026-12-14T12:00:00Z"
        })
    }

    fn verified_json() -> serde_json::Value {
        json!({
            "id": CALLER_ID_ID,
            "phone_number": "+14155550102",
            "status": "verified",
            "verified_at": "2026-12-14T12:02:00Z",
            "code_expires_at": null,
            "created_at": "2026-12-14T12:00:00Z",
            "updated_at": "2026-12-14T12:02:00Z"
        })
    }

    #[test]
    fn create_sends_the_number_and_returns_pending() {
        let server = MockServer::start();
        let mock = server.mock(|when, then| {
            when.method(POST)
                .path("/api/v1/phone/caller-ids")
                .json_body(json!({"phone_number": "+14155550102"}));
            then.status(201).json_body(pending_json());
        });
        let caller_id = client(&server).caller_ids().create("+14155550102").unwrap();
        mock.assert();
        assert_eq!(caller_id.id.to_string(), CALLER_ID_ID);
        assert_eq!(caller_id.phone_number, "+14155550102");
        assert_eq!(caller_id.status, CallerIdStatus::Pending);
        assert_eq!(caller_id.verified_at, None);
        assert_eq!(
            caller_id.code_expires_at.as_deref(),
            Some("2026-12-14T12:10:00Z")
        );
    }

    #[test]
    fn list_returns_caller_ids_and_plan_limit() {
        let server = MockServer::start();
        let mock = server.mock(|when, then| {
            when.method(GET).path("/api/v1/phone/caller-ids");
            then.status(200).json_body(json!({
                "caller_ids": [verified_json(), pending_json()],
                "limit": 10
            }));
        });
        let listing = client(&server).caller_ids().list().unwrap();
        mock.assert();
        assert_eq!(listing.limit, 10);
        assert_eq!(listing.caller_ids.len(), 2);
        assert_eq!(listing.caller_ids[0].status, CallerIdStatus::Verified);
        assert_eq!(listing.caller_ids[1].status, CallerIdStatus::Pending);
    }

    #[test]
    fn get_fetches_one_and_reads_absent_timestamps_as_none() {
        let server = MockServer::start();
        let mock = server.mock(|when, then| {
            when.method(GET)
                .path(format!("/api/v1/phone/caller-ids/{CALLER_ID_ID}"));
            // `verified_at` and `code_expires_at` may be absent, not just null.
            then.status(200).json_body(json!({
                "id": CALLER_ID_ID,
                "phone_number": "+14155550102",
                "status": "pending",
                "created_at": "2026-12-14T12:00:00Z",
                "updated_at": "2026-12-14T12:00:00Z"
            }));
        });
        let caller_id = client(&server).caller_ids().get(CALLER_ID_ID).unwrap();
        mock.assert();
        assert_eq!(caller_id.status, CallerIdStatus::Pending);
        assert_eq!(caller_id.verified_at, None);
        assert_eq!(caller_id.code_expires_at, None);
    }

    #[test]
    fn verify_sends_the_code_as_a_string() {
        let server = MockServer::start();
        let mock = server.mock(|when, then| {
            when.method(POST)
                .path(format!("/api/v1/phone/caller-ids/{CALLER_ID_ID}/verify"))
                .json_body(json!({"code": "012345"}));
            then.status(200).json_body(verified_json());
        });
        let caller_id = client(&server)
            .caller_ids()
            .verify(CALLER_ID_ID, "012345")
            .unwrap();
        mock.assert();
        assert_eq!(caller_id.status, CallerIdStatus::Verified);
        assert_eq!(
            caller_id.verified_at.as_deref(),
            Some("2026-12-14T12:02:00Z")
        );
        assert_eq!(caller_id.code_expires_at, None);
    }

    #[test]
    fn verify_surfaces_a_wrong_code_as_an_api_error() {
        let server = MockServer::start();
        let mock = server.mock(|when, then| {
            when.method(POST)
                .path(format!("/api/v1/phone/caller-ids/{CALLER_ID_ID}/verify"));
            then.status(400).json_body(json!({
                "detail": {
                    "error": "caller_id_invalid_code",
                    "message": "That code is not correct.",
                    "attempts_remaining": 4
                }
            }));
        });
        let err = client(&server)
            .caller_ids()
            .verify(CALLER_ID_ID, "000000")
            .unwrap_err();
        mock.assert();
        match err {
            InkboxError::Api {
                status_code,
                detail,
                ..
            } => {
                assert_eq!(status_code, 400);
                let obj = detail.as_object().expect("structured detail");
                assert_eq!(obj["error"], "caller_id_invalid_code");
                assert_eq!(obj["attempts_remaining"], 4);
            }
            other => panic!("expected InkboxError::Api, got {other:?}"),
        }
    }

    #[test]
    fn delete_sends_delete_and_returns_unit() {
        let server = MockServer::start();
        let mock = server.mock(|when, then| {
            when.method(DELETE)
                .path(format!("/api/v1/phone/caller-ids/{CALLER_ID_ID}"));
            then.status(204);
        });
        client(&server).caller_ids().delete(CALLER_ID_ID).unwrap();
        mock.assert();
    }
}
