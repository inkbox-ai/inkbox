import { afterEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { ComputersResource } from "../src/computers.js";
import { HttpTransport, InkboxAPIError, UrlManagementOwnerOnlyError } from "../src/_http.js";
import { IdentitiesResource } from "../src/identities/resources/identities.js";
import { parseAgentIdentityData } from "../src/identities/types.js";
import { WebhookSubscriptionsResource } from "../src/webhooks/subscriptions.js";
import { RAW_IDENTITY_DETAIL } from "./sampleData.js";

type Mocked = Record<string, ReturnType<typeof vi.fn>>;
function resource(http: Mocked) {
  return new ComputersResource(http as unknown as HttpTransport);
}
const computer = {id: "computer", organization_id: "org", identity_id: "agent-id", template_id: "plain", name: "build",
  tier: "small", vcpus: 1, memory_mib: 4096, disk_bytes: 12000000000, desired: "running", observed: "running",
  version: 1, sleep_mode: "always_on", idle_timeout_seconds: 600, last_activity_at: "2026-12-01T00:00:00Z"};

afterEach(() => vi.unstubAllGlobals());

describe("computers", () => {
  it("lists pi as a hosted harness with OpenAI and Anthropic", async () => {
    const wire = JSON.parse(readFileSync(new URL("../../../contracts/hosting-capabilities.json", import.meta.url), "utf8"));
    const http = {get: vi.fn().mockResolvedValue(wire)};
    const pi = (await resource(http).hostingCapabilities()).items.find((item) => item.harness === "pi");
    expect(pi?.providers.map((p) => p.id)).toEqual(["openai", "anthropic"]);
  });

  it("creates for the calling agent or a named agent with an idempotency key", async () => {
    const http = {post: vi.fn().mockResolvedValue({machine: computer, operation_id: "op"})};
    const created = await resource(http).create({name: "build", templateId: "plain", shapeId: "v1-cpu1-ram4gb", idempotencyKey: "once"});
    expect(created.machine.identity_id).toBe("agent-id");
    expect(http.post).toHaveBeenLastCalledWith("/computers/machines",
      {name: "build", template_id: "plain", shape_id: "v1-cpu1-ram4gb"}, {headers: {"Idempotency-Key": "once"}});
    await resource(http).create({name: "build", templateId: "plain", shapeId: "v1-cpu1-ram4gb", identityId: "agent-id"});
    const [, body, opts] = http.post.mock.calls[1];
    expect(body).toEqual({name: "build", template_id: "plain", shape_id: "v1-cpu1-ram4gb", identity_id: "agent-id"});
    expect(opts.headers["Idempotency-Key"]).toMatch(/^[0-9a-f-]{36}$/);
  });

  it("lists, reads, updates and changes lifecycle state", async () => {
    const http = {get: vi.fn().mockResolvedValueOnce({items: [computer]}).mockResolvedValueOnce(computer),
      patch: vi.fn().mockResolvedValue({id: "computer", version: 2, ports_version: 2, default_port: null, ports: []}),
      post: vi.fn().mockResolvedValue({operation_id: "op"}), deleteWithResponse: vi.fn().mockResolvedValue({operation_id: "op"})};
    const computers = resource(http);
    expect(await computers.list({after: "a", limit: 10})).toEqual([computer]);
    expect(http.get).toHaveBeenNthCalledWith(1, "/computers/machines", {after: "a", limit: 10});
    expect(await computers.get("id/x")).toEqual(computer);
    expect(http.get).toHaveBeenNthCalledWith(2, "/computers/machines/id%2Fx");
    await computers.update("computer", {expectedPortsVersion: 1, ports: [{port: 8080, public: false}], defaultPort: null});
    expect(http.patch).toHaveBeenCalledWith("/computers/machines/computer",
      {expected_ports_version: 1, ports: [{port: 8080, public: false}], default_port: null});
    await computers.update("computer", {expectedVersion: 1, name: "renamed"});
    expect(http.patch).toHaveBeenLastCalledWith("/computers/machines/computer", {expected_version: 1, name: "renamed"});
    await computers.start("computer", "start-key");
    expect(http.post).toHaveBeenLastCalledWith("/computers/machines/computer/actions/start", {}, {headers: {"Idempotency-Key": "start-key"}});
    await computers.stop("computer", "stop-key");
    expect(http.post).toHaveBeenLastCalledWith("/computers/machines/computer/actions/stop", {}, {headers: {"Idempotency-Key": "stop-key"}});
    await computers.delete("computer", "delete-key");
    expect(http.deleteWithResponse).toHaveBeenCalledWith("/computers/machines/computer", {headers: {"Idempotency-Key": "delete-key"}});
  });

  it("runs a command and returns its output after it finishes", async () => {
    const chunk = (text: string) => Buffer.from(text).toString("base64");
    const http = {
      post: vi.fn().mockResolvedValue({id: "exec", operation_id: "op"}),
      get: vi.fn().mockResolvedValueOnce({state: "succeeded"}).mockResolvedValueOnce({id: "exec", terminal: true,
        receipt: {state: "exited", exit_code: 0, signal: null, stdout_bytes: 6, stderr_bytes: 4, stdout_truncated: false, stderr_truncated: false}}),
      streamEvents: vi.fn(async function* () {
        yield {receipt: {state: "running"}, stdout: {data_base64: chunk("hel")}, stderr: {data_base64: ""}};
        yield {receipt: {state: "exited", exit_code: 0, signal: null, stdout_truncated: false, stderr_truncated: false},
          stdout: {data_base64: chunk("lo\n")}, stderr: {data_base64: chunk("warn")}};
      }),
    };
    const result = await resource(http).exec("computer", "echo hello", {env: {A: "b"}, timeoutSeconds: 5, idempotencyKey: "run"});
    expect(http.post).toHaveBeenCalledWith("/computers/machines/computer/execs",
      {argv: ["/bin/sh", "-c", "echo hello"], env: {A: "b"}, cwd: "/", timeout_ms: 5000, output_limit_bytes: 1048576},
      {headers: {"Idempotency-Key": "run"}});
    expect(http.get.mock.calls.map((call) => call[0])).toEqual(["/computers/operations/op", "/computers/execs/exec"]);
    expect(http.streamEvents).toHaveBeenCalledWith("/computers/execs/exec/events");
    expect(result).toEqual({id: "exec", state: "exited", exit_code: 0, signal: null, stdout: "hello\n", stderr: "warn",
      stdout_truncated: false, stderr_truncated: false});
  });

  it("reports a command that could not start as failed", async () => {
    const http = {post: vi.fn().mockResolvedValue({id: "exec", operation_id: "op"}),
      get: vi.fn().mockResolvedValue({state: "failed", error_code: "operation_failed"}), streamEvents: vi.fn()};
    const result = await resource(http).exec("computer", ["/bin/true"]);
    expect(http.post.mock.calls[0][1].argv).toEqual(["/bin/true"]);
    expect(result.state).toBe("failed");
    expect(result.exit_code).toBeNull();
    expect(http.streamEvents).not.toHaveBeenCalled();
  });

  it("reports an uncertain dispatch as outcome_unknown, not failed", async () => {
    for (const operation of [{state: "outcome_unknown", error_code: "worker_replaced"}, {state: "failed", error_code: "outcome_unknown"}]) {
      const http = {post: vi.fn().mockResolvedValue({id: "exec", operation_id: "op"}),
        get: vi.fn().mockResolvedValue(operation), streamEvents: vi.fn()};
      expect((await resource(http).exec("computer", "make")).state).toBe("outcome_unknown");
      expect(http.streamEvents).not.toHaveBeenCalled();
    }
  });

  it("uses the terminal exec receipt and rereads output that ended early", async () => {
    const chunk = (text: string) => Buffer.from(text).toString("base64");
    const exited = {state: "exited", exit_code: 0, signal: null, stdout_bytes: 5};
    const run = async (receipt: object, passes: string[][]) => {
      const http = {
        post: vi.fn().mockResolvedValue({id: "exec", operation_id: "op"}),
        get: vi.fn().mockResolvedValueOnce({state: "succeeded"}).mockResolvedValueOnce({id: "exec", terminal: true, receipt}),
        streamEvents: vi.fn(),
      };
      for (const pass of passes) {
        http.streamEvents.mockImplementationOnce(async function* () {
          for (const text of pass) yield {receipt: exited, stdout: {data_base64: chunk(text)}};
        });
      }
      return {result: await resource(http).exec("computer", "make"), streams: http.streamEvents.mock.calls.length};
    };
    const resumed = await run(exited, [["he"], ["he", "llo"]]);
    expect(resumed).toMatchObject({streams: 2, result: {state: "exited", stdout: "hello", stdout_truncated: false}});
    const short = await run(exited, [["he"], ["he"], ["he"]]);
    expect(short).toMatchObject({streams: 3, result: {state: "exited", stdout: "he", stdout_truncated: true}});
    const replaced = await run({state: "outcome_unknown"}, [["hello"]]);
    expect(replaced).toMatchObject({streams: 1, result: {state: "outcome_unknown", exit_code: null}});
  });

  it("reads a file in chunks and waits for writes to settle", async () => {
    const headers = (eof: boolean, next: number) => new Headers({"x-eof": String(eof), "x-next-offset": String(next)});
    const http = {
      getBytes: vi.fn().mockResolvedValueOnce({data: new Uint8Array([1, 2]), headers: headers(false, 2)})
        .mockResolvedValueOnce({data: new Uint8Array([3]), headers: headers(true, 3)}),
      putRaw: vi.fn().mockResolvedValue({operation_id: "op"}),
      get: vi.fn().mockResolvedValue({id: "op", state: "succeeded"}),
    };
    const computers = resource(http);
    expect(Array.from(await computers.readFile("computer", "/tmp/a"))).toEqual([1, 2, 3]);
    expect(http.getBytes.mock.calls[1]).toEqual(["/computers/machines/computer/files", {path: "/tmp/a", offset: 2, max_bytes: 5000000}]);
    expect((await computers.writeFile("computer", "/tmp/b", "hi", {mode: 0o644, idempotencyKey: "w"})).state).toBe("succeeded");
    expect(http.putRaw).toHaveBeenCalledWith("/computers/machines/computer/files", new TextEncoder().encode("hi"),
      "application/octet-stream", {params: {path: "/tmp/b", mode: 0o644}, headers: {"Idempotency-Key": "w"}});
    expect(http.get).toHaveBeenCalledWith("/computers/operations/op");
  });

  it("rejects a partial file read without a usable next offset", async () => {
    for (const next of [null, "", "abc"]) {
      const headers = new Headers({"x-eof": "false"});
      if (next !== null) headers.set("x-next-offset", next);
      const http = {getBytes: vi.fn().mockResolvedValue({data: new Uint8Array([1]), headers})};
      await expect(resource(http).readFile("computer", "/tmp/a")).rejects.toThrow("missing x-next-offset");
      expect(http.getBytes).toHaveBeenCalledTimes(1);
    }
  });

  it("snapshots and forks from a snapshot", async () => {
    const http = {post: vi.fn().mockResolvedValue({}), get: vi.fn().mockResolvedValue({items: []})};
    const computers = resource(http);
    expect(await computers.snapshots("computer")).toEqual([]);
    await computers.createSnapshot("computer", {expectedVersion: 3, idempotencyKey: "s"});
    expect(http.post).toHaveBeenLastCalledWith("/computers/machines/computer/snapshots", {expected_version: 3}, {headers: {"Idempotency-Key": "s"}});
    await computers.fork("computer", {snapshotId: "snap", name: "copy", expectedVersion: 4, idempotencyKey: "f"});
    expect(http.post).toHaveBeenLastCalledWith("/computers/machines/computer/forks",
      {snapshot_id: "snap", destination_name: "copy", expected_version: 4}, {headers: {"Idempotency-Key": "f"}});
  });

  it("activates a quarantined fork with its published generation", async () => {
    const http = {post: vi.fn().mockResolvedValue({operation_id: "op", version: 3}),
      get: vi.fn().mockResolvedValue({id: "child", observed: "quarantined", version: 2, activation_generation: "g7"})};
    const computers = resource(http);
    const child = await computers.get("child");
    expect(await computers.activate("child", {generation: child.activation_generation!, expectedVersion: child.version, idempotencyKey: "a"}))
      .toEqual({operation_id: "op", version: 3});
    expect(http.post).toHaveBeenCalledWith("/computers/machines/child/actions/activate",
      {expected_version: 2, generation: "g7", acknowledge_copied_secrets: true}, {headers: {"Idempotency-Key": "a"}});
  });
});

describe("hosting idle settings", () => {
  it.each([[900, true], [3600, false]] as const)("sends %s seconds with idle stop %s", async (seconds, idleStop) => {
    const http = {put: vi.fn().mockResolvedValue({mode: "inkbox", identity_id: "identity", idle_timeout_seconds: seconds, idle_stop_enabled: idleStop})};
    const result = await new IdentitiesResource(http as unknown as HttpTransport).updateHosting("agent",
      {expectedGeneration: 1, idleTimeoutSeconds: seconds, idleStopEnabled: idleStop});
    expect(JSON.parse(JSON.stringify(http.put.mock.calls[0][1]))).toEqual({expected_generation: 1, idle_timeout_seconds: seconds, idle_stop_enabled: idleStop});
    expect(result.idleStopEnabled).toBe(idleStop);
  });
});

describe("url management", () => {
  it("defaults to agent, parses owner_only and sends updates", async () => {
    expect(parseAgentIdentityData(RAW_IDENTITY_DETAIL).urlManagement).toBe("agent");
    expect(parseAgentIdentityData({...RAW_IDENTITY_DETAIL, url_management: "owner_only"}).urlManagement).toBe("owner_only");
    const http = {patch: vi.fn().mockResolvedValue(RAW_IDENTITY_DETAIL)};
    await new IdentitiesResource(http as unknown as HttpTransport).update("agent", {urlManagement: "owner_only"});
    expect(http.patch).toHaveBeenCalledWith("/agent", {url_management: "owner_only"});
  });

  it.each([
    {detail: {error: "url_management_owner_only"}},
    {error: {code: "url_management_owner_only", message: "url management owner only", retryable: false}},
  ])("raises a typed error for %j", async (body) => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ok: false, status: 403, statusText: "Forbidden",
      headers: new Headers(), json: () => Promise.resolve(body)}));
    const error = await new HttpTransport("key", "https://inkbox.ai/api/v1").patch("/x", {}).catch((e) => e);
    expect(error).toBeInstanceOf(UrlManagementOwnerOnlyError);
    expect(error).toBeInstanceOf(InkboxAPIError);
    expect(error.statusCode).toBe(403);
  });
});

it("surfaces 409 identity_paused when the named owner is paused", async () => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ok: false, status: 409, statusText: "Conflict", headers: new Headers(),
    json: () => Promise.resolve({error: {code: "identity_paused", message: "identity paused", retryable: false, request_id: "r"}})}));
  const http = new HttpTransport("key", "https://inkbox.ai/api/v1");
  const error = await new ComputersResource(http).create({name: "box", templateId: "t1", shapeId: "s1", identityId: "i1"}).catch((e) => e);
  expect(error).toBeInstanceOf(InkboxAPIError);
  expect(error.statusCode).toBe(409);
  expect(String(error)).toContain("identity_paused");
});

it("accepts computer events in webhook subscriptions", async () => {
  const http = {post: vi.fn().mockResolvedValue({id: "s", organization_id: "org", agent_identity_id: "a", url: "https://example.com/h",
    event_types: ["computer.failed"], status: "active", created_at: "2026-12-01T00:00:00Z", updated_at: "2026-12-01T00:00:00Z"})};
  await new WebhookSubscriptionsResource(http as unknown as HttpTransport).create({
    agentIdentityId: "a", url: "https://example.com/h", eventTypes: ["computer.failed"]});
  expect(http.post.mock.calls[0][1].event_types).toEqual(["computer.failed"]);
});

it("requests a page of commands and snapshots output without opening a stream", async () => {
  const http = {get: vi.fn(), post: vi.fn(), deleteWithResponse: vi.fn()};
  const api = resource(http);
  await api.create({name: "demo", templateId: "t", shapeId: "s", expectedDiskBytes: 42});
  expect(http.post.mock.calls[0][1].expected_disk_bytes).toBe(42);
  await api.listExecs("m", {limit: 2, after: "job"});
  expect(http.get).toHaveBeenCalledWith("/computers/machines/m/execs", {limit: 2, after: "job"});
  await api.execEvents("e", 7);
  expect(http.get).toHaveBeenCalledWith("/computers/execs/e/events", {snapshot: "true", after: 7});
  await api.getExec("e");
  expect(http.get).toHaveBeenCalledWith("/computers/execs/e");
  await api.cancelExec("e");
  expect(http.post).toHaveBeenCalledWith("/computers/execs/e/cancel");
  await api.deleteIfUnchanged("m", 4, "initial", "delete");
  expect(http.deleteWithResponse).toHaveBeenCalledWith("/computers/machines/m", {
    params: {expected_version: 4, expected_disk_generation: "initial"}, headers: {"Idempotency-Key": "delete"},
  });
});

it("keeps file bytes binary and binds publication and deletion to the transfer", async () => {
  const data = Uint8Array.of(0, 255);
  const http = {post: vi.fn(), getBytes: vi.fn().mockResolvedValue({data}), putRaw: vi.fn(), deleteWithResponse: vi.fn()};
  const api = resource(http);
  const file = {transferId: "t", path: "/a", diskGeneration: "initial"};
  const body = {transfer_id: "t", path: "/a", disk_generation: "initial"};
  const url = "/computers/machines/m/files/transfers";
  await api.inspectFile("m", file);
  expect(http.post).toHaveBeenCalledWith(url, {...body, action: "inspect"});
  expect(await api.readFileChunk("m", file, "v", 3)).toEqual(data);
  expect(http.getBytes).toHaveBeenCalledWith(url + "/t", {path: "/a", disk_generation: "initial", version: "v", offset: 3});
  await api.writeFileChunk("m", file, 0, data);
  expect(http.putRaw).toHaveBeenCalledWith(url + "/t", data, "application/octet-stream",
    {params: {path: "/a", disk_generation: "initial", offset: 0}});
  await api.publishFile("m", file, 2, "a".repeat(64), "publish");
  expect(http.post).toHaveBeenCalledWith(url, {...body, action: "publish", size_bytes: 2, sha256: "a".repeat(64)},
    {headers: {"Idempotency-Key": "publish"}});
  await api.abortFileTransfer("m", file);
  expect(http.post).toHaveBeenCalledWith(url, {...body, action: "abort"});
  await api.deleteFile("m", file, "v", "remove");
  expect(http.deleteWithResponse).toHaveBeenCalledWith("/computers/machines/m/files",
    {body: {...body, version: "v"}, headers: {"Idempotency-Key": "remove"}});
  await api.restoreFile("m", file, "v", "restore");
  expect(http.post).toHaveBeenCalledWith(url, {...body, action: "restore", version: "v"},
    {headers: {"Idempotency-Key": "restore"}});
});
