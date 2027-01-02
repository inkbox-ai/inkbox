import { parseMediaTranscription, type MediaTranscription, type RawMediaTranscription } from "../media.js";
import { parseContact, type Contact, type RawContact } from "../contacts/types.js";

/**
 * inkbox-imessage/types.ts
 *
 * Types mirroring the Inkbox iMessage API response models.
 *
 * Conversations are keyed by `conversationId`. One-to-one rows also expose
 * assignment and remote-number state; group conversations instead expose
 * participant snapshots. Dedicated lines are exposed through the numbers
 * resource.
 */

import { ContactRuleStatus } from "../mail/types.js";

/** Transport a message actually went over (iMessage may downgrade). */
export enum IMessageService {
  IMESSAGE = "imessage",
  SMS = "sms",
  RCS = "rcs",
}

/** Provider-facing delivery lifecycle for an iMessage. */
export enum IMessageDeliveryStatus {
  REGISTERED = "registered",
  PENDING = "pending",
  QUEUED = "queued",
  ACCEPTED = "accepted",
  SENT = "sent",
  DELIVERED = "delivered",
  DECLINED = "declined",
  ERROR = "error",
  RECEIVED = "received",
}

/**
 * Tapback reaction kinds.
 *
 * `CUSTOM` is inbound-only: recipients can react with any emoji
 * (carried in `customEmoji`). Sends accept the seven named reactions.
 */
export enum IMessageReactionType {
  LOVE = "love",
  LIKE = "like",
  DISLIKE = "dislike",
  LAUGH = "laugh",
  EMPHASIZE = "emphasize",
  QUESTION = "question",
  EYES = "eyes",
  CUSTOM = "custom",
}

/** Expressive send style applied to an outbound iMessage. */
export enum IMessageSendStyle {
  CELEBRATION = "celebration",
  SHOOTING_STAR = "shooting_star",
  FIREWORKS = "fireworks",
  LASERS = "lasers",
  LOVE = "love",
  CONFETTI = "confetti",
  BALLOONS = "balloons",
  SPOTLIGHT = "spotlight",
  ECHO = "echo",
  INVISIBLE = "invisible",
  GENTLE = "gentle",
  LOUD = "loud",
  SLAM = "slam",
}

/** Lifecycle of a recipient's triage-created connection to an agent. */
export enum IMessageAssignmentStatus {
  ACTIVE = "active",
  RELEASED = "released",
}

/** Lifecycle of a local group conversation's initial creation. */
export enum IMessageGroupCreationStatus {
  /** The initial remote group thread is still being created. */
  CREATING = "creating",
  /** No remote group thread is bound. A released connection cannot be reused. */
  NOT_CREATED = "not_created",
  /** The remote group thread is bound and ready for sends. */
  READY = "ready",
}

/** Lifecycle state of an iMessage number. */
export enum IMessageNumberStatus {
  ACTIVE = "active",
  PAUSED = "paused",
}

/**
 * An organization-owned personal iMessage line.
 *
 * Unattached numbers have both attachment fields set to `null`. `type` is a
 * fixed legacy wire field and is not a capability selector.
 */
export interface IMessageNumber {
  id: string;
  number: string;
  type: "dedicated_outbound";
  /** Always `"personal"` on parsed responses; this model is personal-only. */
  lineRole?: "personal";
  status: IMessageNumberStatus;
  agentIdentityId: string | null;
  agentHandle: string | null;
}

/** Personal iMessage line embedded on a detailed identity response. */
export interface IdentityIMessageNumber {
  id: string;
  number: string;
  type: "dedicated_outbound";
  /** Always `"personal"` on parsed responses; this model is personal-only. */
  lineRole?: "personal";
}

/** Whether a matching remote number is allowed through or blocked. */
export enum IMessageRuleAction {
  ALLOW = "allow",
  BLOCK = "block",
}

/** What an iMessage contact rule matches on. */
export enum IMessageRuleMatchType {
  EXACT_NUMBER = "exact_number",
}

/** Media attachment on an iMessage. */
export interface IMessageMediaItem {
  id?: string | null;
  transcription?: MediaTranscription | null;
  url: string;
  contentType: string | null;
  size: number | null;
}

/** Per-recipient outbound delivery state for an iMessage. */
export interface IMessageRecipient {
  remoteNumber: string;
  deliveryStatus: IMessageDeliveryStatus | null;
  service: IMessageService | null;
  errorCode: string | null;
  errorMessage: string | null;
  errorReason: string | null;
  errorDetail: string | null;
  sentAt: Date | null;
  deliveredAt: Date | null;
  failedAt: Date | null;
}

/** A number your organization owns. A dedicated number without an agent is not in use yet. */
export interface IMessageLine {
  id: string;
  number: string | null;
  lineType: "dedicated" | "organization_shared" | "inkbox_shared" | (string & {}) | null;
  status: "active" | "updating" | "paused" | "unavailable" | (string & {}) | null;
  agentIdentityId: string | null;
  agentHandle: string | null;
  agentCount: number;
  personCount: number;
  groupCount: number;
  createdAt: Date;
}

export interface RawIMessageLine {
  id: string;
  number?: string | null;
  line_type?: string | null;
  status?: string | null;
  agent_identity_id?: string | null;
  agent_handle?: string | null;
  agent_count: number;
  person_count: number;
  group_count: number;
  created_at: string;
}

export function parseIMessageLine(r: RawIMessageLine): IMessageLine {
  return {
    id: r.id,
    number: r.number ?? null,
    lineType: r.line_type ?? null,
    status: r.status ?? null,
    agentIdentityId: r.agent_identity_id ?? null,
    agentHandle: r.agent_handle ?? null,
    agentCount: r.agent_count,
    personCount: r.person_count,
    groupCount: r.group_count,
    createdAt: new Date(r.created_at),
  };
}

export interface IMessageInkboxShared {
  agentCount: number;
  personCount: number;
}

export interface RawIMessageInkboxShared {
  agent_count: number;
  person_count: number;
}

export function parseIMessageInkboxShared(r: RawIMessageInkboxShared): IMessageInkboxShared {
  return {
    agentCount: r.agent_count,
    personCount: r.person_count,
  };
}

export interface IMessageLineList {
  lines: IMessageLine[];
  inkboxShared: IMessageInkboxShared;
}

export interface RawIMessageLineList {
  lines: RawIMessageLine[];
  inkbox_shared: RawIMessageInkboxShared;
}

export function parseIMessageLineList(r: RawIMessageLineList): IMessageLineList {
  return {
    lines: r.lines.map(parseIMessageLine),
    inkboxShared: parseIMessageInkboxShared(r.inkbox_shared),
  };
}

export interface IMessageAddedLines {
  lines: IMessageLine[];
}

export interface RawIMessageAddedLines {
  lines: RawIMessageLine[];
}

export function parseIMessageAddedLines(r: RawIMessageAddedLines): IMessageAddedLines {
  return {
    lines: r.lines.map(parseIMessageLine),
  };
}

export interface IMessageConnectionSearchOptions {
  q?: string;
  kind?: "person" | "group";
  status?: "connected" | "no_messages";
  /** Requires q or participants. */
  includeEnded?: boolean;
  /** Exact E.164 numbers or email addresses (1–100). Any match counts, including groups they are in. */
  participants?: string[];
  lineId?: string;
  lineType?: "dedicated" | "organization_shared" | "inkbox_shared";
  agentIdentityId?: string;
  sort?: "newest" | "oldest";
  cursor?: string;
  limit?: number;
}

/** Older connections may have no recorded reason. Keep unrecognized codes intact. */
export type IMessageEndReason =
  | "recipient_disconnected"
  | "recipient_switched"
  | "organization_disconnected"
  | "agent_deleted"
  | "agent_disabled"
  | "agent_line_changed"
  | "line_unshared"
  | "line_removed"
  | "inkbox_disconnected"
  | "inactivity_timeout"
  | "line_drain"
  | "expired"
  | "disconnected"
  | "account_unavailable"
  | "creation_failed"
  | (string & {});

export interface IMessageConnection {
  id: string;
  kind: string;
  status: "connected" | "pending" | "ended" | (string & {}) | null;
  canDisconnect: boolean;
  agentIdentityId: string;
  agentHandle: string | null;
  participants: string[];
  conversationId: string | null;
  lineId: string | null;
  localNumber: string | null;
  lineType: "dedicated" | "organization_shared" | "inkbox_shared" | (string & {}) | null;
  connectedAt: Date | null;
  lastMessageAt: Date | null;
  codeExpiresAt: Date | null;
  endedAt: Date | null;
  endReason: IMessageEndReason | null;
}

export interface RawIMessageConnection {
  id: string;
  kind: string;
  status?: string | null;
  can_disconnect: boolean;
  agent_identity_id: string;
  agent_handle?: string | null;
  participants: string[];
  conversation_id?: string | null;
  line_id?: string | null;
  local_number?: string | null;
  line_type?: string | null;
  connected_at?: string | null;
  last_message_at?: string | null;
  code_expires_at?: string | null;
  ended_at?: string | null;
  end_reason?: string | null;
}

export function parseIMessageConnection(r: RawIMessageConnection): IMessageConnection {
  return {
    id: r.id,
    kind: r.kind,
    status: r.status ?? null,
    canDisconnect: r.can_disconnect,
    agentIdentityId: r.agent_identity_id,
    agentHandle: r.agent_handle ?? null,
    participants: r.participants,
    conversationId: r.conversation_id ?? null,
    lineId: r.line_id ?? null,
    localNumber: r.local_number ?? null,
    lineType: r.line_type ?? null,
    connectedAt: r.connected_at ? new Date(r.connected_at) : null,
    lastMessageAt: r.last_message_at ? new Date(r.last_message_at) : null,
    codeExpiresAt: r.code_expires_at ? new Date(r.code_expires_at) : null,
    endedAt: r.ended_at ? new Date(r.ended_at) : null,
    endReason: r.end_reason ?? null,
  };
}

export interface IMessageConnectionPage {
  items: IMessageConnection[];
  nextCursor: string | null;
  connectedCount: number | null;
  noMessagesCount: number | null;
  hasGroups: boolean;
}

export interface RawIMessageConnectionPage {
  items: RawIMessageConnection[];
  next_cursor?: string | null;
  connected_count?: number | null;
  no_messages_count?: number | null;
  has_groups: boolean;
}

export function parseIMessageConnectionPage(r: RawIMessageConnectionPage): IMessageConnectionPage {
  return {
    items: r.items.map(parseIMessageConnection),
    nextCursor: r.next_cursor ?? null,
    connectedCount: r.connected_count ?? null,
    noMessagesCount: r.no_messages_count ?? null,
    hasGroups: r.has_groups,
  };
}

export interface IMessageAgentConnectionCount {
  agentIdentityId: string;
  personCount: number;
  groupCount: number;
}

export interface RawIMessageAgentConnectionCount {
  agent_identity_id: string;
  person_count: number;
  group_count: number;
}

export function parseIMessageAgentConnectionCount(r: RawIMessageAgentConnectionCount): IMessageAgentConnectionCount {
  return {
    agentIdentityId: r.agent_identity_id,
    personCount: r.person_count,
    groupCount: r.group_count,
  };
}

export interface IMessageConnectionCounts {
  agents: IMessageAgentConnectionCount[];
}

export interface RawIMessageConnectionCounts {
  agents: RawIMessageAgentConnectionCount[];
}

export function parseIMessageConnectionCounts(r: RawIMessageConnectionCounts): IMessageConnectionCounts {
  return {
    agents: r.agents.map(parseIMessageAgentConnectionCount),
  };
}

/** A live tapback attached to a message in read responses. */
export interface IMessageMessageReaction {
  id: string;
  /** "inbound" | "outbound" */
  direction: string;
  reaction: IMessageReactionType;
  /** Literal emoji when `reaction` is "custom"; null for named reactions. */
  customEmoji: string | null;
  remoteNumber: string;
  partIndex: number;
  createdAt: Date;
}

/**
 * An iMessage in a one-to-one or group conversation.
 *
 * On dedicated lines, remoteNumber can be a non-phone sender address;
 * those one-to-one conversations are receive-only.
 *
 * Group rows have no assignment, carry a best-known participant snapshot,
 * and expose per-recipient outbound delivery state.
 */
export interface IMessage {
  localNumber?: string | null;
  lineType?: string | null;
  replyToMessageId?: string | null;
  threadId?: string | null;
  threadRootMessageId?: string | null;
  id: string;
  conversationId: string;
  assignmentId: string | null;
  /** "inbound" | "outbound" */
  direction: string;
  remoteNumber: string | null;
  /** Sender for inbound group messages; null for outbound and one-to-one rows. */
  senderNumber: string | null;
  /** Best-known participant snapshot for a group message. */
  participants: string[] | null;
  isGroup: boolean;
  content: string | null;
  /** "message" | "carousel" */
  messageType: string;
  service: IMessageService;
  sendStyle: IMessageSendStyle | null;
  media: IMessageMediaItem[] | null;
  wasDowngraded: boolean | null;
  status: IMessageDeliveryStatus | null;
  errorCode: string | null;
  errorMessage: string | null;
  errorReason: string | null;
  errorDetail: string | null;
  isRead: boolean;
  isBlocked: boolean;
  recipients: IMessageRecipient[] | null;
  /** Live (non-removed) tapbacks targeting this message, oldest first. */
  reactions: IMessageMessageReaction[] | null;
  createdAt: Date;
  updatedAt: Date;
}

/** A chronological thread page. Pass nextCursor to retrieve more messages. */
export interface IMessageThread {
  threadId: string | null;
  conversationId: string;
  threadRootMessageId: string | null;
  messages: IMessage[];
  nextCursor: string | null;
}

export interface RawIMessageThread {
  thread_id: string | null;
  conversation_id: string;
  thread_root_message_id: string | null;
  messages: RawIMessage[];
  next_cursor: string | null;
}

export function parseIMessageThread(r: RawIMessageThread): IMessageThread {
  return {
    threadId: r.thread_id ?? null,
    conversationId: r.conversation_id,
    threadRootMessageId: r.thread_root_message_id ?? null,
    messages: r.messages.map(parseIMessage),
    nextCursor: r.next_cursor ?? null,
  };
}

/**
 * One iMessage conversation.
 *
 * remoteNumber and participants preserve sender addresses, not only phone
 * numbers. Non-phone one-to-one conversations are receive-only.
 *
 * One-to-one rows expose assignment state. Group rows have no assignment and
 * expose a best-known participant snapshot and creation lifecycle instead.
 */
export interface IMessageConversation {
  localNumber?: string | null;
  lineType?: string | null;
  id: string;
  assignmentId: string | null;
  assignmentStatus: IMessageAssignmentStatus | null;
  remoteNumber: string | null;
  participants: string[] | null;
  isGroup: boolean;
  /** Group lifecycle; null for one-to-one conversations and older responses. */
  groupCreationStatus: IMessageGroupCreationStatus | null;
  createdAt: Date;
  updatedAt: Date;
}

/** Conversation list row with latest-message preview. */
export interface IMessageConversationSummary {
  localNumber?: string | null;
  lineType?: string | null;
  id: string;
  assignmentId: string | null;
  assignmentStatus: IMessageAssignmentStatus | null;
  remoteNumber: string | null;
  participants: string[] | null;
  isGroup: boolean;
  /** Group lifecycle; null for one-to-one conversations and older responses. */
  groupCreationStatus: IMessageGroupCreationStatus | null;
  latestText: string | null;
  latestMessageAt: Date | null;
  latestDirection: string | null;
  latestHasMedia: boolean;
  unreadCount: number;
  totalCount: number;
}

/** A tapback reaction on an iMessage. */
export interface IMessageReaction {
  localNumber?: string | null;
  lineType?: string | null;
  id: string;
  conversationId: string;
  assignmentId: string | null;
  /** Resolved target; can differ from the requested attachment ID. Read this message for live reactions. */
  targetMessageId: string;
  /** "inbound" | "outbound" */
  direction: string;
  reaction: IMessageReactionType;
  /** Literal emoji when `reaction` is "custom"; null for named reactions. */
  customEmoji: string | null;
  remoteNumber: string;
  partIndex: number;
  createdAt: Date;
  updatedAt: Date;
}

/** An active connection between one recipient and one agent identity. */
export interface IMessageAssignment {
  localNumber?: string | null;
  lineType?: string | null;
  id: string;
  remoteNumber: string;
  agentIdentityId: string;
  organizationId: string;
  status: IMessageAssignmentStatus;
  releasedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

/**
 * A group on one of the organization's shared iMessage lines. Only pending
 * connections have a code. Direct connections start active without an expiry;
 * check the conversation's groupCreationStatus for readiness.
 */
export interface IMessageGroupConnection {
  id: string;
  agentIdentityId: string;
  organizationId: string;
  number: string;
  origin: "code" | "direct" | (string & {});
  code: string | null;
  status: "pending" | "active" | "released" | (string & {});
  releaseReason: IMessageEndReason | null;
  expiresAt: Date | null;
  conversationId: string | null;
  groupName: string | null;
  linkedAt: Date | null;
  releasedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface IMessageGroupConnectionOptions {
  agentIdentityId: string;
}

/** The active triage line and how recipients start a connection. */
export interface IMessageTriageNumber {
  number: string;
  connectCommand: string;
}

/** Result of marking a conversation's inbound messages read. */
export interface IMessageMarkReadResult {
  conversationId: string;
  updatedCount: number;
}

/** A reusable media URL returned by the iMessage media upload. */
export interface IMessageMediaUpload {
  mediaUrl: string;
  contentType: string | null;
  size: number | null;
}

/** An allow/block rule scoped to an agent identity for iMessage. */
export interface IMessageContactRule {
  direction?: import("../contact_rules.js").RuleDirection;
  contact?: Contact | null;
  id: string;
  agentIdentityId: string;
  action: IMessageRuleAction;
  matchType: IMessageRuleMatchType;
  matchTarget: string;
  status: ContactRuleStatus;
  createdAt: Date;
  updatedAt: Date;
}

// ---- internal raw API shapes (snake_case from JSON) ----

export interface RawIMessageMediaItem {
  id?: string | null;
  transcription?: RawMediaTranscription | null;
  url: string;
  content_type?: string | null;
  size?: number | null;
}

export interface RawIMessageRecipient {
  remote_number: string;
  delivery_status?: string | null;
  service?: string | null;
  error_code?: string | null;
  error_message?: string | null;
  error_reason?: string | null;
  error_detail?: string | null;
  sent_at?: string | null;
  delivered_at?: string | null;
  failed_at?: string | null;
}

export interface RawIMessageMessageReaction {
  id: string;
  direction: string;
  reaction: string;
  custom_emoji?: string | null;
  remote_number: string;
  part_index?: number;
  created_at: string;
}

export interface RawIMessage {
  local_number?: string | null;
  line_type?: string | null;
  reply_to_message_id?: string | null;
  thread_id?: string | null;
  thread_root_message_id?: string | null;
  id: string;
  conversation_id: string;
  assignment_id: string | null;
  direction: string;
  remote_number: string | null;
  sender_number?: string | null;
  participants?: string[] | null;
  is_group?: boolean;
  content?: string | null;
  message_type: string;
  service: string;
  send_style?: string | null;
  media?: RawIMessageMediaItem[] | null;
  was_downgraded?: boolean | null;
  status?: string | null;
  error_code?: string | null;
  error_message?: string | null;
  error_reason?: string | null;
  error_detail?: string | null;
  is_read: boolean;
  is_blocked?: boolean;
  recipients?: RawIMessageRecipient[] | null;
  reactions?: RawIMessageMessageReaction[] | null;
  created_at: string;
  updated_at: string;
}

export interface RawIMessageConversation {
  local_number?: string | null;
  line_type?: string | null;
  id: string;
  assignment_id: string | null;
  assignment_status?: string | null;
  remote_number: string | null;
  participants?: string[] | null;
  is_group?: boolean;
  group_creation_status?: string | null;
  created_at: string;
  updated_at: string;
}

export interface RawIMessageAssignment {
  local_number?: string | null;
  line_type?: string | null;
  id: string;
  remote_number: string;
  agent_identity_id: string;
  organization_id: string;
  status: string;
  released_at?: string | null;
  created_at: string;
  updated_at: string;
}

export interface RawIMessageGroupConnection {
  id: string;
  agent_identity_id: string;
  organization_id: string;
  number: string;
  origin: string;
  code: string | null;
  status: string;
  release_reason: string | null;
  expires_at: string | null;
  conversation_id: string | null;
  group_name: string | null;
  linked_at: string | null;
  released_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface RawIMessageConversationSummary extends RawIMessageConversation {
  latest_text?: string | null;
  latest_message_at?: string | null;
  latest_direction?: string | null;
  latest_has_media?: boolean;
  unread_count?: number;
  total_count?: number;
}

export interface RawIMessageReaction {
  local_number?: string | null;
  line_type?: string | null;
  id: string;
  conversation_id: string;
  assignment_id: string | null;
  target_message_id: string;
  direction: string;
  reaction: string;
  custom_emoji?: string | null;
  remote_number: string;
  part_index?: number;
  created_at: string;
  updated_at: string;
}

export interface RawIMessageTriageNumber {
  number: string;
  connect_command: string;
}

export interface RawIMessageNumber {
  id: string;
  number: string;
  type: string;
  status: string;
  agent_identity_id: string | null;
  agent_handle: string | null;
}

export interface RawIdentityIMessageNumber {
  id: string;
  number: string;
  type: string;
}

function parseCompatibilityNumberType(value: string): "dedicated_outbound" {
  if (value !== "dedicated_outbound") {
    throw new Error("iMessage number type must be 'dedicated_outbound'");
  }
  return value;
}

export interface RawIMessageContactRule {
  direction?: import("../contact_rules.js").RuleDirection;
  contact?: RawContact | null;
  id: string;
  agent_identity_id: string;
  action: string;
  match_type: string;
  match_target: string;
  status: string;
  created_at: string;
  updated_at: string;
}

// ---- parsers ----

export function parseIMessageMediaItem(r: RawIMessageMediaItem): IMessageMediaItem {
  return {
    id: r.id ?? null,
    transcription: r.transcription ? parseMediaTranscription(r.transcription) : null,
    url: r.url,
    contentType: r.content_type ?? null,
    size: r.size ?? null,
  };
}

export function parseIMessageRecipient(r: RawIMessageRecipient): IMessageRecipient {
  return {
    remoteNumber: r.remote_number,
    deliveryStatus: (r.delivery_status as IMessageDeliveryStatus) ?? null,
    service: (r.service as IMessageService) ?? null,
    errorCode: r.error_code ?? null,
    errorMessage: r.error_message ?? null,
    errorReason: r.error_reason ?? null,
    errorDetail: r.error_detail ?? null,
    sentAt: r.sent_at ? new Date(r.sent_at) : null,
    deliveredAt: r.delivered_at ? new Date(r.delivered_at) : null,
    failedAt: r.failed_at ? new Date(r.failed_at) : null,
  };
}

export function parseIMessageMessageReaction(
  r: RawIMessageMessageReaction,
): IMessageMessageReaction {
  return {
    id: r.id,
    direction: r.direction,
    reaction: r.reaction as IMessageReactionType,
    customEmoji: r.custom_emoji ?? null,
    remoteNumber: r.remote_number,
    partIndex: r.part_index ?? 0,
    createdAt: new Date(r.created_at),
  };
}

export function parseIMessage(r: RawIMessage): IMessage {
  return {
    localNumber: r.local_number ?? null,
    lineType: r.line_type ?? null,
    replyToMessageId: r.reply_to_message_id ?? null,
    threadId: r.thread_id ?? null,
    threadRootMessageId: r.thread_root_message_id ?? null,
    id: r.id,
    conversationId: r.conversation_id,
    assignmentId: r.assignment_id,
    direction: r.direction,
    remoteNumber: r.remote_number,
    senderNumber: r.sender_number ?? null,
    participants: r.participants ?? null,
    isGroup: r.is_group ?? false,
    content: r.content ?? null,
    messageType: r.message_type,
    service: r.service as IMessageService,
    sendStyle: (r.send_style as IMessageSendStyle) ?? null,
    media: r.media ? r.media.map(parseIMessageMediaItem) : null,
    wasDowngraded: r.was_downgraded ?? null,
    status: (r.status as IMessageDeliveryStatus) ?? null,
    errorCode: r.error_code ?? null,
    errorMessage: r.error_message ?? null,
    errorReason: r.error_reason ?? null,
    errorDetail: r.error_detail ?? null,
    isRead: r.is_read,
    isBlocked: r.is_blocked ?? false,
    recipients: r.recipients ? r.recipients.map(parseIMessageRecipient) : null,
    reactions: r.reactions ? r.reactions.map(parseIMessageMessageReaction) : null,
    createdAt: new Date(r.created_at),
    updatedAt: new Date(r.updated_at),
  };
}

export function parseIMessageConversation(
  r: RawIMessageConversation,
): IMessageConversation {
  return {
    localNumber: r.local_number ?? null,
    lineType: r.line_type ?? null,
    id: r.id,
    assignmentId: r.assignment_id,
    assignmentStatus: r.assignment_status
      ? r.assignment_status as IMessageAssignmentStatus
      : (r.assignment_id ? IMessageAssignmentStatus.ACTIVE : null),
    remoteNumber: r.remote_number,
    participants: r.participants ?? null,
    isGroup: r.is_group ?? false,
    groupCreationStatus:
      (r.group_creation_status as IMessageGroupCreationStatus | null | undefined) ?? null,
    createdAt: new Date(r.created_at),
    updatedAt: new Date(r.updated_at),
  };
}

export function parseIMessageAssignment(r: RawIMessageAssignment): IMessageAssignment {
  return {
    localNumber: r.local_number ?? null,
    lineType: r.line_type ?? null,
    id: r.id,
    remoteNumber: r.remote_number,
    agentIdentityId: r.agent_identity_id,
    organizationId: r.organization_id,
    status: r.status as IMessageAssignmentStatus,
    releasedAt: r.released_at ? new Date(r.released_at) : null,
    createdAt: new Date(r.created_at),
    updatedAt: new Date(r.updated_at),
  };
}

export function parseIMessageGroupConnection(r: RawIMessageGroupConnection): IMessageGroupConnection {
  return {
    id: r.id,
    agentIdentityId: r.agent_identity_id,
    organizationId: r.organization_id,
    number: r.number,
    origin: r.origin,
    code: r.code ?? null,
    status: r.status,
    releaseReason: r.release_reason ?? null,
    expiresAt: r.expires_at ? new Date(r.expires_at) : null,
    conversationId: r.conversation_id ?? null,
    groupName: r.group_name ?? null,
    linkedAt: r.linked_at ? new Date(r.linked_at) : null,
    releasedAt: r.released_at ? new Date(r.released_at) : null,
    createdAt: new Date(r.created_at),
    updatedAt: new Date(r.updated_at),
  };
}

export function parseIMessageConversationSummary(
  r: RawIMessageConversationSummary,
): IMessageConversationSummary {
  return {
    localNumber: r.local_number ?? null,
    lineType: r.line_type ?? null,
    id: r.id,
    assignmentId: r.assignment_id,
    assignmentStatus: r.assignment_status
      ? r.assignment_status as IMessageAssignmentStatus
      : (r.assignment_id ? IMessageAssignmentStatus.ACTIVE : null),
    remoteNumber: r.remote_number,
    participants: r.participants ?? null,
    isGroup: r.is_group ?? false,
    groupCreationStatus:
      (r.group_creation_status as IMessageGroupCreationStatus | null | undefined) ?? null,
    latestText: r.latest_text ?? null,
    latestMessageAt: r.latest_message_at ? new Date(r.latest_message_at) : null,
    latestDirection: r.latest_direction ?? null,
    latestHasMedia: r.latest_has_media ?? false,
    unreadCount: r.unread_count ?? 0,
    totalCount: r.total_count ?? 0,
  };
}

export function parseIMessageReaction(r: RawIMessageReaction): IMessageReaction {
  return {
    localNumber: r.local_number ?? null,
    lineType: r.line_type ?? null,
    id: r.id,
    conversationId: r.conversation_id,
    assignmentId: r.assignment_id,
    targetMessageId: r.target_message_id,
    direction: r.direction,
    reaction: r.reaction as IMessageReactionType,
    customEmoji: r.custom_emoji ?? null,
    remoteNumber: r.remote_number,
    partIndex: r.part_index ?? 0,
    createdAt: new Date(r.created_at),
    updatedAt: new Date(r.updated_at),
  };
}

export function parseIMessageTriageNumber(
  r: RawIMessageTriageNumber,
): IMessageTriageNumber {
  return {
    number: r.number,
    connectCommand: r.connect_command,
  };
}

export function parseIMessageNumber(
  r: RawIMessageNumber,
): IMessageNumber {
  return {
    id: r.id,
    number: r.number,
    type: parseCompatibilityNumberType(r.type),
    lineRole: "personal",
    status: r.status as IMessageNumberStatus,
    agentIdentityId: r.agent_identity_id,
    agentHandle: r.agent_handle,
  };
}

export function parseIdentityIMessageNumber(
  r: RawIdentityIMessageNumber,
): IdentityIMessageNumber {
  return {
    id: r.id,
    number: r.number,
    type: parseCompatibilityNumberType(r.type),
    lineRole: "personal",
  };
}

export function parseIMessageContactRule(
  r: RawIMessageContactRule,
): IMessageContactRule {
  return {
    direction: r.direction ?? "both",
    contact: r.contact == null ? null : parseContact(r.contact),
    id: r.id,
    agentIdentityId: r.agent_identity_id,
    action: r.action as IMessageRuleAction,
    matchType: r.match_type as IMessageRuleMatchType,
    matchTarget: r.match_target,
    status: r.status as ContactRuleStatus,
    createdAt: new Date(r.created_at),
    updatedAt: new Date(r.updated_at),
  };
}
