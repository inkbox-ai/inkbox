import type { HttpTransport } from "./_http.js";

export type RegulatoryProfileCountry = "GB" | "AU";
export interface RegulatoryRequirementStatus {
  requirement_id: string; label: string; field_type: string; status: string;
  /** Always null for API keys; the Inkbox Console shows it under Phone → Compliance. */
  rejection_reason: string | null;
}
export interface RegulatoryProfile {
  country: RegulatoryProfileCountry;
  /** False until a profile has been submitted for this country. */
  configured: boolean;
  status: string | null;
  /** True once numbers in this country can be provisioned. */
  can_purchase: boolean;
  /** True when documents must be submitted again in the Inkbox Console. */
  requires_reupload: boolean;
  submitted_at: string | null; approved_at: string | null; expires_at: string | null;
  /** Always null for API keys; the Inkbox Console shows them under Phone → Compliance. */
  review_comments: string[] | null;
  requirements: RegulatoryRequirementStatus[];
  updated_at: string | null;
}
export interface RegulatoryProfilesResponse { profiles: RegulatoryProfile[] }

/**
 * Check whether the organization can provision UK and Australia numbers.
 *
 * Profiles are submitted and edited by a signed-in user in the Inkbox Console
 * under Phone → Compliance. API keys read status only: applicant details,
 * uploaded documents and review notes are not returned.
 */
export class RegulatoryProfilesResource {
  constructor(private readonly http: HttpTransport) {}

  /** Return one entry per supported country, submitted or not. */
  list(): Promise<RegulatoryProfilesResponse> { return this.http.get("/compliance/regulatory-profiles"); }

  /** Return the profile status for `GB` or `AU` (case-insensitive). */
  async get(country: string): Promise<RegulatoryProfile> {
    const code = country.trim().toUpperCase();
    if (code !== "GB" && code !== "AU") throw new Error("country must be 'GB' or 'AU'");
    return this.http.get(`/compliance/regulatory-profiles/${code}`);
  }
}
