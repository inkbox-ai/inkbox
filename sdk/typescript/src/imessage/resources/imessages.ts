import { conversationFilterParams } from "../../_conversationFilters.js";
/**
 * inkbox-imessage/resources/imessages.ts
 *
 * iMessage operations: dedicated lines, send, list, conversations,
 * reactions, read receipts, typing indicators, media upload.
 *
 * Conversation operations key off `conversationId` / `agentIdentityId`.
 * Dedicated line inventory is managed through `listNumbers` and
 * `claimNumber`.
 */

import { HttpTransport, validateIdempotencyKey } from "../../_http.js";
import { postMessage } from "../../message_sends.js";
import {
  IMessage,
  IMessageThread,
  IMessageAssignment,
  IMessageConnectionSearchOptions,
  IMessageLine,
  RawIMessageLine,
  parseIMessageLine,
  IMessageLineList,
  RawIMessageLineList,
  parseIMessageLineList,
  IMessageAddedLines,
  RawIMessageAddedLines,
  parseIMessageAddedLines,
  IMessageConnection,
  RawIMessageConnection,
  parseIMessageConnection,
  IMessageConnectionPage,
  RawIMessageConnectionPage,
  parseIMessageConnectionPage,
  IMessageConnectionCounts,
  RawIMessageConnectionCounts,
  parseIMessageConnectionCounts,
  IMessageConversation,
  IMessageConversationSummary,
  IMessageGroupConnection,
  IMessageGroupConnectionOptions,
  IMessageNumber,
  IMessageMarkReadResult,
  IMessageMediaUpload,
  IMessageReaction,
  IMessageReactionType,
  IMessageSendStyle,
  IMessageTriageNumber,
  RawIMessage,
  RawIMessageThread,
  parseIMessageThread,
  RawIMessageAssignment,
  RawIMessageConversation,
  RawIMessageConversationSummary,
  RawIMessageGroupConnection,
  RawIMessageNumber,
  RawIMessageReaction,
  RawIMessageTriageNumber,
  parseIMessage,
  parseIMessageAssignment,
  parseIMessageConversation,
  parseIMessageConversationSummary,
  parseIMessageGroupConnection,
  parseIMessageNumber,
  parseIMessageReaction,
  parseIMessageTriageNumber,
} from "../types.js";

const SENDABLE_REACTIONS = new Set<string>([
  "love",
  "like",
  "dislike",
  "laugh",
  "emphasize",
  "question",
  "eyes",
]);

function validateSendableReaction(reaction: IMessageReactionType | string): string {
  if (!SENDABLE_REACTIONS.has(reaction)) {
    throw new Error(
      `reaction must be one of: ${[...SENDABLE_REACTIONS].join(", ")}`,
    );
  }
  return reaction;
}

export class IMessagesResource {
  constructor(private readonly http: HttpTransport) {}

  /** List your iMessage numbers and Inkbox shared number usage (admin API key). */
  async listLines(): Promise<IMessageLineList> {
    return parseIMessageLineList(await this.http.get<RawIMessageLineList>("/lines"));
  }

  /**
   * Add 1–10 shared numbers within quota, all or none (admin API key).
   * Before the first shared number, someone must watch the short video in the Inkbox console.
   * Generate a key once and reuse it with the same quantity on retries.
   */
  async addLines({ quantity = 1, idempotencyKey }: {
    quantity?: number; idempotencyKey: string;
  }): Promise<IMessageAddedLines> {
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > 10) {
      throw new RangeError("quantity must be an integer from 1 to 10");
    }
    validateIdempotencyKey(idempotencyKey);
    const result = await this.http.post<RawIMessageAddedLines>("/lines", { quantity }, {
      headers: { "Idempotency-Key": idempotencyKey },
    });
    return parseIMessageAddedLines(result);
  }

  /** Share a number nobody uses yet (admin API key, same video requirement as addLines). */
  shareLine(lineId: string): Promise<IMessageLine> {
    return this.setLineType(lineId, "organization_shared");
  }

  /** Disconnect everyone and keep the number, with nobody using it. History and billing stay unchanged (admin API key). */
  stopSharingLine(lineId: string): Promise<IMessageLine> {
    return this.setLineType(lineId, "dedicated");
  }

  private async setLineType(lineId: string, lineType: "organization_shared" | "dedicated"): Promise<IMessageLine> {
    const line = await this.http.patch<RawIMessageLine>(`/lines/${encodeURIComponent(lineId)}`, { line_type: lineType });
    return parseIMessageLine(line);
  }

  /**
   * Search people and groups (admin API key). Pass nextCursor as cursor with
   * unchanged filters. Ended rows require q or participants; counts are first-page only.
   */
  async searchConnections(options: IMessageConnectionSearchOptions = {}): Promise<IMessageConnectionPage> {
    const { q, kind, status, includeEnded, participants, lineId, lineType, agentIdentityId, sort, cursor, limit = 50 } = options;
    if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
      throw new RangeError("limit must be an integer from 1 to 100");
    }
    if (q && Array.from(q).length > 255) throw new RangeError("q cannot exceed 255 characters");
    if (includeEnded && participants === undefined && !q?.trim()) {
      throw new Error("q or participants is required to search ended connections");
    }
    if (includeEnded && status && status !== "connected") {
      throw new Error("includeEnded requires connected status");
    }
    const data = await this.http.get<RawIMessageConnectionPage>("/connections", {
      q, kind, status, include_ended: includeEnded, line_id: lineId, line_type: lineType,
      agent_identity_id: agentIdentityId, sort, cursor, limit, ...conversationFilterParams({ participants }),
    });
    return parseIMessageConnectionPage(data);
  }

  /**
   * Read one connection, connected or ended: its number, status and end reason (admin API key).
   * Pass a search result's id, or the assignment id returned when you connected a person.
   * Reading never connects anyone.
   */
  async getConnection(connectionId: string): Promise<IMessageConnection> {
    // Anything else could match another path, such as /connections/counts.
    if (!/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(connectionId)) {
      throw new Error("connectionId must be a UUID");
    }
    const data = await this.http.get<RawIMessageConnection>(`/connections/${encodeURIComponent(connectionId)}`);
    return parseIMessageConnection(data);
  }

  /** Person and group counts per agent (admin API key). */
  async getConnectionCounts(): Promise<IMessageConnectionCounts> {
    return parseIMessageConnectionCounts(await this.http.get<RawIMessageConnectionCounts>("/connections/counts"));
  }

  /** Read a chronological thread page using any visible message in it. */
  async getThread(messageId: string, options?: {
    agentIdentityId?: string; limit?: number; cursor?: string;
  }): Promise<IMessageThread> {
    return this.getThreadPage(`/messages/${messageId}/thread`, options);
  }

  /** Read a thread by its opaque ID within a conversation. */
  async getConversationThread(conversationId: string, threadId: string, options?: {
    agentIdentityId?: string; limit?: number; cursor?: string;
  }): Promise<IMessageThread> {
    return this.getThreadPage(`/conversations/${conversationId}/threads/${threadId}`, options);
  }

  private async getThreadPage(path: string, options?: {
    agentIdentityId?: string; limit?: number; cursor?: string;
  }): Promise<IMessageThread> {
    const params: Record<string, string | number> = { limit: options?.limit ?? 50 };
    if (options?.agentIdentityId !== undefined) params.agent_identity_id = options.agentIdentityId;
    if (options?.cursor !== undefined) params.cursor = options.cursor;
    return parseIMessageThread(await this.http.get<RawIMessageThread>(path, params));
  }

  /** Read a visible message and its current delivery status. */
  async get(messageId: string, options?: { agentIdentityId?: string }): Promise<IMessage> {
    const data = await this.http.get<RawIMessage>(`/messages/${messageId}`,
      options?.agentIdentityId ? { agent_identity_id: options.agentIdentityId } : undefined);
    return parseIMessage(data);
  }

  /**
   * Return the active triage line and the connect command.
   *
   * Recipients text the returned `connectCommand` (e.g.
   * `connect @your-handle`) to the triage `number` to get connected to
   * an agent identity. Resolve this at runtime instead of hardcoding
   * the number — the line can change.
   *
   * @throws {InkboxAPIError} 404 when no triage line is active.
   */
  async getTriageNumber(): Promise<IMessageTriageNumber> {
    const data = await this.http.get<RawIMessageTriageNumber>("/triage-number");
    return parseIMessageTriageNumber(data);
  }

  /**
   * List every non-released dedicated iMessage line owned by the
   * organization, including unattached numbers.
   */
  async listNumbers(): Promise<IMessageNumber[]> {
    const data = await this.http.get<RawIMessageNumber[]>("/numbers");
    return data.map(parseIMessageNumber);
  }

  /**
   * Claim one dedicated iMessage line for the organization.
   *
   * Claiming does not attach the number to an identity. Pass
   * `claimIMessageNumber` during identity creation or update to claim and
   * attach atomically, or pass an owned number's id as `imessageNumberId`
   * during identity update.
   *
   * Reuse the same caller-generated `idempotencyKey` when retrying an
   * ambiguous request. A new key can claim another number.
   *
   * @throws {DedicatedIMessageNumberQuotaExceededError} 402 when the
   *   organization has reached its iMessage number quota.
   * @throws {DedicatedIMessageNumberInventoryPendingError} 503 when number
   *   inventory is pending; inspect `retryAfterSeconds` before retrying.
   * @throws {IdempotencyKeyReusedError} 409 when the key was already used
   *   for a different request.
   */
  async claimNumber(options: {
    idempotencyKey: string;
  }): Promise<IMessageNumber> {
    validateIdempotencyKey(options.idempotencyKey);
    const data = await this.http.post<RawIMessageNumber>("/numbers", {}, {
      headers: { "Idempotency-Key": options.idempotencyKey },
    });
    return parseIMessageNumber(data);
  }

  /**
   * Send an outbound iMessage.
   *
   * On Inkbox shared numbers, a recipient must connect first.
   * An agent can start a group on its dedicated line or, without one,
   * on a shared line belonging to its organization. A dedicated line
   * can also start one-to-one conversations, subject to consent and rate limits.
   * Inbound replies and reactions arrive via identity-owned webhook
   * subscriptions (`inkbox.webhooks.subscriptions.create({
   * agentIdentityId, url, eventTypes: ["imessage.received", ...] })`).
   *
   * @param options.to - One E.164 recipient or 1–20 distinct recipients. Two
   *   or more recipients select or create a group.
   *   Mutually exclusive with `conversationId`.
   * @param options.conversationId - Existing conversation UUID to reply into.
   * @param options.replyToMessageId - Message to reply to in that conversation. Requires
   *   `conversationId` and cannot be combined with `to`.
   * @param options.plainReplyFallback - Allow an ordinary message in the same
   *   conversation when native threading is unsupported (default true). False
   *   requires a native reply. Ignored without `replyToMessageId`.
   * @param options.text - Message body.
   * @param options.mediaUrls - Media URLs (at most one). Use
   *   {@link uploadMedia} to turn raw bytes into a sendable URL first.
   * @param options.sendStyle - Optional expressive send style. The same
   *   `IMessageSendStyle` values work for one-to-one sends, new groups, and
   *   replies by group `conversationId`, including sends with one media URL.
   * @param options.sendAsVoiceNote - Speak `text` (at most 600 characters) in
   *   the agent's voice and send it as a native voice note. Requires `text`; no media or `sendStyle`.
   * @param options.fallbackToText - When a voice note can't be produced, send
   *   `text` as an ordinary message (default true). False makes the send fail.
   * @param options.agentIdentityId - Identity to send as. Required for
   *   org-wide API keys when sending by `to`; ignored for
   *   identity-scoped keys (the key's identity wins).
   * @param options.idempotencyKey - Reuse across calls with identical input;
   *   otherwise a key is generated per call and retained during request retries.
   *
   * @throws {InkboxAPIError} 400 when the identity is not
   *   iMessage-enabled; 403 when the recipient is blocked by a contact
   *   rule.
   */
  async send(options: {
    to?: string | string[] | null;
    conversationId?: string | null;
    replyToMessageId?: string | null;
    plainReplyFallback?: boolean;
    text?: string | null;
    mediaUrls?: string[] | null;
    sendStyle?: IMessageSendStyle | string | null;
    sendAsVoiceNote?: boolean;
    fallbackToText?: boolean;
    agentIdentityId?: string | null;
    idempotencyKey?: string;
  }): Promise<IMessage> {
    if (options.replyToMessageId != null && (options.conversationId == null || options.to != null)) {
      throw new Error("replyToMessageId requires conversationId and cannot be used with to");
    }
    const body: {
      to?: string | string[];
      conversation_id?: string;
      reply_to_message_id?: string;
      plain_reply_fallback?: boolean;
      text?: string;
      media_urls?: string[];
      send_style?: string;
      send_as_voice_note?: boolean;
      fallback_to_text?: boolean;
    } = {};
    if (options.replyToMessageId != null) {
      body.reply_to_message_id = options.replyToMessageId;
      body.plain_reply_fallback = options.plainReplyFallback ?? true;
    }
    if (options.to != null) {
      body.to = options.to;
    }
    if (options.conversationId != null) {
      body.conversation_id = options.conversationId;
    }
    if (options.text != null) {
      body.text = options.text;
    }
    if (options.mediaUrls != null) {
      body.media_urls = options.mediaUrls;
    }
    if (options.sendStyle != null) {
      body.send_style = options.sendStyle;
    }
    if (options.sendAsVoiceNote === true) {
      body.send_as_voice_note = true;
    }
    if (options.fallbackToText === false) {
      body.fallback_to_text = false;
    }
    const params: Record<string, string> = {};
    if (options.agentIdentityId != null) {
      params["agent_identity_id"] = options.agentIdentityId;
    }
    const data = await postMessage<{ message: RawIMessage }>(this.http,
      "/messages",
      body,
      options.idempotencyKey,
      params,
    );
    return parseIMessage(data.message);
  }

  /**
   * List iMessages visible to the caller, newest first.
   *
   * Identity-scoped API keys never see contact-rule-blocked rows
   * regardless of `isBlocked` (filtered server-side). Admin/JWT callers
   * see everything by default.
   *
   * @param options.agentIdentityId - Narrow to one agent identity.
   *   Ignored for identity-scoped keys (always their own identity).
   * @param options.conversationId - Narrow to one conversation.
   * @param options.threadId - Narrow to a thread; requires `conversationId`.
   * @param options.limit - Max results (1–200). Defaults to 50.
   * @param options.offset - Pagination offset. Defaults to 0.
   * @param options.isRead - Filter by read state.
   * @param options.isBlocked - Tri-state filter. `true` for only blocked,
   *   `false` for only non-blocked, omit for all.
   */
  async list(
    options?: {
      agentIdentityId?: string;
      conversationId?: string;
      threadId?: string;
      limit?: number;
      offset?: number;
      isRead?: boolean;
      isBlocked?: boolean;
      includeGroups?: boolean;
      startDatetime?: string;
      endDatetime?: string;
      tz?: string;
    },
  ): Promise<IMessage[]> {
    if (options?.threadId !== undefined && options.conversationId === undefined) {
      throw new Error("threadId requires conversationId");
    }
    const params: Record<string, string | number | boolean> = {
      limit: options?.limit ?? 50,
      offset: options?.offset ?? 0,
    };
    if (options?.threadId !== undefined) params["thread_id"] = options.threadId;
    if (options?.agentIdentityId !== undefined) {
      params["agent_identity_id"] = options.agentIdentityId;
    }
    if (options?.conversationId !== undefined) {
      params["conversation_id"] = options.conversationId;
    }
    if (options?.isRead !== undefined) {
      params["is_read"] = options.isRead;
    }
    if (options?.isBlocked !== undefined) {
      params["is_blocked"] = options.isBlocked;
    }
    if (options?.includeGroups === true) {
      params["include_groups"] = true;
    }
    if (options?.startDatetime !== undefined) params["start_datetime"] = options.startDatetime;
    if (options?.endDatetime !== undefined) params["end_datetime"] = options.endDatetime;
    if (options?.tz !== undefined) params["tz"] = options.tz;
    const data = await this.http.get<RawIMessage[]>("/messages", params);
    return data.map(parseIMessage);
  }

  /**
   * List active iMessage connections, newest first.
   *
   * One row per recipient currently connected to an agent identity
   * through triage. Released connections are not returned.
   *
   * @param options.agentIdentityId - Narrow to one agent identity.
   *   Ignored for identity-scoped keys (always their own identity).
   * @param options.limit - Max results (1–200). Defaults to 50.
   * @param options.offset - Pagination offset. Defaults to 0.
   */
  async listAssignments(
    options?: {
      agentIdentityId?: string;
      limit?: number;
      offset?: number;
    },
  ): Promise<IMessageAssignment[]> {
    const params: Record<string, string | number> = {
      limit: options?.limit ?? 50,
      offset: options?.offset ?? 0,
    };
    if (options?.agentIdentityId !== undefined) {
      params["agent_identity_id"] = options.agentIdentityId;
    }
    const data = await this.http.get<RawIMessageAssignment[]>("/assignments", params);
    return data.map(parseIMessageAssignment);
  }

  /**
   * Release an active iMessage connection.
   *
   * Requires an admin API key; identity-scoped keys are rejected. Inbound
   * from the recipient stops routing to the agent and the shared line can be
   * reassigned. The recipient is not notified and can reconnect by texting
   * the triage number again. Throws `NotFoundError` if the connection does
   * not exist or is already released.
   *
   * @param assignmentId - UUID of the connection, from `listAssignments`.
   */
  async releaseAssignment(assignmentId: string): Promise<void> {
    await this.http.delete(`/assignments/${assignmentId}`);
  }

  /**
   * Request a number and code for an existing group. Requires an admin API key.
   * Have a member add the number and post the code as plain text in the group
   * before `expiresAt`. Poll `getGroupConnection` until active or released.
   * Inkbox must be able to verify when the code was sent.
   * Repeating the request returns the same pending offer only if the
   * agent still has iMessage enabled and no dedicated line.
   */
  async createGroupConnection({ agentIdentityId }: IMessageGroupConnectionOptions): Promise<IMessageGroupConnection> {
    if (typeof agentIdentityId !== "string" || !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(agentIdentityId)) {
      throw new Error("agentIdentityId must be a UUID");
    }
    const data = await this.http.post<RawIMessageGroupConnection>("/group-connections", {
      agent_identity_id: agentIdentityId,
    });
    return parseIMessageGroupConnection(data);
  }

  /** Read a group connection in any state. Requires an admin API key. */
  async getGroupConnection(id: string): Promise<IMessageGroupConnection> {
    const data = await this.http.get<RawIMessageGroupConnection>(`/group-connections/${encodeURIComponent(id)}`);
    return parseIMessageGroupConnection(data);
  }

  /** List pending and active connections of both origins, newest first. Requires an admin API key. */
  async listGroupConnections(options: { agentIdentityId?: string } = {}): Promise<IMessageGroupConnection[]> {
    const params: Record<string, string> = {};
    if (options.agentIdentityId !== undefined) params.agent_identity_id = options.agentIdentityId;
    const data = await this.http.get<RawIMessageGroupConnection[]>("/group-connections", params);
    return data.map(parseIMessageGroupConnection);
  }

  /**
   * Get a different number and fresh deadline for a pending connection.
   * The agent must still have iMessage enabled and no dedicated line.
   * The ID and code stay the same. Requires an admin API key.
   */
  async changeGroupConnectionNumber(id: string): Promise<IMessageGroupConnection> {
    const data = await this.http.post<RawIMessageGroupConnection>(
      `/group-connections/${encodeURIComponent(id)}/change-number`,
    );
    return parseIMessageGroupConnection(data);
  }

  /**
   * Cancel a request or disconnect a group. Requires an admin API key.
   * The number stays in the group and the agent keeps its history.
   */
  async deleteGroupConnection(id: string): Promise<void> {
    await this.http.delete(`/group-connections/${encodeURIComponent(id)}`);
  }

  /**
   * List iMessage conversations with latest-message preview.
   *
   * @param options.agentIdentityId - Narrow to one agent identity.
   *   Ignored for identity-scoped keys (always their own identity).
   * @param options.limit - Max results (1–200). Defaults to 50.
   * @param options.offset - Pagination offset. Defaults to 0.
   * @param options.isBlocked - Tri-state filter applied to the
   *   underlying messages. `true` for only blocked, `false` for only
   *   non-blocked, omit for all.
   */
  async listConversations(
    options?: {
      agentIdentityId?: string;
      limit?: number;
      offset?: number;
      isBlocked?: boolean;
      includeGroups?: boolean;
      startDatetime?: string;
      endDatetime?: string;
      tz?: string;
      participants?: string[];
      contactId?: string;
    },
  ): Promise<IMessageConversationSummary[]> {
    const params: Record<string, string | string[] | number | boolean> = {
      ...conversationFilterParams(options),
      limit: options?.limit ?? 50,
      offset: options?.offset ?? 0,
    };
    if (options?.agentIdentityId !== undefined) {
      params["agent_identity_id"] = options.agentIdentityId;
    }
    if (options?.isBlocked !== undefined) {
      params["is_blocked"] = options.isBlocked;
    }
    if (options?.includeGroups === true) {
      params["include_groups"] = true;
    }
    if (options?.startDatetime !== undefined) params["start_datetime"] = options.startDatetime;
    if (options?.endDatetime !== undefined) params["end_datetime"] = options.endDatetime;
    if (options?.tz !== undefined) params["tz"] = options.tz;
    const data = await this.http.get<RawIMessageConversationSummary[]>(
      "/conversations",
      params,
    );
    return data.map(parseIMessageConversationSummary);
  }

  /**
   * Get one iMessage conversation by ID.
   *
   * @param conversationId - UUID of the conversation.
   * @param options.agentIdentityId - Optional identity assertion; 404s
   *   when the conversation belongs to a different identity.
   */
  async getConversation(
    conversationId: string,
    options?: { agentIdentityId?: string },
  ): Promise<IMessageConversation> {
    const params: Record<string, string> = {};
    if (options?.agentIdentityId !== undefined) {
      params["agent_identity_id"] = options.agentIdentityId;
    }
    const data = await this.http.get<RawIMessageConversation>(
      `/conversations/${conversationId}`,
      params,
    );
    return parseIMessageConversation(data);
  }

  /**
   * Send a tapback reaction to an inbound one-to-one or group message.
   *
   * @param options.messageId - UUID of the message being reacted to.
   * @param options.reaction - Tapback kind. Sends accept `love`, `like`,
   *   `dislike`, `laugh`, `emphasize`, `question`, and `eyes`; `custom` is
   *   inbound-only and rejected locally.
   * @param options.partIndex - Part of a multi-part message to react to.
   *   Defaults to 0.
   * @throws {Error} when `reaction` is custom or not one of the seven
   *   provider-supported named tapbacks.
   */
  async sendReaction(options: {
    messageId: string;
    reaction: IMessageReactionType | string;
    partIndex?: number;
  }): Promise<IMessageReaction> {
    const reaction = validateSendableReaction(options.reaction);
    const data = await this.http.post<RawIMessageReaction>("/reactions", {
      message_id: options.messageId,
      reaction,
      part_index: options.partIndex ?? 0,
    });
    return parseIMessageReaction(data);
  }

  /**
   * Take back a tapback this agent sent.
   *
   * Only the sender can remove a tapback, so a reaction the other party sent
   * is rejected. A tapback Inkbox already shows as gone — taken back already,
   * or replaced by a newer one — succeeds without contacting the messaging
   * network. A failed removal leaves the tapback in place rather than clearing
   * it locally, so the call can be retried.
   *
   * @param reactionId - UUID of the reaction to take back.
   */
  async removeReaction(reactionId: string): Promise<void> {
    await this.http.delete(`/reactions/${reactionId}`);
  }

  /**
   * Send a one-to-one read receipt and mark inbound messages read locally.
   * Group conversations return 409.
   * Non-phone conversations are receive-only and return 422 recipient_not_e164.
   *
   * @param conversationId - UUID of the conversation.
   * @returns Object with `conversationId` and `updatedCount`.
   */
  async markConversationRead(
    conversationId: string,
  ): Promise<IMessageMarkReadResult> {
    const data = await this.http.post<{
      conversation_id: string;
      updated_count: number;
    }>("/mark-read", { conversation_id: conversationId });
    return {
      conversationId: data.conversation_id,
      updatedCount: data.updated_count,
    };
  }

  /**
   * Show a typing indicator to a one-to-one recipient.
   * Group conversations return 409.
   * Non-phone conversations are receive-only and return 422 recipient_not_e164.
   *
   * @param conversationId - UUID of the conversation.
   */
  async sendTyping(conversationId: string): Promise<void> {
    await this.http.post("/typing", { conversation_id: conversationId });
  }

  /**
   * Upload media and get back a URL usable in `mediaUrls`.
   *
   * @param options.content - Raw file bytes (max 10 MiB).
   * @param options.filename - Original filename, used for type inference.
   * @param options.contentType - Optional MIME type; defaults
   *   server-side to `application/octet-stream`.
   */
  async uploadMedia(options: {
    content: Uint8Array | Blob;
    filename: string;
    contentType?: string;
  }): Promise<IMessageMediaUpload> {
    const data = await this.http.postMultipart<{
      media_url: string;
      content_type?: string | null;
      size?: number | null;
    }>("/media", {
      fieldName: "file",
      filename: options.filename,
      content: options.content,
      contentType: options.contentType ?? "application/octet-stream",
    });
    return {
      mediaUrl: data.media_url,
      contentType: data.content_type ?? null,
      size: data.size ?? null,
    };
  }
}
