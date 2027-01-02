import { readFileSync } from "node:fs";
import { afterEach, expect, it, vi } from "vitest";
import { HttpTransport } from "../src/_http.js";
import { IMessagesResource } from "../src/imessage/resources/imessages.js";
import {
  parseIMessage, parseIMessageAssignment, parseIMessageConversation,
  parseIMessageConversationSummary, parseIMessageLine, parseIMessageConnection, parseIMessageReaction,
} from "../src/imessage/types.js";

const f = JSON.parse(readFileSync(new URL("../../../tests/fixtures/imessage-lines.json", import.meta.url), "utf8"));
const api = new IMessagesResource(new HttpTransport("test-only", "https://inkbox.ai/api/v1/imessage"));
const response = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { "content-type": "application/json" },
});
const last = () => {
  const [url, init] = vi.mocked(fetch).mock.calls.at(-1)!;
  return { url: new URL(String(url)), method: init?.method, headers: new Headers(init?.headers),
    body: init?.body ? JSON.parse(String(init.body)) : undefined };
};
afterEach(() => vi.unstubAllGlobals());

it("lists owned lines independently and sends one atomic claim per attempt", async () => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(response(f.inventory))
    .mockImplementation(async () => response(f.added, 201)));
  const result = await api.listLines();
  expect(last().url.pathname).toBe("/api/v1/imessage/lines");
  expect(last().url.search).toBe("");
  expect(result.inkboxShared.agentCount).toBe(1);
  expect(result.lines[1].agentIdentityId).toBeNull();
  for (let attempt = 0; attempt < 2; attempt++) {
    const added = await api.addLines({ idempotencyKey: "claim" });
    expect(added.lines).toEqual(result.lines.slice(0, 1));
    expect(last().headers.get("Idempotency-Key")).toBe("claim");
    expect(last().body).toEqual({ quantity: 1 });
  }
  await api.addLines({ quantity: 10, idempotencyKey: "batch" });
  expect(last().body).toEqual({ quantity: 10 });
  expect(fetch).toHaveBeenCalledTimes(4);
});

it("rejects invalid requests before sending", async () => {
  vi.stubGlobal("fetch", vi.fn());
  for (const quantity of [0, 11, 1.5, NaN]) {
    await expect(api.addLines({ quantity, idempotencyKey: "claim" })).rejects.toThrow(/quantity/);
  }
  for (const idempotencyKey of ["", "a".repeat(256)]) {
    await expect(api.addLines({ idempotencyKey })).rejects.toThrow(/idempotencyKey/);
  }
  await expect(api.searchConnections({ includeEnded: true, q: " " })).rejects.toThrow(/q or participants is required/);
  await expect(api.searchConnections({ participants: [] })).rejects.toThrow(/between 1 and 100/);
  await expect(api.searchConnections({ q: "agent", status: "no_messages", includeEnded: true })).rejects.toThrow();
  await expect(api.searchConnections({ limit: 101 })).rejects.toThrow();
  for (const id of ["", "counts"]) await expect(api.getConnection(id)).rejects.toThrow(/UUID/);
  expect(fetch).not.toHaveBeenCalled();
});

it("shares a spare and stops sharing with the same line ID", async () => {
  const spare = f.inventory.lines[1];
  vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(response(f.shared)).mockResolvedValueOnce(response(spare)));
  const shared = await api.shareLine(spare.id);
  expect(last().url.pathname).toBe("/api/v1/imessage/lines/" + spare.id);
  expect(last().method).toBe("PATCH");
  expect(last().body).toEqual({ line_type: "organization_shared" });
  expect((await api.stopSharingLine(shared.id)).lineType).toBe("dedicated");
  expect(last().body).toEqual({ line_type: "dedicated" });
});

it("keeps query, opaque cursor, page counts and end reasons separate", async () => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(response(f.page))
    .mockResolvedValueOnce(response({ items: [f.future], has_groups: true }))
    .mockResolvedValueOnce(response(f.counts)));
  const filters = { q: "+1 (202)", includeEnded: true, agentIdentityId: f.future.agent_identity_id, limit: 4 };
  const page = await api.searchConnections(filters);
  expect(page.connectedCount).toBe(2);
  expect(page.items[1].codeExpiresAt).toBeInstanceOf(Date);
  expect(page.items[2]).toMatchObject({ endReason: "line_unshared", canDisconnect: false });
  expect(page.items[3]).toMatchObject({ endReason: null, lineType: "inkbox_shared" });
  const next = await api.searchConnections({ ...filters, cursor: page.nextCursor! });
  expect(last().url.pathname).toBe("/api/v1/imessage/connections");
  expect(Object.fromEntries(last().url.searchParams)).toEqual({
    q: filters.q, include_ended: "true", agent_identity_id: filters.agentIdentityId, limit: "4", cursor: "page+/=",
  });
  expect(next.connectedCount).toBeNull();
  expect(next.items[0]).toMatchObject({
    status: "future_status", localNumber: null, lineType: "future_line", endReason: "future_reason",
  });
  expect((await api.getConnectionCounts()).agents[0]).toEqual({
    agentIdentityId: filters.agentIdentityId, personCount: 1, groupCount: 1,
  });
  expect(last().url.pathname).toBe("/api/v1/imessage/connections/counts");
});

it("finds exact addresses with ended rows, and reads one connection by ID", async () => {
  const ended = f.page.items[2];
  vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(response(f.page)).mockResolvedValueOnce(response(ended)));
  await api.searchConnections({ participants: ["+12025550101", "pat@example.com"], includeEnded: true });
  expect(last().url.searchParams.getAll("participants")).toEqual(["+12025550101", "pat@example.com"]);
  expect(last().url.searchParams.get("include_ended")).toBe("true");
  expect(last().url.searchParams.has("q")).toBe(false);
  expect(await api.getConnection(ended.id)).toMatchObject({ id: ended.id, endReason: "line_unshared" });
  expect(last().url.pathname).toBe("/api/v1/imessage/connections/" + ended.id);
});

it.each([402, 403, 409, 503])("surfaces HTTP %i without retrying a claim", async (status) => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(response({ detail: { error: "line_error", message: "Cannot add lines." } }, status)));
  await expect(api.addLines({ idempotencyKey: "claim" })).rejects.toMatchObject({ statusCode: status });
  expect(fetch).toHaveBeenCalledTimes(1);
});

it("preserves optional metadata without inferring a type from the number", () => {
  expect(parseIMessageReaction(f.reaction)).toMatchObject({ localNumber: null, lineType: "inkbox_shared" });
  const old = JSON.parse(readFileSync(new URL("../../../tests/fixtures/imessage_sender_addresses.json", import.meta.url), "utf8"));
  const fields = { line_type: "future_line", local_number: "+12025550101" };
  for (const row of [
    parseIMessage({ ...old.message, ...fields }), parseIMessageAssignment({ ...old.assignment, ...fields }),
    parseIMessageConversation({ ...old.conversation, ...fields }),
    parseIMessageConversationSummary({ ...old.conversation, ...fields }),
  ]) expect(row).toMatchObject({ localNumber: fields.local_number, lineType: fields.line_type });
  expect(parseIMessage(old.message)).toMatchObject({ localNumber: null, lineType: null });
  expect(parseIMessageLine({ ...f.shared, status: "future", line_type: undefined })).toMatchObject({ status: "future", lineType: null });
  expect(parseIMessageConnection({ ...f.future, end_reason: undefined })).toMatchObject({ endReason: null });
});
