// sdk/typescript/type-tests/hosting.ts
import type { ExecutionGrant, HostingModel, HostingUpdate, ScheduleHistory, HostedWorkspace } from "../dist/index.js";

const grant: ExecutionGrant = {contacts: ["example"], addresses: [], operations: ["send"]};
const reviewed: ExecutionGrant = {...grant, reviewed_addresses: ["recipient@example.test"]};
void reviewed;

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
  // @ts-expect-error Schedule history is not a cursor-paginated endpoint.
  history.next_cursor;
  void completeness;
  void conversation;
  return history;
}
void readHistory;
