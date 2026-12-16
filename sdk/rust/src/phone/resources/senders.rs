//! SMS senders: the businesses your US local numbers text as.
//!
//! Every organization has the shared sender (`"inkbox"`). Registered senders
//! are created and edited in the Inkbox Console; this resource lists them,
//! sets the default for new numbers, and moves numbers between them.

use std::sync::Arc;

use serde_json::{Map, Value};

use crate::error::{InkboxError, Result};
use crate::http::{HttpTransport, NO_QUERY};
use crate::phone::types::{Sender, SenderNumberMoveResult};

const BASE: &str = "/compliance/senders";

/// Which numbers a bulk move takes.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum SenderNumberSelection {
    /// These phone number IDs.
    PhoneNumbers(Vec<String>),
    /// Every number on this sender.
    FromSender(String),
}

/// List SMS senders, set the default, and move numbers between them.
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

    /// Get one sender by ID, or `"inkbox"` for the shared sender. Unknown IDs
    /// return 404 `sms_sender_not_found`.
    pub fn get(&self, sender_id: &str) -> Result<Sender> {
        Ok(serde_json::from_value(
            self.http.get(&format!("{BASE}/{sender_id}"), NO_QUERY)?,
        )?)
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

    /// Move several numbers to a sender. Requires an admin API key.
    ///
    /// Each number moves as with
    /// [`PhoneNumbersResource::move_to_sender`](crate::phone::PhoneNumbersResource::move_to_sender)
    /// and is reported separately. `acknowledge_sms_pause` accepts that
    /// numbers that can text now stop until the target sender is approved.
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
                if from.is_empty() {
                    return Err(InkboxError::InvalidArgument(
                        "from sender ID must not be empty".into(),
                    ));
                }
                body.insert("from_sender_id".into(), from.into());
            }
        }
        let data = self.http.post(
            &format!("{BASE}/{sender_id}/numbers"),
            Some(&body),
            NO_QUERY,
        )?;
        let rows = match data {
            Value::Object(mut object) => object.remove("results").unwrap_or(Value::Array(vec![])),
            other => other,
        };
        Ok(serde_json::from_value(rows)?)
    }
}
