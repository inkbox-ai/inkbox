import { validateIds } from "../execution.js";

export type ExecutionMode = "persistent" | "ephemeral";
export type HostingHarness = "codex" | "hermes" | "claude_code" | "opencode" | "deepseek" | "openclaw" | "pi";
export type HostingModel = string;

export function validateHostingModel(model: string): void {
  if (typeof model !== "string" || !/^[A-Za-z0-9._-]{1,64}$/.test(model))
    throw new TypeError("Expected a model ID of 1 to 64 ASCII letters, digits, dots, underscores or hyphens");
}

/** Generation-checked partial command: omitted settings stay unchanged.
 * enabled defaults to true (activate/retry); false removes hosting.
 * Null only clears credentialBindingId (model usage billed by Inkbox).
 * Empty triggerEvents disables triggers;
 * followDefaults/resetInstructions restore the respective defaults.
 */
export interface HostingUpdate {
  expectedGeneration: number;
  executionMode?: ExecutionMode;
  ephemeralMcpServerIds?: string[];
  reviewedMcpVersions?: Record<string, number>;
  enabled?: boolean;
  harness?: HostingHarness;
  /** Default for messages and events. Each scheduled run uses the saved default when it starts. */
  defaultModel?: HostingModel;
  catalogRevision?: string;
  tier?: "medium";
  /** Initial allocation; resize existing computers through the workspace. */
  shapeId?: string;
  instructions?: string;
  triggerEvents?: string[];
  followDefaults?: boolean;
  credentialBindingId?: string | null;
  /** Inactivity timeout; new agents default to 60 seconds. */
  idleTimeoutSeconds?: 60 | 180 | 300 | 900 | 1800 | 3600;
  /** False keeps the agent always on; usage limits still stop it. */
  idleStopEnabled?: boolean;
  resetInstructions?: boolean;
}

/** The limit that blocked setup when `lastError` is `hosting_quota_exceeded`. */
export interface HostingQuotaBlocker {
  resource: "machines";
  usage: number;
  limit: number;
}

export interface HostingConfiguration {
  mode: "external" | "inkbox";
  identityId: string;
  executionMode: ExecutionMode;
  ephemeralAvailable: boolean;
  ephemeralTriggerEvents: string[];
  ephemeralMcpServerIds: string[];
  machineId: string | null;
  harness: string | null;
  defaultModel: HostingModel;
  tier: string | null;
  shapeId: string | null;
  state: string;
  generation: number;
  appliedGeneration: number;
  instructions: string;
  triggerEvents: string[];
  defaultTriggerEvents: string[];
  followDefaults: boolean;
  credentialBindingId: string | null;
  idleTimeoutSeconds: number;
  idleStopEnabled: boolean;
  lastError: string | null;
  quotaBlocker: HostingQuotaBlocker | null;
  updatedAt: string | null;
  /** The agent's public URL. */
  url: string | null;
  /** How Inkbox events reach the agent: internally, or over the identity's tunnel. */
  delivery: "internal" | "tunnel";
}

interface RawHostingConfiguration {
  mode: HostingConfiguration["mode"];
  identity_id: string;
  execution_mode?: ExecutionMode;
  ephemeral_available?: boolean;
  ephemeral_trigger_events?: string[];
  ephemeral_mcp_server_ids?: string[];
  machine_id?: string | null;
  harness?: string | null;
  default_model?: HostingModel;
  tier?: string | null;
  shape_id?: string | null;
  state: string;
  generation: number;
  applied_generation: number;
  instructions?: string;
  trigger_events?: string[];
  default_trigger_events?: string[];
  follow_defaults?: boolean;
  credential_binding_id?: string | null;
  idle_timeout_seconds?: number;
  idle_stop_enabled?: boolean;
  last_error?: string | null;
  quota_blocker?: HostingQuotaBlocker | null;
  updated_at?: string | null;
  url?: string | null;
  delivery?: "internal" | "tunnel";
}

export function parseHosting(data: RawHostingConfiguration): HostingConfiguration {
  return {
    executionMode: data.execution_mode ?? "persistent",
    ephemeralAvailable: data.ephemeral_available ?? false,
    ephemeralTriggerEvents: data.ephemeral_trigger_events ?? [],
    ephemeralMcpServerIds: data.ephemeral_mcp_server_ids ?? [],
    mode: data.mode, identityId: data.identity_id, machineId: data.machine_id ?? null,
    harness: data.harness ?? null, tier: data.tier ?? null, state: data.state,
    shapeId: data.shape_id ?? null,
    defaultModel: data.default_model ?? "gpt-6.1-terra",
    generation: data.generation, appliedGeneration: data.applied_generation,
    instructions: data.instructions ?? "", triggerEvents: data.trigger_events ?? [],
    defaultTriggerEvents: data.default_trigger_events ?? [],
    followDefaults: data.follow_defaults ?? true, credentialBindingId: data.credential_binding_id ?? null,
    idleStopEnabled: data.idle_stop_enabled ?? true, idleTimeoutSeconds: data.idle_timeout_seconds ?? 60, lastError: data.last_error ?? null,
    quotaBlocker: data.quota_blocker ?? null,
    updatedAt: data.updated_at ?? null,
    url: data.url ?? null,
    delivery: data.delivery ?? "tunnel",
  };
}

export function hostingUpdateBody(options: HostingUpdate): Record<string, unknown> {
  if (options.defaultModel !== undefined) validateHostingModel(options.defaultModel);
  if (!Number.isSafeInteger(options.expectedGeneration) || options.expectedGeneration < 0)
    throw new TypeError("Expected a nonnegative generation");
  if (options.executionMode !== undefined && !["persistent", "ephemeral"].includes(options.executionMode))
    throw new TypeError("Invalid execution mode");
  const { ephemeralMcpServerIds: ids = [], reviewedMcpVersions: versions } = options;
  validateIds(ids);
  if (ids.length > 3) throw new TypeError("Select at most three MCP connections");
  if (versions !== undefined && (
    !versions || typeof versions !== "object" || Array.isArray(versions) ||
    Object.keys(versions).length !== ids.length ||
    ids.some(id => !Object.hasOwn(versions, id) || !Number.isSafeInteger(versions[id]) || versions[id] < 1)
  )) throw new TypeError("Review every selected MCP connection");
  if (options.idleTimeoutSeconds !== undefined && ![60, 180, 300, 900, 1800, 3600].includes(options.idleTimeoutSeconds))
    throw new TypeError("Unsupported idle timeout");
  return {
    execution_mode: options.executionMode, ephemeral_mcp_server_ids: options.ephemeralMcpServerIds,
    reviewed_mcp_versions: options.reviewedMcpVersions,
    idle_stop_enabled: options.idleStopEnabled, reset_instructions: options.resetInstructions,
    expected_generation: options.expectedGeneration, enabled: options.enabled,
    harness: options.harness, tier: options.tier, instructions: options.instructions,
    shape_id: options.shapeId,
    default_model: options.defaultModel, catalog_revision: options.catalogRevision,
    trigger_events: options.triggerEvents, follow_defaults: options.followDefaults,
    credential_binding_id: options.credentialBindingId, idle_timeout_seconds: options.idleTimeoutSeconds,
  };
}


export interface HostingDelivery {
  id: string;
  event: string;
  state: "pending" | "delivering" | "accepted" | "expired" | "cancelled";
  attempts: number;
  receivedAt: string;
  lastError: string | null;
  retryable: boolean;
}

export function parseHostingDelivery(data: {
  id: string; event: string; state: HostingDelivery["state"]; attempts: number;
  received_at: string; last_error: string | null; retryable: boolean;
}): HostingDelivery {
  return {id: data.id, event: data.event, state: data.state, attempts: data.attempts,
    receivedAt: data.received_at, lastError: data.last_error, retryable: data.retryable};
}

export interface HostingPortSetting {
  port: number;
  public: boolean;
}

export interface HostingPort extends HostingPortSetting {
  url: string | null;
  /** `url` with a `?_token=` access token; keep private. */
  tokenUrl: string | null;
}

/**
 * Omitted fields stay unchanged; `defaultPort: null` clears it.
 * Pass the `version` you read; a stale one gets 409 `stale_version`.
 */
export interface HostingPortsUpdate {
  version: number;
  defaultPort?: number | null;
  ports?: HostingPortSetting[];
}

export interface HostingPorts {
  /** The agent's public URL. */
  url: string | null;
  defaultPort: number | null;
  ports: HostingPort[];
  version: number;
}

export interface RawHostingPorts {
  url?: string | null;
  default_port?: number | null;
  ports?: { port: number; public: boolean; url?: string | null; token_url?: string | null }[];
  version?: number;
}

export function parseHostingPorts(data: RawHostingPorts): HostingPorts {
  return {
    url: data.url ?? null, defaultPort: data.default_port ?? null,
    ports: (data.ports ?? []).map((p) => ({ port: p.port, public: p.public, url: p.url ?? null, tokenUrl: p.token_url ?? null })),
    version: data.version ?? 0,
  };
}

export function hostingPortsUpdateBody(options: HostingPortsUpdate): Record<string, unknown> {
  const body: Record<string, unknown> = { version: options.version };
  if (options.defaultPort !== undefined) body.default_port = options.defaultPort;
  if (options.ports !== undefined) body.ports = options.ports.map((p) => ({ port: p.port, public: p.public }));
  return body;
}

export interface HostingExecution {
  id: string;
  trigger: string;
  state: string;
  createdAt: string;
  finishedAt?: string | null;
  durationMs: number | null;
  queueMs: number | null;
  mailMessageId?: string;
  reason: string | null;
  tools: { name: string; status: string }[];
}

export interface RawHostingExecution extends Omit<HostingExecution, "createdAt" | "finishedAt" | "durationMs" | "queueMs" | "mailMessageId"> {
  created_at: string;
  finished_at?: string | null;
  duration_ms: number | null;
  queue_ms: number | null;
  mail_message_id?: string;
}

export interface HostingExecutionPage {
  items: HostingExecution[];
  nextBefore: string | null;
  temporaryVcpuSeconds24h?: number;
}
