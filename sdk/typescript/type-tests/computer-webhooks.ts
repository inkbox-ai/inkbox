// sdk/typescript/type-tests/computer-webhooks.ts
import type { ComputerWebhookPayload } from "../dist/index.js";

const failed: ComputerWebhookPayload = {
  id: "evt_computer", event_type: "computer.failed", timestamp: "2026-12-01T00:00:00Z",
  data: {computer_id: "c1", identity_id: "i1", agent_handle: "agent", state: "failed", failure_category: "boot"},
};
void failed;
// @ts-expect-error computer events carry timestamp, not created_at
const legacy: ComputerWebhookPayload = {id: "evt", event_type: "computer.started", created_at: "t", data: failed.data};
void legacy;
