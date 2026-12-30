import { expect, it, vi } from "vitest";
import { Inkbox } from "../src/index.js";
import { IdentitiesResource } from "../src/identities/resources/identities.js";
import type { HttpTransport } from "../src/_http.js";
import { ComputersResource } from "../src/computers.js";
import { readFileSync } from "node:fs";

it("retains qualified provider choices and the selected admission key", async () => {
  const wire = JSON.parse(readFileSync(new URL("../../../contracts/hosting-capabilities.json", import.meta.url), "utf8"));
  const http = {get: vi.fn().mockResolvedValue(wire), post: vi.fn().mockResolvedValue({allowed: true})};
  const resource = new ComputersResource(http as unknown as HttpTransport);
  expect(await resource.hostingCapabilities()).toEqual(wire);
  expect(http.get).toHaveBeenCalledExactlyOnceWith("/computers/hosting/capabilities", {include_pi: "true", version: "2", execution_mode: "persistent"});
  expect(await resource.hostingAdmission({harness:"claude_code", shapeId:"v1-cpu2-ram8gb", credentialBindingId:"key", defaultModel:"claude-sonnet-5-5"})).toBe(true);
  expect(http.post).toHaveBeenCalledExactlyOnceWith("/computers/hosting/admission", {
    harness:"claude_code",tier:undefined,shape_id:"v1-cpu2-ram8gb",credential_binding_id:"key",default_model:"claude-sonnet-5-5",catalog_revision:undefined,
  });
});

it("keeps provider and retry identity when saving model keys", async () => {
  const key = {id:"key",name:"Example",provider:"anthropic",display_suffix:"-key",version:1,revoked:false};
  const http = {get:vi.fn().mockResolvedValue({items:[key]}), post:vi.fn().mockResolvedValue(key),put:vi.fn(),deleteWithResponse:vi.fn()};
  const resource = new ComputersResource(http as unknown as HttpTransport);
  const input = {provider:"anthropic" as const,name:"Example",apiKey:"synthetic-provider-key"};
  expect(await resource.modelKeys()).toEqual([key]);
  expect(await resource.createModelKey(input,"create-once")).toEqual(key);
  expect(http.post).toHaveBeenCalledExactlyOnceWith("/computers/secret-bindings", {provider:"anthropic",name:"Example",api_key:input.apiKey}, {headers:{"Idempotency-Key":"create-once"}});
  await resource.rotateModelKey("key/path",input,1);
  expect(http.put).toHaveBeenCalledExactlyOnceWith("/computers/secret-bindings/key%2Fpath",{provider:"anthropic",name:"Example",api_key:input.apiKey,expected_version:1});
  await resource.revokeModelKey("key/path");
  expect(http.deleteWithResponse).toHaveBeenCalledExactlyOnceWith("/computers/secret-bindings/key%2Fpath");
});

it("preserves shape catalog values without reserving capacity", async () => {
  const wire = JSON.parse(readFileSync(new URL("../../../contracts/computer-shapes.json", import.meta.url), "utf8"));
  const http = {get: vi.fn().mockResolvedValue(wire)};
  expect(await new ComputersResource(http as unknown as HttpTransport).shapes()).toEqual(wire);
  expect(http.get).toHaveBeenCalledExactlyOnceWith("/computers/shapes");
});

it("serializes an optional shape preference and reads it without changing legacy tiers", async () => {
  const http = {put: vi.fn().mockResolvedValue({ mode: "inkbox", identity_id: "identity", shape_id: "v1-cpu2-ram8gb" })};
  const result = await new IdentitiesResource(http as unknown as HttpTransport).updateHosting("example", {
    expectedGeneration: 0, shapeId: "v1-cpu2-ram8gb",
  });
  expect(result.shapeId).toBe("v1-cpu2-ram8gb");
  expect(JSON.parse(JSON.stringify(http.put.mock.calls[0][1]))).toEqual({ expected_generation: 0, shape_id: "v1-cpu2-ram8gb" });
});

it("encodes handles and preserves empty triggers, explicit credits and omitted choices", async () => {
  const wire = {mode:"inkbox",identity_id:"identity",state:"provisioning",generation:2,applied_generation:1};
  const http = {get:vi.fn().mockResolvedValue(wire),put:vi.fn().mockResolvedValue(wire)};
  const resource = new IdentitiesResource(http as unknown as HttpTransport);
  expect((await resource.getHosting("@agent/one")).appliedGeneration).toBe(1);
  expect(http.get).toHaveBeenCalledWith("/%40agent%2Fone/hosting");
  await resource.updateHosting("agent",{expectedGeneration:1,triggerEvents:[],credentialBindingId:null});
  expect(JSON.parse(JSON.stringify(http.put.mock.calls[0][1]))).toEqual({expected_generation:1,trigger_events:[],credential_binding_id:null});
  await resource.updateHosting("agent",{expectedGeneration:2,enabled:false});
  expect(JSON.parse(JSON.stringify(http.put.mock.calls[1][1]))).toEqual({expected_generation:2,enabled:false});
});

it("saves and reads the persistent hosting default model", async () => {
  const wire = {mode:"inkbox",identity_id:"identity",state:"ready",generation:2,applied_generation:2,default_model:"gpt-6-luna"};
  const http = {get:vi.fn().mockResolvedValue(wire),put:vi.fn().mockResolvedValue(wire)};
  const resource = new IdentitiesResource(http as unknown as HttpTransport);
  expect((await resource.getHosting("agent")).defaultModel).toBe("gpt-6-luna");
  expect((await resource.updateHosting("agent", {expectedGeneration:1,defaultModel:"gpt-6-luna"})).defaultModel).toBe("gpt-6-luna");
  expect(JSON.parse(JSON.stringify(http.put.mock.calls[0][1]))).toEqual({expected_generation:1,default_model:"gpt-6-luna"});
});


it("reads default trigger events and the setup quota blocker", async () => {
  const blocker = {resource: "machines", usage: 1, limit: 1};
  const http = {get: vi.fn()
    .mockResolvedValueOnce({mode: "inkbox", identity_id: "identity", state: "error", generation: 1, applied_generation: 0,
      last_error: "hosting_quota_exceeded", quota_blocker: blocker, default_trigger_events: ["message.received", "computer.failed"]})
    .mockResolvedValueOnce({mode: "inkbox", identity_id: "identity", state: "ready", generation: 1, applied_generation: 1})};
  const resource = new IdentitiesResource(http as unknown as HttpTransport);
  const blocked = await resource.getHosting("agent");
  expect(blocked.quotaBlocker).toEqual(blocker);
  expect(blocked.defaultTriggerEvents).toEqual(["message.received", "computer.failed"]);
  expect(await resource.getHosting("agent")).toMatchObject({quotaBlocker: null, defaultTriggerEvents: []});
});

it("paginates delivery status and retries the same escaped delivery ID", async () => {
  const item = {id: "event", event: "message.received", state: "expired", attempts: 3,
    received_at: "2026-01-01T00:00:00Z", last_error: "unavailable", retryable: true};
  const http = {get: vi.fn().mockResolvedValue({items: [item]}), post: vi.fn().mockResolvedValue({queued: true})};
  const resource = new IdentitiesResource(http as unknown as HttpTransport);
  expect((await resource.listHostingDeliveries("@example", "cursor"))[0].receivedAt).toBe(item.received_at);
  expect(http.get).toHaveBeenCalledWith("/%40example/hosting/deliveries", {before: "cursor"});
  expect(await resource.retryHostingDelivery("@example", "id/path")).toBe(true);
  expect(http.post).toHaveBeenCalledWith("/%40example/hosting/deliveries/id%2Fpath/retry", {});
});

it("reads computer history and conversation cursors without lifecycle writes", async () => {
  const {ComputersResource} = await import("../src/computers.js");
  const http = {get: vi.fn().mockResolvedValue({items: [], status: "not_running"}), post: vi.fn()};
  const computers = new ComputersResource(http as unknown as HttpTransport);
  expect((await computers.usageHistory("machine/path", "7d")).items).toEqual([]);
  expect(http.get).toHaveBeenLastCalledWith("/computers/machines/machine%2Fpath/usage/history", {window: "7d"});
  expect((await computers.conversations("machine")).status).toBe("not_running");
  await computers.conversation("machine", "session/a", "42");
  expect(http.get).toHaveBeenLastCalledWith("/computers/machines/machine/conversations", {session_id: "session/a", before: "42"});
  await computers.sessionRuns("session/a");
  expect(http.get).toHaveBeenLastCalledWith("/computers/sessions/session%2Fa/runs");
  expect(http.post).not.toHaveBeenCalled();
});


it("preserves selected template defaults, legacy metadata, and unavailable harnesses", async () => {
  const {readFileSync} = await import("node:fs");
  const {ComputersResource} = await import("../src/computers.js");
  const wire = JSON.parse(readFileSync(new URL("../../../contracts/computer-templates.json", import.meta.url), "utf8"));
  const http = {get: vi.fn().mockResolvedValue(wire)};
  const result = await new ComputersResource(http as unknown as HttpTransport).templates();
  expect(http.get).toHaveBeenCalledExactlyOnceWith("/computers/templates", {include_all_harnesses: "true", include_pi: "true"});
  expect(result.hosted_defaults.codex?.id).toBe("codex-current");
  expect(result.hosted_defaults.codex?.total_disk_bytes).toBe(12000000000);
  expect(result.hosted_defaults.hermes).toBeNull();
  expect(result.items[0].software.os).toBeNull();
});

it("consumes the authoritative server hosting fixture", async () => {
  const {readFileSync} = await import("node:fs");
  const wire = JSON.parse(readFileSync(new URL("../../../contracts/hosted-workspace-v1.json", import.meta.url), "utf8"));
  const http = {put: vi.fn().mockResolvedValue(wire.hosting)};
  const result = await new IdentitiesResource(http as unknown as HttpTransport).updateHosting("example", {
    expectedGeneration: 1, defaultModel: "gpt-6-luna", credentialBindingId: null, triggerEvents: [],
  });
  expect(JSON.parse(JSON.stringify(http.put.mock.calls[0][1]))).toEqual(wire.hosting_update);
  expect(result.defaultModel).toBe(wire.hosting.default_model);
});

it("preserves old defaults, validates execution settings and reads recent executions", async () => {
  const wire = {mode: "inkbox", identity_id: "agent"};
  const http = {get: vi.fn().mockResolvedValue(wire), put: vi.fn().mockResolvedValue({
    ...wire, execution_mode: "ephemeral", ephemeral_available: true, ephemeral_trigger_events: ["message.received"], idle_timeout_seconds: 180,
  })};
  const resource = new IdentitiesResource(http as unknown as HttpTransport);
  expect(await resource.getHosting("example")).toMatchObject({
    executionMode: "persistent", ephemeralAvailable: false, ephemeralMcpServerIds: [], ephemeralTriggerEvents: [], idleTimeoutSeconds: 60,
  });
  const update = {expectedGeneration: 1, executionMode: "ephemeral" as const, ephemeralMcpServerIds: ["one"],
    reviewedMcpVersions: {one: 2},
    idleStopEnabled: true, idleTimeoutSeconds: 180 as const};
  expect(await resource.updateHosting("example", update)).toMatchObject({
    executionMode: "ephemeral", ephemeralAvailable: true, ephemeralTriggerEvents: ["message.received"], idleTimeoutSeconds: 180,
  });
  expect(JSON.parse(JSON.stringify(http.put.mock.calls[0][1]))).toEqual({
    expected_generation: 1, execution_mode: "ephemeral", ephemeral_mcp_server_ids: ["one"],
    reviewed_mcp_versions: {one: 2},
    idle_stop_enabled: true, idle_timeout_seconds: 180,
  });
  for (const invalid of [{reviewedMcpVersions: {one: 0}}, {reviewedMcpVersions: {two: 1}},
    {executionMode: null}, {idleTimeoutSeconds: 181}, {ephemeralMcpServerIds: [""]}, {expectedGeneration: true}]) {
    await expect(resource.updateHosting("example", {...update, ...invalid} as never)).rejects.toThrow(TypeError);
  }
  expect(http.put).toHaveBeenCalledTimes(1);
  http.get.mockResolvedValue({items: [{
    id: "one", trigger: "message", state: "running", created_at: "2026-01-01T00:00:00Z",
    duration_ms: null, queue_ms: 0, reason: null, tools: [{name: "lookup", status: "ok", extra: 1}],
  }], next_before: "next"});
  await expect(resource.listHostingExecutions("example", {before: "bad"})).rejects.toThrow(TypeError);
  const page = await resource.listHostingExecutions("@example/one", {before: "00000000-0000-4000-8000-000000000001"});
  expect(page.nextBefore).toBe("next");
  expect(page.temporaryVcpuSeconds24h).toBeUndefined();
  expect(page.items[0].mailMessageId).toBeUndefined();
  expect(page.items[0].finishedAt).toBeUndefined();
  expect(page.items[0].queueMs).toBe(0);
  expect(page.items[0].tools).toEqual([{name: "lookup", status: "ok"}]);
  expect(http.get).toHaveBeenCalledWith("/%40example%2Fone/hosting/executions", {limit: 20, before: "00000000-0000-4000-8000-000000000001"});
});

it("returns first-page usage and the visible message ID", async () => {
  const http = {get: vi.fn().mockResolvedValue({items: [{
    id: "one", trigger: "message.received", state: "completed", created_at: "2026-01-01T00:00:00Z",
    duration_ms: 15, queue_ms: 1, reason: null, tools: [], mail_message_id: "mail-1", finished_at: "2026-01-01T00:00:01Z",
  }], next_before: null, temporary_vcpu_seconds_24h: 0})};
  const page = await new IdentitiesResource(http as unknown as HttpTransport).listHostingExecutions("example");
  expect(page.temporaryVcpuSeconds24h).toBe(0);
  expect(page.items[0].mailMessageId).toBe("mail-1");
  expect(page.items[0].finishedAt).toBe("2026-01-01T00:00:01Z");
});

it("forwards the admin key when reading recent executions", async () => {
  const fetch = vi.spyOn(globalThis, "fetch").mockImplementation(async () => Response.json({items: [], next_before: null}));
  try {
    const client = new Inkbox({apiKey: "synthetic-admin-key", baseUrl: "https://example.test"});
    expect((await client.identities.listHostingExecutions("example")).items).toEqual([]);
    const [url, init] = fetch.mock.calls[0];
    expect(String(url)).toBe("https://example.test/api/v1/identities/example/hosting/executions?limit=20");
    expect(init?.method).toBe("GET");
    expect(new Headers(init?.headers).get("X-API-Key")).toBe("synthetic-admin-key");
  } finally {
    fetch.mockRestore();
  }
});

it("refreshes only the selected hosted event or caller message and propagates refusals", async () => {
  const { AgentIdentity } = await import("../src/agent_identity.js");
  const post = vi.fn().mockResolvedValue({ id: "event", hosted_delivery: { conversation: {} } });
  const identities = new IdentitiesResource({ post } as unknown as HttpTransport);
  const agent = new AgentIdentity(
    { agentHandle: "a/b" } as ConstructorParameters<typeof AgentIdentity>[0],
    { identities } as Inkbox,
  );
  const event = { activationId: "current", eventId: "event" };
  const task = { activationId: "current", taskId: "task", messageId: "question" };
  expect(await agent.refreshHostedConversation(event)).toHaveProperty("hosted_delivery.conversation");
  expect(post).toHaveBeenCalledWith("/a%2Fb/hosting/conversation-context", {
    activation_id: "current", event_id: "event",
  });
  await agent.refreshHostedConversation(task);
  expect(post).toHaveBeenLastCalledWith("/a%2Fb/hosting/conversation-context", {
    activation_id: "current", task_id: "task", message_id: "question",
  });
  for (const ref of [{ ...task, ...event }, { ...task, messageId: "" }, { ...event, activationId: "" }]) {
    await expect(agent.refreshHostedConversation(ref as typeof event)).rejects.toThrow(TypeError);
  }
  expect(post).toHaveBeenCalledTimes(2);
  post.mockRejectedValueOnce(new Error("unavailable"));
  await expect(agent.refreshHostedConversation(event)).rejects.toThrow("unavailable");
});

it("discovers the applied catalog and reads mixed providers without widening key writes", async () => {
  const wire = JSON.parse(readFileSync(new URL("../../../contracts/hosting-capabilities-v2.json", import.meta.url), "utf8"));
  const keys = JSON.parse(readFileSync(new URL("../../../contracts/model-keys-v2.json", import.meta.url), "utf8"));
  const http = { get: vi.fn().mockResolvedValue(wire), post: vi.fn(), put: vi.fn() };
  const resource = new ComputersResource(http as unknown as HttpTransport);
  const catalog = await resource.hostingCapabilities({executionMode: "ephemeral", identityId: "agent"});
  expect(catalog).toEqual(wire);
  expect(catalog.items[0]?.scoped_model_operations).toBe(true);
  expect(catalog.items[0]?.providers[3]?.routes?.[1]?.model_author).toBe("google");
  expect(http.get).toHaveBeenCalledExactlyOnceWith("/computers/hosting/capabilities", {
    include_pi: "true", version: "2", execution_mode: "ephemeral", identity_id: "agent",
  });
  await resource.hostingCapabilities({machineId: "machine"});
  expect(http.get).toHaveBeenLastCalledWith("/computers/hosting/capabilities", {
    include_pi: "true", version: "2", execution_mode: "persistent", machine_id: "machine",
  });
  expect(() => resource.hostingCapabilities({machineId: "m", identityId: "i"})).toThrow();
  http.get.mockResolvedValueOnce(keys).mockResolvedValueOnce(keys.items[0]);
  expect(await resource.modelKeys()).toEqual(keys.items);
  expect(http.get).toHaveBeenLastCalledWith("/computers/secret-bindings", {version: "2"});
  expect((await resource.modelKey("key/path")).provider).toBe("openrouter");
  expect(http.get).toHaveBeenLastCalledWith("/computers/secret-bindings/key%2Fpath", {version: "2"});
  const input = {provider: "openrouter" as const, name: "Router", apiKey: "synthetic"};
  const body = {provider: "openrouter", name: "Router", api_key: "synthetic"};
  await resource.createModelKey(input, "once");
  await resource.rotateModelKey("router", input, 1);
  expect(() => resource.createModelKey({...input, provider: keys.items[2].provider}, "twice")).toThrow();
  expect(() => resource.rotateModelKey("router", {...input, provider: keys.items[2].provider}, 2)).toThrow();
  expect(http.post).toHaveBeenCalledExactlyOnceWith("/computers/secret-bindings", body, {headers: {"Idempotency-Key": "once"}});
  expect(http.put).toHaveBeenCalledExactlyOnceWith("/computers/secret-bindings/router", {...body, expected_version: 1});
});

it("passes through model IDs and preserves omission on admission and creation", async () => {
  const http = {post: vi.fn().mockResolvedValue({allowed: true}), put: vi.fn()};
  const computers = new ComputersResource(http as unknown as HttpTransport);
  const identities = new IdentitiesResource(http as unknown as HttpTransport);
  for (const defaultModel of [undefined, "gpt-6.1-terra", "claude-sonnet-5-5", "or-anthropic-claude-sonnet-5.6", "A_." + "a".repeat(61)]) {
    const credentialBindingId = defaultModel === "or-anthropic-claude-sonnet-5.6" ? "router" : undefined;
    const options = {harness: "hermes" as const, defaultModel, credentialBindingId, catalogRevision: "catalog-example"};
    const selection = {harness: "hermes", catalog_revision: "catalog-example", ...(defaultModel ? {default_model: defaultModel} : {}),
      ...(credentialBindingId ? {credential_binding_id: credentialBindingId} : {})};
    expect(await computers.hostingAdmission(options)).toBe(true);
    expect(JSON.parse(JSON.stringify(http.post.mock.lastCall![1]))).toEqual(selection);
    http.put.mockResolvedValueOnce({mode: "inkbox", identity_id: "agent", default_model: defaultModel ?? "claude-sonnet-5-6"});
    const result = await identities.updateHosting("agent", {...options, expectedGeneration: 0});
    expect(result.defaultModel).toBe(defaultModel ?? "claude-sonnet-5-6");
    expect(JSON.parse(JSON.stringify(http.put.mock.lastCall![1]))).toEqual({
      ...selection, expected_generation: 0,
    });
  }
  for (const defaultModel of ["", "provider/model", "é", "x".repeat(65), "id\n"]) {
    await expect(computers.hostingAdmission({harness: "hermes", defaultModel})).rejects.toThrow("model ID");
    await expect(identities.updateHosting("agent", {expectedGeneration: 0, defaultModel})).rejects.toThrow("model ID");
  }
});
