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
  name: "Shared sender (Inkbox)",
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
  business: { tcr_brand_id: "BEXAMPL", status: "verified" },
  campaign: {
    campaign_id: "4b3001a1-0000-0000-0000-000000000000",
    tcr_campaign_id: "CEXAMPL",
    status: "pending",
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
    expect(registered.business).toEqual({ tcrBrandId: "BEXAMPL", status: "verified" });
    expect(registered.campaign?.tcrCampaignId).toBe("CEXAMPL");
    expect(registered.createdAt).toBeInstanceOf(Date);
  });

  it("get and setDefault use the sender ID as given", async () => {
    const http = mockHttp();
    vi.mocked(http.get).mockResolvedValue(RAW_REGISTERED);
    vi.mocked(http.put).mockResolvedValue({ ...RAW_SHARED, is_default: true });
    const res = new SendersResource(http);

    await res.get(RAW_REGISTERED.id);
    const sender = await res.setDefault("inkbox");

    expect(http.get).toHaveBeenCalledWith(`/compliance/senders/${RAW_REGISTERED.id}`);
    expect(http.put).toHaveBeenCalledWith("/compliance/senders/default", { sender_id: "inkbox" });
    expect(sender.isDefault).toBe(true);
  });

  it("moveNumbers sends ids or a source sender and parses per-number results", async () => {
    const http = mockHttp();
    vi.mocked(http.post).mockResolvedValue({
      results: [
        { phone_number_id: "n1", moved: true, sms_resumes_at: "2026-12-02T12:00:00Z" },
        { phone_number_id: "n2", error: "sms_sender_move_in_progress", message: "Already moving." },
      ],
    });
    const res = new SendersResource(http);

    const results = await res.moveNumbers("snd_target", { phoneNumberIds: ["n1", "n2"] });

    expect(http.post).toHaveBeenCalledWith("/compliance/senders/snd_target/numbers", {
      acknowledge_sms_pause: false,
      phone_number_ids: ["n1", "n2"],
    });
    expect(results[0]).toMatchObject({ phoneNumberId: "n1", moved: true, error: null });
    expect(results[0].smsResumesAt).toBeInstanceOf(Date);
    expect(results[1]).toMatchObject({ moved: false, error: "sms_sender_move_in_progress" });

    vi.mocked(http.post).mockResolvedValue([]);
    await res.moveNumbers("inkbox", { fromSenderId: "snd_old", acknowledgeSmsPause: true });
    expect(http.post).toHaveBeenLastCalledWith("/compliance/senders/inkbox/numbers", {
      acknowledge_sms_pause: true,
      from_sender_id: "snd_old",
    });
  });

  it("moveNumbers needs exactly one source", async () => {
    const http = mockHttp();
    const res = new SendersResource(http);

    await expect(res.moveNumbers("inkbox", {})).rejects.toThrow();
    await expect(
      res.moveNumbers("inkbox", { phoneNumberIds: [], fromSenderId: "snd_old" }),
    ).rejects.toThrow();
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
        sender_id: "snd_client_one",
        sender_status: "in_review",
        sms_resumes_at: null,
      },
    ]);

    const [number] = await new PhoneNumbersResource(http).list({ senderId: "snd_client_one" });

    expect(http.get).toHaveBeenCalledWith("/numbers", { sender_id: "snd_client_one" });
    expect(number.senderId).toBe("snd_client_one");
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
      sender_id: "snd_new",
      sms_resumes_at: "2026-03-10T00:00:00Z",
    });
    const res = new PhoneNumbersResource(http);

    const number = await res.moveToSender(NUM_ID, "snd_new");
    await res.moveToSender(NUM_ID, "snd_new", { acknowledgeSmsPause: true });

    expect(http.put).toHaveBeenNthCalledWith(1, `/numbers/${NUM_ID}/sender`, {
      sender_id: "snd_new",
      acknowledge_sms_pause: false,
    });
    expect(http.put).toHaveBeenNthCalledWith(2, `/numbers/${NUM_ID}/sender`, {
      sender_id: "snd_new",
      acknowledge_sms_pause: true,
    });
    expect(number.senderId).toBe("snd_new");
    expect(number.smsResumesAt).toBeInstanceOf(Date);
  });
});
