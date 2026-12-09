import { afterEach, expect, it, vi } from "vitest";
import { Inkbox } from "../src/inkbox.js";

afterEach(() => vi.unstubAllGlobals());

const profile = {
  country: "GB", configured: true, status: "action_required", can_purchase: false, requires_reupload: true,
  submitted_at: "2026-12-01T00:00:00Z", approved_at: null, expires_at: null, review_comments: null,
  requirements: [{ requirement_id: "proof-of-address", label: "Proof of address", field_type: "document",
    status: "declined", rejection_reason: null }],
  proof_of_address_document: null, identity_document: null, form: null, updated_at: "2026-12-02T00:00:00Z",
};
const unconfigured = {
  country: "AU", configured: false, status: null, can_purchase: false, requires_reupload: false,
  submitted_at: null, approved_at: null, expires_at: null, review_comments: null, requirements: [], updated_at: null,
};

it("lists the status of every supported country", async () => {
  const fetch = vi.fn(async () => Response.json({ profiles: [profile, unconfigured] }));
  vi.stubGlobal("fetch", fetch);
  const client = new Inkbox({ apiKey: "synthetic-test-key" });
  const { profiles } = await client.regulatoryProfiles.list();
  const requests = fetch.mock.calls as unknown as [string, RequestInit][];
  expect(requests[0][0]).toBe("https://inkbox.ai/api/v1/compliance/regulatory-profiles");
  expect(requests[0][1].method).toBe("GET");
  expect(profiles.map((item) => [item.country, item.configured, item.can_purchase])).toEqual([
    ["GB", true, false], ["AU", false, false],
  ]);
  expect(profiles[0].review_comments).toBeNull();
  expect(profiles[0].requirements[0].rejection_reason).toBeNull();
});

it("normalizes the country and rejects unsupported ones before any request", async () => {
  const fetch = vi.fn(async () => Response.json(profile));
  vi.stubGlobal("fetch", fetch);
  const client = new Inkbox({ apiKey: "synthetic-test-key" });
  expect((await client.regulatoryProfiles.get(" gb ")).status).toBe("action_required");
  const requests = fetch.mock.calls as unknown as [string, RequestInit][];
  expect(requests[0][0]).toBe("https://inkbox.ai/api/v1/compliance/regulatory-profiles/GB");
  for (const country of ["US", "", "GB/../AU"]) {
    await expect(client.regulatoryProfiles.get(country)).rejects.toThrow("country must be 'GB' or 'AU'");
  }
  expect(fetch).toHaveBeenCalledTimes(1);
});
