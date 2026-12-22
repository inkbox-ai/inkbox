import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { InkboxAPIError } from "../src/index.js";
import type { IMessageGroupConnection } from "../src/index.js";
import { IMessagesResource } from "../src/imessage/resources/imessages.js";
import { HttpTransport } from "../src/_http.js";

const g = JSON.parse(readFileSync(new URL("../../../tests/fixtures/imessage-group-connections.json", import.meta.url), "utf8"));
const owner = g.identity_id, code = g.code, id = g.pending.id;
const ok = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const last = () => {
  const [url, init] = vi.mocked(fetch).mock.calls.at(-1)!;
  return { url: new URL(String(url)), init: init!, body: typeof init?.body === "string" ? JSON.parse(init.body) : init?.body };
};
const resource = () => new IMessagesResource(new HttpTransport("test-only", "https://inkbox.ai/api/v1/imessage"));
afterEach(() => vi.unstubAllGlobals());

describe("iMessage group connections on shared numbers", () => {
  it("creates with only the agent and returns the number and code", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(ok(g.pending, 201)).mockResolvedValueOnce(ok(g.pending)));
    const result: IMessageGroupConnection = await resource().createGroupConnection({ agentIdentityId: owner });
    expect(last().url.pathname).toBe("/api/v1/imessage/group-connections");
    expect(last().init.method).toBe("POST");
    expect(last().body).toEqual({ agent_identity_id: owner });
    expect(new Headers(last().init.headers).has("Idempotency-Key")).toBe(false);
    expect(result).toEqual({
      id, agentIdentityId: owner, organizationId: "org_example", number: "+12025550190", origin: "code", code,
      status: "pending", releaseReason: null, expiresAt: new Date("2026-10-01T12:10:00Z"),
      conversationId: null, groupName: null, linkedAt: null, releasedAt: null,
      createdAt: new Date("2026-10-01T12:00:00Z"), updatedAt: new Date("2026-10-01T12:00:00Z"),
    });
    const again = await resource().createGroupConnection({ agentIdentityId: owner });
    expect([again.id, again.number, again.code]).toEqual([id, "+12025550190", code]);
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
      .mockResolvedValueOnce(ok([g.pending, g.direct])).mockResolvedValueOnce(ok([])));
    const active = await resource().getGroupConnection(id);
    expect(last().init.method).toBe("GET");
    expect(last().url.pathname).toBe(`/api/v1/imessage/group-connections/${id}`);
    expect(active.status).toBe("active");
    expect(active.groupName).toBeNull();
    expect(active.conversationId).toBe(g.active.conversation_id);
    expect(active.code).toBeNull();
    expect(active.linkedAt?.toISOString()).toBe("2026-10-01T12:03:00.000Z");
    const expired = await resource().getGroupConnection(id);
    expect([expired.status, expired.releaseReason, expired.code]).toEqual(["released", "expired", null]);
    expect(expired.releasedAt?.toISOString()).toBe("2026-10-01T12:12:00.000Z");
    const rows = await resource().listGroupConnections({ agentIdentityId: owner });
    expect(last().url.pathname).toBe("/api/v1/imessage/group-connections");
    expect(last().url.searchParams.get("agent_identity_id")).toBe(owner);
    expect(rows.map((row) => row.status)).toEqual(["pending", "active"]);
    expect(rows[1]).toMatchObject({ origin: "direct", code: null, expiresAt: null, linkedAt: rows[1].createdAt });
    expect(await resource().listGroupConnections()).toEqual([]);
    expect(last().url.search).toBe("");
  });

  it("changes the number and disconnects by connection ID", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(ok(g.changed)).mockResolvedValueOnce(new Response(null, { status: 204 })));
    const changed = await resource().changeGroupConnectionNumber(id);
    expect(last().init.method).toBe("POST");
    expect(last().url.pathname).toBe(`/api/v1/imessage/group-connections/${id}/change-number`);
    expect(last().init.body).toBeUndefined();
    expect([changed.id, changed.number, changed.code]).toEqual([id, g.changed.number, code]);
    expect(changed.expiresAt?.toISOString()).toBe("2026-10-01T12:15:00.000Z");
    await expect(resource().deleteGroupConnection(id)).resolves.toBeUndefined();
    expect(last().init.method).toBe("DELETE");
    expect(last().url.pathname).toBe(`/api/v1/imessage/group-connections/${id}`);
  });

  it("keeps the structured quota error", async () => {
    vi.stubGlobal("fetch", vi.fn().mockImplementation(async () => ok({ detail: g.quota_error }, 409)));
    const error = await resource().createGroupConnection({ agentIdentityId: owner }).catch((e) => e);
    expect(error).toBeInstanceOf(InkboxAPIError);
    expect(error.statusCode).toBe(409);
    expect(error.detail).toEqual(g.quota_error);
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

  it("escapes connection IDs and surfaces repeated disconnects", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(ok(g.disconnected))
      .mockResolvedValueOnce(ok({ detail: "Group connection not found" }, 404)));
    const released = await resource().getGroupConnection("id/with?path");
    expect(last().url.pathname).toBe("/api/v1/imessage/group-connections/id%2Fwith%3Fpath");
    expect(released.releaseReason).toBe("disconnected");
    expect(released.conversationId).toBe(g.active.conversation_id);
    await expect(resource().deleteGroupConnection(id)).rejects.toMatchObject({ statusCode: 404 });
  });

  it("does not retry a number change after an uncertain response", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("connection lost")));
    await expect(resource().changeGroupConnectionNumber(id)).rejects.toThrow();
    expect(fetch).toHaveBeenCalledTimes(1);
  });
});
