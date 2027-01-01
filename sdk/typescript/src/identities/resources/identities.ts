import { HostedWorkspace } from "../../hosted-workspace.js";
/**
 * inkbox-identities/resources/identities.ts
 *
 * Identity create / list / get / update / delete, plus phone-number
 * release. Mailbox and tunnel are provisioned atomically by `create()`
 * and removed by `delete()` (cascade); `createTunnel()` adds a tunnel to
 * an identity that has none.
 */

import { parseWhatsAppChannelStatus, type RawWhatsAppChannelStatus, type WhatsAppChannelStatus } from "../../whatsapp.js";
import { HttpTransport, InkboxAPIError, validateIdempotencyKey } from "../../_http.js";
import { parseTunnel, type RawTunnel, type Tunnel } from "../../tunnels/types.js";
import { parseIdentityDomainAffiliation } from "../../organization_domains/types.js";
import type { IdentityDomainAffiliation, SetDomainAffiliationOptions } from "../../organization_domains/types.js";
import { mapIdentityConflictError } from "../exceptions.js";
import {
  AgentIdentitySummary,
  IdentityMailboxCreateOptions,
  IdentityPhoneNumberCreateOptions,
  IdentityTunnelCreateOptions,
  UpdateIdentityOptions,
  _AgentIdentityData,
  RawAgentIdentitySummary,
  RawAgentIdentityData,
  identityMailboxCreateOptionsToWire,
  identityPhoneNumberCreateOptionsToWire,
  identityTunnelCreateOptionsToWire,
  parseAgentIdentitySummary,
  parseAgentIdentityData,
  vaultSecretIdsToWire,
} from "../types.js";

import {
  parseHosting, parseHostingDelivery, hostingUpdateBody, parseHostingPorts, hostingPortsUpdateBody,
  type HostingExecutionPage, type RawHostingExecution, type HostingDelivery, type HostingConfiguration,
  type HostingUpdate, type HostingPorts, type HostingPortsUpdate, type RawHostingPorts,
} from "../hosting.js";

export class IdentitiesResource {
  workspace(handle:string):HostedWorkspace {return new HostedWorkspace(this.http,handle);}

  async listHostingExecutions(
    handle: string, { limit = 20, before }: { limit?: number; before?: string } = {},
  ): Promise<HostingExecutionPage> {
    if (!Number.isSafeInteger(limit) || limit < 1) throw new TypeError("Expected a positive limit");
    if (before !== undefined && (typeof before !== "string"
        || !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(before))) {
      throw new TypeError("Expected an execution UUID");
    }
    const data = await this.http.get<{
      items: RawHostingExecution[]; next_before: string | null; temporary_vcpu_seconds_24h?: number;
    }>(
      `/${encodeURIComponent(handle)}/hosting/executions`, { limit, before },
    );
    return {
      items: data.items.map(item => ({
        id: item.id, trigger: item.trigger, state: item.state, createdAt: item.created_at,
        durationMs: item.duration_ms, queueMs: item.queue_ms, reason: item.reason,
        mailMessageId: item.mail_message_id, finishedAt: item.finished_at,
        tools: item.tools.map(({ name, status }) => ({ name, status })),
      })),
      nextBefore: data.next_before,
      temporaryVcpuSeconds24h: data.temporary_vcpu_seconds_24h,
    };
  }

  async listHostingDeliveries(handle: string, before?: string): Promise<HostingDelivery[]> {
    const data = await this.http.get<{items: Parameters<typeof parseHostingDelivery>[0][]}>(`/${encodeURIComponent(handle)}/hosting/deliveries`, {before});
    return data.items.map(parseHostingDelivery);
  }

  async retryHostingDelivery(handle: string, deliveryId: string): Promise<boolean> {
    const data = await this.http.post<{queued: boolean}>(`/${encodeURIComponent(handle)}/hosting/deliveries/${encodeURIComponent(deliveryId)}/retry`, {});
    return data.queued;
  }

  /** Rebuild a queued hosted delivery using its current conversation access. */
  async refreshHostedConversation(
    handle: string,
    ref: { activationId: string } & (
      { eventId: string; taskId?: never; messageId?: never }
      | { taskId: string; messageId: string; eventId?: never }
    ),
  ): Promise<Record<string, unknown>> {
    const { activationId, eventId, taskId, messageId } = ref;
    const valid = (value: unknown): value is string => typeof value === "string" && !!value.trim();
    const byEvent = valid(eventId) && taskId === undefined && messageId === undefined;
    const byTask = eventId === undefined && valid(taskId) && valid(messageId);
    if (!valid(activationId) || !(byEvent || byTask)) {
      throw new TypeError("Expected an activation and either an event or a task message");
    }
    return this.http.post(`/${encodeURIComponent(handle)}/hosting/conversation-context`, {
      activation_id: activationId,
      ...(byEvent ? { event_id: eventId } : { task_id: taskId, message_id: messageId }),
    });
  }

  async getHosting(handle: string): Promise<HostingConfiguration> {
    return parseHosting(await this.http.get(`/${encodeURIComponent(handle)}/hosting`));
  }

  async updateHosting(handle: string, options: HostingUpdate): Promise<HostingConfiguration> {
    return parseHosting(await this.http.put(`/${encodeURIComponent(handle)}/hosting`, hostingUpdateBody(options)));
  }

  /** Read the agent URL, default port and per-port access. */
  async getHostingPorts(handle: string): Promise<HostingPorts> {
    return parseHostingPorts(await this.http.get<RawHostingPorts>(`/${encodeURIComponent(handle)}/hosting/ports`));
  }

  /** Set the default port and/or which ports are public. */
  async updateHostingPorts(handle: string, options: HostingPortsUpdate): Promise<HostingPorts> {
    return parseHostingPorts(await this.http.patch<RawHostingPorts>(`/${encodeURIComponent(handle)}/hosting/ports`, hostingPortsUpdateBody(options)));
  }

  /** Create a tunnel for an identity that has none, such as one created hosted. 409 `tunnel_exists` if it already has one. */
  async createTunnel(handle: string): Promise<Tunnel> {
    return parseTunnel(await this.http.post<RawTunnel>(`/${encodeURIComponent(handle)}/tunnel`, {}));
  }

  /** Issue a new access token for a port; the previous token stops working. */
  async rotateHostingPortToken(handle: string, port: number): Promise<HostingPorts> {
    return parseHostingPorts(await this.http.post<RawHostingPorts>(`/${encodeURIComponent(handle)}/hosting/ports/${encodeURIComponent(String(port))}/token`, {}));
  }

  async getWhatsAppStatus(handle:string):Promise<WhatsAppChannelStatus|null> {
    const data = await this.http.get<{whatsapp?:RawWhatsAppChannelStatus|null}>(`/${encodeURIComponent(handle)}/channel-status`);
    return data.whatsapp == null ? null : parseWhatsAppChannelStatus(data.whatsapp);
  }
  constructor(private readonly http: HttpTransport) {}

  async getDomainAffiliation(agentHandle: string): Promise<IdentityDomainAffiliation> {
    return parseIdentityDomainAffiliation(await this.http.get(`/${encodeURIComponent(agentHandle)}/domain-affiliation`));
  }

  async setDomainAffiliation(agentHandle: string, options: SetDomainAffiliationOptions): Promise<IdentityDomainAffiliation> {
    return parseIdentityDomainAffiliation(await this.http.put(`/${encodeURIComponent(agentHandle)}/domain-affiliation`, {
      domain_claim_id: options.domainClaimId,
    }));
  }

  async removeDomainAffiliation(agentHandle: string): Promise<void> {
    await this.http.delete(`/${encodeURIComponent(agentHandle)}/domain-affiliation`);
  }

  /**
   * Create a new agent identity. Atomically provisions the identity's
   * mailbox and tunnel; both are returned nested on the response.
   *
   * @param options.agentHandle - Unique handle for this identity, globally
   *   unique across all orgs (the handle shares its namespace with tunnel
   *   names). May be passed with or without a leading `@`.
   * @param options.displayName - Human-readable identity name. Defaults
   *   server-side to `agentHandle`.
   * @param options.description - Free-form org-internal description.
   *   `null` leaves the column null; omit to defer to server default.
   * @param options.imessageEnabled - Whether the identity can be reached
   *   over iMessage. Omit to defer to the server
   *   default (`false`).
   * @param options.contactSharingEnabled - Whether an attached dedicated
   *   iMessage line shares the identity's name and optional avatar.
   * @param options.claimIMessageNumber - Claim a dedicated iMessage line and
   *   attach atomically. Requires `imessageEnabled: true`.
   * @param options.mailbox - Optional nested mailbox spec. Mailbox is
   *   always provisioned; this just lets the caller customize.
   * @param options.tunnel - Optional nested tunnel spec (tlsMode only).
   *   Tunnel is always provisioned; defaults to edge TLS.
   * @param options.phoneNumber - Optional phone-number provisioning payload.
   * @param options.vaultSecretIds - Optional vault secret selection to attach to the identity.
   */
  async create(options: {
    agentHandle: string;
    displayName?: string;
    description?: string | null;
    imessageEnabled?: boolean;
    whatsappEnabled?: boolean;
    contactSharingEnabled?: boolean;
    claimIMessageNumber?: true;
    mailbox?: IdentityMailboxCreateOptions;
    tunnel?: IdentityTunnelCreateOptions;
    /** Create a hosted identity; no tunnel is created. */
    hosted?: boolean;
    phoneNumber?: IdentityPhoneNumberCreateOptions;
    vaultSecretIds?: string | string[] | "*" | "all";
  }): Promise<_AgentIdentityData> {
    if (options.claimIMessageNumber !== undefined && options.claimIMessageNumber !== true) {
      throw new Error("claimIMessageNumber must be true when supplied");
    }
    if (options.claimIMessageNumber === true && options.imessageEnabled !== true) {
      throw new Error("claimIMessageNumber requires imessageEnabled: true");
    }
    const body: Record<string, unknown> = { agent_handle: options.agentHandle };
    if (options.displayName !== undefined) body["display_name"] = options.displayName;
    if (options.description !== undefined) body["description"] = options.description;
    if (options.imessageEnabled !== undefined) body["imessage_enabled"] = options.imessageEnabled;
    if (options.whatsappEnabled !== undefined) body["whatsapp_enabled"] = options.whatsappEnabled;
    if (options.contactSharingEnabled !== undefined) body["contact_sharing_enabled"] = options.contactSharingEnabled;
    if (options.claimIMessageNumber === true) {
      body["claim_imessage_number"] = true;
    }
    if (options.mailbox !== undefined) body["mailbox"] = identityMailboxCreateOptionsToWire(options.mailbox);
    if (options.tunnel !== undefined) body["tunnel"] = identityTunnelCreateOptionsToWire(options.tunnel);
    if (options.hosted !== undefined) body["hosted"] = options.hosted;
    if (options.phoneNumber !== undefined) body["phone_number"] = identityPhoneNumberCreateOptionsToWire(options.phoneNumber);
    if (options.vaultSecretIds !== undefined) body["vault_secret_ids"] = vaultSecretIdsToWire(options.vaultSecretIds);
    try {
      const data = await this.http.post<RawAgentIdentityData>("/", body);
      return parseAgentIdentityData(data);
    } catch (err) {
      if (err instanceof InkboxAPIError) throw mapIdentityConflictError(err);
      throw err;
    }
  }

  /** List identities, preserving hydrated fields when provided. */
  async list(): Promise<AgentIdentitySummary[]> {
    const data = await this.http.get<RawAgentIdentitySummary[]>("/");
    return data.map(parseAgentIdentitySummary);
  }

  /**
   * Get an identity with its linked channels (mailbox, phone number, tunnel).
   *
   * @param agentHandle - Handle of the identity to fetch.
   */
  async get(agentHandle: string): Promise<_AgentIdentityData> {
    const data = await this.http.get<RawAgentIdentityData>(`/${agentHandle}`);
    return parseAgentIdentityData(data);
  }

  /**
   * Update an identity's display name, description, iMessage
   * reachability, and/or contact-rule filter modes.
   *
   * Only provided fields are applied; omitted fields are left unchanged.
   * For `displayName` and `description`, explicit `null` clears the value
   * (sets the row column to NULL); omitting the key leaves it untouched.
   *
   * @param agentHandle - Current handle of the identity to update.
   * @param options.displayName - New display name, or `null` to clear.
   * @param options.description - New description, or `null` to clear.
   * @param options.imessageEnabled - Toggle identity-level iMessage reachability.
   * @param options.contactSharingEnabled - Toggle automatic name and optional
   *   photo sharing for an attached dedicated iMessage line.
   * @param options.imessageNumberId - Attach an owned dedicated line, or
   *   pass `null` to leave the number unused and use shared numbers (Inkbox shared numbers if none).
   * @param options.claimIMessageNumber - Claim and attach a new dedicated line.
   * @param options.idempotencyKey - Stable caller-generated key required for
   *   `claimIMessageNumber`. Reuse it after an ambiguous failure.
   * @param options.imessageFilterMode - `"whitelist"` or `"blacklist"`
   *   for iMessage contact rules (admin-only).
   * @param options.mailFilterMode - `"whitelist"` or `"blacklist"` for this
   *   identity's mail contact rules (admin-only).
   * @param options.phoneFilterMode - `"whitelist"` or `"blacklist"` for this
   *   identity's phone contact rules (admin-only). The server rejects this
   *   with 422 when the identity has no phone number.
   * @param options.urlManagement - `"agent"` or `"owner_only"`; agent keys
   *   cannot change it.
   */
  async update(
    agentHandle: string,
    options: UpdateIdentityOptions,
  ): Promise<_AgentIdentityData> {
    if ("newHandle" in options) {
      throw new TypeError("Agent handles are read-only and cannot be updated");
    }
    if (options.claimIMessageNumber !== undefined && options.claimIMessageNumber !== true) {
      throw new Error("claimIMessageNumber must be true when supplied");
    }
    const hasNumberId = "imessageNumberId" in options;
    if (options.claimIMessageNumber === true && hasNumberId) {
      throw new Error("claimIMessageNumber and imessageNumberId cannot be set together");
    }
    if (
      options.imessageEnabled === false
      && (
        options.claimIMessageNumber === true
        || (hasNumberId && options.imessageNumberId !== null)
      )
    ) {
      throw new Error("iMessage number changes cannot be combined with disabling iMessage");
    }
    if (options.claimIMessageNumber === true) {
      if (options.idempotencyKey === undefined) {
        throw new Error("idempotencyKey is required with claimIMessageNumber");
      }
    }
    if (options.idempotencyKey !== undefined) {
      validateIdempotencyKey(options.idempotencyKey);
    }
    const body: Record<string, unknown> = {};
    if (options.displayName !== undefined) body["display_name"] = options.displayName;
    if (options.description !== undefined) body["description"] = options.description;
    if (options.imessageEnabled !== undefined) body["imessage_enabled"] = options.imessageEnabled;
    if (options.whatsappEnabled !== undefined) body["whatsapp_enabled"] = options.whatsappEnabled;
    if (options.contactSharingEnabled !== undefined) body["contact_sharing_enabled"] = options.contactSharingEnabled;
    if (options.urlManagement !== undefined) {
      if (options.urlManagement !== "agent" && options.urlManagement !== "owner_only") {
        throw new Error("urlManagement must be 'agent' or 'owner_only'");
      }
      body["url_management"] = options.urlManagement;
    }
    if ("imessageNumberId" in options) body["imessage_number_id"] = options.imessageNumberId;
    if (options.claimIMessageNumber === true) {
      body["claim_imessage_number"] = true;
    }
    if (options.imessageFilterMode !== undefined) body["imessage_filter_mode"] = options.imessageFilterMode;
    if (options.mailFilterMode !== undefined) body["mail_filter_mode"] = options.mailFilterMode;
    if (options.phoneFilterMode !== undefined) body["phone_filter_mode"] = options.phoneFilterMode;
    if (options.slackFilterMode !== undefined) body["slack_filter_mode"] = options.slackFilterMode;
    for (const channel of ["mail", "phone", "slack"] as const) {
      const inbound = options[`${channel}InboundFilterMode`];
      const outbound = options[`${channel}OutboundFilterMode`];
      const shared = options[`${channel}FilterMode`] !== undefined
        || (channel === "phone" && options.imessageFilterMode !== undefined);
      if (shared && (inbound !== undefined || outbound !== undefined)) {
        throw new TypeError(`Shared and directional ${channel} filter modes cannot be combined`);
      }
      if (inbound === null || outbound === null) throw new TypeError("Filter modes cannot be null");
      if (inbound !== undefined) body[`${channel}_inbound_filter_mode`] = inbound;
      if (outbound !== undefined) body[`${channel}_outbound_filter_mode`] = outbound;
    }
    try {
      const data = options.idempotencyKey === undefined
        ? await this.http.patch<RawAgentIdentityData>(`/${agentHandle}`, body)
        : await this.http.patch<RawAgentIdentityData>(`/${agentHandle}`, body, {
          headers: { "Idempotency-Key": options.idempotencyKey },
        });
      const expected = Object.fromEntries(Object.entries(body).filter(([key]) => key.startsWith("slack_")));
      if (expected.slack_filter_mode !== undefined) {
        expected.slack_inbound_filter_mode = expected.slack_filter_mode;
        expected.slack_outbound_filter_mode = expected.slack_filter_mode;
      }
      if (Object.entries(expected).some(([key, value]) => (data as unknown as Record<string, unknown>)[key] !== value)) {
        throw new Error("Slack filter mode update was not confirmed by the API; ensure Slack contact rules are available before retrying");
      }
      return parseAgentIdentityData(data);
    } catch (err) {
      if (err instanceof InkboxAPIError) throw mapIdentityConflictError(err);
      throw err;
    }
  }

  /**
   * Delete an identity.
   *
   * Cascades: flips the linked mailbox to `deleted`, force-finalizes the
   * linked tunnel to `deleted`, revokes any identity-scoped API keys, and
   * releases any linked phone number (vendor + local).
   *
   * @param agentHandle - Handle of the identity to delete.
   */
  async delete(agentHandle: string): Promise<void> {
    await this.http.delete(`/${agentHandle}`);
  }

  /**
   * Release the identity's phone number (vendor + local).
   *
   * Released at the carrier; the number is not available for
   * reassignment afterwards.
   *
   * @param agentHandle - Handle of the identity.
   */
  async releasePhoneNumber(agentHandle: string): Promise<void> {
    await this.http.delete(`/${agentHandle}/phone_number`);
  }

}
