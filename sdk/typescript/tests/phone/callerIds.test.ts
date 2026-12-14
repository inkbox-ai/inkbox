// sdk/typescript/tests/phone/callerIds.test.ts
import { describe, it, expect, vi } from "vitest";
import { CallerIdsResource } from "../../src/phone/resources/callerIds.js";
import { CallerIdStatus } from "../../src/phone/types.js";
import type { HttpTransport } from "../../src/_http.js";
import { Inkbox } from "../../src/inkbox.js";

function mockHttp() {
  return {
    get: vi.fn(),
    post: vi.fn(),
    put: vi.fn(),
    patch: vi.fn(),
    delete: vi.fn(),
  } as unknown as HttpTransport;
}

const CALLER_ID_ID = "aaaa1111-0000-0000-0000-000000000030";

const RAW_PENDING = {
  id: CALLER_ID_ID,
  phone_number: "+14155550102",
  status: "pending",
  verified_at: null,
  code_expires_at: "2026-12-14T12:10:00Z",
  created_at: "2026-12-14T12:00:00Z",
  updated_at: "2026-12-14T12:00:00Z",
};

const RAW_VERIFIED = {
  ...RAW_PENDING,
  status: "verified",
  verified_at: "2026-12-14T12:02:00Z",
  code_expires_at: null,
  updated_at: "2026-12-14T12:02:00Z",
};

describe("CallerIdsResource", () => {
  it("create sends the number and returns the pending caller ID", async () => {
    const http = mockHttp();
    vi.mocked(http.post).mockResolvedValue(RAW_PENDING);

    const callerId = await new CallerIdsResource(http).create("+14155550102");

    expect(vi.mocked(http.post).mock.calls[0]).toStrictEqual([
      "/caller-ids",
      { phone_number: "+14155550102" },
    ]);
    expect(callerId).toStrictEqual({
      id: CALLER_ID_ID,
      phoneNumber: "+14155550102",
      status: CallerIdStatus.PENDING,
      verifiedAt: null,
      codeExpiresAt: new Date("2026-12-14T12:10:00Z"),
      createdAt: new Date("2026-12-14T12:00:00Z"),
      updatedAt: new Date("2026-12-14T12:00:00Z"),
    });
  });

  it("list returns the caller IDs and the plan limit", async () => {
    const http = mockHttp();
    vi.mocked(http.get).mockResolvedValue({
      caller_ids: [RAW_VERIFIED, { ...RAW_PENDING, code_expires_at: null }],
      limit: 10,
    });

    const listing = await new CallerIdsResource(http).list();

    expect(vi.mocked(http.get).mock.calls[0]).toStrictEqual(["/caller-ids"]);
    expect(listing.limit).toBe(10);
    expect(listing.callerIds.map((c) => c.status)).toStrictEqual([
      CallerIdStatus.VERIFIED,
      CallerIdStatus.PENDING,
    ]);
    expect(listing.callerIds[0].verifiedAt).toBeInstanceOf(Date);
  });

  it("list is empty on a plan without caller IDs", async () => {
    const http = mockHttp();
    vi.mocked(http.get).mockResolvedValue({ caller_ids: [], limit: 0 });

    const listing = await new CallerIdsResource(http).list();

    expect(listing).toStrictEqual({ callerIds: [], limit: 0 });
  });

  it("get fetches one caller ID by id", async () => {
    const http = mockHttp();
    vi.mocked(http.get).mockResolvedValue(RAW_VERIFIED);

    const callerId = await new CallerIdsResource(http).get(CALLER_ID_ID);

    expect(vi.mocked(http.get).mock.calls[0]).toStrictEqual([
      `/caller-ids/${CALLER_ID_ID}`,
    ]);
    expect(callerId.status).toBe(CallerIdStatus.VERIFIED);
  });

  it("verify sends the code as a string", async () => {
    const http = mockHttp();
    vi.mocked(http.post).mockResolvedValue(RAW_VERIFIED);

    const callerId = await new CallerIdsResource(http).verify(CALLER_ID_ID, "012345");

    expect(vi.mocked(http.post).mock.calls[0]).toStrictEqual([
      `/caller-ids/${CALLER_ID_ID}/verify`,
      { code: "012345" },
    ]);
    expect(callerId.status).toBe(CallerIdStatus.VERIFIED);
    expect(callerId.codeExpiresAt).toBeNull();
  });

  it("delete resolves with nothing", async () => {
    const http = mockHttp();
    vi.mocked(http.delete).mockResolvedValue(undefined);

    await expect(new CallerIdsResource(http).delete(CALLER_ID_ID)).resolves.toBeUndefined();

    expect(vi.mocked(http.delete).mock.calls[0]).toStrictEqual([
      `/caller-ids/${CALLER_ID_ID}`,
    ]);
  });

  it("reads absent optional timestamps as null", async () => {
    const http = mockHttp();
    const { verified_at: _verified, code_expires_at: _expires, ...slim } = RAW_PENDING;
    vi.mocked(http.get).mockResolvedValue(slim);

    const callerId = await new CallerIdsResource(http).get(CALLER_ID_ID);

    expect(callerId.verifiedAt).toBeNull();
    expect(callerId.codeExpiresAt).toBeNull();
  });
});

describe("Inkbox.callerIds", () => {
  it("exposes the caller IDs resource", () => {
    const inkbox = new Inkbox({ apiKey: "sk-test" });

    expect(inkbox.callerIds).toBeInstanceOf(CallerIdsResource);
  });
});
