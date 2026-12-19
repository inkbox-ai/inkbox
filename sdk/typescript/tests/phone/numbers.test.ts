// sdk/typescript/tests/phone/numbers.test.ts
import { describe, it, expect, vi } from "vitest";
import { PhoneNumbersResource } from "../../src/phone/resources/numbers.js";
import type { HttpTransport } from "../../src/_http.js";
import { RAW_PHONE_NUMBER, RAW_PHONE_TRANSCRIPT } from "../sampleData.js";
import { ForwardingTargetType } from "../../src/phone/types.js";

function mockHttp() {
  return {
    get: vi.fn(),
    post: vi.fn(),
    patch: vi.fn(),
    delete: vi.fn(),
  } as unknown as HttpTransport;
}

const NUM_ID = "aaaa1111-0000-0000-0000-000000000001";

describe("PhoneNumbersResource.list", () => {
  it("returns list of phone numbers", async () => {
    const http = mockHttp();
    vi.mocked(http.get).mockResolvedValue([RAW_PHONE_NUMBER]);
    const res = new PhoneNumbersResource(http);

    const numbers = await res.list();

    expect(http.get).toHaveBeenCalledWith("/numbers");
    expect(numbers).toHaveLength(1);
    expect(numbers[0].number).toBe("+18335794607");
  });
});

describe("PhoneNumbersResource.get", () => {
  it("fetches by ID", async () => {
    const http = mockHttp();
    vi.mocked(http.get).mockResolvedValue(RAW_PHONE_NUMBER);
    const res = new PhoneNumbersResource(http);

    const number = await res.get(NUM_ID);

    expect(http.get).toHaveBeenCalledWith(`/numbers/${NUM_ID}`);
    expect(number.incomingCallAction).toBe("auto_reject");
  });

  it("parses state for local numbers", async () => {
    const http = mockHttp();
    vi.mocked(http.get).mockResolvedValue({
      ...RAW_PHONE_NUMBER,
      type: "local",
      state: "NY",
    });
    const res = new PhoneNumbersResource(http);

    const number = await res.get(NUM_ID);

    expect(number.state).toBe("NY");
  });
});

describe("PhoneNumbersResource.update", () => {
  it("sends incomingCallAction", async () => {
    const http = mockHttp();
    vi.mocked(http.patch).mockResolvedValue(RAW_PHONE_NUMBER);
    const res = new PhoneNumbersResource(http);

    await res.update(NUM_ID, { incomingCallAction: "auto_accept" });

    expect(http.patch).toHaveBeenCalledWith(`/numbers/${NUM_ID}`, {
      incoming_call_action: "auto_accept",
    });
  });

  it("omits undefined fields", async () => {
    const http = mockHttp();
    vi.mocked(http.patch).mockResolvedValue(RAW_PHONE_NUMBER);
    const res = new PhoneNumbersResource(http);

    await res.update(NUM_ID, {});

    expect(http.patch).toHaveBeenCalledWith(`/numbers/${NUM_ID}`, {});
  });

  it("sends forwarding values and explicit null clears", async () => {
    const http = mockHttp();
    vi.mocked(http.patch).mockResolvedValue(RAW_PHONE_NUMBER);
    const res = new PhoneNumbersResource(http);

    await res.update(NUM_ID, {
      incomingCallAction: "forward",
      forwardingTargetType: ForwardingTargetType.PHONE,
      forwardingPhoneNumber: "+14155550100",
      forwardingSipUri: null,
    });

    expect(http.patch).toHaveBeenCalledWith(`/numbers/${NUM_ID}`, {
      incoming_call_action: "forward",
      forwarding_target_type: "phone",
      forwarding_phone_number: "+14155550100",
      forwarding_sip_uri: null,
    });
  });

});

describe("PhoneNumbersResource.provision", () => {
  it("defaults to local", async () => {
    const http = mockHttp();
    vi.mocked(http.post).mockResolvedValue(RAW_PHONE_NUMBER);
    const res = new PhoneNumbersResource(http);

    await res.provision({ agentHandle: "sales-agent" });

    expect(http.post).toHaveBeenCalledWith("/numbers", {
      agent_handle: "sales-agent",
      type: "local",
    });
  });

  it("passes type and state for local numbers", async () => {
    const http = mockHttp();
    vi.mocked(http.post).mockResolvedValue({ ...RAW_PHONE_NUMBER, type: "local" });
    const res = new PhoneNumbersResource(http);

    const number = await res.provision({ agentHandle: "sales-agent", type: "local", state: "NY" });

    const [, body] = vi.mocked(http.post).mock.calls[0] as [string, Record<string, unknown>];
    expect(body["state"]).toBe("NY");
    expect(number.type).toBe("local");
  });

  it("omits country when not given", async () => {
    const http = mockHttp();
    vi.mocked(http.post).mockResolvedValue(RAW_PHONE_NUMBER);
    const res = new PhoneNumbersResource(http);

    await res.provision({ agentHandle: "sales-agent", state: "NY" });

    const [, body] = vi.mocked(http.post).mock.calls[0] as [string, Record<string, unknown>];
    expect("country" in body).toBe(false);
  });

  it("sends country and province for Canadian numbers", async () => {
    const http = mockHttp();
    vi.mocked(http.post).mockResolvedValue({
      ...RAW_PHONE_NUMBER,
      number: "+14165550123",
      country: "CA",
      state: "ON",
    });
    const res = new PhoneNumbersResource(http);

    const number = await res.provision({ agentHandle: "sales-agent", state: "ON", country: "CA" });

    expect(http.post).toHaveBeenCalledWith("/numbers", {
      agent_handle: "sales-agent",
      type: "local",
      state: "ON",
      country: "CA",
    });
    expect(number.country).toBe("CA");
    expect(number.state).toBe("ON");
  });

  it("sends area_code when areaCode is set", async () => {
    const http = mockHttp();
    vi.mocked(http.post).mockResolvedValue({
      ...RAW_PHONE_NUMBER,
      number: "+14155550123",
      country: "US",
      state: "CA",
    });
    const res = new PhoneNumbersResource(http);

    const number = await res.provision({
      agentHandle: "sales-agent",
      country: "US",
      areaCode: "415",
    });

    expect(http.post).toHaveBeenCalledWith("/numbers", {
      agent_handle: "sales-agent",
      type: "local",
      country: "US",
      area_code: "415",
    });
    expect(number.number).toBe("+14155550123");
  });

  it("checks area code availability", async () => {
    const http = mockHttp();
    vi.mocked(http.get).mockResolvedValue({
      country: "CA",
      area_code: "416",
      available: true,
    });
    const res = new PhoneNumbersResource(http);

    const availability = await res.checkAvailability({
      areaCode: "416",
      country: "CA",
    });

    expect(http.get).toHaveBeenCalledWith("/numbers/availability", {
      area_code: "416",
      country: "CA",
    });
    expect(availability).toEqual({
      country: "CA",
      areaCode: "416",
      available: true,
    });
  });

  it("sends senderId with an availability check only when given", async () => {
    const http = mockHttp();
    vi.mocked(http.get).mockResolvedValue({ country: "US", area_code: "415", available: false });
    const res = new PhoneNumbersResource(http);

    const availability = await res.checkAvailability({
      areaCode: "415",
      senderId: "3f6c1b2e-5a4d-4e8f-9b7a-2c1d0e9f8a71",
    });
    await res.checkAvailability({ areaCode: "415" });

    expect(http.get).toHaveBeenNthCalledWith(1, "/numbers/availability", {
      area_code: "415",
      country: "US",
      sender_id: "3f6c1b2e-5a4d-4e8f-9b7a-2c1d0e9f8a71",
    });
    expect(http.get).toHaveBeenNthCalledWith(2, "/numbers/availability", {
      area_code: "415",
      country: "US",
    });
    expect(availability.available).toBe(false);
  });

});

describe("PhoneNumbersResource.release", () => {
  it("deletes by ID", async () => {
    const http = mockHttp();
    vi.mocked(http.delete).mockResolvedValue(undefined);
    const res = new PhoneNumbersResource(http);

    await res.release(NUM_ID);

    expect(http.delete).toHaveBeenCalledWith(`/numbers/${NUM_ID}`);
  });
});

describe("PhoneNumbersResource international mobile (GB/AU)", (): void => {
  it("defaults type to mobile for AU and parses activation details", async (): Promise<void> => {
    const http = mockHttp();
    vi.mocked(http.post).mockResolvedValue({
      ...RAW_PHONE_NUMBER,
      number: "+61412345678",
      type: "mobile",
      country: "AU",
      state: null,
      status: "pending",
      activation: {
        state: "id_verification_required",
        requirements_status: "pending",
        action_url: null,
        deadline_at: "2026-12-10T00:00:00Z",
        review_comment: null,
        review_updated_at: null,
        activated_at: null,
        can_cancel: true,
      },
    });
    const res = new PhoneNumbersResource(http);

    const num = await res.provision({
      agentHandle: "au-agent",
      country: "AU",
      areaCode: "412",
    });

    expect(http.post).toHaveBeenCalledWith("/numbers", {
      agent_handle: "au-agent",
      type: "mobile",
      country: "AU",
      area_code: "412",
    });
    expect(num.type).toBe("mobile");
    expect(num.status).toBe("pending");
    expect(num.activation?.state).toBe("id_verification_required");
    expect(num.activation?.actionUrl).toBeNull();
    expect(num.activation?.reviewComment).toBeNull();
    expect(num.activation?.canCancel).toBe(true);
  });
});

describe("PhoneNumbersResource.searchTranscripts", () => {
  it("passes query and defaults", async () => {
    const http = mockHttp();
    vi.mocked(http.get).mockResolvedValue([RAW_PHONE_TRANSCRIPT]);
    const res = new PhoneNumbersResource(http);

    const results = await res.searchTranscripts(NUM_ID, { q: "hello" });

    expect(http.get).toHaveBeenCalledWith(`/numbers/${NUM_ID}/search`, {
      q: "hello",
      party: undefined,
      limit: 50,
    });
    expect(results[0].text).toBe("Hello, how can I help you?");
  });

  it("passes party and custom limit", async () => {
    const http = mockHttp();
    vi.mocked(http.get).mockResolvedValue([]);
    const res = new PhoneNumbersResource(http);

    await res.searchTranscripts(NUM_ID, { q: "test", party: "remote", limit: 10 });

    expect(http.get).toHaveBeenCalledWith(`/numbers/${NUM_ID}/search`, {
      q: "test",
      party: "remote",
      limit: 10,
    });
  });
});
