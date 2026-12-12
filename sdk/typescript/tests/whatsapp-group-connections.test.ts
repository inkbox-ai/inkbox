import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { InkboxAPIError, WhatsAppResource } from "../src/index.js";
import type { WhatsAppGroupConnection } from "../src/index.js";
import { HttpTransport } from "../src/_http.js";

const g = JSON.parse(readFileSync(new URL("../../../tests/fixtures/whatsapp-group-connections.json", import.meta.url), "utf8"));
const owner = g.identity_id, code = g.code, recipient = "+15555550101", id = g.pending.id;
const ok = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const last = () => {
  const [url, init] = vi.mocked(fetch).mock.calls.at(-1)!;
  return { url: new URL(String(url)), init: init!, body: typeof init?.body === "string" ? JSON.parse(init.body) : init?.body };
};
const resource = () => new WhatsAppResource(new HttpTransport("test-only", "https://inkbox.ai/api/v1/whatsapp"));
afterEach(() => vi.restoreAllMocks());

describe("WhatsApp group connections on shared numbers", () => {
  it("creates with only the agent and returns the number and code", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(ok(g.pending, 201)).mockResolvedValueOnce(ok(g.pending)));
    const result: WhatsAppGroupConnection = await resource().createGroupConnection({ agentIdentityId: owner });
    expect(last().url.pathname).toBe("/api/v1/whatsapp/group-connections");
    expect(last().init.method).toBe("POST");
    expect(last().body).toEqual({ agent_identity_id: owner });
    expect(new Headers(last().init.headers).has("Idempotency-Key")).toBe(false);
    expect(result).toEqual({
      id, agentIdentityId: owner, organizationId: "org_example", number: "+15555550190", code,
      status: "pending", releaseReason: null, expiresAt: new Date("2026-10-01T12:10:00Z"),
      conversationId: null, groupName: null, linkedAt: null, releasedAt: null,
      createdAt: new Date("2026-10-01T12:00:00Z"), updatedAt: new Date("2026-10-01T12:00:00Z"),
    });
    const again = await resource().createGroupConnection({ agentIdentityId: owner });
    expect([again.id, again.number, again.code]).toEqual([id, "+15555550190", code]);
  });

  it("rejects a malformed agent before requesting and sends nothing but the agent", async () => {
    vi.stubGlobal("fetch", vi.fn().mockImplementation(async () => ok(g.pending, 201)));
    await expect(resource().createGroupConnection({ agentIdentityId: "agent" })).rejects.toThrow(/agentIdentityId must be a UUID/);
    await expect(resource().createGroupConnection({} as never)).rejects.toThrow(/agentIdentityId must be a UUID/);
    expect(fetch).not.toHaveBeenCalled();
    await resource().createGroupConnection({ agentIdentityId: owner, extra: "ignored" } as never);
    expect(last().body).toEqual({ agent_identity_id: owner });
  });

  it("reads one connection and lists with an optional agent filter", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(ok(g.active)).mockResolvedValueOnce(ok(g.expired))
      .mockResolvedValueOnce(ok([g.pending, g.active])).mockResolvedValueOnce(ok([])));
    const active = await resource().getGroupConnection(id);
    expect(last().init.method).toBe("GET");
    expect(last().url.pathname).toBe(`/api/v1/whatsapp/group-connections/${id}`);
    expect(active.status).toBe("active");
    expect(active.groupName).toBe("Project garden");
    expect(active.conversationId).toBe(g.active.conversation_id);
    expect(active.code).toBeNull();
    expect(active.linkedAt?.toISOString()).toBe("2026-10-01T12:03:00.000Z");
    const expired = await resource().getGroupConnection(id);
    expect([expired.status, expired.releaseReason, expired.code]).toEqual(["released", "expired", null]);
    expect(expired.releasedAt?.toISOString()).toBe("2026-10-01T12:12:00.000Z");
    const rows = await resource().listGroupConnections({ agentIdentityId: owner });
    expect(last().url.pathname).toBe("/api/v1/whatsapp/group-connections");
    expect(last().url.searchParams.get("agent_identity_id")).toBe(owner);
    expect(rows.map((row) => row.status)).toEqual(["pending", "active"]);
    expect(await resource().listGroupConnections()).toEqual([]);
    expect(last().url.search).toBe("");
  });

  it("changes the number and disconnects by connection ID", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(ok(g.changed)).mockResolvedValueOnce(new Response(null, { status: 204 })));
    const changed = await resource().changeGroupConnectionNumber(id);
    expect(last().init.method).toBe("POST");
    expect(last().url.pathname).toBe(`/api/v1/whatsapp/group-connections/${id}/change-number`);
    expect(last().init.body).toBeUndefined();
    expect([changed.id, changed.number, changed.code]).toEqual([id, g.changed.number, code]);
    expect(changed.expiresAt.toISOString()).toBe("2026-10-01T12:15:00.000Z");
    await expect(resource().deleteGroupConnection(id)).resolves.toBeUndefined();
    expect(last().init.method).toBe("DELETE");
    expect(last().url.pathname).toBe(`/api/v1/whatsapp/group-connections/${id}`);
  });

  it("keeps the structured quota error", async () => {
    vi.stubGlobal("fetch", vi.fn().mockImplementation(async () => ok({ detail: g.quota_error }, 409)));
    const error = await resource().createGroupConnection({ agentIdentityId: owner }).catch((e) => e);
    expect(error).toBeInstanceOf(InkboxAPIError);
    expect(error.statusCode).toBe(409);
    expect(error.detail).toMatchObject({ error: "whatsapp_group_quota_exceeded", policy_key: "whatsapp.groups_per_agent_identity", limit: 1 });
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("keeps the structured rate limit error and Retry-After on create and change number", async () => {
    vi.stubGlobal("fetch", vi.fn().mockImplementation(async () => new Response(JSON.stringify({ detail: g.rate_limit_error }),
      { status: 429, headers: { "content-type": "application/json", "retry-after": "3600" } })));
    for (const call of [
      () => resource().createGroupConnection({ agentIdentityId: owner }),
      () => resource().changeGroupConnectionNumber(id),
    ]) {
      const error = await call().catch((e) => e);
      expect(error).toBeInstanceOf(InkboxAPIError);
      expect(error.statusCode).toBe(429);
      expect(error.detail).toEqual(g.rate_limit_error);
      expect(error.retryAfterSeconds).toBe(3600);
    }
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it("forwards a group conversation on media upload and rejects two selectors", async () => {
    const media = { id: "40000000-0000-4000-8000-000000000004", filename: "a.png", content_type: "image/png", size: 3, status: "ready", url: null };
    const conversation = g.active.conversation_id;
    vi.stubGlobal("fetch", vi.fn().mockImplementation(async () => ok(media, 201)));
    await resource().uploadMedia({ content: new Uint8Array([1]), filename: "a.png", agentIdentityId: owner, conversationId: conversation });
    expect(last().url.searchParams.get("conversation_id")).toBe(conversation);
    expect(last().url.searchParams.get("agent_identity_id")).toBe(owner);
    expect(last().url.searchParams.has("recipient_number")).toBe(false);
    await resource().uploadMedia({ content: new Uint8Array([1]), filename: "a.png", agentIdentityId: owner });
    expect(last().url.searchParams.has("conversation_id")).toBe(false);
    await expect(resource().uploadMedia({ content: new Uint8Array([1]), filename: "a.png", conversationId: "nope" })).rejects.toThrow(/UUID/);
    await expect(resource().uploadMedia({ content: new Uint8Array([1]), filename: "a.png", conversationId: conversation, recipientNumber: recipient }))
      .rejects.toThrow(/at most one/);
    expect(fetch).toHaveBeenCalledTimes(2);
  });
});
