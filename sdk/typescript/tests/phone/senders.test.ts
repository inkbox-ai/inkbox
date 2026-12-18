// sdk/typescript/tests/phone/senders.test.ts
import { describe, it, expect, vi } from "vitest";
import { SendersResource } from "../../src/phone/resources/senders.js";
import { PhoneNumbersResource } from "../../src/phone/resources/numbers.js";
import { SenderKind, SenderStatus, SHARED_SENDER_ID } from "../../src/phone/types.js";
import type { HttpTransport } from "../../src/_http.js";
import { Inkbox } from "../../src/inkbox.js";
import { RAW_PHONE_NUMBER } from "../sampleData.js";

function mockHttp() {
  return {
    get: vi.fn(),
    post: vi.fn(),
    put: vi.fn(),
    patch: vi.fn(),
    delete: vi.fn(),
  } as unknown as HttpTransport;
}

const RAW_SHARED = {
  id: "inkbox",
  kind: "shared",
  name: "Inkbox shared sender",
  description: "Shared with other Inkbox customers.",
  status: "approved",
  status_reason: null,
  is_default: false,
  phone_number_count: 3,
  max_phone_numbers: null,
  opt_in_methods: ["keyword"],
  opt_in_keywords: ["START"],
  opt_out_keywords: ["STOP"],
  business: null,
  campaign: null,
  created_at: null,
  updated_at: null,
};

const RAW_REGISTERED = {
  ...RAW_SHARED,
  id: "4b2001a0-28b1-d22a-dfdc-8619b18694da",
  kind: "registered",
  name: "My Company",
  description: null,
  status: "action_required",
  is_default: true,
  phone_number_count: 5,
  max_phone_numbers: 49,
  opt_in_methods: ["keyword", "api"],
  business: { tcr_brand_id: "BEXAMPL", status: "PENDING" },
  campaign: {
    campaign_id: "4b3001a1-0000-0000-0000-000000000000",
    tcr_campaign_id: "CEXAMPL",
    status: "PENDING",
  },
  created_at: "2026-10-01T12:00:00Z",
  updated_at: "2026-12-01T12:00:00Z",
};

describe("SendersResource", () => {
  it("list parses the shared and registered senders", async () => {
    const http = mockHttp();
    vi.mocked(http.get).mockResolvedValue([RAW_SHARED, RAW_REGISTERED]);

    const [shared, registered] = await new SendersResource(http).list({ limit: 10 });

    expect(http.get).toHaveBeenCalledWith("/compliance/senders", { limit: 10, offset: undefined });
    expect(shared.id).toBe(SHARED_SENDER_ID);
    expect(shared.kind).toBe(SenderKind.SHARED);
    expect(shared.maxPhoneNumbers).toBeNull();
    expect(shared.business).toBeNull();
    expect(shared.createdAt).toBeNull();
    expect(registered.status).toBe(SenderStatus.ACTION_REQUIRED);
    expect(registered.isDefault).toBe(true);
    expect(registered.business).toEqual({ tcrBrandId: "BEXAMPL", status: "PENDING" });
    expect(registered.businessDetails).toBeNull();
    expect(registered.campaign?.tcrCampaignId).toBe("CEXAMPL");
    expect(registered.createdAt).toBeInstanceOf(Date);
  });

  it("get and setDefault use the sender ID as given", async () => {
    const http = mockHttp();
    vi.mocked(http.get).mockResolvedValue({
      ...RAW_REGISTERED,
      business: { tcr_brand_id: null, status: null },
      business_details: { displayName: "My Company", entityType: "SOLE_PROPRIETOR" },
      campaign_details: null,
    });
    vi.mocked(http.put).mockResolvedValue({ ...RAW_SHARED, is_default: true });
    const res = new SendersResource(http);

    const detail = await res.get(RAW_REGISTERED.id);
    const sender = await res.setDefault("inkbox");

    expect(http.get).toHaveBeenCalledWith(`/compliance/senders/${RAW_REGISTERED.id}`);
    expect(http.put).toHaveBeenCalledWith("/compliance/senders/default", { sender_id: "inkbox" });
    expect(sender.isDefault).toBe(true);
    expect(detail.business).toEqual({ tcrBrandId: null, status: null });
    expect(detail.businessDetails).toEqual({ displayName: "My Company", entityType: "SOLE_PROPRIETOR" });
    expect(detail.campaignDetails).toBeNull();
  });

  it("moveNumbers sends ids or a source sender and parses per-number results", async () => {
    const http = mockHttp();
    vi.mocked(http.post).mockResolvedValue({
      results: [
        {
          phone_number_id: "n1",
          moved: true,
          error: null,
          message: "Texting resumes once the carriers finish moving the number.",
          sms_resumes_at: "2026-12-02T12:00:00Z",
        },
        { phone_number_id: "n2", moved: false, error: null, message: null, sms_resumes_at: null },
      ],
    });
    const res = new SendersResource(http);

    const results = await res.moveNumbers("8d2e4f60-1c3b-4a5e-b7d9-0f1e2a3b4c5d", { phoneNumberIds: ["n1", "n2"] });

    expect(http.post).toHaveBeenCalledWith("/compliance/senders/8d2e4f60-1c3b-4a5e-b7d9-0f1e2a3b4c5d/numbers", {
      acknowledge_sms_pause: false,
      phone_number_ids: ["n1", "n2"],
    });
    expect(results[0]).toMatchObject({ phoneNumberId: "n1", moved: true, error: null });
    expect(results[0].message).toContain("Texting resumes");
    expect(results[0].smsResumesAt).toBeInstanceOf(Date);
    expect(results[1]).toMatchObject({ moved: false, message: null, smsResumesAt: null });

    vi.mocked(http.post).mockResolvedValue({ results: [] });
    expect(
      await res.moveNumbers("inkbox", { fromSenderId: "3f6c1b2e-5a4d-4e8f-9b7a-2c1d0e9f8a71", acknowledgeSmsPause: true }),
    ).toEqual([]);
    expect(http.post).toHaveBeenLastCalledWith("/compliance/senders/inkbox/numbers", {
      acknowledge_sms_pause: true,
      from_sender_id: "3f6c1b2e-5a4d-4e8f-9b7a-2c1d0e9f8a71",
    });

    await res.moveNumbers("inkbox", { phoneNumberIds: ["n1"], fromSenderId: "3f6c1b2e-5a4d-4e8f-9b7a-2c1d0e9f8a71" });
    expect(http.post).toHaveBeenLastCalledWith("/compliance/senders/inkbox/numbers", {
      acknowledge_sms_pause: false,
      phone_number_ids: ["n1"],
      from_sender_id: "3f6c1b2e-5a4d-4e8f-9b7a-2c1d0e9f8a71",
    });
  });

  it("encodes the sender ID in the path", async () => {
    const http = mockHttp();
    vi.mocked(http.get).mockResolvedValue(RAW_SHARED);
    vi.mocked(http.post).mockResolvedValue({ results: [] });
    const res = new SendersResource(http);

    await res.get("a/b?c");
    await res.moveNumbers("a/b?c", { phoneNumberIds: ["n1"] });

    expect(http.get).toHaveBeenCalledWith("/compliance/senders/a%2Fb%3Fc");
    expect(vi.mocked(http.post).mock.calls[0][0]).toBe("/compliance/senders/a%2Fb%3Fc/numbers");
  });

  it("moveNumbers needs ids or a source sender", async () => {
    const http = mockHttp();
    const res = new SendersResource(http);

    await expect(res.moveNumbers("inkbox", {})).rejects.toThrow();
    expect(http.post).not.toHaveBeenCalled();
  });

  it("is exposed on the client", () => {
    expect(new Inkbox({ apiKey: "sk-test" }).senders).toBeInstanceOf(SendersResource);
  });
});

describe("PhoneNumbersResource senders", () => {
  const NUM_ID = "aaaa1111-0000-0000-0000-000000000001";

  it("filters the list by sender and parses sender fields", async () => {
    const http = mockHttp();
    vi.mocked(http.get).mockResolvedValue([
      {
        ...RAW_PHONE_NUMBER,
        sms_status: "pending",
        sms_error_code: "sender_not_approved",
        sender_id: "3f6c1b2e-5a4d-4e8f-9b7a-2c1d0e9f8a71",
        sender_status: "in_review",
        sms_resumes_at: null,
      },
    ]);

    const [number] = await new PhoneNumbersResource(http).list({ senderId: "3f6c1b2e-5a4d-4e8f-9b7a-2c1d0e9f8a71" });

    expect(http.get).toHaveBeenCalledWith("/numbers", { sender_id: "3f6c1b2e-5a4d-4e8f-9b7a-2c1d0e9f8a71" });
    expect(number.senderId).toBe("3f6c1b2e-5a4d-4e8f-9b7a-2c1d0e9f8a71");
    expect(number.senderStatus).toBe(SenderStatus.IN_REVIEW);
    expect(number.smsResumesAt).toBeNull();
  });

  it("older responses leave the sender fields null", async () => {
    const http = mockHttp();
    vi.mocked(http.get).mockResolvedValue(RAW_PHONE_NUMBER);

    const number = await new PhoneNumbersResource(http).get(NUM_ID);

    expect(number.senderId).toBeNull();
    expect(number.senderStatus).toBeNull();
  });

  it("provision sends senderId", async () => {
    const http = mockHttp();
    vi.mocked(http.post).mockResolvedValue(RAW_PHONE_NUMBER);

    await new PhoneNumbersResource(http).provision({ agentHandle: "sales-bot", senderId: "inkbox" });

    expect(http.post).toHaveBeenCalledWith("/numbers", {
      agent_handle: "sales-bot",
      type: "local",
      sender_id: "inkbox",
    });
  });

  it("moveToSender puts the sender and the acknowledgement", async () => {
    const http = mockHttp();
    vi.mocked(http.put).mockResolvedValue({
      ...RAW_PHONE_NUMBER,
      sender_id: "8d2e4f60-1c3b-4a5e-b7d9-0f1e2a3b4c5d",
      sms_resumes_at: "2026-03-10T00:00:00Z",
    });
    const res = new PhoneNumbersResource(http);

    const number = await res.moveToSender(NUM_ID, "8d2e4f60-1c3b-4a5e-b7d9-0f1e2a3b4c5d");
    await res.moveToSender(NUM_ID, "8d2e4f60-1c3b-4a5e-b7d9-0f1e2a3b4c5d", { acknowledgeSmsPause: true });

    expect(http.put).toHaveBeenNthCalledWith(1, `/numbers/${NUM_ID}/sender`, {
      sender_id: "8d2e4f60-1c3b-4a5e-b7d9-0f1e2a3b4c5d",
      acknowledge_sms_pause: false,
    });
    expect(http.put).toHaveBeenNthCalledWith(2, `/numbers/${NUM_ID}/sender`, {
      sender_id: "8d2e4f60-1c3b-4a5e-b7d9-0f1e2a3b4c5d",
      acknowledge_sms_pause: true,
    });
    expect(number.senderId).toBe("8d2e4f60-1c3b-4a5e-b7d9-0f1e2a3b4c5d");
    expect(number.smsResumesAt).toBeInstanceOf(Date);
  });

  it("moveToSender encodes the number ID in the path", async () => {
    const http = mockHttp();
    vi.mocked(http.put).mockResolvedValue({ ...RAW_PHONE_NUMBER, sender_id: "inkbox" });
    const res = new PhoneNumbersResource(http);

    await res.moveToSender("a/b?c", "inkbox");

    expect(vi.mocked(http.put).mock.calls[0][0]).toBe("/numbers/a%2Fb%3Fc/sender");
  });
});
