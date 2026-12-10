//! Organization-admin prices and add-on subscriptions.

use crate::error::Result;
use crate::http::{HttpTransport, NO_QUERY};
use serde::{Deserialize, Serialize};
use serde_json::json;
use std::sync::Arc;
use uuid::Uuid;

#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct UsageAlertInput {
    /// identities, storage, sms, voice (total call minutes), overage_spend, or the read-only overage.
    pub metric: String,
    /// Whole percentage from 1 to 100, or cents for overage_spend (5000 is $50.00).
    pub threshold: u32,
    pub enabled: bool,
    pub mailbox_id: Option<Uuid>,
}
#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct UsageAlert {
    pub id: Uuid,
    #[serde(flatten)]
    pub settings: UsageAlertInput,
    pub is_default: bool,
    /// Spending-limit (overage) alerts are always on and can't be saved or deleted.
    #[serde(default)]
    pub locked: bool,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct CatalogRate {
    pub code: String,
    pub name: String,
    pub kind: String,
    pub unit: String,
    pub currency: String,
    pub published_amount: String,
    pub amount: Option<String>,
    pub pricing_state: String,
}
#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct PricingResponse {
    pub prices: Vec<CatalogRate>,
}
#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct CountryAgreement {
    pub id: Uuid,
    pub name: String,
    pub country_codes: Vec<String>,
    pub monthly_amount: String,
    pub currency: String,
    pub status: String,
    pub covered_through: Option<String>,
    pub cancel_at_period_end: bool,
    pub change_pending: bool,
    pub created_at: String,
}
#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct CallingCountry {
    pub country_code: String,
    pub name: String,
    pub monthly_amount: String,
    pub currency: String,
    pub status: String,
    pub agreement_id: Option<Uuid>,
}
#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct CallingCountriesResponse {
    pub countries: Vec<CallingCountry>,
    pub agreements: Vec<CountryAgreement>,
    pub included_country_codes: Vec<String>,
}
#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct CountryQuoteLine {
    pub country_code: String,
    pub name: String,
    pub monthly_amount: String,
    pub amount_cents: i64,
}
#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct CountryQuote {
    pub quote: String,
    pub expires_at: i64,
    pub monthly_amount: String,
    pub country_amount_cents: i64,
    pub invoice_total_cents: i64,
    pub amount_due_cents: i64,
    pub currency: String,
    pub renewal_at: Option<i64>,
    #[serde(default)]
    pub items: Vec<CountryQuoteLine>,
}

/// Line bundle catalog code.
///
/// A code this SDK version does not know deserializes as [`BundleCode::Unknown`], so
/// reading bundles keeps working when new codes are added. `Unknown` is read-only: it
/// serializes as `"unknown"`, which quote and purchase requests reject.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize, Serialize)]
#[serde(rename_all = "snake_case")]
#[non_exhaustive]
pub enum BundleCode {
    VoipLineBundle,
    UkVoipLineBundle,
    AuVoipLineBundle,
    PersonalImessageLineBundle,
    #[serde(other)]
    Unknown,
}
impl BundleCode {
    /// The wire value sent in quote and purchase requests.
    pub fn as_str(&self) -> &'static str {
        match self {
            Self::VoipLineBundle => "voip_line_bundle",
            Self::UkVoipLineBundle => "uk_voip_line_bundle",
            Self::AuVoipLineBundle => "au_voip_line_bundle",
            Self::PersonalImessageLineBundle => "personal_imessage_line_bundle",
            Self::Unknown => "unknown",
        }
    }
}
impl std::fmt::Display for BundleCode {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(self.as_str())
    }
}
#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct BundleOffer {
    pub code: BundleCode,
    pub name: String,
    /// `voip`, `uk_voip`, `au_voip` or `imessage`; newer kinds pass through as-is.
    pub line_kind: String,
    pub monthly_amount: String,
    pub voice_seconds: i64,
    pub messages: i64,
}
#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct BundleAgreement {
    pub id: Uuid,
    pub code: BundleCode,
    pub name: String,
    /// `voip`, `uk_voip`, `au_voip` or `imessage`; newer kinds pass through as-is.
    pub line_kind: String,
    pub monthly_amount: String,
    pub status: String,
    pub paid_through: Option<String>,
    pub cancel_at_period_end: bool,
    pub change_pending: bool,
    /// ISO-8601 time the line stops instead of renewing. `None` (null or omitted) means
    /// no confirmed end date.
    #[serde(default)]
    pub ends_at: Option<String>,
}
#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct LineBundlesResponse {
    pub offers: Vec<BundleOffer>,
    pub agreements: Vec<BundleAgreement>,
    pub voice_seconds_remaining: i64,
    pub messages_remaining: i64,
}
#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct BundleQuote {
    pub code: BundleCode,
    pub name: String,
    pub quote: String,
    pub expires_at: i64,
    pub monthly_amount: String,
    pub bundle_amount_cents: i64,
    pub amount_due_cents: i64,
    pub invoice_total_cents: i64,
    pub currency: String,
    pub voice_seconds: i64,
    pub messages: i64,
    pub period_end: String,
    /// ISO-8601 time the quoted line would stop instead of renewing; `None` when it renews.
    #[serde(default)]
    pub ends_at: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize, Serialize)]
#[serde(rename_all = "snake_case")]
#[non_exhaustive]
pub enum IdentityPackStatus {
    Pending,
    RequiresPayment,
    Active,
    Canceling,
    Suspended,
    Canceled,
    Expired,
    Failed,
    Review,
    #[serde(other)]
    Unknown,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct IdentityPackOffer {
    pub code: String,
    pub name: String,
    pub monthly_amount: String,
    pub currency: String,
    pub identity_slots: i64,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct IdentityPackAgreement {
    pub id: Uuid,
    pub code: String,
    pub name: String,
    pub monthly_amount: String,
    pub currency: String,
    pub status: IdentityPackStatus,
    pub paid_through: Option<String>,
    pub cancel_at_period_end: bool,
    pub change_pending: bool,
    pub renewal_processing: bool,
    pub payment_url: Option<String>,
    pub can_cancel: bool,
    pub can_resume: bool,
    pub created_at: String,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct IdentityPackCapacity {
    pub used: i64,
    pub baseline: i64,
    pub paid_slots: i64,
    pub processing_slots: i64,
    pub total: i64,
    pub renewing_packs: i64,
    pub paid_packs: i64,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct IdentityPacksResponse {
    pub offer: Option<IdentityPackOffer>,
    pub agreements: Vec<IdentityPackAgreement>,
    pub capacity: IdentityPackCapacity,
    pub mail_storage_bytes_per_identity: i64,
    pub billing_account_available: bool,
    pub payment_method_available: bool,
    pub eligible: bool,
    pub eligibility_reason: Option<String>,
    pub next_cursor: Option<Uuid>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum IdentityPackPaymentMode {
    Quantity,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct IdentityPackQuote {
    pub quote: String,
    pub expires_at: i64,
    pub code: String,
    pub name: String,
    pub monthly_amount: String,
    pub currency: String,
    pub identity_slots: i64,
    pub amount_due_cents: i64,
    pub invoice_total_cents: i64,
    pub pack_amount_cents: i64,
    pub renewal_at: Option<i64>,
    pub payment_mode: IdentityPackPaymentMode,
    pub payment_method_available: bool,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct IdentityPackMutationResponse {
    pub agreement_id: Uuid,
    pub status: IdentityPackStatus,
    pub payment_url: Option<String>,
}

pub struct BillingResource {
    http: Arc<HttpTransport>,
}
impl BillingResource {
    pub fn new(http: Arc<HttpTransport>) -> Self {
        Self { http }
    }
    pub fn usage_alerts(&self) -> Result<Vec<UsageAlert>> {
        Ok(serde_json::from_value(
            self.http.get("/billing/usage-alerts", NO_QUERY)?,
        )?)
    }
    pub fn save_usage_alert(&self, id: &Uuid, input: &UsageAlertInput) -> Result<UsageAlert> {
        Ok(serde_json::from_value(
            self.http
                .put(&format!("/billing/usage-alerts/{id}"), input)?,
        )?)
    }
    pub fn delete_usage_alert(&self, id: &Uuid) -> Result<()> {
        self.http.delete(&format!("/billing/usage-alerts/{id}"))
    }
    pub fn pricing(&self) -> Result<PricingResponse> {
        Ok(serde_json::from_value(
            self.http.get("/billing/pricing", NO_QUERY)?,
        )?)
    }
    pub fn calling_countries(&self) -> Result<CallingCountriesResponse> {
        Ok(serde_json::from_value(
            self.http.get("/billing/calling-countries", NO_QUERY)?,
        )?)
    }
    pub fn quote_country(&self, country_code: &str) -> Result<CountryQuote> {
        Ok(serde_json::from_value(self.http.post(
            "/billing/calling-countries/quote",
            Some(&json!({"country_code": country_code})),
            NO_QUERY,
        )?)?)
    }
    /// Confirm the charge, retaining request_key for any retry after an uncertain result.
    pub fn purchase_country(
        &self,
        country_code: &str,
        quote: &str,
        request_key: Uuid,
    ) -> Result<CallingCountriesResponse> {
        Ok(serde_json::from_value(self.http.post(
            "/billing/calling-countries",
            Some(&json!({
                "country_code": country_code, "quote": quote, "request_key": request_key
            })),
            NO_QUERY,
        )?)?)
    }
    pub fn quote_countries(&self, country_codes: &[&str]) -> Result<CountryQuote> {
        Ok(serde_json::from_value(self.http.post(
            "/billing/calling-countries/quote",
            Some(&json!({"country_codes": country_codes})),
            NO_QUERY,
        )?)?)
    }
    /// Pay once for the selection, retaining request_key for retries.
    pub fn purchase_countries(
        &self,
        country_codes: &[&str],
        quote: &str,
        request_key: Uuid,
    ) -> Result<CallingCountriesResponse> {
        Ok(serde_json::from_value(self.http.post(
            "/billing/calling-countries",
            Some(&json!({"country_codes": country_codes, "quote": quote, "request_key": request_key})),
            NO_QUERY,
        )?)?)
    }
    pub fn cancel_country(&self, agreement_id: Uuid) -> Result<CallingCountriesResponse> {
        Ok(serde_json::from_value(self.http.post(
            &format!("/billing/calling-countries/{agreement_id}/cancel"),
            Some(&json!({})),
            NO_QUERY,
        )?)?)
    }
    pub fn resume_country(&self, agreement_id: Uuid) -> Result<CallingCountriesResponse> {
        Ok(serde_json::from_value(self.http.post(
            &format!("/billing/calling-countries/{agreement_id}/resume"),
            Some(&json!({})),
            NO_QUERY,
        )?)?)
    }
    pub fn line_bundles(&self) -> Result<LineBundlesResponse> {
        Ok(serde_json::from_value(
            self.http.get("/billing/line-bundles", NO_QUERY)?,
        )?)
    }
    pub fn quote_line_bundle(&self, code: BundleCode) -> Result<BundleQuote> {
        Ok(serde_json::from_value(self.http.post(
            "/billing/line-bundles/quote",
            Some(&json!({"code":code})),
            NO_QUERY,
        )?)?)
    }
    /// Reuse request_key after an uncertain result to avoid another purchase.
    pub fn purchase_line_bundle(
        &self,
        code: BundleCode,
        quote: &str,
        request_key: Uuid,
    ) -> Result<LineBundlesResponse> {
        Ok(serde_json::from_value(self.http.post(
            "/billing/line-bundles",
            Some(&json!({"code":code,"quote":quote,"request_key":request_key})),
            NO_QUERY,
        )?)?)
    }
    /// Remove an unused slot; paid usage credits remain until expiry.
    pub fn cancel_line_bundle(&self, agreement_id: Uuid) -> Result<LineBundlesResponse> {
        Ok(serde_json::from_value(self.http.post(
            &format!("/billing/line-bundles/{agreement_id}/cancel"),
            Some(&json!({})),
            NO_QUERY,
        )?)?)
    }
    pub fn resume_line_bundle(&self, agreement_id: Uuid) -> Result<LineBundlesResponse> {
        Ok(serde_json::from_value(self.http.post(
            &format!("/billing/line-bundles/{agreement_id}/resume"),
            Some(&json!({})),
            NO_QUERY,
        )?)?)
    }

    /// Read one page of agreements and the organization's total identity capacity.
    pub fn identity_packs(
        &self,
        cursor: Option<Uuid>,
        limit: Option<u32>,
    ) -> Result<IdentityPacksResponse> {
        let mut params = Vec::new();
        if let Some(cursor) = cursor {
            params.push(("cursor", cursor.to_string()));
        }
        if let Some(limit) = limit {
            params.push(("limit", limit.to_string()));
        }
        Ok(serde_json::from_value(
            self.http.get("/billing/identity-packs", &params)?,
        )?)
    }

    /// Preview an immediate prorated charge on the active paid plan's monthly cycle.
    pub fn quote_identity_pack(&self) -> Result<IdentityPackQuote> {
        Ok(serde_json::from_value(self.http.post(
            "/billing/identity-packs/quote",
            Some(&json!({})),
            NO_QUERY,
        )?)?)
    }

    /// Buy a prorated pack on an active paid plan; reuse the quote and UUID on retries.
    pub fn purchase_identity_pack(
        &self,
        quote: &str,
        request_key: Uuid,
    ) -> Result<IdentityPackMutationResponse> {
        Ok(serde_json::from_value(self.http.post(
            "/billing/identity-packs",
            Some(&json!({"quote": quote, "request_key": request_key})),
            NO_QUERY,
        )?)?)
    }

    /// Stop only pack renewal, retaining paid capacity; reuse this action's UUID on retry.
    pub fn cancel_identity_pack(
        &self,
        agreement_id: Uuid,
        request_key: Uuid,
    ) -> Result<IdentityPackMutationResponse> {
        Ok(serde_json::from_value(self.http.post(
            &format!("/billing/identity-packs/{agreement_id}/cancel"),
            Some(&json!({"request_key": request_key})),
            NO_QUERY,
        )?)?)
    }

    /// Resume before expiry on an active paid plan; retain this action's UUID on retries.
    pub fn resume_identity_pack(
        &self,
        agreement_id: Uuid,
        request_key: Uuid,
    ) -> Result<IdentityPackMutationResponse> {
        Ok(serde_json::from_value(self.http.post(
            &format!("/billing/identity-packs/{agreement_id}/resume"),
            Some(&json!({"request_key": request_key})),
            NO_QUERY,
        )?)?)
    }
}
