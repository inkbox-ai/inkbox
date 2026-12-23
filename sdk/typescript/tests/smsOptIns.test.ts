// sdk/typescript/tests/smsOptIns.test.ts
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { HttpTransport } from "../src/_http.js";
import { SmsOptInsResource } from "../src/phone/resources/smsOptIns.js";
import { SmsOptInSource, SmsOptInStatus } from "../src/phone/types.js";

const BASE = "https://inkbox.ai/api/v1/phone";

const OPT_IN_DICT = {
  id: "aaaa1111-0000-0000-0000-000000000020",
  organization_id: "org_test",
  receiver_number: "+15551234567",
  status: "opted_in",
  source: "api",
  opted_in_at: "2026-05-15T12:00:00Z",
  opted_out_at: null,
  created_at: "2026-05-15T12:00:00Z",
  updated_at: "2026-05-15T12:00:00Z",
};

const OPT_OUT_DICT = {
  ...OPT_IN_DICT,
  id: "aaaa1111-0000-0000-0000-000000000021",
  status: "opted_out",
  source: "sms",
  opted_in_at: null,
  opted_out_at: "2026-05-15T12:05:00Z",
};

function ok(body: unknown) {
  return {
    ok: true,
    status: 200,
    statusText: "OK",
    headers: {
      get() { return null; },
      getSetCookie() { return []; },
    } as unknown as Headers,
    json: () => Promise.resolve(body),
  } as Response;
}

describe("SmsOptInsResource", () => {
  beforeEach(() => {
    vi.stubGlobal("fetch", vi.fn());
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("list forwards status, limit, offset as query params", async () => {
    vi.mocked(fetch).mockResolvedValue(ok([OPT_IN_DICT, OPT_OUT_DICT]));
    const http = new HttpTransport("k", BASE);
    const resource = new SmsOptInsResource(http);

    const rows = await resource.list({
      status: SmsOptInStatus.OPTED_OUT,
      limit: 10,
      offset: 5,
    });

    const url = vi.mocked(fetch).mock.calls[0][0] as string;
    expect(url).toContain("/sms-opt-ins");
    expect(url).toContain("status=opted_out");
    expect(url).toContain("limit=10");
    expect(url).toContain("offset=5");
    expect(rows).toHaveLength(2);
    expect(rows[0].status).toBe(SmsOptInStatus.OPTED_IN);
    expect(rows[0].source).toBe(SmsOptInSource.API);
    expect(rows[0].optedOutAt).toBeNull();
    expect(rows[0].optedInAt).toBeInstanceOf(Date);
  });

  it("get hits /sms-opt-ins/{receiver}", async () => {
    vi.mocked(fetch).mockResolvedValue(ok(OPT_IN_DICT));
    const http = new HttpTransport("k", BASE);
    const resource = new SmsOptInsResource(http);

    const row = await resource.get("+15551234567");

    const url = vi.mocked(fetch).mock.calls[0][0] as string;
    expect(url).toContain("/sms-opt-ins/+15551234567");
    expect(row.status).toBe(SmsOptInStatus.OPTED_IN);
    expect(row.organizationId).toBe("org_test");
  });

  it("optIn posts to /opt-in", async () => {
    vi.mocked(fetch).mockResolvedValue(ok(OPT_IN_DICT));
    const http = new HttpTransport("k", BASE);
    const resource = new SmsOptInsResource(http);

    const row = await resource.optIn("+15551234567");

    const [url, init] = vi.mocked(fetch).mock.calls[0] as [
      string,
      RequestInit,
    ];
    expect(url).toContain("/sms-opt-ins/+15551234567/opt-in");
    expect(init.method).toBe("POST");
    expect(row.status).toBe(SmsOptInStatus.OPTED_IN);
    expect(row.source).toBe(SmsOptInSource.API);
  });

  it("optOut posts to /opt-out", async () => {
    vi.mocked(fetch).mockResolvedValue(ok(OPT_OUT_DICT));
    const http = new HttpTransport("k", BASE);
    const resource = new SmsOptInsResource(http);

    const row = await resource.optOut("+15551234567");

    const [url, init] = vi.mocked(fetch).mock.calls[0] as [
      string,
      RequestInit,
    ];
    expect(url).toContain("/sms-opt-ins/+15551234567/opt-out");
    expect(init.method).toBe("POST");
    expect(row.status).toBe(SmsOptInStatus.OPTED_OUT);
    expect(row.optedOutAt).toBeInstanceOf(Date);
    expect(row.optedInAt).toBeNull();
  });

  it("sends senderId as a query param and parses senderId", async () => {
    const row1 = { ...OPT_IN_DICT, sender_id: "3f6c1b2e-5a4d-4e8f-9b7a-2c1d0e9f8a71" };
    vi.mocked(fetch)
      .mockResolvedValueOnce(ok(row1))
      .mockResolvedValueOnce(ok({ ...OPT_OUT_DICT, sender_id: "inkbox" }))
      .mockResolvedValueOnce(ok({ ...OPT_OUT_DICT, sender_id: "inkbox" }))
      .mockResolvedValueOnce(ok([row1]));
    const http = new HttpTransport("k", BASE);
    const resource = new SmsOptInsResource(http);

    const row = await resource.optIn("+15551234567", { senderId: "3f6c1b2e-5a4d-4e8f-9b7a-2c1d0e9f8a71" });
    await resource.optOut("+15551234567", { senderId: "inkbox" });
    await resource.get("+15551234567", { senderId: "inkbox" });
    const rows = await resource.list({ senderId: "3f6c1b2e-5a4d-4e8f-9b7a-2c1d0e9f8a71" });

    const urls = vi.mocked(fetch).mock.calls.map((call) => call[0] as string);
    expect(urls[0]).toContain("/sms-opt-ins/+15551234567/opt-in?sender_id=3f6c1b2e-5a4d-4e8f-9b7a-2c1d0e9f8a71");
    expect(urls[1]).toContain("/sms-opt-ins/+15551234567/opt-out?sender_id=inkbox");
    expect(urls[2]).toContain("/sms-opt-ins/+15551234567?sender_id=inkbox");
    expect(urls[3]).toContain("sender_id=3f6c1b2e-5a4d-4e8f-9b7a-2c1d0e9f8a71");
    expect(row.senderId).toBe("3f6c1b2e-5a4d-4e8f-9b7a-2c1d0e9f8a71");
    expect(rows[0].senderId).toBe("3f6c1b2e-5a4d-4e8f-9b7a-2c1d0e9f8a71");
  });

  it("omits senderId when not given", async () => {
    vi.mocked(fetch).mockResolvedValue(ok(OPT_IN_DICT));
    const http = new HttpTransport("k", BASE);

    const row = await new SmsOptInsResource(http).optIn("+15551234567");

    expect(vi.mocked(fetch).mock.calls[0][0] as string).not.toContain("sender_id");
    expect(row.senderId).toBeNull();
  });
});
