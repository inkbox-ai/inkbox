import { readFileSync } from "node:fs";
import { afterEach, expect, it, vi } from "vitest";
import { Inkbox, PhoneRuleAction, PhoneRuleMatchType } from "../src/index.js";
import { parseContact } from "../src/contacts/types.js";
import { parsePhoneContactRule, parsePhoneIdentityContactRule } from "../src/phone/types.js";
import { parseWhatsAppConversation, parseWhatsAppConversationSummary, parseWhatsAppMessage, parseWhatsAppReaction } from "../src/whatsapp.js";
const load = (name: string) => JSON.parse(readFileSync(new URL(`../../../tests/fixtures/${name}`, import.meta.url), "utf8"));
const f = load("whatsapp-usernames.json"), group = load("whatsapp-groups.json"), direct = load("whatsapp.json");
const ok = (body: unknown) => new Response(JSON.stringify(body), { headers: { "content-type": "application/json" } });
const client = () => new Inkbox({ apiKey: "synthetic-test-key", baseUrl: "https://example.com" });
afterEach(() => vi.unstubAllGlobals());

it("parses sender, mention, and reaction usernames", () => {
  const message = parseWhatsAppMessage(f.message);
  expect(message.senderNumber).toBeNull(); expect(message.senderUsername).toBe("oak_tree");
  expect(message.isBlocked).toBe(false);
  expect(message.mentions).toEqual([
    { text: "@garden.friend", phoneNumber: null, isAgent: false, username: "garden.friend" },
    { text: "@+15555550101", phoneNumber: "+15555550101", isAgent: false, username: null },
  ]);
  expect(message.reactions[0].remoteNumber).toBeNull();
  expect(message.reactions[0].remoteUsername).toBe("garden.friend");
  expect(parseWhatsAppReaction(f.reaction).remoteUsername).toBe("garden.friend");
});

it("defaults usernames and members to null for responses without them", () => {
  for (const raw of [group.message, group.blocked_inbound_message, direct.message])
    expect(parseWhatsAppMessage(raw).senderUsername).toBeNull();
  expect(parseWhatsAppReaction(group.reaction).remoteUsername).toBeNull();
  expect(parseWhatsAppConversation(group.conversation).members).toBeNull();
  expect(parseWhatsAppConversationSummary(group.summary).members).toBeNull();
  expect(parseWhatsAppConversation(direct.conversation).members).toBeNull();
  expect(parseWhatsAppConversation({ ...group.conversation, members: null }).members).toBeNull();
});

it.each([[parseWhatsAppConversation, "conversation"], [parseWhatsAppConversationSummary, "summary"]] as const)(
  "lists group members without a visible number (%#)", (parse, key) => {
    const conversation = parse(f[key]);
    expect(conversation.members).toEqual([
      { phoneNumber: "+15555550101", username: null },
      { phoneNumber: null, username: "oak_tree" },
      { phoneNumber: "+15555550102", username: "garden.friend" },
      { phoneNumber: null, username: null },
    ]);
    expect(conversation.participants).toEqual(["+15555550101", "+15555550102"]);
    expect(conversation.unresolvedParticipantCount).toBe(2);
  });

it("keeps contact WhatsApp usernames separate from phones", () => {
  const contact = parseContact(f.contact);
  expect(contact.whatsappUsernames).toEqual(["oak_tree"]);
  expect(contact.phones).toEqual([]); expect(contact.emails).toEqual([]);
  expect(parseContact({ ...f.contact, whatsapp_usernames: undefined }).whatsappUsernames).toEqual([]);
  expect(parseContact({ ...f.contact, whatsapp_usernames: null }).whatsappUsernames).toEqual([]);
});

it("creates and filters username rules without changing the target", async () => {
  const fetch = vi.fn<typeof globalThis.fetch>();
  vi.stubGlobal("fetch", fetch);
  fetch.mockResolvedValueOnce(ok(f.rule));
  const rule = await client().phoneIdentityContactRules.create(f.agent_handle, {
    action: PhoneRuleAction.BLOCK, matchTarget: f.create_rule.match_target, matchType: PhoneRuleMatchType.WHATSAPP_USERNAME });
  expect(new URL(String(fetch.mock.calls[0][0])).pathname).toBe(`/api/v1/identities/${f.agent_handle}/phone-contact-rules`);
  expect(JSON.parse(String(fetch.mock.calls[0][1]?.body))).toEqual(f.create_rule);
  expect(rule.matchType).toBe(PhoneRuleMatchType.WHATSAPP_USERNAME);
  expect(rule.matchTarget).toBe("oak_tree"); expect(rule.contact).toBeNull();

  fetch.mockResolvedValueOnce(ok(f.rules));
  const rules = await client().phoneIdentityContactRules.list(f.agent_handle, { matchType: PhoneRuleMatchType.WHATSAPP_USERNAME });
  expect(new URL(String(fetch.mock.calls[1][0])).searchParams.get("match_type")).toBe("whatsapp_username");
  expect(rules.map((row) => row.matchType)).toEqual(["exact_number", "whatsapp_username", "future_match"]);
  expect(rules.map((row) => row.renamedTo)).toEqual([null, "oak.grove", null]);
});

it("keeps match types this version does not know", () => {
  expect(parsePhoneIdentityContactRule(f.rules[2]).matchType).toBe("future_match");
  expect(parsePhoneContactRule(f.legacy_future_rule).matchType).toBe("future_match");
  expect(parsePhoneContactRule(f.legacy_rule).matchType).toBe(PhoneRuleMatchType.WHATSAPP_USERNAME);
});
