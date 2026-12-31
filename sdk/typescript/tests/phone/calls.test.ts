// sdk/typescript/tests/phone/calls.test.ts
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { CallsResource } from "../../src/phone/resources/calls.js";
import {
  CallMode,
  CallOrigin,
  HostedAgentAuthorityMode,
  OnScreener,
  OnVoicemail,
  VoicemailDetection,
} from "../../src/phone/types.js";
import { HttpTransport, InkboxAPIError } from "../../src/_http.js";
import {
  RAW_PHONE_CALL,
  RAW_PHONE_CALL_BLOCKED,
  RAW_PHONE_CALL_WITH_RATE_LIMIT,
  RAW_PHONE_TRANSCRIPT,
  RAW_POST_CALL_ACTION_ITEM,
  RAW_POST_CALL_ACTION_ITEM_2,
} from "../sampleData.js";

function mockHttp() {
  return {
    get: vi.fn(),
    post: vi.fn(),
    patch: vi.fn(),
    delete: vi.fn(),
  } as unknown as HttpTransport;
}

const IDENTITY_ID = "eeee5555-0000-0000-0000-000000000001";
const CALL_ID = "bbbb2222-0000-0000-0000-000000000001";

describe("CallsResource.list", () => {
  it("uses default limit and offset with no identity scope", async () => {
    const http = mockHttp();
    vi.mocked(http.get).mockResolvedValue([RAW_PHONE_CALL]);
    const res = new CallsResource(http);

    const calls = await res.list();

    expect(http.get).toHaveBeenCalledWith("/calls", { limit: 50, offset: 0 });
    expect(calls).toHaveLength(1);
    expect(calls[0].direction).toBe("outbound");
  });

  it("scopes by agentIdentityId when provided", async () => {
    const http = mockHttp();
    vi.mocked(http.get).mockResolvedValue([]);
    const res = new CallsResource(http);

    await res.list({ agentIdentityId: IDENTITY_ID, limit: 10, offset: 20 });

    expect(http.get).toHaveBeenCalledWith("/calls", {
      limit: 10,
      offset: 20,
      agent_identity_id: IDENTITY_ID,
    });
  });

  it("omits is_blocked when not provided", async () => {
    const http = mockHttp();
    vi.mocked(http.get).mockResolvedValue([]);
    const res = new CallsResource(http);

    await res.list();

    expect(http.get).toHaveBeenCalledWith("/calls", { limit: 50, offset: 0 });
  });

  it("forwards isBlocked=true for the admin-side blocked listing", async () => {
    const http = mockHttp();
    vi.mocked(http.get).mockResolvedValue([RAW_PHONE_CALL_BLOCKED]);
    const res = new CallsResource(http);

    const calls = await res.list({ isBlocked: true });

    expect(http.get).toHaveBeenCalledWith("/calls", {
      limit: 50,
      offset: 0,
      is_blocked: true,
    });
    expect(calls[0].isBlocked).toBe(true);
  });

  it("forwards isBlocked=false to narrow admin/JWT view to non-blocked rows", async () => {
    const http = mockHttp();
    vi.mocked(http.get).mockResolvedValue([RAW_PHONE_CALL]);
    const res = new CallsResource(http);

    const calls = await res.list({ isBlocked: false });

    expect(http.get).toHaveBeenCalledWith("/calls", {
      limit: 50,
      offset: 0,
      is_blocked: false,
    });
    expect(calls[0].isBlocked).toBe(false);
  });

  it("defaults isBlocked to false when missing from server response (back-compat)", async () => {
    const http = mockHttp();
    // Older server payload without the field — parser must default to false.
    const { is_blocked: _ignored, ...legacyPayload } = RAW_PHONE_CALL;
    void _ignored;
    vi.mocked(http.get).mockResolvedValue([legacyPayload]);
    const res = new CallsResource(http);

    const calls = await res.list();

    expect(calls[0].isBlocked).toBe(false);
  });

  it("defaults origin to dedicated_number when missing (back-compat)", async () => {
    const http = mockHttp();
    const { origin: _ignored, ...legacyPayload } = RAW_PHONE_CALL;
    void _ignored;
    vi.mocked(http.get).mockResolvedValue([legacyPayload]);
    const res = new CallsResource(http);

    const calls = await res.list();

    expect(calls[0].origin).toBe(CallOrigin.DEDICATED_NUMBER);
  });

  it("parses PhoneCall rows to camelCase", async () => {
    const http = mockHttp();
    vi.mocked(http.get).mockResolvedValue([RAW_PHONE_CALL]);
    const res = new CallsResource(http);

    const [call] = await res.list();

    expect(call.localPhoneNumber).toBe("+18335794607");
    expect(call.remotePhoneNumber).toBe("+15551234567");
    expect(call.clientWebsocketUrl).toBe("wss://agent.example.com/ws");
    expect(call.startedAt).toBeInstanceOf(Date);
    expect(call.createdAt).toBeInstanceOf(Date);
  });

  it("passes shared-pool rows through with null localPhoneNumber", async () => {
    const http = mockHttp();
    vi.mocked(http.get).mockResolvedValue([
      { ...RAW_PHONE_CALL, local_phone_number: null, origin: "shared_imessage_number" },
    ]);
    const res = new CallsResource(http);

    const [call] = await res.list();

    expect(call.localPhoneNumber).toBeNull();
    expect(call.origin).toBe(CallOrigin.SHARED_IMESSAGE_NUMBER);
  });
});

describe("CallsResource.get", () => {
  it("fetches by ID", async () => {
    const http = mockHttp();
    vi.mocked(http.get).mockResolvedValue(RAW_PHONE_CALL);
    const res = new CallsResource(http);

    const call = await res.get(CALL_ID);

    expect(http.get).toHaveBeenCalledWith(`/calls/${CALL_ID}`);
    expect(call.status).toBe("completed");
  });
});

describe("CallsResource.hangup", () => {
  it("posts the hangup and returns the call", async () => {
    const http = mockHttp();
    // Teardown is async at the carrier: the row can come back still live.
    vi.mocked(http.post).mockResolvedValue({
      ...RAW_PHONE_CALL,
      status: "answered",
      hangup_reason: "local",
      ended_at: null,
    });
    const res = new CallsResource(http);

    const call = await res.hangup(CALL_ID);

    expect(http.post).toHaveBeenCalledWith(`/calls/${CALL_ID}/hangup`);
    expect(call.status).toBe("answered");
    expect(call.hangupReason).toBe("local");
    expect(call.endedAt).toBeNull();
  });
});

describe("CallsResource.transcripts", () => {
  it("returns transcript segments for a call", async () => {
    const http = mockHttp();
    vi.mocked(http.get).mockResolvedValue([RAW_PHONE_TRANSCRIPT]);
    const res = new CallsResource(http);

    const transcripts = await res.transcripts(CALL_ID);

    expect(http.get).toHaveBeenCalledWith(`/calls/${CALL_ID}/transcripts`);
    expect(transcripts).toHaveLength(1);
    expect(transcripts[0].text).toBe("Hello, how can I help you?");
    expect(transcripts[0].seq).toBe(0);
  });

  it("returns empty array", async () => {
    const http = mockHttp();
    vi.mocked(http.get).mockResolvedValue([]);
    const res = new CallsResource(http);
    expect(await res.transcripts(CALL_ID)).toEqual([]);
  });
});

describe("CallsResource.toolInvocations", () => {
  it("returns paginated safe Voice AI tool activity", async () => {
    const http = mockHttp();
    vi.mocked(http.get).mockResolvedValue({
      items: [
        {
          id: "dddd4444-0000-0000-0000-000000000001",
          call_id: CALL_ID,
          tool_name: "send_email",
          status: "succeeded",
          result: { status: "sent" },
          started_at: "2026-07-29T01:02:03+00:00",
          completed_at: "2026-07-29T01:02:04+00:00",
          arguments: { to: "jane@example.com", subject: "Hi" },
        },
      ],
      limit: 25,
      offset: 50,
      has_more: true,
    });
    const res = new CallsResource(http);

    const page = await res.toolInvocations(CALL_ID, { limit: 25, offset: 50 });

    expect(http.get).toHaveBeenCalledWith(
      `/calls/${CALL_ID}/tool-invocations`,
      { limit: 25, offset: 50 },
    );
    expect(page.hasMore).toBe(true);
    expect(page.items[0].toolName).toBe("send_email");
    expect(page.items[0].status).toBe("succeeded");
    expect(page.items[0].result).toEqual({ status: "sent" });
    expect(page.items[0].completedAt).toEqual(
      new Date("2026-07-29T01:02:04+00:00"),
    );
    expect(page.items[0].arguments).toEqual({
      to: "jane@example.com",
      subject: "Hi",
    });
  });

  it("uses default pagination", async () => {
    const http = mockHttp();
    vi.mocked(http.get).mockResolvedValue({
      items: [],
      limit: 50,
      offset: 0,
      has_more: false,
    });
    const res = new CallsResource(http);

    const page = await res.toolInvocations(CALL_ID);

    expect(http.get).toHaveBeenCalledWith(
      `/calls/${CALL_ID}/tool-invocations`,
      { limit: 50, offset: 0 },
    );
    expect(page.items).toEqual([]);
  });
});

describe("CallsResource.place", () => {
  it("places call with required fields (defaults origination to dedicated)", async () => {
    const http = mockHttp();
    vi.mocked(http.post).mockResolvedValue(RAW_PHONE_CALL_WITH_RATE_LIMIT);
    const res = new CallsResource(http);

    const call = await res.place({
      fromNumber: "+18335794607",
      toNumber: "+15551234567",
    });

    expect(http.post).toHaveBeenCalledWith("/place-call", {
      from_number: "+18335794607",
      to_number: "+15551234567",
      origination: "dedicated_number",
      mode: "client_websocket",
    });
    expect(call.rateLimit.callsUsed).toBe(5);
  });

  it("sends shared origination with agent_identity_id, no from_number", async () => {
    const http = mockHttp();
    vi.mocked(http.post).mockResolvedValue(RAW_PHONE_CALL_WITH_RATE_LIMIT);
    const res = new CallsResource(http);

    await res.place({
      toNumber: "+15551234567",
      origination: CallOrigin.SHARED_IMESSAGE_NUMBER,
      agentIdentityId: IDENTITY_ID,
    });

    expect(http.post).toHaveBeenCalledWith("/place-call", {
      to_number: "+15551234567",
      origination: "shared_imessage_number",
      mode: "client_websocket",
      agent_identity_id: IDENTITY_ID,
    });
    // The from_number key must not be present at all on shared bodies.
    const [, body] = vi.mocked(http.post).mock.calls[0] as [string, Record<string, unknown>];
    expect(body).not.toHaveProperty("from_number");
  });

  it("includes optional fields when provided", async () => {
    const http = mockHttp();
    vi.mocked(http.post).mockResolvedValue(RAW_PHONE_CALL_WITH_RATE_LIMIT);
    const res = new CallsResource(http);

    await res.place({
      fromNumber: "+18335794607",
      toNumber: "+15551234567",
      clientWebsocketUrl: "wss://agent.example.com/ws",
    });

    const [, body] = vi.mocked(http.post).mock.calls[0] as [string, Record<string, unknown>];
    expect(body["client_websocket_url"]).toBe("wss://agent.example.com/ws");
  });

  it("omits optional fields when not provided", async () => {
    const http = mockHttp();
    vi.mocked(http.post).mockResolvedValue(RAW_PHONE_CALL_WITH_RATE_LIMIT);
    const res = new CallsResource(http);

    await res.place({ fromNumber: "+18335794607", toNumber: "+15551234567" });

    const [, body] = vi.mocked(http.post).mock.calls[0] as [string, Record<string, unknown>];
    expect(body["client_websocket_url"]).toBeUndefined();
    expect(body["agent_identity_id"]).toBeUndefined();
    // reason only rides hosted placements; mode is always on the wire.
    expect(body["reason"]).toBeUndefined();
    expect(body["mode"]).toBe("client_websocket");
    expect(body["hosted_agent_authority_mode"]).toBeUndefined();
    expect(body["voicemail_detection"]).toBeUndefined();
    expect(body["on_voicemail"]).toBeUndefined();
    expect(body["voicemail_message"]).toBeUndefined();
    expect(body["on_screener"]).toBeUndefined();
  });

  it("forwards on_voicemail and voicemail_message when provided", async () => {
    const http = mockHttp();
    vi.mocked(http.post).mockResolvedValue(RAW_PHONE_CALL_WITH_RATE_LIMIT);
    const res = new CallsResource(http);

    await res.place({
      toNumber: "+15551234567",
      mode: CallMode.HOSTED_AGENT,
      reason: "Confirm the appointment.",
      onVoicemail: OnVoicemail.LEAVE_MESSAGE,
      voicemailMessage: "Please call us back.",
    });

    const [, body] = vi.mocked(http.post).mock.calls[0] as [
      string,
      Record<string, unknown>,
    ];
    expect(body["on_voicemail"]).toBe("leave_message");
    expect(body["voicemail_message"]).toBe("Please call us back.");
    expect(body["voicemail_detection"]).toBeUndefined();
  });

  it("forwards on_screener when provided", async () => {
    const http = mockHttp();
    vi.mocked(http.post).mockResolvedValue(RAW_PHONE_CALL_WITH_RATE_LIMIT);
    const res = new CallsResource(http);

    await res.place({
      toNumber: "+15551234567",
      mode: CallMode.HOSTED_AGENT,
      reason: "Confirm the appointment.",
      onVoicemail: OnVoicemail.HANG_UP,
      onScreener: OnScreener.HANG_UP,
    });

    const [, body] = vi.mocked(http.post).mock.calls[0] as [
      string,
      Record<string, unknown>,
    ];
    expect(body["on_screener"]).toBe("hang_up");
    expect(body["on_voicemail"]).toBe("hang_up");
  });

  it("forwards on_voicemail alone without a message", async () => {
    const http = mockHttp();
    vi.mocked(http.post).mockResolvedValue(RAW_PHONE_CALL_WITH_RATE_LIMIT);
    const res = new CallsResource(http);

    await res.place({ toNumber: "+15551234567", onVoicemail: OnVoicemail.IGNORE });

    const [, body] = vi.mocked(http.post).mock.calls[0] as [
      string,
      Record<string, unknown>,
    ];
    expect(body["on_voicemail"]).toBe("ignore");
    expect(body["voicemail_message"]).toBeUndefined();
  });

  it("forwards voicemail detection only when provided", async () => {
    const http = mockHttp();
    vi.mocked(http.post).mockResolvedValue(RAW_PHONE_CALL_WITH_RATE_LIMIT);
    const res = new CallsResource(http);

    await res.place({
      toNumber: "+15551234567",
      voicemailDetection: VoicemailDetection.DISABLED,
    });

    const [, body] = vi.mocked(http.post).mock.calls[0] as [
      string,
      Record<string, unknown>,
    ];
    expect(body["voicemail_detection"]).toBe("disabled");
  });

  it("parses the response including origin and rateLimit", async () => {
    const http = mockHttp();
    vi.mocked(http.post).mockResolvedValue({
      ...RAW_PHONE_CALL_WITH_RATE_LIMIT,
      local_phone_number: null,
      origin: "shared_imessage_number",
    });
    const res = new CallsResource(http);

    const call = await res.place({
      toNumber: "+15551234567",
      origination: CallOrigin.SHARED_IMESSAGE_NUMBER,
      agentIdentityId: IDENTITY_ID,
    });

    expect(call.origin).toBe(CallOrigin.SHARED_IMESSAGE_NUMBER);
    expect(call.localPhoneNumber).toBeNull();
    expect(call.rateLimit).toEqual({
      callsUsed: 5,
      callsRemaining: 95,
      callsLimit: 100,
      minutesUsed: 12.5,
      minutesRemaining: 987.5,
      minutesLimit: 1000,
    });
  });
});

describe("CallsResource.place hosted_agent mode", () => {
  it("omits authority so the server inherits the saved default", async () => {
    const http = mockHttp();
    vi.mocked(http.post).mockResolvedValue({
      ...RAW_PHONE_CALL_WITH_RATE_LIMIT,
      mode: "hosted_agent",
      reason: "Book a cleaning next week, mornings preferred",
      hosted_agent_authority_mode: "yolo",
    });
    const res = new CallsResource(http);

    const call = await res.place({
      toNumber: "+15551234567",
      fromNumber: "+18335794607",
      mode: CallMode.HOSTED_AGENT,
      reason: "Book a cleaning next week, mornings preferred",
    });

    expect(http.post).toHaveBeenCalledWith("/place-call", {
      to_number: "+15551234567",
      origination: "dedicated_number",
      mode: "hosted_agent",
      from_number: "+18335794607",
      reason: "Book a cleaning next week, mornings preferred",
    });
    expect(call.mode).toBe("hosted_agent");
    expect(call.reason).toBe("Book a cleaning next week, mornings preferred");
    expect(call.hostedAgentAuthorityMode).toBe(HostedAgentAuthorityMode.YOLO);
  });

  it.each([
    HostedAgentAuthorityMode.CONTACT_SCOPED,
    HostedAgentAuthorityMode.YOLO,
  ])("forwards explicit %s authority on a hosted-agent call", async (authorityMode) => {
    const http = mockHttp();
    vi.mocked(http.post).mockResolvedValue({
      ...RAW_PHONE_CALL_WITH_RATE_LIMIT,
      mode: "hosted_agent",
      hosted_agent_authority_mode: authorityMode,
    });
    const res = new CallsResource(http);

    const call = await res.place({
      toNumber: "+15551234567",
      fromNumber: "+18335794607",
      mode: CallMode.HOSTED_AGENT,
      hostedAgentAuthorityMode: authorityMode,
      reason: "Coordinate the appointment",
    });

    const [, body] = vi.mocked(http.post).mock.calls[0] as [
      string,
      Record<string, unknown>,
    ];
    expect(body["hosted_agent_authority_mode"]).toBe(authorityMode);
    expect(call.hostedAgentAuthorityMode).toBe(authorityMode);
  });

  it("forwards a hosted_agent call with ws-url instead of client-gating (server 422s)", async () => {
    const http = mockHttp();
    vi.mocked(http.post).mockResolvedValue(RAW_PHONE_CALL_WITH_RATE_LIMIT);
    const res = new CallsResource(http);

    await res.place({
      toNumber: "+15551234567",
      clientWebsocketUrl: "wss://agent.example.com/ws",
      mode: CallMode.HOSTED_AGENT,
      reason: "Confirm the appointment",
    });

    const [, body] = vi.mocked(http.post).mock.calls[0] as [string, Record<string, unknown>];
    expect(body["client_websocket_url"]).toBe("wss://agent.example.com/ws");
    expect(body["mode"]).toBe("hosted_agent");
  });

  it("defaults mode to client_websocket when missing from response (back-compat)", async () => {
    const http = mockHttp();
    const { mode: _m, reason: _r, ...legacy } = RAW_PHONE_CALL_WITH_RATE_LIMIT as Record<string, unknown> & { mode?: unknown; reason?: unknown };
    void _m; void _r;
    vi.mocked(http.post).mockResolvedValue(legacy);
    const res = new CallsResource(http);

    const call = await res.place({ toNumber: "+15551234567", fromNumber: "+18335794607" });

    expect(call.mode).toBe(CallMode.CLIENT_WEBSOCKET);
    expect(call.reason).toBeNull();
    expect(call.hostedAgentAuthorityMode).toBe(
      HostedAgentAuthorityMode.CONTACT_SCOPED,
    );
  });
});

describe("PhoneCall.postCallActionItems (inline on the call resource)", () => {
  it("exposes slim, seq-ascending open actions when present", async () => {
    const http = mockHttp();
    vi.mocked(http.get).mockResolvedValue({
      ...RAW_PHONE_CALL,
      post_call_action_items: [RAW_POST_CALL_ACTION_ITEM, RAW_POST_CALL_ACTION_ITEM_2],
    });
    const res = new CallsResource(http);

    const call = await res.get(CALL_ID);

    expect(call.postCallActionItems).toHaveLength(2);
    expect(call.postCallActionItems[0].seq).toBe(1);
    expect(call.postCallActionItems[0].action).toBe("Book cleaning Tue 9:30am");
    expect(call.postCallActionItems[0].status).toBe("open");
    expect(call.postCallActionItems[0].details).toBe(
      "Dr. Chen's office confirmed availability.",
    );
    expect(call.postCallActionItems[1].details).toBeNull();
    // Slim shape: no call/identity/timestamp fields leak through.
    expect("callId" in call.postCallActionItems[0]).toBe(false);
    expect("createdAt" in call.postCallActionItems[0]).toBe(false);
  });

  it("defaults to an empty array when the key is absent", async () => {
    const http = mockHttp();
    // RAW_PHONE_CALL carries no post_call_action_items key.
    vi.mocked(http.get).mockResolvedValue(RAW_PHONE_CALL);
    const res = new CallsResource(http);

    const call = await res.get(CALL_ID);

    expect(call.postCallActionItems).toEqual([]);
  });
});

describe("CallsResource.place API errors", () => {
  // Exercise the real transport so status/detail propagation is covered.
  beforeEach(() => {
    vi.stubGlobal("fetch", vi.fn());
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  function makeErrorResponse(status: number, body: unknown) {
    return {
      ok: false,
      status,
      statusText: "Error",
      headers: {
        get() { return null; },
        getSetCookie() { return []; },
      } as unknown as Headers,
      json: () => Promise.resolve(body),
    } as Response;
  }

  function makeResource() {
    return new CallsResource(new HttpTransport("test-key", "https://inkbox.ai/api/v1"));
  }

  it("surfaces 409 no_shared_connection as InkboxAPIError with detail preserved", async () => {
    vi.mocked(fetch).mockResolvedValue(
      makeErrorResponse(409, {
        detail: {
          error: "no_shared_connection",
          message: "No active shared connection to this recipient",
        },
      }),
    );
    const res = makeResource();

    try {
      await res.place({
        toNumber: "+15551234567",
        origination: CallOrigin.SHARED_IMESSAGE_NUMBER,
        agentIdentityId: IDENTITY_ID,
      });
      throw new Error("should have thrown");
    } catch (err) {
      expect(err).toBeInstanceOf(InkboxAPIError);
      expect((err as InkboxAPIError).statusCode).toBe(409);
      const detail = (err as InkboxAPIError).detail as Record<string, unknown>;
      expect(detail.error).toBe("no_shared_connection");
      expect(detail.message).toBe("No active shared connection to this recipient");
    }
  });

  it("surfaces 422 validation errors as InkboxAPIError with detail preserved", async () => {
    vi.mocked(fetch).mockResolvedValue(
      makeErrorResponse(422, {
        detail: "from_number is required for dedicated_number origination",
      }),
    );
    const res = makeResource();

    try {
      await res.place({ toNumber: "+15551234567" });
      throw new Error("should have thrown");
    } catch (err) {
      expect(err).toBeInstanceOf(InkboxAPIError);
      expect((err as InkboxAPIError).statusCode).toBe(422);
      expect((err as InkboxAPIError).detail).toBe(
        "from_number is required for dedicated_number origination",
      );
    }
  });
});

describe("CallsResource.transfer", () => {
  const CONNECTION = {
    id: "22222222-2222-4222-8222-000000000002",
    kind: "handoff",
    trigger: "agent_tool",
    status: "requested",
    target_type: "phone",
    target: "+14155550123",
    requested_at: "2026-12-28T12:00:00Z",
  };

  it("posts a number with its idempotency key and returns the connection", async () => {
    const http = mockHttp();
    vi.mocked(http.post).mockResolvedValue(CONNECTION);
    const connection = await new CallsResource(http).transfer(CALL_ID, {
      toNumber: "+14155550123",
      idempotencyKey: "retry-1",
    });
    expect(http.post).toHaveBeenCalledWith(
      `/calls/${CALL_ID}/transfer`,
      { to_number: "+14155550123" },
      { headers: { "Idempotency-Key": "retry-1" } },
    );
    expect(connection).toMatchObject({ status: "requested", target: "+14155550123" });
  });

  it("posts a contact without a key", async () => {
    const http = mockHttp();
    vi.mocked(http.post).mockResolvedValue(CONNECTION);
    await new CallsResource(http).transfer(CALL_ID, { contactId: CALL_ID });
    expect(http.post).toHaveBeenCalledWith(
      `/calls/${CALL_ID}/transfer`, { contact_id: CALL_ID }, undefined,
    );
  });

  it("requires exactly one destination", async () => {
    const http = mockHttp();
    const calls = new CallsResource(http);
    await expect(calls.transfer(CALL_ID, {})).rejects.toThrow("exactly one");
    await expect(
      calls.transfer(CALL_ID, { toNumber: "+14155550123", contactId: CALL_ID }),
    ).rejects.toThrow("exactly one");
    expect(http.post).not.toHaveBeenCalled();
  });
});

describe("CallsResource surface (identity-centered, v1.0.0)", () => {
  it("exposes the identity-centered call operations", () => {
    const methods = Object.getOwnPropertyNames(CallsResource.prototype)
      .filter((n) => n !== "constructor")
      .sort();
    expect(methods).toEqual([
      "get",
      "hangup",
      "list",
      "place",
      "toolInvocations",
      "transcripts",
      "transfer",
    ]);
  });
});

it("keeps external tool provenance, unknown outcomes, and unavailable payloads", async () => {
  const http = mockHttp();
  vi.mocked(http.get).mockResolvedValue({ items: [{ id: CALL_ID, call_id: CALL_ID, tool_name: "search", status: "unknown",
    source: "external_mcp", connection_id: CALL_ID, server_url: "https://mcp.example.com/mcp", started_at: null,
    completed_at: null, observed_at: "2026-10-30T00:00:00Z", result: null, arguments_available: false, result_available: false }],
    limit: 50, offset: 0, has_more: false, incomplete: true });
  const page = await new CallsResource(http).toolInvocations(CALL_ID);
  expect(page.incomplete).toBe(true);
  expect(page.items[0]).toMatchObject({ source: "external_mcp", status: "unknown", startedAt: null,
    serverUrl: "https://mcp.example.com/mcp", argumentsAvailable: false, resultAvailable: false,
    observedAt: new Date("2026-10-30T00:00:00Z") });
  expect(page.items[0].arguments).toBeNull();
});


describe("outbound greeting wait", () => {
  it.each([0, 4.5, 60])("preserves %s seconds in request only", async (timeout) => {
    const http = mockHttp();
    vi.mocked(http.post).mockResolvedValue({ ...RAW_PHONE_CALL_WITH_RATE_LIMIT,
      outbound_greeting_wait_seconds: timeout });
    const result = await new CallsResource(http).place({ toNumber: "+15551234567",
      mode: CallMode.HOSTED_AGENT, reason: "Confirm an appointment.", outboundGreetingWaitSeconds: timeout });
    expect(vi.mocked(http.post).mock.calls[0][1]).toHaveProperty("outbound_greeting_wait_seconds", timeout);
    expect(result).not.toHaveProperty("outboundGreetingWaitSeconds");
  });
  it.each([undefined, null])("does not expose a response override: %s", async (timeout) => {
    const http = mockHttp();
    vi.mocked(http.post).mockResolvedValue({ ...RAW_PHONE_CALL_WITH_RATE_LIMIT,
      outbound_greeting_wait_seconds: timeout });
    const result = await new CallsResource(http).place({ toNumber: "+15551234567" });
    expect(vi.mocked(http.post).mock.calls[0][1]).not.toHaveProperty("outbound_greeting_wait_seconds");
    expect(result).not.toHaveProperty("outboundGreetingWaitSeconds");
  });
});


it.each([NaN, Infinity, -Infinity])("rejects non-finite opening timeout %s before HTTP", async (timeout) => {
  const http = mockHttp();
  await expect(new CallsResource(http).place({ toNumber: "+15551234567", mode: CallMode.HOSTED_AGENT,
    reason: "Confirm an appointment.", outboundGreetingWaitSeconds: timeout })).rejects.toThrow(RangeError);
  expect(http.post).not.toHaveBeenCalled();
});


describe("caller ID", () => {
  it("sends the caller ID and parses it back", async () => {
    const http = mockHttp();
    vi.mocked(http.post).mockResolvedValue({ ...RAW_PHONE_CALL_WITH_RATE_LIMIT,
      caller_id: "+14155550102" });
    const result = await new CallsResource(http).place({ toNumber: "+15551234567",
      fromNumber: "+18335794607", callerId: "+14155550102" });
    expect(vi.mocked(http.post).mock.calls[0]).toStrictEqual(["/place-call", {
      to_number: "+15551234567",
      origination: "dedicated_number",
      mode: "client_websocket",
      from_number: "+18335794607",
      caller_id: "+14155550102",
    }]);
    expect(result.callerId).toBe("+14155550102");
    // The line the call ran on is unchanged.
    expect(result.localPhoneNumber).toBe("+18335794607");
  });
  it("keeps an omitted caller ID off the wire", async () => {
    const http = mockHttp();
    vi.mocked(http.post).mockResolvedValue(RAW_PHONE_CALL_WITH_RATE_LIMIT);
    await new CallsResource(http).place({ toNumber: "+15551234567", fromNumber: "+18335794607" });
    expect(vi.mocked(http.post).mock.calls[0][1]).not.toHaveProperty("caller_id");
  });
  it.each([undefined, null])("reads a call with caller_id %s as null", async (value) => {
    const http = mockHttp();
    vi.mocked(http.get).mockResolvedValue({ ...RAW_PHONE_CALL, caller_id: value });
    const call = await new CallsResource(http).get(CALL_ID);
    expect(call.callerId).toBeNull();
  });
});
