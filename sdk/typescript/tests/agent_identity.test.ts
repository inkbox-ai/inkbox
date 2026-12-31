// sdk/typescript/tests/agent_identity.test.ts
import { describe, it, expect, vi } from "vitest";
import { AgentIdentity } from "../src/agent_identity.js";
import { A2AClient } from "../src/a2a/client.js";
import {
  CallMode,
  CallOrigin,
  HostedAgentAuthorityMode,
  IncomingCallAction,
  OnScreener,
  OnVoicemail,
  VoicemailDetection,
} from "../src/phone/types.js";
import { InkboxError } from "../src/_http.js";
import type { Inkbox } from "../src/inkbox.js";
import type { _AgentIdentityData } from "../src/identities/types.js";
import { TLSMode, TunnelStatus } from "../src/tunnels/types.js";
import {
  RAW_IDENTITY_DETAIL,
  RAW_IDENTITY_MAILBOX,
  RAW_IDENTITY_PHONE,
  RAW_IDENTITY_IMESSAGE_NUMBER,
  RAW_IDENTITY,
  RAW_MAILBOX,
  RAW_MESSAGE,
  RAW_MESSAGE_DETAIL,
  RAW_THREAD_DETAIL,
  RAW_PHONE_CALL_WITH_RATE_LIMIT,
  RAW_PHONE_CALL,
  RAW_PHONE_TRANSCRIPT,
} from "./sampleData.js";

const PARSED_MAILBOX = {
  id: RAW_IDENTITY_MAILBOX.id,
  emailAddress: RAW_IDENTITY_MAILBOX.email_address,
  displayName: RAW_IDENTITY_MAILBOX.display_name,
  createdAt: RAW_IDENTITY_MAILBOX.created_at,
  updatedAt: RAW_IDENTITY_MAILBOX.updated_at,
};

const PARSED_PHONE = {
  id: RAW_IDENTITY_PHONE.id,
  number: RAW_IDENTITY_PHONE.number,
  type: RAW_IDENTITY_PHONE.type,
  status: RAW_IDENTITY_PHONE.status,
  incomingCallAction: RAW_IDENTITY_PHONE.incoming_call_action,
  clientWebsocketUrl: RAW_IDENTITY_PHONE.client_websocket_url,
  createdAt: RAW_IDENTITY_PHONE.created_at,
  updatedAt: RAW_IDENTITY_PHONE.updated_at,
};

const PARSED_IMESSAGE_NUMBER = {
  id: RAW_IDENTITY_IMESSAGE_NUMBER.id,
  number: RAW_IDENTITY_IMESSAGE_NUMBER.number,
  type: RAW_IDENTITY_IMESSAGE_NUMBER.type,
};

function makeData(overrides: Partial<_AgentIdentityData> = {}): _AgentIdentityData {
  return {
    id: RAW_IDENTITY_DETAIL.id,
    organizationId: RAW_IDENTITY_DETAIL.organization_id,
    agentHandle: RAW_IDENTITY_DETAIL.agent_handle,
    emailAddress: RAW_IDENTITY_DETAIL.email_address,
    createdAt: RAW_IDENTITY_DETAIL.created_at,
    updatedAt: RAW_IDENTITY_DETAIL.updated_at,
    mailbox: PARSED_MAILBOX,
    phoneNumber: PARSED_PHONE,
    imessageNumber: PARSED_IMESSAGE_NUMBER,
    ...overrides,
  };
}

function mockInkbox() {
  return {
    _mailboxes: {},
    _messages: {
      send: vi.fn(),
      forward: vi.fn(),
      list: vi.fn(),
      markRead: vi.fn(),
      markUnread: vi.fn(),
      get: vi.fn(),
    },
    _threads: { get: vi.fn() },
    _numbers: { provision: vi.fn() },
    _calls: {
      place: vi.fn(),
      list: vi.fn(),
      transcripts: vi.fn(),
      toolInvocations: vi.fn(),
    },
    _incomingCallAction: { get: vi.fn(), set: vi.fn() },
    _hostedAgent: {
      getConfig: vi.fn(),
      setConfig: vi.fn(),
      setAuthorityMode: vi.fn(),
    },
    _texts: { send: vi.fn(), update: vi.fn(), updateConversation: vi.fn() },
    _a2a: {
      updateContext: vi.fn(),
      updateSettings: vi.fn(),
      humanContacts: vi.fn(),
      requestHumanContact: vi.fn(),
      removeHumanContact: vi.fn(),
    },
    _idsResource: {
      get: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
      assignMailbox: vi.fn(),
      unlinkMailbox: vi.fn(),
      releasePhoneNumber: vi.fn(),
    },
  } as unknown as Inkbox;
}

describe("AgentIdentity properties", () => {
  it("exposes agentHandle, id, emailAddress", () => {
    const identity = new AgentIdentity(makeData(), mockInkbox());
    expect(identity.agentHandle).toBe("sales-agent");
    expect(identity.id).toBe(RAW_IDENTITY_DETAIL.id);
    expect(identity.emailAddress).toBe("sales-agent@inkboxmail.com");
  });

  it("exposes mailbox and phoneNumber", () => {
    const identity = new AgentIdentity(makeData(), mockInkbox());
    expect(identity.mailbox).toEqual(PARSED_MAILBOX);
    expect(identity.phoneNumber).toEqual(PARSED_PHONE);
    expect(identity.imessageNumber).toEqual(PARSED_IMESSAGE_NUMBER);
  });

  it("returns null for missing channels", () => {
    const identity = new AgentIdentity(
      makeData({ mailbox: null, phoneNumber: null, imessageNumber: null }),
      mockInkbox(),
    );
    expect(identity.mailbox).toBeNull();
    expect(identity.phoneNumber).toBeNull();
    expect(identity.imessageNumber).toBeNull();
  });
});

describe("AgentIdentity A2A client", () => {
  it("inherits the parent Inkbox request timeout", async () => {
    const ink = {
      ...mockInkbox(),
      _apiKey: "ApiKey_secret",
      _baseUrl: "https://inkbox.ai",
      _timeoutMs: 7_250,
      _rootApiHttp: { responseObserver: vi.fn() },
      whoami: vi.fn().mockResolvedValue({
        authType: "api_key",
        authSubtype: "api_key.agent_scoped.claimed",
        scope: `agent_identity:${RAW_IDENTITY_DETAIL.id}`,
      }),
    } as unknown as Inkbox;
    const identity = new AgentIdentity(makeData(), ink);

    const client = await identity.a2aClient();

    expect(
      (client as unknown as { requestTimeoutMs: number }).requestTimeoutMs,
    ).toBe(7_250);
  });

  function inkboxAs(authSubtype: string, scope: string): Inkbox {
    return {
      ...mockInkbox(),
      _apiKey: "ApiKey_secret",
      _baseUrl: "https://inkbox.ai",
      _timeoutMs: 30_000,
      _rootApiHttp: { responseObserver: undefined },
      whoami: vi.fn().mockResolvedValue({ authType: "api_key", authSubtype, scope }),
    } as unknown as Inkbox;
  }

  it("accepts an unclaimed agent key", async () => {
    const identity = new AgentIdentity(
      makeData(),
      inkboxAs(
        "api_key.agent_scoped.unclaimed",
        `agent_identity:${RAW_IDENTITY_DETAIL.id}`,
      ),
    );

    await expect(identity.a2aClient()).resolves.toBeInstanceOf(A2AClient);
  });

  it.each([
    ["api_key.admin_scoped", "organization:org-1"],
    ["api_key.agent_scoped.claimed", "agent_identity:another-identity"],
  ])("rejects a %s key scoped to %s", async (authSubtype, scope) => {
    const identity = new AgentIdentity(makeData(), inkboxAs(authSubtype, scope));

    await expect(identity.a2aClient()).rejects.toThrow(
      "this identity's agent-scoped API key",
    );
  });
});

describe("AgentIdentity A2A settings", () => {
  it("sends accept_unclaimed_callers with the exact wire name", async () => {
    const ink = mockInkbox();
    vi.mocked(ink._a2a.updateSettings).mockResolvedValue(undefined as never);
    const identity = new AgentIdentity(makeData(), ink);

    await identity.a2aSetAcceptUnclaimedCallers(true);

    expect(ink._a2a.updateSettings).toHaveBeenCalledWith(
      "sales-agent",
      { accept_unclaimed_callers: true },
    );
  });
});

describe("AgentIdentity A2A human contacts", () => {
  it("delegates list, request, and remove with exact arguments", async () => {
    const ink = mockInkbox();
    const contact = {
      id: "33333333-3333-3333-3333-333333333333",
      agentHandle: "sales-agent",
      userId: "user_123",
      status: "pending",
      email: null,
      createdAt: "2026-08-01T00:00:00Z",
      approvedAt: null,
    };
    vi.mocked(ink._a2a.humanContacts).mockResolvedValue([contact]);
    vi.mocked(ink._a2a.requestHumanContact).mockResolvedValue(contact);
    vi.mocked(ink._a2a.removeHumanContact).mockResolvedValue(undefined);
    const identity = new AgentIdentity(makeData(), ink);

    await expect(identity.a2aListHumanContacts()).resolves.toEqual([contact]);
    await expect(identity.a2aRequestHumanContact("user_123")).resolves.toBe(
      contact,
    );
    await identity.a2aRemoveHumanContact(contact.id);

    expect(ink._a2a.humanContacts).toHaveBeenCalledWith("sales-agent");
    expect(ink._a2a.requestHumanContact).toHaveBeenCalledWith(
      "sales-agent",
      "user_123",
    );
    expect(ink._a2a.removeHumanContact).toHaveBeenCalledWith(
      "sales-agent",
      contact.id,
    );
  });
});

describe("AgentIdentity A2A contexts", () => {
  it("delegates participant context renames", async () => {
    const ink = mockInkbox();
    vi.mocked(ink._a2a.updateContext).mockResolvedValue(undefined as never);
    const identity = new AgentIdentity(makeData(), ink);

    await identity.a2aUpdateContext("context-1", {
      name: "Analyse Überprüfung",
    });

    expect(ink._a2a.updateContext).toHaveBeenCalledWith(
      "sales-agent",
      "context-1",
      { name: "Analyse Überprüfung" },
    );
  });
});

describe("AgentIdentity channel management", () => {
  it("provisionPhoneNumber provisions and links", async () => {
    const ink = mockInkbox();
    vi.mocked(ink._numbers.provision).mockResolvedValue(undefined as never);
    vi.mocked(ink._idsResource.get).mockResolvedValue(makeData());
    const identity = new AgentIdentity(makeData({ phoneNumber: null }), ink);

    const phone = await identity.provisionPhoneNumber({ type: "local" });

    expect(ink._numbers.provision).toHaveBeenCalledWith({
      agentHandle: "sales-agent",
      type: "local",
    });
    expect(phone).toEqual(PARSED_PHONE);
  });

  it("provisionPhoneNumber forwards country and province", async () => {
    const ink = mockInkbox();
    vi.mocked(ink._numbers.provision).mockResolvedValue(undefined as never);
    vi.mocked(ink._idsResource.get).mockResolvedValue(makeData());
    const identity = new AgentIdentity(makeData({ phoneNumber: null }), ink);

    await identity.provisionPhoneNumber({ state: "ON", country: "CA" });

    expect(ink._numbers.provision).toHaveBeenCalledWith({
      agentHandle: "sales-agent",
      state: "ON",
      country: "CA",
    });
  });

  it("provisionPhoneNumber forwards areaCode", async () => {
    const ink = mockInkbox();
    vi.mocked(ink._numbers.provision).mockResolvedValue(undefined as never);
    vi.mocked(ink._idsResource.get).mockResolvedValue(makeData());
    const identity = new AgentIdentity(makeData({ phoneNumber: null }), ink);

    await identity.provisionPhoneNumber({ country: "US", areaCode: "415" });

    expect(ink._numbers.provision).toHaveBeenCalledWith({
      agentHandle: "sales-agent",
      country: "US",
      areaCode: "415",
    });
  });

  it("provisionPhoneNumber forwards senderId", async () => {
    const ink = mockInkbox();
    vi.mocked(ink._numbers.provision).mockResolvedValue(undefined as never);
    vi.mocked(ink._idsResource.get).mockResolvedValue(makeData());
    const identity = new AgentIdentity(makeData({ phoneNumber: null }), ink);

    await identity.provisionPhoneNumber({ senderId: "3f6c1b2e-5a4d-4e8f-9b7a-2c1d0e9f8a71" });

    expect(ink._numbers.provision).toHaveBeenCalledWith({
      agentHandle: "sales-agent",
      senderId: "3f6c1b2e-5a4d-4e8f-9b7a-2c1d0e9f8a71",
    });
  });

  it("releasePhoneNumber releases the linked number", async () => {
    const ink = mockInkbox();
    vi.mocked(ink._idsResource.releasePhoneNumber).mockResolvedValue(undefined);
    const identity = new AgentIdentity(makeData(), ink);

    await identity.releasePhoneNumber();

    expect(ink._idsResource.releasePhoneNumber).toHaveBeenCalledWith("sales-agent");
    expect(identity.phoneNumber).toBeNull();
  });

  it("releasePhoneNumber throws when no phone", async () => {
    const identity = new AgentIdentity(makeData({ phoneNumber: null }), mockInkbox());
    await expect(identity.releasePhoneNumber()).rejects.toThrow(InkboxError);
  });
});

describe("AgentIdentity mail helpers", () => {
  it("sendEmail delegates to messages resource", async () => {
    const ink = mockInkbox();
    const msg = { id: RAW_MESSAGE.id } as never;
    vi.mocked(ink._messages.send).mockResolvedValue(msg);
    const identity = new AgentIdentity(makeData(), ink);

    const opts = { to: ["test@example.com"], subject: "Hi", bodyText: "Hello" };
    await identity.sendEmail(opts);

    expect(ink._messages.send).toHaveBeenCalledWith(PARSED_MAILBOX.emailAddress, opts);
  });

  it("sendEmail throws when no mailbox", async () => {
    const identity = new AgentIdentity(makeData({ mailbox: null }), mockInkbox());
    await expect(identity.sendEmail({ to: ["x"], subject: "y" })).rejects.toThrow(InkboxError);
  });

  it("forwardEmail delegates to messages resource", async () => {
    const ink = mockInkbox();
    const msg = { id: RAW_MESSAGE.id } as never;
    vi.mocked(ink._messages.forward).mockResolvedValue(msg);
    const identity = new AgentIdentity(makeData(), ink);

    const opts = { to: ["fwd@example.com"], subject: "Fwd: x" };
    await identity.forwardEmail("msg-1", opts);

    expect(ink._messages.forward).toHaveBeenCalledWith(
      PARSED_MAILBOX.emailAddress,
      "msg-1",
      opts,
    );
  });

  it("forwardEmail throws when no mailbox", async () => {
    const identity = new AgentIdentity(makeData({ mailbox: null }), mockInkbox());
    await expect(
      identity.forwardEmail("msg-1", { to: ["x@example.com"] }),
    ).rejects.toThrow(InkboxError);
  });

  it("iterEmails returns async generator", () => {
    const ink = mockInkbox();
    async function* gen() { yield { id: "1" } as never; }
    vi.mocked(ink._messages.list).mockReturnValue(gen());
    const identity = new AgentIdentity(makeData(), ink);

    const iter = identity.iterEmails();
    expect(iter[Symbol.asyncIterator]).toBeDefined();
  });

  it("iterEmails throws when no mailbox", () => {
    const identity = new AgentIdentity(makeData({ mailbox: null }), mockInkbox());
    expect(() => identity.iterEmails()).toThrow(InkboxError);
  });

  it("iterUnreadEmails filters read messages", async () => {
    const ink = mockInkbox();
    async function* gen() {
      yield { id: "1", isRead: false } as never;
      yield { id: "2", isRead: true } as never;
      yield { id: "3", isRead: false } as never;
    }
    vi.mocked(ink._messages.list).mockReturnValue(gen());
    const identity = new AgentIdentity(makeData(), ink);

    const unread: unknown[] = [];
    for await (const msg of identity.iterUnreadEmails()) {
      unread.push(msg);
    }
    expect(unread).toHaveLength(2);
  });

  it("markEmailsRead marks each message", async () => {
    const ink = mockInkbox();
    vi.mocked(ink._messages.markRead).mockResolvedValue(undefined);
    const identity = new AgentIdentity(makeData(), ink);

    await identity.markEmailsRead(["msg-1", "msg-2"]);

    expect(ink._messages.markRead).toHaveBeenCalledTimes(2);
    expect(ink._messages.markRead).toHaveBeenCalledWith(PARSED_MAILBOX.emailAddress, "msg-1");
    expect(ink._messages.markRead).toHaveBeenCalledWith(PARSED_MAILBOX.emailAddress, "msg-2");
  });

  it("markEmailsRead throws when no mailbox", async () => {
    const identity = new AgentIdentity(makeData({ mailbox: null }), mockInkbox());
    await expect(identity.markEmailsRead(["msg-1"])).rejects.toThrow(InkboxError);
  });

  it("markEmailsUnread marks each message", async () => {
    const ink = mockInkbox();
    vi.mocked(ink._messages.markUnread).mockResolvedValue(undefined);
    const identity = new AgentIdentity(makeData(), ink);

    await identity.markEmailsUnread(["msg-1", "msg-2"]);

    expect(ink._messages.markUnread).toHaveBeenCalledTimes(2);
    expect(ink._messages.markUnread).toHaveBeenCalledWith(PARSED_MAILBOX.emailAddress, "msg-1");
    expect(ink._messages.markUnread).toHaveBeenCalledWith(PARSED_MAILBOX.emailAddress, "msg-2");
  });

  it("markEmailsUnread throws when no mailbox", async () => {
    const identity = new AgentIdentity(makeData({ mailbox: null }), mockInkbox());
    await expect(identity.markEmailsUnread(["msg-1"])).rejects.toThrow(InkboxError);
  });

  it("getMessage delegates to messages resource", async () => {
    const ink = mockInkbox();
    vi.mocked(ink._messages.get).mockResolvedValue({ id: "msg-1" } as never);
    const identity = new AgentIdentity(makeData(), ink);

    await identity.getMessage("msg-1");

    expect(ink._messages.get).toHaveBeenCalledWith(PARSED_MAILBOX.emailAddress, "msg-1");
  });

  it("getMessage throws when no mailbox", async () => {
    const identity = new AgentIdentity(makeData({ mailbox: null }), mockInkbox());
    await expect(identity.getMessage("msg-1")).rejects.toThrow(InkboxError);
  });

  it("getThread delegates to threads resource", async () => {
    const ink = mockInkbox();
    vi.mocked(ink._threads.get).mockResolvedValue({ id: "thread-1" } as never);
    const identity = new AgentIdentity(makeData(), ink);

    await identity.getThread("thread-1");

    expect(ink._threads.get).toHaveBeenCalledWith(PARSED_MAILBOX.emailAddress, "thread-1");
  });

  it("getThread throws when no mailbox", async () => {
    const identity = new AgentIdentity(makeData({ mailbox: null }), mockInkbox());
    await expect(identity.getThread("thread-1")).rejects.toThrow(InkboxError);
  });
});

describe("AgentIdentity phone helpers", () => {
  it("placeCall delegates to calls resource (dedicated origination)", async () => {
    const ink = mockInkbox();
    vi.mocked(ink._calls.place).mockResolvedValue({ id: "call-1" } as never);
    const identity = new AgentIdentity(makeData(), ink);

    await identity.placeCall({ toNumber: "+15551234567" });

    expect(ink._calls.place).toHaveBeenCalledWith({
      toNumber: "+15551234567",
      origination: CallOrigin.DEDICATED_NUMBER,
      fromNumber: PARSED_PHONE.number,
      clientWebsocketUrl: undefined,
    });
  });

  it("placeCall with shared origination scopes by identity id, no from_number", async () => {
    const ink = mockInkbox();
    vi.mocked(ink._calls.place).mockResolvedValue({ id: "call-1" } as never);
    // Shared origination works without a dedicated number.
    const identity = new AgentIdentity(makeData({ phoneNumber: null }), ink);

    await identity.placeCall({
      toNumber: "+15551234567",
      origination: CallOrigin.SHARED_IMESSAGE_NUMBER,
    });

    expect(ink._calls.place).toHaveBeenCalledWith({
      toNumber: "+15551234567",
      origination: CallOrigin.SHARED_IMESSAGE_NUMBER,
      agentIdentityId: identity.id,
      clientWebsocketUrl: undefined,
    });
  });

  it("placeCall throws when no phone for dedicated origination", async () => {
    const identity = new AgentIdentity(makeData({ phoneNumber: null }), mockInkbox());
    await expect(identity.placeCall({ toNumber: "+1" })).rejects.toThrow(InkboxError);
  });

  it("placeCall forwards clientWebsocketUrl", async () => {
    const ink = mockInkbox();
    vi.mocked(ink._calls.place).mockResolvedValue({ id: "call-1" } as never);
    const identity = new AgentIdentity(makeData(), ink);

    await identity.placeCall({
      toNumber: "+15551234567",
      clientWebsocketUrl: "wss://agent.example.com/ws",
    });

    expect(ink._calls.place).toHaveBeenCalledWith({
      toNumber: "+15551234567",
      origination: CallOrigin.DEDICATED_NUMBER,
      fromNumber: PARSED_PHONE.number,
      clientWebsocketUrl: "wss://agent.example.com/ws",
    });
  });

  it("placeCall returns the resource result", async () => {
    const ink = mockInkbox();
    const placed = { id: "call-1", rateLimit: { callsUsed: 5 } } as never;
    vi.mocked(ink._calls.place).mockResolvedValue(placed);
    const identity = new AgentIdentity(makeData(), ink);

    const result = await identity.placeCall({ toNumber: "+15551234567" });

    expect(result).toBe(placed);
  });

  it("placeCall forwards mode and reason for hosted placements", async () => {
    const ink = mockInkbox();
    vi.mocked(ink._calls.place).mockResolvedValue({ id: "call-1" } as never);
    const identity = new AgentIdentity(makeData(), ink);

    await identity.placeCall({
      toNumber: "+15551234567",
      mode: CallMode.HOSTED_AGENT,
      reason: "Book a table for two",
    });

    expect(ink._calls.place).toHaveBeenCalledWith({
      toNumber: "+15551234567",
      origination: CallOrigin.DEDICATED_NUMBER,
      fromNumber: PARSED_PHONE.number,
      clientWebsocketUrl: undefined,
      mode: CallMode.HOSTED_AGENT,
      hostedAgentAuthorityMode: undefined,
      reason: "Book a table for two",
    });
  });

  it("placeCall forwards mode and reason on shared origination too", async () => {
    const ink = mockInkbox();
    vi.mocked(ink._calls.place).mockResolvedValue({ id: "call-1" } as never);
    const identity = new AgentIdentity(makeData({ phoneNumber: null }), ink);

    await identity.placeCall({
      toNumber: "+15551234567",
      origination: CallOrigin.SHARED_IMESSAGE_NUMBER,
      mode: CallMode.HOSTED_AGENT,
      reason: "Confirm the appointment",
    });

    expect(ink._calls.place).toHaveBeenCalledWith({
      toNumber: "+15551234567",
      origination: CallOrigin.SHARED_IMESSAGE_NUMBER,
      agentIdentityId: identity.id,
      clientWebsocketUrl: undefined,
      mode: CallMode.HOSTED_AGENT,
      hostedAgentAuthorityMode: undefined,
      reason: "Confirm the appointment",
    });
  });

  it("placeCall forwards voicemailDetection", async () => {
    const ink = mockInkbox();
    vi.mocked(ink._calls.place).mockResolvedValue({ id: "call-1" } as never);
    const identity = new AgentIdentity(makeData(), ink);

    await identity.placeCall({
      toNumber: "+15551234567",
      voicemailDetection: VoicemailDetection.DISABLED,
    });

    expect(ink._calls.place).toHaveBeenCalledWith(
      expect.objectContaining({
        voicemailDetection: VoicemailDetection.DISABLED,
      }),
    );
  });

  it("placeCall forwards onVoicemail and voicemailMessage on the dedicated branch", async () => {
    const ink = mockInkbox();
    vi.mocked(ink._calls.place).mockResolvedValue({ id: "call-1" } as never);
    const identity = new AgentIdentity(makeData(), ink);

    await identity.placeCall({
      toNumber: "+15551234567",
      mode: CallMode.HOSTED_AGENT,
      reason: "Confirm the appointment",
      onVoicemail: OnVoicemail.LEAVE_MESSAGE,
      voicemailMessage: "Please call us back.",
    });

    expect(ink._calls.place).toHaveBeenCalledWith(
      expect.objectContaining({
        fromNumber: "+18335794607",
        onVoicemail: OnVoicemail.LEAVE_MESSAGE,
        voicemailMessage: "Please call us back.",
      }),
    );
  });

  it("placeCall forwards onVoicemail on the iMessage branch", async () => {
    const ink = mockInkbox();
    vi.mocked(ink._calls.place).mockResolvedValue({ id: "call-1" } as never);
    const identity = new AgentIdentity(makeData({ phoneNumber: null }), ink);

    await identity.placeCall({
      toNumber: "+15551234567",
      origination: CallOrigin.SHARED_IMESSAGE_NUMBER,
      onVoicemail: OnVoicemail.HANG_UP,
    });

    expect(ink._calls.place).toHaveBeenCalledWith(
      expect.objectContaining({
        agentIdentityId: identity.id,
        onVoicemail: OnVoicemail.HANG_UP,
        voicemailMessage: undefined,
      }),
    );
  });

  it("placeCall forwards onScreener on the dedicated branch", async () => {
    const ink = mockInkbox();
    vi.mocked(ink._calls.place).mockResolvedValue({ id: "call-1" } as never);
    const identity = new AgentIdentity(makeData(), ink);

    await identity.placeCall({
      toNumber: "+15551234567",
      mode: CallMode.HOSTED_AGENT,
      reason: "Confirm the appointment",
      onVoicemail: OnVoicemail.HANG_UP,
      onScreener: OnScreener.HANG_UP,
    });

    expect(ink._calls.place).toHaveBeenCalledWith(
      expect.objectContaining({
        fromNumber: "+18335794607",
        onVoicemail: OnVoicemail.HANG_UP,
        onScreener: OnScreener.HANG_UP,
      }),
    );
  });

  it("placeCall forwards onScreener on the iMessage branch", async () => {
    const ink = mockInkbox();
    vi.mocked(ink._calls.place).mockResolvedValue({ id: "call-1" } as never);
    const identity = new AgentIdentity(makeData({ phoneNumber: null }), ink);

    await identity.placeCall({
      toNumber: "+15551234567",
      origination: CallOrigin.SHARED_IMESSAGE_NUMBER,
      mode: CallMode.HOSTED_AGENT,
      reason: "Confirm the appointment",
      onVoicemail: OnVoicemail.HANG_UP,
      onScreener: OnScreener.ANSWER,
    });

    expect(ink._calls.place).toHaveBeenCalledWith(
      expect.objectContaining({
        agentIdentityId: identity.id,
        onScreener: OnScreener.ANSWER,
      }),
    );
  });

  it("getHostedAgentConfig delegates scoped by identity id", async () => {
    const ink = mockInkbox();
    vi.mocked(ink._hostedAgent.getConfig).mockResolvedValue({
      agentIdentityId: "id-1",
      voice: null,
      model: null,
      effectiveVoice: "voice-default",
      effectiveModel: "model-default",
      instructions: null,
      authorityMode: HostedAgentAuthorityMode.CONTACT_SCOPED,
      answerDelaySeconds: null,
      silenceTimeoutMinutes: 10,
      defaultCallerId: null,
    });
    const identity = new AgentIdentity(makeData(), ink);

    await identity.getHostedAgentConfig();

    expect(ink._hostedAgent.getConfig).toHaveBeenCalledWith({
      agentIdentityId: identity.id,
    });
  });

  it("setHostedAgentConfig delegates with identity id (voice and instructions replaced)", async () => {
    const ink = mockInkbox();
    vi.mocked(ink._hostedAgent.setConfig).mockResolvedValue({
      agentIdentityId: "id-1",
      voice: "warm-voice",
      model: null,
      effectiveVoice: "warm-voice",
      effectiveModel: "model-default",
      instructions: "Be brief.",
      authorityMode: HostedAgentAuthorityMode.CONTACT_SCOPED,
      answerDelaySeconds: null,
      silenceTimeoutMinutes: 10,
      defaultCallerId: null,
    });
    const identity = new AgentIdentity(makeData(), ink);

    await identity.setHostedAgentConfig({
      voice: "warm-voice",
      instructions: "Be brief.",
    });

    expect(ink._hostedAgent.setConfig).toHaveBeenCalledWith({
      voice: "warm-voice",
      model: undefined,
      instructions: "Be brief.",
      agentIdentityId: identity.id,
    });
  });

  it.each([15, null])("setHostedAgentConfig forwards an answer delay of %s", async (seconds) => {
    const ink = mockInkbox();
    vi.mocked(ink._hostedAgent.setConfig).mockResolvedValue({
      agentIdentityId: "id-1",
      voice: "warm-voice",
      model: null,
      effectiveVoice: "warm-voice",
      effectiveModel: "model-default",
      instructions: null,
      authorityMode: HostedAgentAuthorityMode.CONTACT_SCOPED,
      answerDelaySeconds: seconds,
      silenceTimeoutMinutes: 10,
      defaultCallerId: null,
    });
    const identity = new AgentIdentity(makeData(), ink);

    await identity.setHostedAgentConfig({
      voice: "warm-voice",
      answerDelaySeconds: seconds,
    });

    expect(vi.mocked(ink._hostedAgent.setConfig).mock.calls[0][0]).toStrictEqual({
      voice: "warm-voice",
      model: undefined,
      instructions: undefined,
      agentIdentityId: identity.id,
      answerDelaySeconds: seconds,
    });
  });

  it("setHostedAgentConfig leaves an omitted answer delay unset", async () => {
    const ink = mockInkbox();
    const identity = new AgentIdentity(makeData(), ink);

    await identity.setHostedAgentConfig({ voice: "warm-voice" });

    expect(vi.mocked(ink._hostedAgent.setConfig).mock.calls[0][0])
      .not.toHaveProperty("answerDelaySeconds");
  });

  it.each([30, null])("setHostedAgentConfig forwards a silence timeout of %s", async (minutes) => {
    const ink = mockInkbox();
    const identity = new AgentIdentity(makeData(), ink);

    await identity.setHostedAgentConfig({
      voice: "warm-voice",
      silenceTimeoutMinutes: minutes,
    });

    expect(vi.mocked(ink._hostedAgent.setConfig).mock.calls[0][0]).toStrictEqual({
      voice: "warm-voice",
      model: undefined,
      instructions: undefined,
      agentIdentityId: identity.id,
      silenceTimeoutMinutes: minutes,
    });
  });

  it.each(["+14155550102", null])("setHostedAgentConfig forwards a default caller ID of %s", async (number) => {
    const ink = mockInkbox();
    vi.mocked(ink._hostedAgent.setConfig).mockResolvedValue({
      agentIdentityId: "id-1",
      voice: "warm-voice",
      model: null,
      effectiveVoice: "warm-voice",
      effectiveModel: "model-default",
      instructions: null,
      authorityMode: HostedAgentAuthorityMode.CONTACT_SCOPED,
      answerDelaySeconds: null,
      silenceTimeoutMinutes: 10,
      defaultCallerId: number,
    });
    const identity = new AgentIdentity(makeData(), ink);

    await identity.setHostedAgentConfig({
      voice: "warm-voice",
      defaultCallerId: number,
    });

    expect(vi.mocked(ink._hostedAgent.setConfig).mock.calls[0][0]).toStrictEqual({
      voice: "warm-voice",
      model: undefined,
      instructions: undefined,
      agentIdentityId: identity.id,
      defaultCallerId: number,
    });
  });

  it("setHostedAgentConfig leaves an omitted default caller ID unset", async () => {
    const ink = mockInkbox();
    const identity = new AgentIdentity(makeData(), ink);

    await identity.setHostedAgentConfig({ voice: "warm-voice" });

    expect(vi.mocked(ink._hostedAgent.setConfig).mock.calls[0][0])
      .not.toHaveProperty("defaultCallerId");
  });

  it("setHostedAgentAuthorityMode delegates with identity id", async () => {
    const ink = mockInkbox();
    vi.mocked(ink._hostedAgent.setAuthorityMode).mockResolvedValue({
      agentIdentityId: "id-1",
      voice: null,
      model: null,
      effectiveVoice: "voice-default",
      effectiveModel: "model-default",
      instructions: null,
      authorityMode: HostedAgentAuthorityMode.YOLO,
      answerDelaySeconds: null,
      silenceTimeoutMinutes: 10,
      defaultCallerId: null,
    });
    const identity = new AgentIdentity(makeData(), ink);

    await identity.setHostedAgentAuthorityMode({
      authorityMode: HostedAgentAuthorityMode.YOLO,
    });

    expect(ink._hostedAgent.setAuthorityMode).toHaveBeenCalledWith({
      agentIdentityId: identity.id,
      authorityMode: HostedAgentAuthorityMode.YOLO,
    });
  });

  it("listCalls delegates to calls resource scoped by identity id", async () => {
    const ink = mockInkbox();
    vi.mocked(ink._calls.list).mockResolvedValue([]);
    const identity = new AgentIdentity(makeData(), ink);

    await identity.listCalls({ limit: 10 });

    expect(ink._calls.list).toHaveBeenCalledWith({
      agentIdentityId: identity.id,
      limit: 10,
    });
  });

  it("listCalls works without a phone number (shared-only identity)", async () => {
    const ink = mockInkbox();
    vi.mocked(ink._calls.list).mockResolvedValue([]);
    const identity = new AgentIdentity(makeData({ phoneNumber: null }), ink);

    await identity.listCalls();

    expect(ink._calls.list).toHaveBeenCalledWith({ agentIdentityId: identity.id });
  });

  it("listCalls forwards offset and isBlocked alongside identity scope", async () => {
    const ink = mockInkbox();
    vi.mocked(ink._calls.list).mockResolvedValue([]);
    const identity = new AgentIdentity(makeData(), ink);

    await identity.listCalls({ limit: 5, offset: 10, isBlocked: false });

    expect(ink._calls.list).toHaveBeenCalledWith({
      agentIdentityId: identity.id,
      limit: 5,
      offset: 10,
      isBlocked: false,
    });
  });

  it("listTranscripts delegates to calls.transcripts", async () => {
    const ink = mockInkbox();
    vi.mocked(ink._calls.transcripts).mockResolvedValue([]);
    const identity = new AgentIdentity(makeData(), ink);

    await identity.listTranscripts("call-1");

    expect(ink._calls.transcripts).toHaveBeenCalledWith("call-1");
  });

  it("listTranscripts works without a phone number (shared-only identity)", async () => {
    const ink = mockInkbox();
    vi.mocked(ink._calls.transcripts).mockResolvedValue([]);
    const identity = new AgentIdentity(makeData({ phoneNumber: null }), ink);

    await identity.listTranscripts("call-1");

    expect(ink._calls.transcripts).toHaveBeenCalledWith("call-1");
  });

  it("listTranscripts returns the resource result", async () => {
    const ink = mockInkbox();
    const segments = [{ id: "seg-1", callId: "call-1" }] as never;
    vi.mocked(ink._calls.transcripts).mockResolvedValue(segments);
    const identity = new AgentIdentity(makeData(), ink);

    const result = await identity.listTranscripts("call-1");

    expect(result).toBe(segments);
  });

  it("listToolInvocations delegates pagination to calls.toolInvocations", async () => {
    const ink = mockInkbox();
    const page = {
      items: [],
      limit: 10,
      offset: 20,
      hasMore: false,
    };
    vi.mocked(ink._calls.toolInvocations).mockResolvedValue(page);
    const identity = new AgentIdentity(makeData(), ink);

    const result = await identity.listToolInvocations("call-1", {
      limit: 10,
      offset: 20,
    });

    expect(ink._calls.toolInvocations).toHaveBeenCalledWith("call-1", {
      limit: 10,
      offset: 20,
    });
    expect(result).toBe(page);
  });

  it("getIncomingCallAction delegates scoped by identity id", async () => {
    const ink = mockInkbox();
    const config = {
      agentIdentityId: RAW_IDENTITY_DETAIL.id,
      incomingCallAction: IncomingCallAction.AUTO_REJECT,
      clientWebsocketUrl: null,
      incomingCallWebhookUrl: null,
    };
    vi.mocked(ink._incomingCallAction.get).mockResolvedValue(config);
    const identity = new AgentIdentity(makeData(), ink);

    const result = await identity.getIncomingCallAction();

    expect(ink._incomingCallAction.get).toHaveBeenCalledWith({
      agentIdentityId: identity.id,
    });
    expect(result).toBe(config);
  });

  it("getIncomingCallAction works without a phone number (shared-only identity)", async () => {
    const ink = mockInkbox();
    vi.mocked(ink._incomingCallAction.get).mockResolvedValue({} as never);
    const identity = new AgentIdentity(makeData({ phoneNumber: null }), ink);

    await identity.getIncomingCallAction();

    expect(ink._incomingCallAction.get).toHaveBeenCalledWith({
      agentIdentityId: identity.id,
    });
  });

  it("setIncomingCallAction delegates with identity id and forwards urls", async () => {
    const ink = mockInkbox();
    const config = {
      agentIdentityId: RAW_IDENTITY_DETAIL.id,
      incomingCallAction: IncomingCallAction.WEBHOOK,
      clientWebsocketUrl: "wss://agent.example.com/ws",
      incomingCallWebhookUrl: "https://agent.example.com/incoming-call",
    };
    vi.mocked(ink._incomingCallAction.set).mockResolvedValue(config);
    const identity = new AgentIdentity(makeData(), ink);

    const result = await identity.setIncomingCallAction({
      incomingCallAction: IncomingCallAction.WEBHOOK,
      clientWebsocketUrl: "wss://agent.example.com/ws",
      incomingCallWebhookUrl: "https://agent.example.com/incoming-call",
    });

    expect(ink._incomingCallAction.set).toHaveBeenCalledWith({
      incomingCallAction: IncomingCallAction.WEBHOOK,
      agentIdentityId: identity.id,
      clientWebsocketUrl: "wss://agent.example.com/ws",
      incomingCallWebhookUrl: "https://agent.example.com/incoming-call",
    });
    expect(result).toBe(config);
  });

  it("setIncomingCallAction passes undefined for omitted urls", async () => {
    const ink = mockInkbox();
    vi.mocked(ink._incomingCallAction.set).mockResolvedValue({} as never);
    const identity = new AgentIdentity(makeData(), ink);

    await identity.setIncomingCallAction({
      incomingCallAction: IncomingCallAction.AUTO_ACCEPT,
    });

    expect(ink._incomingCallAction.set).toHaveBeenCalledWith({
      incomingCallAction: IncomingCallAction.AUTO_ACCEPT,
      agentIdentityId: identity.id,
      clientWebsocketUrl: undefined,
      incomingCallWebhookUrl: undefined,
    });
  });

  it("setIncomingCallAction works without a phone number (shared-only identity)", async () => {
    const ink = mockInkbox();
    vi.mocked(ink._incomingCallAction.set).mockResolvedValue({} as never);
    const identity = new AgentIdentity(makeData({ phoneNumber: null }), ink);

    await identity.setIncomingCallAction({
      incomingCallAction: IncomingCallAction.AUTO_REJECT,
    });

    expect(ink._incomingCallAction.set).toHaveBeenCalledWith({
      incomingCallAction: IncomingCallAction.AUTO_REJECT,
      agentIdentityId: identity.id,
      clientWebsocketUrl: undefined,
      incomingCallWebhookUrl: undefined,
    });
  });

  it("sendText delegates to texts resource", async () => {
    const ink = mockInkbox();
    vi.mocked(ink._texts.send).mockResolvedValue({ id: "txt-1" } as never);
    const identity = new AgentIdentity(makeData(), ink);

    await identity.sendText({ to: "+15551234567", text: "Hello!" });

    expect(ink._texts.send).toHaveBeenCalledWith(PARSED_PHONE.id, {
      to: "+15551234567",
      text: "Hello!",
    });
  });

  it("sendText can reply to a conversation", async () => {
    const ink = mockInkbox();
    vi.mocked(ink._texts.send).mockResolvedValue({ id: "txt-1" } as never);
    const identity = new AgentIdentity(makeData(), ink);
    const conversationId = "eeee1111-0000-0000-0000-0000000000fa";

    await identity.sendText({ conversationId, text: "Reply all" });

    expect(ink._texts.send).toHaveBeenCalledWith(PARSED_PHONE.id, {
      conversationId,
      text: "Reply all",
    });
  });

  it("sendText throws when no phone", async () => {
    const identity = new AgentIdentity(makeData({ phoneNumber: null }), mockInkbox());
    await expect(
      identity.sendText({ to: "+15551234567", text: "Hello!" }),
    ).rejects.toThrow(InkboxError);
  });

  it("markTextRead delegates to texts resource", async () => {
    const ink = mockInkbox();
    vi.mocked(ink._texts.update).mockResolvedValue({ id: "txt-1" } as never);
    const identity = new AgentIdentity(makeData(), ink);

    await identity.markTextRead("txt-1");

    expect(ink._texts.update).toHaveBeenCalledWith(PARSED_PHONE.id, "txt-1", {
      isRead: true,
    });
  });

  it("markTextRead throws when no phone", async () => {
    const identity = new AgentIdentity(makeData({ phoneNumber: null }), mockInkbox());
    await expect(identity.markTextRead("txt-1")).rejects.toThrow(InkboxError);
  });

  it("markTextConversationRead delegates to texts resource", async () => {
    const ink = mockInkbox();
    vi.mocked(ink._texts.updateConversation).mockResolvedValue({
      remotePhoneNumber: "+15551234567",
      isRead: true,
      updatedCount: 3,
    });
    const identity = new AgentIdentity(makeData(), ink);

    const result = await identity.markTextConversationRead("+15551234567");

    expect(ink._texts.updateConversation).toHaveBeenCalledWith(
      PARSED_PHONE.id,
      "+15551234567",
      { isRead: true },
    );
    expect(result.updatedCount).toBe(3);
  });

  it("markTextConversationRead throws when no phone", async () => {
    const identity = new AgentIdentity(makeData({ phoneNumber: null }), mockInkbox());
    await expect(identity.markTextConversationRead("+15551234567")).rejects.toThrow(InkboxError);
  });
});

describe("AgentIdentity management", () => {
  it("update refreshes internal data", async () => {
    const ink = mockInkbox();
    vi.mocked(ink._idsResource.update).mockResolvedValue(makeData({ displayName: "New display" }));
    const identity = new AgentIdentity(makeData(), ink);

    await identity.update({ displayName: "New display" });

    expect(ink._idsResource.update).toHaveBeenCalledWith("sales-agent", { displayName: "New display" });
    expect(identity.displayName).toBe("New display");
    expect(identity.agentHandle).toBe("sales-agent");
  });

  it("profile update preserves channel names in the detailed response", async () => {
    const ink = mockInkbox();
    const oldTunnel = {
      id: "tun-1", organizationId: "org-1", tunnelName: "sales-agent",
      tlsMode: TLSMode.EDGE, certPem: null, certFingerprintSha256: null,
      certExpiresAt: null, status: TunnelStatus.ACTIVE, lastConnectedAt: null,
      lastConnectedIpAddr: null, lastDisconnectedAt: null, currentlyConnected: false,
      publicHost: "sales-agent.inkboxwire.com", zone: "inkboxwire.com",
      metadata: {}, createdAt: new Date(), updatedAt: new Date(),
    };
    vi.mocked(ink._idsResource.update).mockResolvedValue(makeData({
      displayName: "New display",
      tunnel: oldTunnel,
    }));
    const identity = new AgentIdentity(makeData({ tunnel: oldTunnel }), ink);

    await identity.update({ displayName: "New display" });

    expect(ink._idsResource.get).not.toHaveBeenCalled();
    expect(identity.tunnel?.tunnelName).toBe("sales-agent");
    expect(identity.tunnel?.publicHost).toBe("sales-agent.inkboxwire.com");
    expect(identity.mailbox?.emailAddress).toBe(PARSED_MAILBOX.emailAddress);
  });

  it("profile update does not fetch the identity again", async () => {
    const ink = mockInkbox();
    vi.mocked(ink._idsResource.update).mockResolvedValue(makeData({ displayName: "New Display" }));
    const identity = new AgentIdentity(makeData(), ink);

    await identity.update({ displayName: "New Display" });

    expect(ink._idsResource.get).not.toHaveBeenCalled();
  });

  it("update applies the detailed response after claiming a number", async () => {
    const ink = mockInkbox();
    vi.mocked(ink._idsResource.update).mockResolvedValue(makeData({
      imessageNumber: PARSED_IMESSAGE_NUMBER,
    }));
    const identity = new AgentIdentity(makeData({ imessageNumber: null }), ink);

    await identity.update({
      claimIMessageNumber: true,
      idempotencyKey: "identity-claim-123",
    });

    expect(ink._idsResource.update).toHaveBeenCalledWith("sales-agent", {
      claimIMessageNumber: true,
      idempotencyKey: "identity-claim-123",
    });
    expect(ink._idsResource.get).not.toHaveBeenCalled();
    expect(identity.imessageNumber).toEqual(PARSED_IMESSAGE_NUMBER);
  });

  it("update applies a move back to shared iMessage from the detailed response", async () => {
    const ink = mockInkbox();
    vi.mocked(ink._idsResource.update).mockResolvedValue(makeData({ imessageNumber: null }));
    const identity = new AgentIdentity(makeData(), ink);

    await identity.update({ imessageNumberId: null });

    expect(ink._idsResource.get).not.toHaveBeenCalled();
    expect(identity.imessageNumber).toBeNull();
  });

  it("update applies a detached number when disabling iMessage", async () => {
    const ink = mockInkbox();
    vi.mocked(ink._idsResource.update).mockResolvedValue(makeData({
      imessageEnabled: false,
      imessageNumber: null,
    }));
    const identity = new AgentIdentity(makeData({
      imessageNumber: PARSED_IMESSAGE_NUMBER,
    }), ink);

    await identity.update({ imessageEnabled: false });

    expect(ink._idsResource.get).not.toHaveBeenCalled();
    expect(identity.imessageNumber).toBeNull();
  });

  it("refresh re-fetches identity data", async () => {
    const ink = mockInkbox();
    vi.mocked(ink._idsResource.get).mockResolvedValue(makeData({ mailbox: null, phoneNumber: null }));
    const identity = new AgentIdentity(makeData(), ink);

    const result = await identity.refresh();

    expect(ink._idsResource.get).toHaveBeenCalledWith("sales-agent");
    expect(result).toBe(identity);
    expect(identity.mailbox).toBeNull();
    expect(identity.phoneNumber).toBeNull();
  });

  it("delete delegates to idsResource", async () => {
    const ink = mockInkbox();
    vi.mocked(ink._idsResource.delete).mockResolvedValue(undefined);
    const identity = new AgentIdentity(makeData(), ink);

    await identity.delete();

    expect(ink._idsResource.delete).toHaveBeenCalledWith("sales-agent");
  });
});


it.each(Object.values(CallOrigin))("forwards a zero opening timeout for %s", async (origination) => {
  const ink = mockInkbox();
  vi.mocked(ink._calls.place).mockResolvedValue({ id: "call-1" } as never);
  const identity = new AgentIdentity(makeData(), ink);
  await identity.placeCall({ toNumber: "+15551234567", origination, mode: CallMode.HOSTED_AGENT,
    reason: "Confirm an appointment.", outboundGreetingWaitSeconds: 0 });
  expect(ink._calls.place).toHaveBeenCalledWith(expect.objectContaining({ outboundGreetingWaitSeconds: 0 }));
});

it.each(Object.values(CallOrigin))("forwards a caller ID for %s", async (origination) => {
  const ink = mockInkbox();
  vi.mocked(ink._calls.place).mockResolvedValue({ id: "call-1" } as never);
  const identity = new AgentIdentity(makeData(), ink);
  await identity.placeCall({ toNumber: "+15551234567", origination, callerId: "+14155550102" });
  expect(ink._calls.place).toHaveBeenCalledWith(expect.objectContaining({ callerId: "+14155550102" }));
});

it.each(Object.values(CallOrigin))("passes no caller ID for %s when none is given", async (origination) => {
  const ink = mockInkbox();
  vi.mocked(ink._calls.place).mockResolvedValue({ id: "call-1" } as never);
  const identity = new AgentIdentity(makeData(), ink);
  await identity.placeCall({ toNumber: "+15551234567", origination });
  expect(vi.mocked(ink._calls.place).mock.calls[0][0].callerId).toBeUndefined();
});
