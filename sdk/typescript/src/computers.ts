import type { HttpTransport } from "./_http.js";
import { validateHostingModel, type ExecutionMode, type HostingHarness, type HostingModel } from "./identities/hosting.js";
import { InkboxError, validateIdempotencyKey } from "./_http.js";

const modelProviders = ["openai", "anthropic", "deepseek", "openrouter"] as const;
export type ModelProvider = typeof modelProviders[number];
export type HostingFunding = "organization_key" | "inkbox_credits";
export interface HostingRoute {
  id: HostingModel;
  label: string;
  model_author?: string;
  protocol: string;
  funding: HostingFunding[];
  context_tokens: number;
  output_tokens: number;
}
export interface HostingProviderCapability {
  id: string;
  models: HostingModel[];
  funding: HostingFunding[];
  /** Default with this provider's organization key. */
  default_model?: HostingModel | null;
  routes?: HostingRoute[];
}
export interface HostingCapability {
  harness: HostingHarness;
  available: boolean;
  shape_ids: string[];
  /** Only true permits cross-provider Chat overrides with credits. */
  scoped_model_operations?: boolean;
  providers: HostingProviderCapability[];
  image?: string | null;
  /** Default with Inkbox credits. */
  default_model?: HostingModel | null;
}
export interface HostingCapabilities {
  version: number;
  items: HostingCapability[];
  catalog_revision?: string;
  execution_mode?: ExecutionMode;
}
export interface HostingCapabilitiesOptions {
  executionMode?: ExecutionMode;
  machineId?: string;
  identityId?: string;
}
export interface HostingAdmission {
  harness: HostingHarness;
  tier?: string;
  shapeId?: string;
  credentialBindingId?: string | null;
  defaultModel?: HostingModel;
  catalogRevision?: string;
}
export interface ModelKey {
  id: string; name: string; provider: string; display_suffix: string | null;
  version: number; revoked: boolean; created_at?: string; updated_at?: string;
}
export interface ModelKeyInput {
  provider: ModelProvider;
  name: string;
  apiKey: string;
}

function modelKeyBody(input: ModelKeyInput) {
  if (!modelProviders.includes(input.provider)) throw new TypeError("Unsupported model key provider");
  return {provider: input.provider, name: input.name, api_key: input.apiKey};
}

export interface ModelKeyChange { id: string; version: number; revoked: boolean }

export interface ComputerSoftware {
  harness_version: string | null;
  harness_release: string | null;
  os: string | null;
  os_version: string | null;
  model_gateway: string | null;
}
export interface ComputerTemplate {
  id: string;
  total_disk_bytes: number;
  requested_free_bytes: number;
  harness: HostingHarness | null;
  software: ComputerSoftware;
  capabilities: string[];
  compatible_shape_ids?: string[];
}
export interface ComputerTemplates {
  items: ComputerTemplate[];
  hosted_defaults: {codex: ComputerTemplate | null; hermes: ComputerTemplate | null} & Partial<Record<HostingHarness, ComputerTemplate | null>>;
}

export interface ComputerShape {
  id: string;
  vcpus: number;
  memory_mib: number;
  architecture: string;
  available: boolean;
}
export interface ComputerShapes { version: number; items: ComputerShape[] }

export interface ComputerMetricSummary {unit: string; average: number | null; maximum: number | null; samples: number; last_sample_at: string | null}
export interface ComputerUsageHistory {
  machine_id: string; source: string; from: string; to: string; resolution_seconds: number;
  sample_interval_seconds: number; missing_intervals: string;
  items: {at: string; values: Record<string, ComputerMetricSummary>}[];
}
export interface ComputerConversation {id: string; label: string}
export interface ComputerConversationList {machine_id: string; status: string; conversations: ComputerConversation[]; truncated?: boolean}
export interface ComputerConversationHistory {
  machine_id: string; status: string; session_id?: string; next_before?: string | null;
  messages?: {id: string; role: string; text: string; truncated: boolean}[];
}
export interface ComputerSessionRun {id: string; state: string; terminal: boolean; created_at: string}

export interface ComputerPortSetting { port: number; public: boolean }
export interface ComputerPort extends ComputerPortSetting {
  /** Returned once, when this update made the port private or issued its token. */
  token?: string;
}
export interface Computer {
  id: string;
  organization_id: string;
  /** The agent identity that owns the computer. */
  identity_id: string | null;
  template_id?: string | null;
  name: string;
  tier: string;
  vcpus: number;
  memory_mib: number;
  disk_bytes: number;
  disk_generation?: string;
  desired: string;
  observed: string;
  version: number;
  sleep_mode: string;
  idle_timeout_seconds: number;
  last_activity_at: string;
  default_port?: number | null;
  ports?: ComputerPortSetting[];
  ports_version?: number;
  software?: Record<string, unknown> | null;
  /** Set on a quarantined fork once it is ready to activate. */
  activation_generation?: string | null;
}
export interface ComputerCreated { machine: Computer; operation_id: string }
export interface ComputerOperationStarted { operation_id: string }
export interface ComputerOperation {
  id: string; machine_id: string; kind: string;
  state: "queued" | "dispatching" | "succeeded" | "failed" | "outcome_unknown";
  response?: {path: string; size_bytes?: number; sha256?: string} | null;
  error_code: string | null; created_at: string; updated_at: string;
}
export interface ComputerUpdated {
  id: string; version: number; ports_version: number; default_port: number | null; ports: ComputerPort[];
}
export interface ComputerExecResult {
  id: string;
  state: "exited" | "cancelled" | "timed_out" | "failed" | "outcome_unknown";
  exit_code: number | null;
  signal: number | null;
  stdout: string;
  stderr: string;
  stdout_truncated: boolean;
  stderr_truncated: boolean;
}
export interface ComputerSnapshot { id: string; source_machine_id: string; consistency: string; state: string; created_at: string }
export interface ComputerSnapshotStarted { operation_id: string; version: number; snapshot_id: string }
export interface ComputerActivationStarted { operation_id: string; version: number }
export interface ComputerFork { workflow_id: string; machine_id: string; operation_id: string }

export interface ComputerCreateOptions {
  name: string;
  templateId: string;
  expectedDiskBytes?: number;
  shapeId: string;
  /** Owning agent; required with an organization key, optional with an agent key. */
  identityId?: string;
  idempotencyKey?: string;
}
/** A name change needs `expectedVersion`; a port change needs `expectedPortsVersion`. `defaultPort: null` clears it. */
export interface ComputerUpdateOptions {
  expectedVersion?: number;
  name?: string;
  expectedPortsVersion?: number;
  ports?: ComputerPortSetting[];
  defaultPort?: number | null;
}
export interface ComputerExecOptions {
  cwd?: string;
  env?: Record<string, string>;
  timeoutSeconds?: number;
  outputLimitBytes?: number;
  idempotencyKey?: string;
}

export interface ComputerExecPage {
  items: {id: string; started_at: string; state: string; command_sha256: string | null}[];
  next_cursor: string | null;
}
export interface ComputerExecStatus {
  id: string; machine_id: string; terminal: boolean; receipt: ComputerExecReceipt | null;
}
export interface ComputerExecSnapshot {
  events: {seq: number; event: ExecEvent}[];
  terminal: boolean; receipt: ComputerExecReceipt | null; more_output: boolean; next_cursor: number;
}
export interface ComputerFileTransfer {
  transferId: string; path: string; diskGeneration: string;
}
export interface ComputerFileInfo { version: string; size_bytes: number }

function transferBody(file: ComputerFileTransfer) {
  return {transfer_id: file.transferId, path: file.path, disk_generation: file.diskGeneration};
}

export interface ComputerExecReceipt {
  exec_id?: string;
  state?: ComputerExecResult["state"] | "admitted" | "running";
  exit_code?: number | null; signal?: number | null;
  stdout_bytes?: number; stderr_bytes?: number; stdout_truncated?: boolean; stderr_truncated?: boolean;
}
interface ExecEvent {
  receipt?: ComputerExecReceipt;
  stdout?: {data_base64?: string; next_offset?: number};
  stderr?: {data_base64?: string; next_offset?: number};
}

const POLL_MS = 1000;
const SETTLED = new Set(["succeeded", "failed", "outcome_unknown"]);

function keyHeader(idempotencyKey?: string): {headers: Record<string, string>} {
  const key = idempotencyKey ?? crypto.randomUUID();
  validateIdempotencyKey(key);
  return {headers: {"Idempotency-Key": key}};
}
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
function concat(chunks: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(chunks.reduce((n, c) => n + c.length, 0));
  let offset = 0;
  for (const chunk of chunks) { out.set(chunk, offset); offset += chunk.length; }
  return out;
}

/** Computers, observations, admission and model keys. Reads never start a computer. */
export class ComputersResource {
  constructor(private readonly http: HttpTransport) {}
  /** Current hosted defaults, without reserving capacity. */
  templates(): Promise<ComputerTemplates> {
    return this.http.get("/computers/templates", {include_all_harnesses: "true", include_pi: "true"});
  }
  /** Supported allocations; availability does not reserve capacity. */
  shapes(): Promise<ComputerShapes> {
    return this.http.get("/computers/shapes");
  }
  /** Discover creation defaults or the choices for one existing agent. */
  hostingCapabilities(options: HostingCapabilitiesOptions = {}): Promise<HostingCapabilities> {
    const {executionMode = "persistent", machineId, identityId} = options;
    if (machineId !== undefined && identityId !== undefined)
      throw new TypeError("Specify only one of machineId and identityId");
    return this.http.get("/computers/hosting/capabilities", {
      include_pi: "true", version: "2", execution_mode: executionMode,
      ...(machineId === undefined ? {} : {machine_id: machineId}),
      ...(identityId === undefined ? {} : {identity_id: identityId}),
    });
  }
  /** Check current eligibility without reserving capacity. */
  async hostingAdmission(options: HostingAdmission): Promise<boolean> {
    if (options.defaultModel !== undefined) validateHostingModel(options.defaultModel);
    const result = await this.http.post<{allowed: boolean}>("/computers/hosting/admission", {
      harness: options.harness, tier: options.tier, shape_id: options.shapeId,
      credential_binding_id: options.credentialBindingId, default_model: options.defaultModel,
      catalog_revision: options.catalogRevision,
    });
    return result.allowed;
  }
  async modelKeys(): Promise<ModelKey[]> {
    return (await this.http.get<{items: ModelKey[]}>("/computers/secret-bindings", {version: "2"})).items;
  }
  modelKey(id: string): Promise<ModelKey> {
    return this.http.get(`/computers/secret-bindings/${encodeURIComponent(id)}`, {version: "2"});
  }
  createModelKey(input: ModelKeyInput, idempotencyKey: string): Promise<ModelKey> {
    validateIdempotencyKey(idempotencyKey);
    return this.http.post("/computers/secret-bindings", modelKeyBody(input),
      {headers: {"Idempotency-Key": idempotencyKey}});
  }
  rotateModelKey(id: string, input: ModelKeyInput, expectedVersion: number): Promise<ModelKeyChange> {
    return this.http.put(`/computers/secret-bindings/${encodeURIComponent(id)}`,
      {...modelKeyBody(input), expected_version: expectedVersion});
  }
  revokeModelKey(id: string): Promise<ModelKeyChange> {
    return this.http.deleteWithResponse(`/computers/secret-bindings/${encodeURIComponent(id)}`);
  }
  usageHistory(machineId: string, window: "1h" | "24h" | "7d" | "30d" = "24h"): Promise<ComputerUsageHistory> {
    return this.http.get(`/computers/machines/${encodeURIComponent(machineId)}/usage/history`, {window});
  }
  conversations(machineId: string): Promise<ComputerConversationList> {
    return this.http.get(`/computers/machines/${encodeURIComponent(machineId)}/conversations`);
  }
  conversation(machineId: string, sessionId: string, before?: string): Promise<ComputerConversationHistory> {
    return this.http.get(`/computers/machines/${encodeURIComponent(machineId)}/conversations`, {session_id: sessionId, before});
  }
  async sessionRuns(sessionId: string): Promise<ComputerSessionRun[]> {
    const data = await this.http.get<{items: ComputerSessionRun[]}>(`/computers/sessions/${encodeURIComponent(sessionId)}/runs`);
    return data.items;
  }

  private machine(id: string): string {
    return `/computers/machines/${encodeURIComponent(id)}`;
  }

  /**
   * Create a computer owned by an agent; it counts against the organization's computer limit.
   * An agent API key creates for itself; an organization key must pass `identityId` (a paused
   * agent returns 409 `identity_paused`). The computer is created stopped: once `observed` is `stopped`, call `start` before `exec` or file calls.
   */
  create(options: ComputerCreateOptions): Promise<ComputerCreated> {
    const body: Record<string, unknown> = {name: options.name, template_id: options.templateId, shape_id: options.shapeId};
    if (options.identityId !== undefined) body.identity_id = options.identityId;
    if (options.expectedDiskBytes !== undefined) body.expected_disk_bytes = options.expectedDiskBytes;
    return this.http.post("/computers/machines", body, keyHeader(options.idempotencyKey));
  }
  /** Computers visible to the caller, ordered by ID; pass the last ID as `after`. */
  async list(options: {after?: string; limit?: number} = {}): Promise<Computer[]> {
    return (await this.http.get<{items: Computer[]}>("/computers/machines", {after: options.after, limit: options.limit ?? 50})).items;
  }
  get(id: string): Promise<Computer> {
    return this.http.get(this.machine(id));
  }
  /** Rename a computer or set its ports. Private ports return their new token once. */
  update(id: string, options: ComputerUpdateOptions): Promise<ComputerUpdated> {
    const body: Record<string, unknown> = {};
    if (options.expectedVersion !== undefined) body.expected_version = options.expectedVersion;
    if (options.name !== undefined) body.name = options.name;
    if (options.expectedPortsVersion !== undefined) body.expected_ports_version = options.expectedPortsVersion;
    if (options.ports !== undefined) body.ports = options.ports.map((p) => ({port: p.port, public: p.public}));
    if (options.defaultPort !== undefined) body.default_port = options.defaultPort;
    return this.http.patch(this.machine(id), body);
  }
  start(id: string, idempotencyKey?: string): Promise<ComputerOperationStarted> {
    return this.http.post(`${this.machine(id)}/actions/start`, {}, keyHeader(idempotencyKey));
  }
  stop(id: string, idempotencyKey?: string): Promise<ComputerOperationStarted> {
    return this.http.post(`${this.machine(id)}/actions/stop`, {}, keyHeader(idempotencyKey));
  }
  /** Delete a computer and its disk. A hosted agent's computer returns 409 `hosted_computer`; remove hosting instead. */
  delete(id: string, idempotencyKey?: string): Promise<ComputerOperationStarted> {
    return this.http.deleteWithResponse(this.machine(id), keyHeader(idempotencyKey));
  }
  deleteIfUnchanged(id: string, expectedVersion: number, expectedDiskGeneration: string,
    idempotencyKey?: string): Promise<ComputerOperationStarted> {
    return this.http.deleteWithResponse(this.machine(id), {
      params: {expected_version: expectedVersion, expected_disk_generation: expectedDiskGeneration},
      ...keyHeader(idempotencyKey),
    });
  }
  listExecs(id: string, options: {after?: string; limit?: number} = {}): Promise<ComputerExecPage> {
    return this.http.get(`${this.machine(id)}/execs`, {after: options.after, limit: options.limit ?? 50});
  }
  getExec(execId: string): Promise<ComputerExecStatus> {
    return this.http.get(`/computers/execs/${encodeURIComponent(execId)}`);
  }
  /** Read available events without waiting for the command to finish. */
  execEvents(execId: string, after = 0): Promise<ComputerExecSnapshot> {
    return this.http.get(`/computers/execs/${encodeURIComponent(execId)}/events`, {snapshot: "true", after});
  }
  /** Request cancellation. Check getExec for the final outcome. */
  cancelExec(execId: string): Promise<ComputerOperationStarted> {
    return this.http.post(`/computers/execs/${encodeURIComponent(execId)}/cancel`);
  }
  operation(id: string): Promise<ComputerOperation> {
    return this.http.get(`/computers/operations/${encodeURIComponent(id)}`);
  }
  private async settle(operationId: string, deadline: number): Promise<ComputerOperation> {
    for (;;) {
      const operation = await this.operation(operationId);
      if (SETTLED.has(operation.state)) return operation;
      if (Date.now() > deadline) throw new InkboxError(`Operation ${operationId} did not finish`);
      await sleep(POLL_MS);
    }
  }
  /**
   * Run a command on a running computer and wait for it to finish. A string runs
   * through `/bin/sh -c`; an array is an argv whose first item is an absolute path.
   * Output beyond `outputLimitBytes` per stream, or output that could not be read in
   * full, is marked truncated. `outcome_unknown` means the command may have run.
   */
  async exec(id: string, command: string | string[], options: ComputerExecOptions = {}): Promise<ComputerExecResult> {
    const timeoutSeconds = options.timeoutSeconds ?? 300;
    const spec = {
      argv: typeof command === "string" ? ["/bin/sh", "-c", command] : [...command],
      env: options.env ?? {}, cwd: options.cwd ?? "/", timeout_ms: timeoutSeconds * 1000,
      output_limit_bytes: options.outputLimitBytes ?? 1048576,
    };
    const started = await this.http.post<{id: string; operation_id: string}>(
      `${this.machine(id)}/execs`, spec, keyHeader(options.idempotencyKey));
    const execPath = `/computers/execs/${encodeURIComponent(started.id)}`;
    const deadline = Date.now() + (timeoutSeconds + 60) * 1000;
    const operation = await this.settle(started.operation_id, deadline);
    if (operation.state !== "succeeded") {
      // An uncertain dispatch may still have run the command.
      const definite = operation.state === "failed" && operation.error_code !== "outcome_unknown";
      return {id: started.id, state: definite ? "failed" : "outcome_unknown", exit_code: null, signal: null,
        stdout: "", stderr: "", stdout_truncated: false, stderr_truncated: false};
    }
    let final: {terminal: boolean; receipt?: (ComputerExecReceipt & {state?: ComputerExecResult["state"]}) | null};
    while (!(final = await this.http.get(execPath)).terminal) {
      if (Date.now() > deadline) throw new InkboxError(`Exec ${started.id} did not finish`);
      await sleep(POLL_MS);
    }
    const receipt = final.receipt ?? {};
    const wantOut = receipt.stdout_bytes ?? 0, wantErr = receipt.stderr_bytes ?? 0;
    let stdout: Uint8Array = new Uint8Array(), stderr: Uint8Array = new Uint8Array();
    // The event stream can end early; reread it a bounded number of times.
    for (let pass = 0; pass < 3; pass++) {
      const out: Uint8Array[] = [], err: Uint8Array[] = [];
      for await (const event of this.http.streamEvents<ExecEvent>(`${execPath}/events`)) {
        out.push(Buffer.from(event.stdout?.data_base64 ?? "", "base64"));
        err.push(Buffer.from(event.stderr?.data_base64 ?? "", "base64"));
      }
      stdout = concat(out); stderr = concat(err);
      if (stdout.length >= wantOut && stderr.length >= wantErr) break;
    }
    const text = new TextDecoder();
    return {
      id: started.id, state: receipt.state ?? "outcome_unknown", exit_code: receipt.exit_code ?? null,
      signal: receipt.signal ?? null, stdout: text.decode(stdout), stderr: text.decode(stderr),
      stdout_truncated: (receipt.stdout_truncated ?? false) || stdout.length < wantOut,
      stderr_truncated: (receipt.stderr_truncated ?? false) || stderr.length < wantErr,
    };
  }
  /** Reuse the transfer ID and returned version for reads or deletion. */
  inspectFile(id: string, file: ComputerFileTransfer): Promise<ComputerFileInfo> {
    return this.http.post(`${this.machine(id)}/files/transfers`, {action: "inspect", ...transferBody(file)});
  }
  abortFileTransfer(id: string, file: ComputerFileTransfer): Promise<{aborted: boolean}> {
    return this.http.post(`${this.machine(id)}/files/transfers`, {action: "abort", ...transferBody(file)});
  }
  async readFileChunk(id: string, file: ComputerFileTransfer, version: string, offset: number): Promise<Uint8Array> {
    const result = await this.http.getBytes(`${this.machine(id)}/files/transfers/${encodeURIComponent(file.transferId)}`,
      {path: file.path, disk_generation: file.diskGeneration, version, offset});
    return result.data;
  }
  writeFileChunk(id: string, file: ComputerFileTransfer, offset: number, data: Uint8Array): Promise<{next_offset: number}> {
    return this.http.putRaw(`${this.machine(id)}/files/transfers/${encodeURIComponent(file.transferId)}`,
      data, "application/octet-stream", {params: {path: file.path, disk_generation: file.diskGeneration, offset}});
  }
  /** Publish staged bytes only if the destination does not exist. */
  publishFile(id: string, file: ComputerFileTransfer, sizeBytes: number, sha256: string,
    idempotencyKey?: string): Promise<ComputerOperationStarted> {
    return this.http.post(`${this.machine(id)}/files/transfers`,
      {action: "publish", ...transferBody(file), size_bytes: sizeBytes, sha256}, keyHeader(idempotencyKey));
  }
  deleteFile(id: string, file: ComputerFileTransfer, version: string,
    idempotencyKey?: string): Promise<ComputerOperationStarted> {
    return this.http.deleteWithResponse(`${this.machine(id)}/files`,
      {body: {...transferBody(file), version}, ...keyHeader(idempotencyKey)});
  }
  /** Recover a disputed file with its deletion details and a new idempotency key. */
  restoreFile(id: string, file: ComputerFileTransfer, version: string,
    idempotencyKey?: string): Promise<ComputerOperationStarted> {
    return this.http.post(`${this.machine(id)}/files/transfers`,
      {action: "restore", ...transferBody(file), version}, keyHeader(idempotencyKey));
  }
  /** Read a whole file from a running computer. */
  async readFile(id: string, path: string): Promise<Uint8Array> {
    const chunks: Uint8Array[] = [];
    let offset = 0;
    for (;;) {
      const {data, headers} = await this.http.getBytes(`${this.machine(id)}/files`, {path, offset, max_bytes: 5000000});
      chunks.push(data);
      if (headers.get("x-eof") === "true" || data.length === 0) return concat(chunks);
      const next = headers.get("x-next-offset");
      offset = next ? Number(next) : NaN;
      if (!Number.isFinite(offset)) throw new Error("missing x-next-offset");
    }
  }
  /** Write up to 5 MB to an absolute path on a running computer and wait for the write to settle. */
  async writeFile(id: string, path: string, content: Uint8Array | string,
    options: {mode?: number; idempotencyKey?: string} = {}): Promise<ComputerOperation> {
    const data = typeof content === "string" ? new TextEncoder().encode(content) : content;
    const started = await this.http.putRaw<ComputerOperationStarted>(`${this.machine(id)}/files`, data,
      "application/octet-stream", {params: {path, mode: options.mode ?? 0o600}, ...keyHeader(options.idempotencyKey)});
    return this.settle(started.operation_id, Date.now() + 120_000);
  }
  async snapshots(id: string): Promise<ComputerSnapshot[]> {
    return (await this.http.get<{items: ComputerSnapshot[]}>(`${this.machine(id)}/snapshots`)).items;
  }
  /** Snapshot a stopped or sleeping computer's disk; it is usable once its state is `ready`. */
  createSnapshot(id: string, options: {expectedVersion: number; idempotencyKey?: string}): Promise<ComputerSnapshotStarted> {
    return this.http.post(`${this.machine(id)}/snapshots`, {expected_version: options.expectedVersion},
      keyHeader(options.idempotencyKey));
  }
  /**
   * Create a new computer from a ready snapshot, owned by the same agent. The fork counts
   * against the organization's computer limit and starts quarantined: poll `get` until
   * `activation_generation` is set, then `activate` it. Hosted agents' computers cannot be
   * forked (409 `hosted_computer`).
   */
  fork(id: string, options: {snapshotId: string; name: string; expectedVersion: number; idempotencyKey?: string}): Promise<ComputerFork> {
    return this.http.post(`${this.machine(id)}/forks`,
      {snapshot_id: options.snapshotId, destination_name: options.name, expected_version: options.expectedVersion},
      keyHeader(options.idempotencyKey));
  }
  /**
   * Activate a quarantined fork; it stays stopped until started. Pass its `activation_generation`
   * and `version`. Files the source held, including any secrets, are copied as they were.
   */
  activate(id: string, options: {generation: string; expectedVersion: number; idempotencyKey?: string}): Promise<ComputerActivationStarted> {
    return this.http.post(`${this.machine(id)}/actions/activate`,
      {expected_version: options.expectedVersion, generation: options.generation, acknowledge_copied_secrets: true},
      keyHeader(options.idempotencyKey));
  }
}
