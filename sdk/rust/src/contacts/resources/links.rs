//! Review and confirm cross-channel links with an organization-wide admin API key.

use std::sync::Arc;

use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::error::{InkboxError, Result};
use crate::http::{HttpTransport, NO_QUERY};

#[derive(Debug, Clone, Default)]
pub struct ListContactLinksParams {
    pub contact_id: Option<Uuid>,
    pub limit: Option<u16>,
    pub cursor: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ContactLinkKind {
    Email,
    Phone,
    Slack,
}

/// The exact address and version reviewed for confirmation.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ContactLinkRef {
    pub contact_id: Uuid,
    pub kind: ContactLinkKind,
    pub value: String,
    pub version: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ContactLink {
    #[serde(flatten)]
    pub link: ContactLinkRef,
    pub contact_name: String,
    pub trusted: bool,
    pub confirmable: bool,
    pub reason: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ContactLinkPage {
    pub items: Vec<ContactLink>,
    pub next_cursor: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum ContactLinkStatus {
    Confirmed,
    AlreadyTrusted,
    Skipped,
    Conflict,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ContactLinkOutcome {
    pub contact_id: Uuid,
    pub kind: ContactLinkKind,
    pub value: String,
    pub status: ContactLinkStatus,
    pub reason: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ContactLinkConfirmation {
    pub confirmed: u32,
    pub already_trusted: u32,
    pub skipped: u32,
    pub conflicts: u32,
    pub results: Vec<ContactLinkOutcome>,
}

pub struct ContactLinksResource {
    pub(super) http: Arc<HttpTransport>,
}

impl ContactLinksResource {
    /// Review a page. Use the returned cursor with the same contact filter.
    pub fn list(&self, params: &ListContactLinksParams) -> Result<ContactLinkPage> {
        let limit = params.limit.unwrap_or(100);
        if !(1..=200).contains(&limit) {
            return Err(InkboxError::InvalidArgument(
                "limit must be between 1 and 200".into(),
            ));
        }
        let mut query = vec![("limit", limit.to_string())];
        if let Some(contact) = params.contact_id {
            query.push(("contact_id", contact.to_string()));
        }
        if let Some(cursor) = &params.cursor {
            query.push(("cursor", cursor.clone()));
        }
        Ok(serde_json::from_value(
            self.http.get("/contacts/links", &query)?,
        )?)
    }

    /// Confirm only reviewed versions. Inspect each result for conflicts.
    pub fn confirm(&self, links: &[ContactLinkRef]) -> Result<ContactLinkConfirmation> {
        if !(1..=200).contains(&links.len()) {
            return Err(InkboxError::InvalidArgument(
                "Provide 1 to 200 reviewed links".into(),
            ));
        }
        let body = serde_json::json!({"links": links});
        Ok(serde_json::from_value(self.http.post(
            "/contacts/links/confirm",
            Some(&body),
            NO_QUERY,
        )?)?)
    }
}
