// sdk/typescript/type-tests/hosting.ts
import type { HostingCapabilities, ModelKey, ModelKeyInput, HostingModel, HostingUpdate, ScheduleHistory, HostedWorkspace } from "../dist/index.js";

const model: HostingModel = "gpt-6.1-terra";
const update: HostingUpdate = {expectedGeneration: 1, defaultModel: model, tier: "medium", idleTimeoutSeconds: 60};
void update;
const anthropic: HostingUpdate = {expectedGeneration: 0, harness: "claude_code", defaultModel: "claude-sonnet-5-5", credentialBindingId: "key"};
const deepseek: HostingUpdate = {expectedGeneration: 0, harness: "deepseek", defaultModel: "deepseek-v4-pro", credentialBindingId: "key"};
void anthropic;
void deepseek;
const threeMinutes: HostingUpdate = {
  expectedGeneration: 1, idleTimeoutSeconds: 180, executionMode: "ephemeral", ephemeralMcpServerIds: [],
};
void threeMinutes;
const fiveMinutes: HostingUpdate = {expectedGeneration: 1, idleTimeoutSeconds: 300};
void fiveMinutes;
const alwaysOn: HostingUpdate = {expectedGeneration: 1, harness: "pi", idleStopEnabled: false};
const hour: HostingUpdate = {expectedGeneration: 1, idleTimeoutSeconds: 3600};
void hour;
// @ts-expect-error Arbitrary idle intervals are not supported.
const arbitraryInterval: HostingUpdate = {expectedGeneration: 1, idleTimeoutSeconds: 600};
// @ts-expect-error Hosted agents have one fixed size.
const unsupportedSize: HostingUpdate = {expectedGeneration: 1, tier: "small"};
void unsupportedSize;
void alwaysOn;
void arbitraryInterval;

async function readHistory(workspace: HostedWorkspace): Promise<ScheduleHistory> {
  const history = await workspace.scheduleHistory("schedule");
  const completeness: "partial" | "unavailable" = history.history_completeness;
  const conversation: string | null = history.conversation_id;
  const cursor: string | null | undefined = history.next_cursor;
  if (cursor) await workspace.scheduleHistory("schedule", cursor, 20);
  for (const run of history.items) {
    if (conversation && run.turn_id) {
      await workspace.messages(conversation, undefined, undefined, 50, {turn_id: run.turn_id});
    }
    for (const ref of run.output_references ?? []) {
      await workspace.messages(ref.conversation_id, undefined, undefined, 50, {message_id: ref.message_id});
    }
  }
  // @ts-expect-error Schedule history cursors are opaque strings.
  await workspace.scheduleHistory("schedule", 101);
  void completeness;
  void conversation;
  return history;
}
void readHistory;

const routed: HostingUpdate = {expectedGeneration: 0, defaultModel: "or-anthropic-claude-sonnet-5.6", catalogRevision: "revision"};
const routerKey: ModelKeyInput = {provider: "openrouter", name: "Router", apiKey: "synthetic", verifyInference: true};
declare const readKey: ModelKey;
// @ts-expect-error A future provider can be read but cannot be written.
const unknownKey: ModelKeyInput = {...routerKey, provider: readKey.provider};
declare const catalog: HostingCapabilities;
const routeLabel: string | undefined = catalog.items[0].providers[0].routes?.[0].label;
void [routed, unknownKey, routeLabel];
