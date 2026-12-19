//! SMS senders: the businesses your US local numbers text as.
//!
//! Every organization has the shared sender (`"inkbox"`). This resource lists
//! senders, sets the default for new numbers, and moves numbers between them.
//! It does not create, rename, resubmit or delete senders: registered senders
//! are created and edited in the Inkbox Console.

use std::sync::Arc;

use serde::Deserialize;
use serde_json::{Map, Value};

use crate::error::{InkboxError, Result};
use crate::http::{HttpTransport, NO_QUERY};
use crate::organization_domains::path_segment;
use crate::phone::types::{Sender, SenderNumberMoveResult};

const BASE: &str = "/compliance/senders";

/// Which numbers a bulk move takes.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum SenderNumberSelection {
    /// These phone number IDs.
    PhoneNumbers(Vec<String>),
    /// Every number on this sender.
    FromSender(String),
    /// These phone number IDs, each of which must be on this sender; if any is
    /// not, the request fails with 404 `phone_number_not_found` and none move.
    PhoneNumbersOnSender {
        phone_number_ids: Vec<String>,
        from_sender_id: String,
    },
}

#[derive(Deserialize)]
struct MoveNumbersResponse {
    results: Vec<SenderNumberMoveResult>,
}

fn require_sender_id(from: String) -> Result<Value> {
    if from.is_empty() {
        return Err(InkboxError::InvalidArgument(
            "from sender ID must not be empty".into(),
        ));
    }
    Ok(from.into())
}

/// List SMS senders, set the default, and move numbers between them.
///
/// Creating, renaming, resubmitting and deleting senders is done in the
/// Inkbox Console, not through this SDK.
pub struct SendersResource {
    http: Arc<HttpTransport>,
}

impl SendersResource {
    pub fn new(http: Arc<HttpTransport>) -> Self {
        Self { http }
    }

    /// List the organization's senders, shared sender first.
    pub fn list(&self, limit: Option<i64>, offset: Option<i64>) -> Result<Vec<Sender>> {
        let mut params: Vec<(&str, String)> = Vec::new();
        if let Some(l) = limit {
            params.push(("limit", l.to_string()));
        }
        if let Some(o) = offset {
            params.push(("offset", o.to_string()));
        }
        Ok(serde_json::from_value(self.http.get(BASE, &params)?)?)
    }

    /// Get one sender by ID, or `"inkbox"` for the shared sender, with its full
    /// registration records (`business_details`, `campaign_details`). Unknown
    /// IDs return 404 `sms_sender_not_found`.
    pub fn get(&self, sender_id: &str) -> Result<Sender> {
        Ok(serde_json::from_value(self.http.get(
            &format!("{BASE}/{}", path_segment(sender_id)),
            NO_QUERY,
        )?)?)
    }

    /// Set the sender new numbers join when provisioning names none.
    ///
    /// Existing numbers do not move. Only the shared sender or an approved
    /// sender can be the default; others return 409 `sms_sender_not_approved`.
    /// Requires an admin API key. Returns the new default sender.
    pub fn set_default(&self, sender_id: &str) -> Result<Sender> {
        let body = serde_json::json!({ "sender_id": sender_id });
        Ok(serde_json::from_value(
            self.http.put(&format!("{BASE}/default"), &body)?,
        )?)
    }

    /// Move several numbers to a sender, all or nothing. Requires an admin API key.
    ///
    /// Each number moves as with
    /// [`PhoneNumbersResource::move_to_sender`](crate::phone::PhoneNumbersResource::move_to_sender);
    /// if any cannot, the request fails and none move. A number that is not yours,
    /// or is released, fails with 404 `phone_number_not_found`. Returns one result per
    /// selected number. `acknowledge_sms_pause` accepts that numbers that can
    /// text now pause: about 24 hours while carriers switch them over, or, on a
    /// target sender that is not approved yet, until it is approved and that
    /// 24-hour switch-over is complete.
    pub fn move_numbers(
        &self,
        sender_id: &str,
        numbers: SenderNumberSelection,
        acknowledge_sms_pause: bool,
    ) -> Result<Vec<SenderNumberMoveResult>> {
        let mut body = Map::new();
        body.insert(
            "acknowledge_sms_pause".into(),
            Value::Bool(acknowledge_sms_pause),
        );
        match numbers {
            SenderNumberSelection::PhoneNumbers(ids) => {
                body.insert("phone_number_ids".into(), ids.into());
            }
            SenderNumberSelection::FromSender(from) => {
                body.insert("from_sender_id".into(), require_sender_id(from)?);
            }
            SenderNumberSelection::PhoneNumbersOnSender {
                phone_number_ids,
                from_sender_id,
            } => {
                body.insert("phone_number_ids".into(), phone_number_ids.into());
                body.insert("from_sender_id".into(), require_sender_id(from_sender_id)?);
            }
        }
        let data = self.http.post(
            &format!("{BASE}/{}/numbers", path_segment(sender_id)),
            Some(&body),
            NO_QUERY,
        )?;
        let response: MoveNumbersResponse = serde_json::from_value(data)?;
        Ok(response.results)
    }
}
