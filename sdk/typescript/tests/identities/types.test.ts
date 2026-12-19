// sdk/typescript/tests/identities/types.test.ts
import { describe, it, expect } from "vitest";
import {
  identityMailboxCreateOptionsToWire,
  identityPhoneNumberCreateOptionsToWire,
  parseAgentIdentitySummary,
  parseAgentIdentityData,
  parseIdentityMailbox,
  parseIdentityPhoneNumber,
} from "../../src/identities/types.js";
import {
  RAW_IDENTITY,
  RAW_IDENTITY_DETAIL,
  RAW_IDENTITY_MAILBOX,
  RAW_IDENTITY_PHONE,
  RAW_IDENTITY_IMESSAGE_NUMBER,
} from "../sampleData.js";

describe("parseAgentIdentitySummary", () => {
  it("converts all fields", () => {
    const i = parseAgentIdentitySummary(RAW_IDENTITY);
    expect(i.id).toBe(RAW_IDENTITY.id);
    expect(i.organizationId).toBe("org-abc123");
    expect(i.agentHandle).toBe("sales-agent");
    expect(i.emailAddress).toBe("sales-agent@inkboxmail.com");
    expect(i.createdAt).toBeInstanceOf(Date);
    expect(i.updatedAt).toBeInstanceOf(Date);
  });

  it("parses signing-key status fields", () => {
    const i = parseAgentIdentitySummary({
      ...RAW_IDENTITY,
      signing_key_configured: true,
      signing_key_created_at: "2026-06-02T03:04:05Z",
    });
    expect(i.signingKeyConfigured).toBe(true);
    expect(i.signingKeyCreatedAt).toBeInstanceOf(Date);
    expect(i.signingKeyCreatedAt!.toISOString()).toBe("2026-06-02T03:04:05.000Z");
  });

  it("defaults signing-key status when absent", () => {
    const i = parseAgentIdentitySummary(RAW_IDENTITY);
    expect(i.signingKeyConfigured).toBe(false);
    expect(i.signingKeyCreatedAt).toBeNull();
  });
});

describe("parseAgentIdentityData", () => {
  it("includes nested mailbox and phone number", () => {
    const d = parseAgentIdentityData(RAW_IDENTITY_DETAIL);
    expect(d.agentHandle).toBe("sales-agent");
    expect(d.mailbox).not.toBeNull();
    expect(d.mailbox!.emailAddress).toBe("sales-agent@inkbox.ai");
    expect(d.phoneNumber).not.toBeNull();
    expect(d.phoneNumber!.number).toBe("+18335794607");
    expect(d.imessageNumber).toEqual({
      id: RAW_IDENTITY_IMESSAGE_NUMBER.id,
      number: "+15555550123",
      type: "dedicated_outbound",
      lineRole: "personal",
    });
  });

  it("returns null for missing channels", () => {
    const d = parseAgentIdentityData({
      ...RAW_IDENTITY,
      mailbox: null,
      phone_number: null,
      imessage_number: null,
      tunnel: null,
    });
    expect(d.mailbox).toBeNull();
    expect(d.phoneNumber).toBeNull();
    expect(d.imessageNumber).toBeNull();
  });

  it("rejects a retired embedded dedicated-line response type", () => {
    expect(() =>
      parseAgentIdentityData({
        ...RAW_IDENTITY_DETAIL,
        imessage_number: {
          ...RAW_IDENTITY_IMESSAGE_NUMBER,
          type: "dedicated_inbound",
        },
      }),
    ).toThrow("dedicated_outbound");
  });

});

describe("parseIdentityMailbox", () => {
  it("converts all fields", () => {
    const m = parseIdentityMailbox(RAW_IDENTITY_MAILBOX);
    expect(m.id).toBe(RAW_IDENTITY_MAILBOX.id);
    expect(m.emailAddress).toBe("sales-agent@inkbox.ai");
    expect(m.agentIdentityId).toBe("eeee5555-0000-0000-0000-000000000001");
    expect(m.createdAt).toBeInstanceOf(Date);
    expect(m.updatedAt).toBeInstanceOf(Date);
  });

  it("reads sending_domain when present", () => {
    const m = parseIdentityMailbox({
      ...RAW_IDENTITY_MAILBOX,
      sending_domain: "mail.acme.com",
    });
    expect(m.sendingDomain).toBe("mail.acme.com");
  });

  it("falls back to email_address split when sending_domain absent", () => {
    const m = parseIdentityMailbox(RAW_IDENTITY_MAILBOX);
    expect(m.sendingDomain).toBe("inkbox.ai");
  });

});

describe("identityMailboxCreateOptionsToWire", () => {
  it("returns an empty object when nothing is set", () => {
    expect(identityMailboxCreateOptionsToWire({})).toEqual({});
  });

  it("includes email_local_part when set", () => {
    expect(identityMailboxCreateOptionsToWire({ emailLocalPart: "alice" })).toEqual({
      email_local_part: "alice",
    });
  });

  it("includes null when sendingDomain is explicitly null", () => {
    expect(
      identityMailboxCreateOptionsToWire({ sendingDomain: null }),
    ).toEqual({ sending_domain: null });
  });

  it("includes string when sendingDomain is a name", () => {
    expect(
      identityMailboxCreateOptionsToWire({ sendingDomain: "mail.acme.com" }),
    ).toEqual({ sending_domain: "mail.acme.com" });
  });
});

describe("parseIdentityPhoneNumber", () => {
  it.each([
    [{ country: "GB", state: null, number: "+447700900123" }, "GB", null],
    [{ country: "US", state: "NY" }, "US", "NY"],
    [{ state: "NY" }, "US", "NY"],
    [{ state: undefined }, "US", null],
  ] as const)("preserves country and nullable state: %j", (fields, country, state) => {
    const number = parseIdentityPhoneNumber({ ...RAW_IDENTITY_PHONE, ...fields });
    expect(number.country).toBe(country);
    expect(number.state).toBe(state);
    expect(number.number).toBe("number" in fields ? fields.number : RAW_IDENTITY_PHONE.number);
  });

  it("converts all fields", () => {
    const p = parseIdentityPhoneNumber(RAW_IDENTITY_PHONE);
    expect(p.id).toBe(RAW_IDENTITY_PHONE.id);
    expect(p.number).toBe("+18335794607");
    expect(p.type).toBe("local");
    expect(p.incomingCallAction).toBe("auto_reject");
    expect(p.clientWebsocketUrl).toBeNull();
    expect(p.incomingCallWebhookUrl).toBeNull();
    expect(p.state).toBeNull();
    expect(p.agentIdentityId).toBe("eeee5555-0000-0000-0000-000000000001");
    expect(p.createdAt).toBeInstanceOf(Date);
  });

  it("parses incomingCallWebhookUrl", () => {
    const p = parseIdentityPhoneNumber({
      ...RAW_IDENTITY_PHONE,
      incoming_call_webhook_url: "https://example.com/calls",
    });
    expect(p.incomingCallWebhookUrl).toBe("https://example.com/calls");
  });

  it("parses state for local numbers", () => {
    const p = parseIdentityPhoneNumber({
      ...RAW_IDENTITY_PHONE,
      type: "local",
      state: "NY",
    });
    expect(p.state).toBe("NY");
  });
});

describe("identityPhoneNumberCreateOptionsToWire", () => {
  it("serializes areaCode as area_code and omits it when unset", () => {
    expect(identityPhoneNumberCreateOptionsToWire({})).toEqual({});
    expect(
      identityPhoneNumberCreateOptionsToWire({
        type: "local",
        country: "US",
        areaCode: "415",
      }),
    ).toEqual({
      type: "local",
      country: "US",
      area_code: "415",
    });
  });

  it("serializes senderId as sender_id", () => {
    expect(identityPhoneNumberCreateOptionsToWire({ senderId: "3f6c1b2e-5a4d-4e8f-9b7a-2c1d0e9f8a71" })).toEqual({
      sender_id: "3f6c1b2e-5a4d-4e8f-9b7a-2c1d0e9f8a71",
    });
  });
});

describe("parseIdentityPhoneNumber senders", () => {
  it("parses sender fields and defaults them to null", () => {
    const p = parseIdentityPhoneNumber({
      ...RAW_IDENTITY_PHONE,
      sender_id: "inkbox",
      sender_status: "approved",
      sms_resumes_at: "2026-03-10T00:00:00Z",
    });
    expect(p.senderId).toBe("inkbox");
    expect(p.senderStatus).toBe("approved");
    expect(p.smsResumesAt).toBeInstanceOf(Date);
    expect(parseIdentityPhoneNumber(RAW_IDENTITY_PHONE).senderId).toBeNull();
  });
});
