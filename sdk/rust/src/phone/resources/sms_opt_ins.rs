//! SMS opt-in / opt-out registry, kept per SMS sender.
//!
//! Each sender has its own consent list; on the shared sender (`"inkbox"`)
//! the list covers all of the organization's shared-sender numbers. Reads
//! (`list`, `get`) are available to any admin or JWT caller. Writes are
//! admin-only. Opt-ins can be recorded only on an approved registered sender:
//! the shared sender accepts opt-ins by keyword only (409
//! `sms_sender_keyword_only`) and an unapproved sender returns 409
//! `sms_sender_not_approved`. Opt-outs can be recorded on any sender.
//! Records stay with their sender when a number moves; when a registered
//! sender is deleted, its opt-outs move to the shared sender and its opt-ins
//! end.

use std::sync::Arc;

use serde_json::Value;

use crate::error::Result;
use crate::http::HttpTransport;
use crate::phone::types::{SmsOptIn, SmsOptInStatus};

const BASE: &str = "/sms-opt-ins";

/// Build the opt-in path, optionally addressing one receiver and action.
fn path(receiver_number: Option<&str>, action: Option<&str>) -> String {
    match (receiver_number, action) {
        (None, _) => BASE.to_string(),
        (Some(num), None) => format!("{BASE}/{num}"),
        (Some(num), Some(act)) => format!("{BASE}/{num}/{act}"),
    }
}

/// Query pairs selecting a sender, empty when none is given.
fn sender_query(sender_id: Option<&str>) -> Vec<(&'static str, String)> {
    sender_id
        .map(|id| vec![("sender_id", id.to_string())])
        .unwrap_or_default()
}

/// Per-sender SMS opt-in / opt-out state.
pub struct SmsOptInsResource {
    http: Arc<HttpTransport>,
}

impl SmsOptInsResource {
    pub fn new(http: Arc<HttpTransport>) -> Self {
        Self { http }
    }

    /// List the calling org's SMS opt-in rows, newest-updated first.
    ///
    /// # Arguments
    /// * `status` - Filter to `opted_in` or `opted_out`. Omit for both.
    /// * `limit` - Max rows to return (1-200; server rejects values above 200).
    /// * `offset` - Number of rows to skip for pagination.
    pub fn list(
        &self,
        status: Option<SmsOptInStatus>,
        limit: Option<i64>,
        offset: Option<i64>,
    ) -> Result<Vec<SmsOptIn>> {
        self.list_with_sender(status, limit, offset, None)
    }

    /// List opt-in rows for one sender, or for every sender when `sender_id`
    /// is `None`. Other arguments as in [`list`](Self::list).
    pub fn list_with_sender(
        &self,
        status: Option<SmsOptInStatus>,
        limit: Option<i64>,
        offset: Option<i64>,
        sender_id: Option<&str>,
    ) -> Result<Vec<SmsOptIn>> {
        let mut params: Vec<(&str, String)> = Vec::new();
        if let Some(s) = status {
            params.push(("status", s.as_str().to_string()));
        }
        if let Some(l) = limit {
            params.push(("limit", l.to_string()));
        }
        if let Some(o) = offset {
            params.push(("offset", o.to_string()));
        }
        params.extend(sender_query(sender_id));
        let data = self.http.get(&path(None, None), &params)?;
        Ok(serde_json::from_value(data)?)
    }

    /// Get the opt-in row for one E.164 recipient.
    ///
    /// Returns an API error with status 404 if no row exists.
    pub fn get(&self, receiver_number: &str) -> Result<SmsOptIn> {
        self.get_with_sender(receiver_number, None)
    }

    /// Get the opt-in row for one recipient on one sender. With `None` this
    /// reads the organization's one registered sender; with several, the API
    /// returns 400 `sender_id_required`.
    pub fn get_with_sender(
        &self,
        receiver_number: &str,
        sender_id: Option<&str>,
    ) -> Result<SmsOptIn> {
        let data = self
            .http
            .get(&path(Some(receiver_number), None), &sender_query(sender_id))?;
        Ok(serde_json::from_value(data)?)
    }

    /// Mark a recipient as opted in on the organization's one registered
    /// sender (admin-only).
    ///
    /// Server records an audit event with `source=api`. Returns an API error
    /// with status 409 (error `customer_campaign_required`) when the
    /// organization has no registered sender.
    pub fn opt_in(&self, receiver_number: &str) -> Result<SmsOptIn> {
        self.opt_in_with_sender(receiver_number, None)
    }

    /// Mark a recipient as opted in on an approved registered sender
    /// (admin-only). With `None` this uses the organization's one registered
    /// sender (400 `sender_id_required` when it has several). The opt-in
    /// replaces an earlier opt-out on that sender, including one the
    /// recipient texted.
    pub fn opt_in_with_sender(
        &self,
        receiver_number: &str,
        sender_id: Option<&str>,
    ) -> Result<SmsOptIn> {
        let data = self.http.post(
            &path(Some(receiver_number), Some("opt-in")),
            None::<&Value>,
            &sender_query(sender_id),
        )?;
        Ok(serde_json::from_value(data)?)
    }

    /// Mark a recipient as opted out on every sender of the organization
    /// (admin-only).
    pub fn opt_out(&self, receiver_number: &str) -> Result<SmsOptIn> {
        self.opt_out_with_sender(receiver_number, None)
    }

    /// Mark a recipient as opted out on one sender, or on every sender when
    /// `sender_id` is `None` (admin-only). Any sender accepts opt-outs,
    /// including the shared one.
    pub fn opt_out_with_sender(
        &self,
        receiver_number: &str,
        sender_id: Option<&str>,
    ) -> Result<SmsOptIn> {
        let data = self.http.post(
            &path(Some(receiver_number), Some("opt-out")),
            None::<&Value>,
            &sender_query(sender_id),
        )?;
        Ok(serde_json::from_value(data)?)
    }
}
