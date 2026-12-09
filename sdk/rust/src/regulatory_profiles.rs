//! Read-only status of UK (GB) and Australia (AU) phone regulatory profiles.
//!
//! Profiles are submitted and edited by a signed-in user in the Inkbox Console under
//! Phone → Compliance. API keys read status only: applicant details, uploaded documents
//! and review notes are not returned.

use crate::error::{InkboxError, Result};
use crate::http::{HttpTransport, NO_QUERY};
use serde::{Deserialize, Serialize};
use std::sync::Arc;

/// Status of one requirement inside a regulatory profile.
#[derive(Debug, Clone, PartialEq, Eq, Deserialize, Serialize)]
pub struct RegulatoryRequirementStatus {
    pub requirement_id: String,
    pub label: String,
    pub field_type: String,
    pub status: String,
    /// Always `None` for API keys; the Inkbox Console shows it under Phone → Compliance.
    #[serde(default)]
    pub rejection_reason: Option<String>,
}

/// Status of one country's regulatory profile.
#[derive(Debug, Clone, PartialEq, Eq, Deserialize, Serialize)]
pub struct RegulatoryProfile {
    /// `GB` or `AU`.
    pub country: String,
    /// False until a profile has been submitted for this country.
    pub configured: bool,
    #[serde(default)]
    pub status: Option<String>,
    /// True once numbers in this country can be provisioned.
    pub can_purchase: bool,
    /// True when documents must be submitted again in the Inkbox Console.
    pub requires_reupload: bool,
    #[serde(default)]
    pub submitted_at: Option<String>,
    #[serde(default)]
    pub approved_at: Option<String>,
    #[serde(default)]
    pub expires_at: Option<String>,
    /// Always `None` for API keys; the Inkbox Console shows them under Phone → Compliance.
    #[serde(default)]
    pub review_comments: Option<Vec<String>>,
    #[serde(default)]
    pub requirements: Vec<RegulatoryRequirementStatus>,
    #[serde(default)]
    pub updated_at: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Deserialize, Serialize)]
pub struct RegulatoryProfilesResponse {
    pub profiles: Vec<RegulatoryProfile>,
}

pub struct RegulatoryProfilesResource {
    http: Arc<HttpTransport>,
}
impl RegulatoryProfilesResource {
    pub fn new(http: Arc<HttpTransport>) -> Self {
        Self { http }
    }
    /// Return one entry per supported country, submitted or not.
    pub fn list(&self) -> Result<RegulatoryProfilesResponse> {
        Ok(serde_json::from_value(
            self.http.get("/compliance/regulatory-profiles", NO_QUERY)?,
        )?)
    }
    /// Return the profile status for `GB` or `AU` (case-insensitive).
    pub fn get(&self, country: &str) -> Result<RegulatoryProfile> {
        let code = country.trim().to_ascii_uppercase();
        if code != "GB" && code != "AU" {
            return Err(InkboxError::InvalidArgument(
                "country must be 'GB' or 'AU'".into(),
            ));
        }
        Ok(serde_json::from_value(self.http.get(
            &format!("/compliance/regulatory-profiles/{code}"),
            NO_QUERY,
        )?)?)
    }
}
