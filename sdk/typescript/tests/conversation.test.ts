import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { prepareConversation, validateConversation } from "../src/conversation.js";

const wire = JSON.parse(readFileSync(new URL("../../../contracts/conversation-v1.json", import.meta.url), "utf8"));
const base = wire.bundle;
const message = base.history[0];

for (const test of wire.cases) {
  it(test.name, () => {
    const result = prepareConversation({ ...base, mode: test.mode }, { knownIds: test.known, budget: test.budget });
    expect(result).toEqual({
      history: test.ids.map((id: string) => base.history.find((item: {id: string}) => item.id === id)),
      session_key: wire.session_keys[test.mode],
      temporary: test.truncated ? wire.omission : "",
      truncated: test.truncated ?? false,
    });
  });
}

it("separates temporary notes and scopes a session independently of the run", () => {
  const result = prepareConversation({ ...base, ...wire.enrichment });
  expect(result.temporary).toBe(wire.temporary);
  expect(prepareConversation({ ...base, truncated: true }).temporary).toBe(wire.omission);
  for (const key of ["organization_id", "identity_id", "activation_id", "scope_revision", "channel", "conversation_id"]) {
    expect(prepareConversation({ ...base, [key]: "other" }).session_key).not.toBe(result.session_key);
  }
  expect(prepareConversation({ ...base, execution_id: "next", trigger_id: "next" }).session_key).toBe(result.session_key);
  const recent = Array.from({ length: 6 }, (_, n) => ({
    channel: "call", at: `2026-01-01T10:00:00.00000${n}Z`, id: String(n),
  }));
  expect(prepareConversation({ ...base, recent }).temporary)
    .toBe("Other recent correspondence: " + JSON.stringify(recent.slice(1).reverse()));
});

it("limits before removing known entries and counts formatted UTF-8 bytes", () => {
  const rows = Array.from({ length: 31 }, (_, n) => ({ ...message, id: String(n) }));
  expect(prepareConversation({ ...base, history: rows.slice(0, 30) }).history).toEqual(rows.slice(0, 30));
  const result = prepareConversation({ ...base, history: rows }, { knownIds: [["30", "2"]] });
  expect(result.truncated).toBe(true);
  expect(result.history).toEqual(rows.slice(1, 30));
  const large = { ...message, text: "🌱" };
  large.text += "x".repeat(8000 - Buffer.byteLength(JSON.stringify([large])));
  expect(prepareConversation({ ...base, history: [large] }).history).toEqual([large]);
  large.text += "x";
  expect(prepareConversation({ ...base, history: [large] }, { budget: 9000 }))
    .toMatchObject({ history: [], temporary: wire.omission });
});

it("rejects malformed bundles and options", () => {
  for (const patch of wire.invalid)
    expect(() => validateConversation({ ...base, ...patch })).toThrow(TypeError);
  for (const patch of wire.invalid_messages)
    expect(() => prepareConversation({ ...base, history: [{ ...message, ...patch }] })).toThrow(TypeError);
  for (const knownIds of wire.invalid_known)
    expect(() => prepareConversation(base, { knownIds })).toThrow(TypeError);
  for (const budget of wire.invalid_budgets)
    expect(() => prepareConversation(base, { budget })).toThrow(TypeError);
  expect(() => prepareConversation({ ...base, history: [message, { ...message, text: "changed" }] })).toThrow(TypeError);
});
