import { parseMediaTranscription, type MediaTranscription, type RawMediaTranscription } from "../media.js";
import { parseContact, type Contact, type RawContact } from "../contacts/types.js";

/**
 * inkbox-phone TypeScript SDK — public types.
 */

import type {
  ContactRuleStatus,
  FilterMode,
  FilterModeChangeNotice,
  RawFilterModeChangeNotice,
} from "../mail/types.js";
import {
  FilterMode as FilterModeEnum,
  parseFilterModeChangeNotice,
} from "../mail/types.js";

/** Whether a matching phone number is allowed through or blocked. */
export enum PhoneRuleAction {
  ALLOW = "allow",
  BLOCK = "block",
}

/**
 * What a phone contact rule matches on. `EXACT_NUMBER` matches an E.164 phone
 * number. `WHATSAPP_USERNAME` matches a WhatsApp username and applies to
 * WhatsApp only.
 */
export enum PhoneRuleMatchType {
  EXACT_NUMBER = "exact_number",
  WHATSAPP_USERNAME = "whatsapp_username",
}

/**
 * Outbound SMS provisioning readiness for a phone number.
 *
 * Drives whether `sendText` will be accepted by the server. `pending`
 * means the 10DLC campaign / TFV propagation is still running on the
 * carrier side; `ready` means the number can send SMS;
 * `assignment_failed` means provisioning retries were exhausted.
 */
export enum SmsStatus {
  PENDING = "pending",
  READY = "ready",
  ASSIGNMENT_FAILED = "assignment_failed",
}

/** Sender ID of the shared sender every organization has. */
export const SHARED_SENDER_ID = "inkbox";

/** `shared` for the built-in sender, `registered` for one you registered. */
export enum SenderKind {
  SHARED = "shared",
  REGISTERED = "registered",
}

/**
 * Review state of an SMS sender. Only an `approved` sender's numbers can
 * text. `action_required` means you need to act in the Inkbox Console, for
 * example to enter a verification code; only `senders.get` reports it.
 * `suspended` means the sender was approved and no longer is. Newer values
 * pass through as strings.
 */
export enum SenderStatus {
  INCOMPLETE = "incomplete",
  IN_REVIEW = "in_review",
  ACTION_REQUIRED = "action_required",
  APPROVED = "approved",
  REJECTED = "rejected",
  SUSPENDED = "suspended",
}

/** Carrier-facing outbound delivery lifecycle for a text message. */
export enum SmsDeliveryStatus {
  QUEUED = "queued",
  SENT = "sent",
  DELIVERED = "delivered",
  DELIVERY_FAILED = "delivery_failed",
  DELIVERY_UNCONFIRMED = "delivery_unconfirmed",
  SENDING_FAILED = "sending_failed",
  /**
   * Blocked pre-carrier by the Inkbox outbound spam filter; appears on
   * stored rows (list/get), never on delivery webhooks.
   */
  BLOCKED_SPAM_FILTER = "blocked_spam_filter",
}

/** Whether a text was user-initiated or an internal auto-reply. */
export enum TextMessageOrigin {
  USER_INITIATED = "user_initiated",
  AUTO_REPLY = "auto_reply",
}

/**
 * Where an outbound call originates from.
 *
 * - `dedicated_number` — placed from the identity's own dedicated phone
 *   number (requires `fromNumber`).
 * - `shared_imessage_number` — placed over an Inkbox shared number or one of your
 *   shared numbers (requires `agentIdentityId`, no `fromNumber`).
 * - `dedicated_imessage_number` — placed over the identity's dedicated
 *   iMessage line (requires `agentIdentityId`, no `fromNumber`).
 */
export enum CallOrigin {
  DEDICATED_NUMBER = "dedicated_number",
  SHARED_IMESSAGE_NUMBER = "shared_imessage_number",
  DEDICATED_IMESSAGE_NUMBER = "dedicated_imessage_number",
}

/**
 * Who is the brain on a call.
 *
 * - `client_websocket` (default) — audio bridges to the caller's own
 *   WebSocket server.
 * - `hosted_agent` — Inkbox Voice AI drives the call; no
 *   socket, no code, configured per identity via {@link HostedAgentConfig}.
 */
export enum CallMode {
  CLIENT_WEBSOCKET = "client_websocket",
  HOSTED_AGENT = "hosted_agent",
}

/**
 * Whether an outbound call hangs up when voicemail is detected.
 *
 * @deprecated Use {@link OnVoicemail}. `enabled` maps to `hang_up` and
 *   `disabled` to `ignore`. Call responses keep reporting this field, with
 *   `leave_message` calls reading as `enabled`.
 */
export enum VoicemailDetection {
  ENABLED = "enabled",
  DISABLED = "disabled",
}

/**
 * What an outbound call does when voicemail answers.
 *
 * `leave_message` waits for the beep, lets Voice AI leave a message, then
 * ends the call (`hangup_reason=voicemail`); hosted-agent calls default to
 * it. `hang_up` ends the call as soon as a voicemail beep is detected; on a
 * Voice AI call it also ends the call once a recognized voicemail greeting
 * finishes. Client WebSocket calls default to it. See {@link OnScreener} for
 * call screeners. `ignore` skips detection and treats whatever answers as a
 * person.
 */
export enum OnVoicemail {
  LEAVE_MESSAGE = "leave_message",
  HANG_UP = "hang_up",
  IGNORE = "ignore",
}

/** Coerce a wire `on_voicemail` value; null/unknown fall back to `hang_up`. */
function parseOnVoicemail(value: string | null | undefined): OnVoicemail {
  return (Object.values(OnVoicemail) as string[]).includes(value ?? "")
    ? (value as OnVoicemail)
    : OnVoicemail.HANG_UP;
}

/**
 * What an outbound Voice AI call does when a call screener answers.
 *
 * A call screener is an automated service that answers for the person and
 * asks who is calling, or asks the caller to press a key, before
 * connecting. A business phone menu is not a screener. `answer` (the
 * default) has the agent try to get through: it gives its name and reason,
 * or presses the requested key when keypad input is available, and waits to
 * be connected. `hang_up` has the agent stop speaking once it recognizes a
 * screener; the call ends at the screener's next pause with
 * `hangup_reason=voicemail`, the same reason a voicemail hang-up reports.
 * `hang_up` requires `on_voicemail=hang_up`. The setting takes effect only
 * on an outbound Voice AI call between the agent and one other party, when
 * the call's `on_voicemail` is `hang_up`; otherwise it has no effect.
 */
export enum OnScreener {
  ANSWER = "answer",
  HANG_UP = "hang_up",
}

/** Coerce a wire `on_screener` value; null/unknown fall back to `answer`. */
function parseOnScreener(value: string | null | undefined): OnScreener {
  return (Object.values(OnScreener) as string[]).includes(value ?? "")
    ? (value as OnScreener)
    : OnScreener.ANSWER;
}

/** How broadly a hosted voice agent may act. */
export enum HostedAgentAuthorityMode {
  CONTACT_SCOPED = "contact_scoped",
  YOLO = "yolo",
}

/**
 * What happens when a call comes in for an agent identity.
 *
 * `auto_accept` requires a client WebSocket, `webhook` requires a webhook URL,
 * and `forward` requires one phone or SIP destination. `auto_reject` and
 * `hosted_agent` require neither URL.
 */
export enum IncomingCallAction {
  AUTO_ACCEPT = "auto_accept",
  AUTO_REJECT = "auto_reject",
  WEBHOOK = "webhook",
  HOSTED_AGENT = "hosted_agent",
  FORWARD = "forward",
}

export enum ForwardingTargetType {
  PHONE = "phone",
  SIP = "sip",
}

export enum CallForwardingTrigger {
  INCOMING_ACTION = "incoming_action",
}

export enum CallForwardingStatus {
  REQUESTED = "requested",
  DIALING = "dialing",
  FORWARDED = "forwarded",
  FAILED = "failed",
}

export enum CallConnectionKind {
  HANDOFF = "handoff",
  CONFERENCE = "conference",
}

export enum CallConnectionTrigger {
  INCOMING_ACTION = "incoming_action",
  AGENT_TOOL = "agent_tool",
}

export enum CallConnectionStatus {
  REQUESTED = "requested",
  DIALING = "dialing",
  CONNECTED = "connected",
  FAILED = "failed",
}

/** Availability status for a specific 3-digit area code. */
export interface AreaCodeAvailability {
  country: string;
  areaCode: string;
  available: boolean;
}

export interface RawAreaCodeAvailability {
  country: string;
  area_code: string;
  available: boolean;
}

export function parseAreaCodeAvailability(
  r: RawAreaCodeAvailability,
): AreaCodeAvailability {
  return {
    country: r.country,
    areaCode: r.area_code,
    available: r.available,
  };
}

/**
 * A phone number owned by your organization.
 *
 * **Webhook setup** splits across two surfaces:
 * - **Text events** (`text.received`, `text.sent`, `text.delivered`,
 *   `text.delivery_failed`, `text.delivery_unconfirmed`) — managed via
 *   `inkbox.webhooks.subscriptions.create({ phoneNumberId, url, eventTypes })`.
 *   Up to 20 active subscriptions per number.
 * - **Incoming-call event** (`phone.incoming_call`) — managed via the
 *   `incomingCallWebhookUrl` field on this resource (synchronous control
 *   plane: the response body decides answer/reject/ignore, so it can't
 *   fan out).
 *
 * @see {@link WebhookSubscriptionsResource} on `inkbox.webhooks.subscriptions` for text events
 */
/** Async carrier activation details for international (UK/AU) mobile numbers. */
export interface PhoneNumberActivation {
  /**
   * `under_review`, `id_verification_required`, `action_required`, `active`,
   * `expired` or `canceled`.
   */
  state: string;
  requirementsStatus: string | null;
  /**
   * Always null for API-key requests. The applicant completes ID verification
   * from the pending number in the Inkbox Console (Phone → Numbers, or the
   * number's Calls or SMS screen).
   */
  actionUrl: string | null;
  deadlineAt: Date | null;
  /**
   * Always null for API-key requests. Review notes are shown on the pending
   * number in the Inkbox Console; use `state` to track progress.
   */
  reviewComment: string | null;
  reviewUpdatedAt: Date | null;
  activatedAt: Date | null;
  canCancel: boolean;
}

export interface RawPhoneNumberActivation {
  state: string;
  requirements_status?: string | null;
  action_url?: string | null;
  deadline_at?: string | null;
  review_comment?: string | null;
  review_updated_at?: string | null;
  activated_at?: string | null;
  can_cancel?: boolean;
}

export function parsePhoneNumberActivation(
  r: RawPhoneNumberActivation,
): PhoneNumberActivation {
  return {
    state: r.state,
    requirementsStatus: r.requirements_status ?? null,
    actionUrl: r.action_url ?? null,
    deadlineAt: r.deadline_at ? new Date(r.deadline_at) : null,
    reviewComment: r.review_comment ?? null,
    reviewUpdatedAt: r.review_updated_at ? new Date(r.review_updated_at) : null,
    activatedAt: r.activated_at ? new Date(r.activated_at) : null,
    canCancel: Boolean(r.can_cancel ?? false),
  };
}
export interface PhoneNumber {
  id: string;
  number: string;
  /** Number type: `"local"` (US/CA) or `"mobile"` (GB/AU). */
  type: string;
  /** "active" | "pending" | "paused" | "released" */
  status: string;
  /** Outbound SMS readiness — gate `sendText` on `ready`. */
  smsStatus: SmsStatus;
  /** Last carrier-reported error code from SMS provisioning, if any. */
  smsErrorCode: string | null;
  smsErrorDetail: string | null;
  /** Timestamp when the number first transitioned into `ready`. */
  smsReadyAt: Date | null;
  /** "auto_accept" | "auto_reject" | "webhook" */
  incomingCallAction: string;
  clientWebsocketUrl: string | null;
  incomingCallWebhookUrl: string | null;
  forwardingTargetType: ForwardingTargetType | null;
  forwardingPhoneNumber: string | null;
  forwardingSipUri: string | null;
  filterMode: FilterMode;
  inboundFilterMode?: FilterMode;
  outboundFilterMode?: FilterMode;
  /**
   * US state abbreviation when known; `null` when not applicable.
   */
  state: string | null;
  /** ISO 3166-1 alpha-2 code. Parsers default older responses to `"US"`. */
  country?: string;
  /** Async carrier activation status for pending or recently activated international numbers. */
  activation?: PhoneNumberActivation | null;
  /**
   * SMS sender the number texts through (`"inkbox"` for the shared sender).
   * `null` only on responses from API versions without SMS senders.
   */
  senderId?: string | null;
  /** Status of the number's sender. */
  senderStatus?: SenderStatus | (string & {}) | null;
  /**
   * When texting resumes after the 24-hour pause that follows a sender move or
   * a sender resubmission. A number inside that pause has
   * `smsErrorCode: "sender_move_hold"`; one waiting for its sender's approval
   * has `"sender_not_approved"`.
   */
  smsResumesAt?: Date | null;
  /**
   * UUID of the owning agent identity. `null` only for pool / released
   * states — active org-owned numbers are always bound to an identity.
   * Always present on every phone-number response shape.
   */
  agentIdentityId: string | null;
  createdAt: Date;
  updatedAt: Date;
  filterModeChangeNotice: FilterModeChangeNotice | null;
}

/**
 * A phone allow/block rule scoped to a phone number.
 *
 * @deprecated Returned by the legacy per-number routes
 *   (`inkbox.phoneContactRules`). The forward-looking, identity-keyed
 *   shape is {@link PhoneIdentityContactRule}.
 */
export interface PhoneContactRule {
  direction?: import("../contact_rules.js").RuleDirection;
  id: string;
  phoneNumberId: string;
  action: PhoneRuleAction;
  matchType: PhoneRuleMatchType;
  matchTarget: string;
  status: ContactRuleStatus;
  createdAt: Date;
  updatedAt: Date;
}

/**
 * A phone allow/block rule scoped to an **agent identity**.
 *
 * Returned by the identity-keyed routes
 * (`inkbox.phoneIdentityContactRules` /
 * `identity.listPhoneContactRules()`). Same shape as
 * {@link PhoneContactRule} but keyed by `agentIdentityId` instead of
 * `phoneNumberId`.
 */
export interface PhoneIdentityContactRule {
  direction?: import("../contact_rules.js").RuleDirection;
  contact?: Contact | null;
  id: string;
  agentIdentityId: string;
  action: PhoneRuleAction;
  matchType: PhoneRuleMatchType;
  matchTarget: string;
  /**
   * On a WhatsApp username rule, the username now used by the person who had
   * `matchTarget`. A block still applies to them; an allow does not.
   */
  renamedTo?: string | null;
  status: ContactRuleStatus;
  createdAt: Date;
  updatedAt: Date;
}

export enum SmsOptInStatus {
  OPTED_IN = "opted_in",
  OPTED_OUT = "opted_out",
}

/**
 * Channel that recorded the consent transition.
 *
 * - `api` — org with its own active, customer-managed 10DLC campaign called the
 *   opt-in / opt-out endpoints directly.
 * - `sms` — inbound STOP/START keyword.
 */
export enum SmsOptInSource {
  SMS = "sms",
  API = "api",
}

export interface SmsOptIn {
  id: string;
  organizationId: string;
  /** E.164, e.g. `+15551234567`. */
  receiverNumber: string;
  status: SmsOptInStatus;
  source: SmsOptInSource;
  /** Time of the most recent opt-in, or null if there has been none. Read `status` for the current state. */
  optedInAt: Date | null;
  /** Time of the most recent opt-out, or null if there has been none. Read `status` for the current state. */
  optedOutAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
  /** SMS sender the consent belongs to (`"inkbox"` for the shared sender). */
  senderId?: string | null;
}

/** Verification state of a caller ID. */
export enum CallerIdStatus {
  PENDING = "pending",
  VERIFIED = "verified",
}

/**
 * A phone number your organization can present on outbound calls.
 *
 * The number is one you control that is not an Inkbox line. It starts
 * `pending` and becomes `verified` once the one-time code texted to it is
 * submitted. Only a verified caller ID can be used on a call.
 */
export interface CallerId {
  id: string;
  /** E.164, e.g. `+14155550102`. */
  phoneNumber: string;
  status: CallerIdStatus;
  /** When the code was confirmed; null while pending. */
  verifiedAt: Date | null;
  /**
   * While pending, when the most recently sent code stops working. A time in the past means it has expired.
   * Null once verified, and null while pending when no code is outstanding, such as after the allowed wrong
   * submissions are used up; request a new code then.
   */
  codeExpiresAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

/** Every caller ID your organization holds, with the plan's cap. */
export interface CallerIdList {
  /** Newest first. */
  callerIds: CallerId[];
  /** How many caller IDs the plan allows, counting pending ones. */
  limit: number;
}

/** The registered business behind a sender. */
export interface SenderBusiness {
  /** The carrier registry's brand ID, once assigned. */
  tcrBrandId: string | null;
  /** The registry's status code for the business, e.g. `UNVERIFIED`. */
  status: string | null;
}

/** The registered campaign (what the sender texts) behind a sender. */
export interface SenderCampaign {
  campaignId: string;
  /** The carrier registry's campaign ID, once assigned. */
  tcrCampaignId: string | null;
  /** The registry's status code for the campaign, e.g. `TCR_PENDING`. */
  status: string | null;
}

/**
 * A business your US local numbers text as.
 *
 * Every organization has the shared sender (`id: "inkbox"`, `kind: "shared"`),
 * which texts under Inkbox's registration and accepts opt-ins by keyword
 * only. A registered sender is a business you registered in the Inkbox
 * Console. Each US local number belongs to one sender, and opt-ins and
 * opt-outs are kept per sender: they stay with the sender when a number
 * moves. When a registered sender is deleted, its opt-outs move to the
 * shared sender and its opt-ins end.
 */
export interface Sender {
  id: string;
  kind: SenderKind | (string & {});
  name: string;
  description: string | null;
  status: SenderStatus | (string & {});
  statusReason: string | null;
  /**
   * Whether new numbers join this sender when provisioning names none. The
   * shared sender reports `true` when no registered sender is the default.
   */
  isDefault: boolean;
  phoneNumberCount: number;
  /** `null` for the shared sender. */
  maxPhoneNumbers: number | null;
  optInMethods: string[];
  optInKeywords: string[];
  optOutKeywords: string[];
  /** `null` for the shared sender. */
  business: SenderBusiness | null;
  /** `null` for the shared sender. */
  campaign: SenderCampaign | null;
  createdAt: Date | null;
  updatedAt: Date | null;
  /** Full business registration record. Only `senders.get` returns it. */
  businessDetails?: Record<string, unknown> | null;
  /** Full campaign registration record. Only `senders.get` returns it. */
  campaignDetails?: Record<string, unknown> | null;
}

/** The outcome of one number in a bulk move to a sender. */
export interface SenderNumberMoveResult {
  phoneNumberId: string;
  /** `false` when the number was already on the sender. */
  moved: boolean;
  error: string | null;
  /** Why the number cannot text yet, when it waits after the move. */
  message: string | null;
  /** When texting resumes after a move that pauses it. */
  smsResumesAt: Date | null;
}

export interface PhoneCall {
  id: string;
  /** The number used on this call, including shared numbers when available. */
  localPhoneNumber: string | null;
  lineType?: string | null;
  remotePhoneNumber: string;
  /** "outbound" | "inbound" */
  direction: string;
  /** "initiated" | "ringing" | "answered" | "completed" | "failed" | "canceled" */
  status: string;
  clientWebsocketUrl: string | null;
  useInkboxTts: boolean | null;
  useInkboxStt: boolean | null;
  /**
   * "local" | "remote" | "max_duration" | "voicemail" | "rejected" | "failed"
   * | "no_answer" | "missed" | "busy" | "dropped" | "silence_timeout"
   */
  hangupReason: string | null;
  startedAt: Date | null;
  endedAt: Date | null;
  /**
   * `true` when this call was rejected by a contact rule or default-block
   * before connect. Identity-scoped (agent) API keys never observe `true`
   * rows — the server filters them at the access-policy layer. Admin/JWT
   * callers see both values mixed and can narrow with `isBlocked` on
   * `CallsResource.list`.
   */
  isBlocked: boolean;
  /** Where this call originated. Defaults to `dedicated_number`. */
  origin: CallOrigin;
  /** Who drove the call. Defaults to `"client_websocket"`. */
  mode: string;
  /** Outbound Voice AI task brief; `null` on inbound and client-driven calls. */
  reason: string | null;
  /** Resolved Voice AI authority. Missing legacy values parse as `contact_scoped`. */
  hostedAgentAuthorityMode: HostedAgentAuthorityMode;
  /** Whether voicemail detection ran. Defaults to `enabled`. */
  voicemailDetection: VoicemailDetection;
  /**
   * What the call does when voicemail answers. Missing or unknown values
   * parse as `hang_up`, matching the legacy `enabled` behavior.
   */
  onVoicemail: OnVoicemail;
  /**
   * What the call does when a call screener answers. Missing or unknown
   * values parse as `answer`.
   */
  onScreener: OnScreener;
  /**
   * Open action items Inkbox Voice AI recorded, `seq`-ascending.
   * Empty for client_websocket calls and Voice AI calls with no open items.
   */
  postCallActionItems: PostCallActionItem[];
  /** Forwarding attempts in chronological order. */
  forwardings: PhoneCallForwarding[];
  /** Prefer when present. Omitted only by older responses; an empty list is authoritative. */
  connections?: PhoneCallConnection[];
  /**
   * Verified caller ID the outbound call presented instead of the line's own
   * number; `null` when it presented the line's number.
   */
  callerId: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface RateLimitInfo {
  callsUsed: number;
  callsRemaining: number;
  callsLimit: number;
  minutesUsed: number;
  minutesRemaining: number;
  minutesLimit: number;
}

export interface PhoneCallWithRateLimit extends PhoneCall {
  rateLimit: RateLimitInfo;
}

export interface PhoneTranscript {
  id: string;
  callId: string;
  seq: number;
  tsMs: number;
  /** "local" | "remote" | "system" */
  party: string;
  text: string;
  createdAt: Date;
  /** This turn's line number; null for shared local lines or unknown attribution. */
  phoneNumber?: string | null;
}

export enum HostedAgentToolInvocationStatus {
  STARTED = "started",
  SUCCEEDED = "succeeded",
  FAILED = "failed",
  UNKNOWN = "unknown",
}

export type HostedAgentToolResultValue = string | number | boolean | null;

/** Activity record for one Voice AI tool invocation. */
export interface HostedAgentToolInvocation {
  id: string;
  callId: string;
  toolName: string;
  status: HostedAgentToolInvocationStatus;
  result: Record<string, HostedAgentToolResultValue> | null;
  startedAt: Date | null;
  completedAt: Date | null;
  source?: string;
  connectionId?: string | null;
  configVersion?: number | null;
  connectionLabel?: string | null;
  serverUrl?: string | null;
  errorCode?: string | null;
  observationCoverage?: string | null;
  argumentsAvailable?: boolean | null;
  resultAvailable?: boolean | null;
  observedAt?: Date | null;
  /**
   * Input the agent submitted to the tool, exactly as recorded. Usually an
   * object but can be any JSON value; null when no input was recorded or the
   * input was too large or too deeply nested to return.
   */
  arguments?: unknown;
}

/** A page of Voice AI tool activity for one call. */
export interface HostedAgentToolInvocationPage {
  items: HostedAgentToolInvocation[];
  limit: number;
  offset: number;
  hasMore: boolean;
  incomplete?: boolean;
}

/**
 * The incoming-call routing config for an agent identity.
 *
 * Controls whether an incoming call is bridged to `clientWebsocketUrl`,
 * rejected, delegated to `incomingCallWebhookUrl`, answered by Inkbox Voice
 * AI, or forwarded to a phone or SIP destination.
 */
export interface IncomingCallActionConfig {
  agentIdentityId: string;
  incomingCallAction: IncomingCallAction;
  clientWebsocketUrl: string | null;
  incomingCallWebhookUrl: string | null;
  forwardingTargetType: ForwardingTargetType | null;
  forwardingPhoneNumber: string | null;
  forwardingSipUri: string | null;
}

/** One handoff or conference attempt, returned oldest-first on the call. */
export interface PhoneCallConnection {
  id: string;
  kind: CallConnectionKind | (string & {});
  trigger: CallConnectionTrigger | (string & {});
  status: CallConnectionStatus | (string & {});
  targetType: ForwardingTargetType;
  target: string;
  requestedAt: Date;
  dialingAt: Date | null;
  connectedAt: Date | null;
  endedAt: Date | null;
  failureCode: string | null;
}

/** One attempt to forward a call, returned oldest-first on the call. */
export interface PhoneCallForwarding {
  id: string;
  trigger: CallForwardingTrigger;
  status: CallForwardingStatus;
  targetType: ForwardingTargetType;
  target: string;
  requestedAt: Date;
  dialingAt: Date | null;
  forwardedAt: Date | null;
  endedAt: Date | null;
  failureCode: string | null;
}

/**
 * Per-identity Inkbox Voice AI configuration.
 *
 * `voice` and `instructions` are nullable overrides. `model` is a deprecated
 * compatibility field; `effectiveModel` is server-selected.
 * `answerDelaySeconds` is how long an incoming call rings before Voice AI
 * answers; `null` answers immediately. `silenceTimeoutMinutes` is how long a
 * call may go without speech from either side before it ends; it is 10 unless
 * changed, and `null` means it is turned off. `defaultCallerId` is the
 * verified caller ID outbound Voice AI calls present unless the call names its
 * own; `null` presents the line's own number.
 */
export interface HostedAgentConfig {
  agentIdentityId: string;
  voice: string | null;
  /** @deprecated Current servers return `null`; use `effectiveModel`. */
  model: string | null;
  effectiveVoice: string;
  effectiveModel: string;
  instructions: string | null;
  authorityMode: HostedAgentAuthorityMode;
  answerDelaySeconds: number | null;
  silenceTimeoutMinutes: number | null;
  defaultCallerId: string | null;
}

/** A Voice AI voice and its current selection availability. */
export interface HostedAgentVoiceOption {
  id: string;
  name: string;
  description: string;
  available: boolean;
  previewUrl: string | null;
  mcpSupported: boolean;
}

/** Organization-scoped Voice AI choices, including unavailable voices. */
export interface HostedAgentVoiceCatalog {
  voices: HostedAgentVoiceOption[];
  defaultVoice: string;
}

/**
 * An action item Inkbox Voice AI recorded during a call.
 *
 * Surfaced inline on the call resource via `PhoneCall.postCallActionItems`
 * (open items only, `seq`-ascending). Mirrors the rows on the
 * `call.ended` webhook payload. `status` is always `"open"` on the wire.
 */
export interface PostCallActionItem {
  id: string;
  seq: number;
  action: string;
  details: string | null;
  status: string;
}

export interface TextMediaItem {
  id?: string | null;
  transcription?: MediaTranscription | null;
  contentType: string;
  size: number;
  url: string;
}

export interface TextMessageRecipient {
  recipientPhoneNumber: string;
  deliveryStatus: SmsDeliveryStatus | null;
  carrier: string | null;
  lineType: string | null;
  errorCode: string | null;
  errorDetail: string | null;
  sentAt: Date | null;
  deliveredAt: Date | null;
  failedAt: Date | null;
}

export interface TextMessage {
  id: string;
  /** "inbound" | "outbound" */
  direction: string;
  localPhoneNumber: string;
  remotePhoneNumber: string | null;
  text: string | null;
  /** "sms" | "mms" */
  type: string;
  media: TextMediaItem[] | null;
  isRead: boolean;
  conversationId: string | null;
  senderPhoneNumber: string | null;
  recipients: TextMessageRecipient[] | null;
  /** Outbound delivery lifecycle. `null` on inbound rows. */
  deliveryStatus: SmsDeliveryStatus | null;
  origin: TextMessageOrigin;
  errorCode: string | null;
  errorDetail: string | null;
  sentAt: Date | null;
  deliveredAt: Date | null;
  failedAt: Date | null;
  /**
   * `true` when this text was rejected by a contact rule or default-block.
   * Identity-scoped (agent) API keys never observe `true` rows — the
   * server filters them at the access-policy layer. Admin/JWT callers see
   * both values mixed and can narrow with `isBlocked` on
   * `TextsResource.list` / `search` / `listConversations`.
   */
  isBlocked: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export interface TextConversationSummary {
  remotePhoneNumber: string | null;
  id: string | null;
  participants: string[] | null;
  isGroup: boolean;
  latestText: string | null;
  latestDirection: string;
  latestType: string;
  latestHasMedia: boolean;
  latestMessageAt: Date;
  unreadCount: number;
  totalCount: number;
}

export interface TextConversationUpdateResult {
  remotePhoneNumber: string | null;
  conversationId: string | null;
  isRead: boolean;
  updatedCount: number;
}

// ---- internal raw API shapes (snake_case from JSON) ----

export interface RawPhoneNumber {
  id: string;
  number: string;
  type: string;
  status: string;
  sms_status?: string;
  sms_error_code?: string | null;
  sms_error_detail?: string | null;
  sms_ready_at?: string | null;
  incoming_call_action: string;
  client_websocket_url: string | null;
  incoming_call_webhook_url: string | null;
  forwarding_target_type?: string | null;
  forwarding_phone_number?: string | null;
  forwarding_sip_uri?: string | null;
  filter_mode?: string;
  inbound_filter_mode?: string;
  outbound_filter_mode?: string;
  state?: string | null;
  country?: string;
  activation?: RawPhoneNumberActivation | null;
  sender_id?: string | null;
  sender_status?: string | null;
  sms_resumes_at?: string | null;
  agent_identity_id?: string | null;
  filter_mode_change_notice?: RawFilterModeChangeNotice | null;
  created_at: string;
  updated_at: string;
}

export interface RawPhoneContactRule {
  direction?: import("../contact_rules.js").RuleDirection;
  id: string;
  phone_number_id: string;
  action: string;
  match_type: string;
  match_target: string;
  status?: string;
  created_at: string;
  updated_at: string;
}

export interface RawPhoneIdentityContactRule {
  direction?: import("../contact_rules.js").RuleDirection;
  contact?: RawContact | null;
  id: string;
  agent_identity_id: string;
  action: string;
  match_type: string;
  match_target: string;
  renamed_to?: string | null;
  status?: string;
  created_at: string;
  updated_at: string;
}

export interface RawSmsOptIn {
  id: string;
  organization_id: string;
  receiver_number: string;
  status: string;
  source: string;
  opted_in_at: string | null;
  opted_out_at: string | null;
  created_at: string;
  updated_at: string;
  sender_id?: string | null;
}

export interface RawCallerId {
  id: string;
  phone_number: string;
  status: string;
  verified_at?: string | null;
  code_expires_at?: string | null;
  created_at: string;
  updated_at: string;
}

export interface RawCallerIdList {
  caller_ids: RawCallerId[];
  limit: number;
}

export interface RawSender {
  id: string;
  kind: string;
  name: string;
  description?: string | null;
  status: string;
  status_reason?: string | null;
  is_default?: boolean;
  phone_number_count?: number;
  max_phone_numbers?: number | null;
  opt_in_methods?: string[] | null;
  opt_in_keywords?: string[] | null;
  opt_out_keywords?: string[] | null;
  business?: { tcr_brand_id?: string | null; status?: string | null } | null;
  campaign?: { campaign_id: string; tcr_campaign_id?: string | null; status?: string | null } | null;
  created_at?: string | null;
  updated_at?: string | null;
  business_details?: Record<string, unknown> | null;
  campaign_details?: Record<string, unknown> | null;
}

export interface RawSenderNumberMoveResult {
  phone_number_id: string;
  moved: boolean;
  error?: string | null;
  message?: string | null;
  sms_resumes_at?: string | null;
}

export interface RawPhoneCall {
  id: string;
  local_phone_number?: string | null;
  line_type?: string | null;
  remote_phone_number: string;
  direction: string;
  status: string;
  client_websocket_url: string | null;
  use_inkbox_tts: boolean | null;
  use_inkbox_stt: boolean | null;
  hangup_reason: string | null;
  started_at: string | null;
  ended_at: string | null;
  // Optional for back-compat with older server responses that predate
  // the field; parser defaults missing values to false.
  is_blocked?: boolean;
  // Optional for back-compat; parser coerces missing/null to
  // dedicated_number.
  origin?: string;
  // Optional for back-compat; parser coerces missing/null to
  // client_websocket.
  mode?: string | null;
  reason?: string | null;
  // Optional/nullable for compatibility; parser defaults to contact_scoped.
  hosted_agent_authority_mode?: HostedAgentAuthorityMode | string | null;
  // Optional/nullable for compatibility; parser defaults to enabled.
  voicemail_detection?: VoicemailDetection | string | null;
  // Optional/nullable for compatibility; parser defaults to hang_up.
  on_voicemail?: OnVoicemail | string | null;
  // Optional/nullable for compatibility; parser defaults to answer.
  on_screener?: OnScreener | string | null;
  // Absent/empty for client_websocket calls and Voice AI calls with no open items.
  post_call_action_items?: RawPostCallActionItem[];
  forwardings?: RawPhoneCallForwarding[];
  connections?: RawPhoneCallConnection[];
  // Absent from older responses; parser defaults to null.
  caller_id?: string | null;
  created_at: string;
  updated_at: string;
}

export interface RawRateLimitInfo {
  calls_used: number;
  calls_remaining: number;
  calls_limit: number;
  minutes_used: number;
  minutes_remaining: number;
  minutes_limit: number;
}

export interface RawPhoneCallWithRateLimit extends RawPhoneCall {
  rate_limit: RawRateLimitInfo;
}

export interface RawTextMediaItem {
  id?: string | null;
  transcription?: RawMediaTranscription | null;
  content_type: string;
  size: number;
  url: string;
}

export interface RawTextMessageRecipient {
  recipient_phone_number: string;
  delivery_status?: string | null;
  carrier?: string | null;
  line_type?: string | null;
  error_code?: string | null;
  error_detail?: string | null;
  sent_at?: string | null;
  delivered_at?: string | null;
  failed_at?: string | null;
}

export interface RawTextMessage {
  id: string;
  direction: string;
  local_phone_number: string;
  remote_phone_number?: string | null;
  text: string | null;
  type: string;
  media: RawTextMediaItem[] | null;
  is_read: boolean;
  conversation_id?: string | null;
  sender_phone_number?: string | null;
  recipients?: RawTextMessageRecipient[] | null;
  delivery_status?: string | null;
  origin?: string;
  error_code?: string | null;
  error_detail?: string | null;
  sent_at?: string | null;
  delivered_at?: string | null;
  failed_at?: string | null;
  // Optional for back-compat with older server responses that predate
  // the field; parser defaults missing values to false.
  is_blocked?: boolean;
  created_at: string;
  updated_at: string;
}

export interface RawTextConversationSummary {
  remote_phone_number?: string | null;
  id?: string | null;
  participants?: string[] | null;
  is_group?: boolean | null;
  latest_text: string | null;
  latest_direction: string;
  latest_type: string;
  latest_has_media?: boolean | null;
  latest_message_at: string;
  unread_count: number;
  total_count: number;
}

export interface RawPhoneTranscript {
  id: string;
  call_id: string;
  seq: number;
  ts_ms: number;
  party: string;
  text: string;
  created_at: string;
  phone_number?: string | null;
}

export interface RawHostedAgentToolInvocation {
  id: string;
  call_id: string;
  tool_name: string;
  status: string;
  result: Record<string, HostedAgentToolResultValue> | null;
  started_at: string | null;
  completed_at: string | null;
  source?: string;
  connection_id?: string | null;
  config_version?: number | null;
  connection_label?: string | null;
  server_url?: string | null;
  error_code?: string | null;
  observation_coverage?: string | null;
  arguments_available?: boolean | null;
  result_available?: boolean | null;
  observed_at?: string | null;
  arguments?: unknown;
}

export interface RawHostedAgentToolInvocationPage {
  items: RawHostedAgentToolInvocation[];
  limit: number;
  offset: number;
  has_more: boolean;
  incomplete?: boolean;
}

export interface RawIncomingCallActionConfig {
  agent_identity_id: string;
  incoming_call_action: string;
  client_websocket_url?: string | null;
  incoming_call_webhook_url?: string | null;
  forwarding_target_type?: string | null;
  forwarding_phone_number?: string | null;
  forwarding_sip_uri?: string | null;
}

export interface RawPhoneCallConnection {
  id: string;
  kind: string;
  trigger: string;
  status: string;
  target_type: string;
  target: string;
  requested_at: string;
  dialing_at?: string | null;
  connected_at?: string | null;
  ended_at?: string | null;
  failure_code?: string | null;
}

export interface RawPhoneCallForwarding {
  id: string;
  trigger: string;
  status: string;
  target_type: string;
  target: string;
  requested_at: string;
  dialing_at?: string | null;
  forwarded_at?: string | null;
  ended_at?: string | null;
  failure_code?: string | null;
}

export interface RawHostedAgentConfig {
  agent_identity_id: string;
  voice?: string | null;
  model?: string | null;
  effective_voice: string;
  effective_model: string;
  instructions?: string | null;
  authority_mode?: HostedAgentAuthorityMode | string | null;
  answer_delay_seconds?: number | null;
  silence_timeout_minutes?: number | null;
  default_caller_id?: string | null;
}

export interface RawHostedAgentVoiceCatalog {
  voices: {
    id: string;
    name: string;
    description: string;
    available: boolean;
    preview_url?: string | null;
    mcp_supported?: boolean;
  }[];
  default_voice: string;
}

export interface RawPostCallActionItem {
  id: string;
  seq: number;
  action: string;
  details?: string | null;
  status: string;
}

// ---- parsers ----

export function parsePhoneNumber(r: RawPhoneNumber): PhoneNumber {
  return {
    id: r.id,
    number: r.number,
    type: r.type,
    status: r.status,
    // Default to READY for backwards compatibility with older server
    // responses that predate the sms_status field.
    smsStatus: (r.sms_status as SmsStatus) ?? SmsStatus.READY,
    smsErrorCode: r.sms_error_code ?? null,
    smsErrorDetail: r.sms_error_detail ?? null,
    smsReadyAt: r.sms_ready_at ? new Date(r.sms_ready_at) : null,
    incomingCallAction: r.incoming_call_action,
    clientWebsocketUrl: r.client_websocket_url,
    incomingCallWebhookUrl: r.incoming_call_webhook_url,
    forwardingTargetType: (r.forwarding_target_type as ForwardingTargetType) ?? null,
    forwardingPhoneNumber: r.forwarding_phone_number ?? null,
    forwardingSipUri: r.forwarding_sip_uri ?? null,
    filterMode: (r.filter_mode as FilterMode) ?? FilterModeEnum.BLACKLIST,
    inboundFilterMode: (r.inbound_filter_mode ?? r.filter_mode ?? FilterModeEnum.BLACKLIST) as FilterMode,
    outboundFilterMode: (r.outbound_filter_mode ?? r.filter_mode ?? FilterModeEnum.BLACKLIST) as FilterMode,
    state: r.state ?? null,
    country: r.country ?? "US",
    activation: r.activation ? parsePhoneNumberActivation(r.activation) : null,
    senderId: r.sender_id ?? null,
    senderStatus: r.sender_status ?? null,
    smsResumesAt: r.sms_resumes_at ? new Date(r.sms_resumes_at) : null,
    agentIdentityId: r.agent_identity_id ?? null,
    createdAt: new Date(r.created_at),
    updatedAt: new Date(r.updated_at),
    filterModeChangeNotice: r.filter_mode_change_notice
      ? parseFilterModeChangeNotice(r.filter_mode_change_notice)
      : null,
  };
}

export function parsePhoneContactRule(r: RawPhoneContactRule): PhoneContactRule {
  return {
    direction: r.direction ?? "both",
    id: r.id,
    phoneNumberId: r.phone_number_id,
    action: r.action as PhoneRuleAction,
    matchType: r.match_type as PhoneRuleMatchType,
    matchTarget: r.match_target,
    status: (r.status as ContactRuleStatus) ?? ("active" as ContactRuleStatus),
    createdAt: new Date(r.created_at),
    updatedAt: new Date(r.updated_at),
  };
}

export function parsePhoneIdentityContactRule(
  r: RawPhoneIdentityContactRule,
): PhoneIdentityContactRule {
  return {
    direction: r.direction ?? "both",
    contact: r.contact == null ? null : parseContact(r.contact),
    id: r.id,
    agentIdentityId: r.agent_identity_id,
    action: r.action as PhoneRuleAction,
    matchType: r.match_type as PhoneRuleMatchType,
    matchTarget: r.match_target,
    renamedTo: r.renamed_to ?? null,
    status: (r.status as ContactRuleStatus) ?? ("active" as ContactRuleStatus),
    createdAt: new Date(r.created_at),
    updatedAt: new Date(r.updated_at),
  };
}

export function parseSmsOptIn(r: RawSmsOptIn): SmsOptIn {
  return {
    id: r.id,
    organizationId: r.organization_id,
    receiverNumber: r.receiver_number,
    status: r.status as SmsOptInStatus,
    source: r.source as SmsOptInSource,
    optedInAt: r.opted_in_at ? new Date(r.opted_in_at) : null,
    optedOutAt: r.opted_out_at ? new Date(r.opted_out_at) : null,
    createdAt: new Date(r.created_at),
    updatedAt: new Date(r.updated_at),
    senderId: r.sender_id ?? null,
  };
}

export function parseCallerId(r: RawCallerId): CallerId {
  return {
    id: r.id,
    phoneNumber: r.phone_number,
    status: r.status as CallerIdStatus,
    verifiedAt: r.verified_at ? new Date(r.verified_at) : null,
    codeExpiresAt: r.code_expires_at ? new Date(r.code_expires_at) : null,
    createdAt: new Date(r.created_at),
    updatedAt: new Date(r.updated_at),
  };
}

export function parseCallerIdList(r: RawCallerIdList): CallerIdList {
  return {
    callerIds: r.caller_ids.map(parseCallerId),
    limit: r.limit,
  };
}

export function parseSender(r: RawSender): Sender {
  return {
    id: String(r.id),
    kind: r.kind,
    name: r.name,
    description: r.description ?? null,
    status: r.status,
    statusReason: r.status_reason ?? null,
    isDefault: r.is_default ?? false,
    phoneNumberCount: r.phone_number_count ?? 0,
    maxPhoneNumbers: r.max_phone_numbers ?? null,
    optInMethods: r.opt_in_methods ?? [],
    optInKeywords: r.opt_in_keywords ?? [],
    optOutKeywords: r.opt_out_keywords ?? [],
    business: r.business
      ? { tcrBrandId: r.business.tcr_brand_id ?? null, status: r.business.status ?? null }
      : null,
    campaign: r.campaign
      ? {
          campaignId: r.campaign.campaign_id,
          tcrCampaignId: r.campaign.tcr_campaign_id ?? null,
          status: r.campaign.status ?? null,
        }
      : null,
    createdAt: r.created_at ? new Date(r.created_at) : null,
    updatedAt: r.updated_at ? new Date(r.updated_at) : null,
    businessDetails: r.business_details ?? null,
    campaignDetails: r.campaign_details ?? null,
  };
}

export function parseSenderNumberMoveResult(r: RawSenderNumberMoveResult): SenderNumberMoveResult {
  return {
    phoneNumberId: String(r.phone_number_id),
    moved: r.moved,
    error: r.error ?? null,
    message: r.message ?? null,
    smsResumesAt: r.sms_resumes_at ? new Date(r.sms_resumes_at) : null,
  };
}

export function parsePhoneCall(r: RawPhoneCall): PhoneCall {
  return {
    id: r.id,
    localPhoneNumber: r.local_phone_number ?? null,
    lineType: r.line_type ?? null,
    remotePhoneNumber: r.remote_phone_number,
    direction: r.direction,
    status: r.status,
    clientWebsocketUrl: r.client_websocket_url,
    useInkboxTts: r.use_inkbox_tts,
    useInkboxStt: r.use_inkbox_stt,
    hangupReason: r.hangup_reason,
    startedAt: r.started_at ? new Date(r.started_at) : null,
    endedAt: r.ended_at ? new Date(r.ended_at) : null,
    isBlocked: r.is_blocked ?? false,
    origin: (r.origin as CallOrigin) ?? CallOrigin.DEDICATED_NUMBER,
    // Coerce a null/missing mode to client_websocket for back-compat.
    mode: r.mode ?? CallMode.CLIENT_WEBSOCKET,
    reason: r.reason ?? null,
    hostedAgentAuthorityMode:
      (r.hosted_agent_authority_mode as HostedAgentAuthorityMode | null | undefined)
      ?? HostedAgentAuthorityMode.CONTACT_SCOPED,
    voicemailDetection:
      (r.voicemail_detection as VoicemailDetection | null | undefined)
      ?? VoicemailDetection.ENABLED,
    onVoicemail: parseOnVoicemail(r.on_voicemail),
    onScreener: parseOnScreener(r.on_screener),
    postCallActionItems: (r.post_call_action_items ?? []).map(parsePostCallActionItem),
    forwardings: (r.forwardings ?? []).map(parsePhoneCallForwarding),
    connections: r.connections?.map(parsePhoneCallConnection),
    callerId: r.caller_id ?? null,
    createdAt: new Date(r.created_at),
    updatedAt: new Date(r.updated_at),
  };
}

export function parseRateLimitInfo(r: RawRateLimitInfo): RateLimitInfo {
  return {
    callsUsed: r.calls_used,
    callsRemaining: r.calls_remaining,
    callsLimit: r.calls_limit,
    minutesUsed: r.minutes_used,
    minutesRemaining: r.minutes_remaining,
    minutesLimit: r.minutes_limit,
  };
}

export function parsePhoneCallWithRateLimit(
  r: RawPhoneCallWithRateLimit,
): PhoneCallWithRateLimit {
  return {
    ...parsePhoneCall(r),
    rateLimit: parseRateLimitInfo(r.rate_limit),
  };
}

export function parsePhoneTranscript(r: RawPhoneTranscript): PhoneTranscript {
  return {
    id: r.id,
    callId: r.call_id,
    seq: r.seq,
    tsMs: r.ts_ms,
    party: r.party,
    text: r.text,
    createdAt: new Date(r.created_at),
    phoneNumber: r.phone_number ?? null,
  };
}

export function parseHostedAgentToolInvocation(
  r: RawHostedAgentToolInvocation,
): HostedAgentToolInvocation {
  return {
    id: r.id,
    callId: r.call_id,
    toolName: r.tool_name,
    status: r.status as HostedAgentToolInvocationStatus,
    result: r.result,
    startedAt: r.started_at ? new Date(r.started_at) : null,
    completedAt: r.completed_at ? new Date(r.completed_at) : null,
    source: r.source ?? "builtin",
    connectionId: r.connection_id ?? null,
    configVersion: r.config_version ?? null,
    connectionLabel: r.connection_label ?? null,
    serverUrl: r.server_url ?? null,
    errorCode: r.error_code ?? null,
    observationCoverage: r.observation_coverage ?? null,
    argumentsAvailable: r.arguments_available ?? null,
    resultAvailable: r.result_available ?? null,
    observedAt: r.observed_at ? new Date(r.observed_at) : null,
    arguments: r.arguments ?? null,
  };
}

export function parseHostedAgentToolInvocationPage(
  r: RawHostedAgentToolInvocationPage,
): HostedAgentToolInvocationPage {
  return {
    items: r.items.map(parseHostedAgentToolInvocation),
    limit: r.limit,
    offset: r.offset,
    hasMore: r.has_more,
    incomplete: r.incomplete ?? false,
  };
}

export function parseIncomingCallActionConfig(
  r: RawIncomingCallActionConfig,
): IncomingCallActionConfig {
  return {
    agentIdentityId: r.agent_identity_id,
    incomingCallAction: r.incoming_call_action as IncomingCallAction,
    clientWebsocketUrl: r.client_websocket_url ?? null,
    incomingCallWebhookUrl: r.incoming_call_webhook_url ?? null,
    forwardingTargetType: (r.forwarding_target_type as ForwardingTargetType) ?? null,
    forwardingPhoneNumber: r.forwarding_phone_number ?? null,
    forwardingSipUri: r.forwarding_sip_uri ?? null,
  };
}

export function parsePhoneCallConnection(r: RawPhoneCallConnection): PhoneCallConnection {
  return {
    id: r.id,
    kind: r.kind,
    trigger: r.trigger,
    status: r.status,
    targetType: r.target_type as ForwardingTargetType,
    target: r.target,
    requestedAt: new Date(r.requested_at),
    dialingAt: r.dialing_at ? new Date(r.dialing_at) : null,
    connectedAt: r.connected_at ? new Date(r.connected_at) : null,
    endedAt: r.ended_at ? new Date(r.ended_at) : null,
    failureCode: r.failure_code ?? null,
  };
}

export function parsePhoneCallForwarding(
  r: RawPhoneCallForwarding,
): PhoneCallForwarding {
  return {
    id: r.id,
    trigger: r.trigger as CallForwardingTrigger,
    status: r.status as CallForwardingStatus,
    targetType: r.target_type as ForwardingTargetType,
    target: r.target,
    requestedAt: new Date(r.requested_at),
    dialingAt: r.dialing_at ? new Date(r.dialing_at) : null,
    forwardedAt: r.forwarded_at ? new Date(r.forwarded_at) : null,
    endedAt: r.ended_at ? new Date(r.ended_at) : null,
    failureCode: r.failure_code ?? null,
  };
}

export function parseHostedAgentVoiceCatalog(
  r: RawHostedAgentVoiceCatalog,
): HostedAgentVoiceCatalog {
  return {
    voices: r.voices.map((voice) => ({
      id: voice.id,
      name: voice.name,
      description: voice.description,
      available: voice.available,
      previewUrl: voice.preview_url ?? null,
      mcpSupported: voice.mcp_supported ?? false,
    })),
    defaultVoice: r.default_voice,
  };
}

export function parseHostedAgentConfig(r: RawHostedAgentConfig): HostedAgentConfig {
  return {
    agentIdentityId: r.agent_identity_id,
    voice: r.voice ?? null,
    model: r.model ?? null,
    effectiveVoice: r.effective_voice,
    effectiveModel: r.effective_model,
    instructions: r.instructions ?? null,
    authorityMode:
      (r.authority_mode as HostedAgentAuthorityMode | null | undefined)
      ?? HostedAgentAuthorityMode.CONTACT_SCOPED,
    answerDelaySeconds: r.answer_delay_seconds ?? null,
    // Null means turned off, so a missing key must read as the default.
    silenceTimeoutMinutes:
      r.silence_timeout_minutes === undefined ? 10 : r.silence_timeout_minutes,
    defaultCallerId: r.default_caller_id ?? null,
  };
}

export function parsePostCallActionItem(r: RawPostCallActionItem): PostCallActionItem {
  return {
    id: r.id,
    seq: r.seq,
    action: r.action,
    details: r.details ?? null,
    status: r.status,
  };
}

export function parseTextMediaItem(r: RawTextMediaItem): TextMediaItem {
  return {
    id: r.id ?? null,
    transcription: r.transcription ? parseMediaTranscription(r.transcription) : null,
    contentType: r.content_type,
    size: r.size,
    url: r.url,
  };
}

export function parseTextMessageRecipient(
  r: RawTextMessageRecipient,
): TextMessageRecipient {
  return {
    recipientPhoneNumber: r.recipient_phone_number,
    deliveryStatus: r.delivery_status
      ? (r.delivery_status as SmsDeliveryStatus)
      : null,
    carrier: r.carrier ?? null,
    lineType: r.line_type ?? null,
    errorCode: r.error_code ?? null,
    errorDetail: r.error_detail ?? null,
    sentAt: r.sent_at ? new Date(r.sent_at) : null,
    deliveredAt: r.delivered_at ? new Date(r.delivered_at) : null,
    failedAt: r.failed_at ? new Date(r.failed_at) : null,
  };
}

export function parseTextMessage(r: RawTextMessage): TextMessage {
  return {
    id: r.id,
    direction: r.direction,
    localPhoneNumber: r.local_phone_number,
    remotePhoneNumber: r.remote_phone_number ?? null,
    text: r.text,
    type: r.type,
    media: r.media ? r.media.map(parseTextMediaItem) : null,
    isRead: r.is_read,
    conversationId: r.conversation_id ?? null,
    senderPhoneNumber: r.sender_phone_number ?? null,
    recipients: r.recipients ? r.recipients.map(parseTextMessageRecipient) : null,
    deliveryStatus: r.delivery_status
      ? (r.delivery_status as SmsDeliveryStatus)
      : null,
    origin: (r.origin as TextMessageOrigin) ?? TextMessageOrigin.USER_INITIATED,
    errorCode: r.error_code ?? null,
    errorDetail: r.error_detail ?? null,
    sentAt: r.sent_at ? new Date(r.sent_at) : null,
    deliveredAt: r.delivered_at ? new Date(r.delivered_at) : null,
    failedAt: r.failed_at ? new Date(r.failed_at) : null,
    isBlocked: r.is_blocked ?? false,
    createdAt: new Date(r.created_at),
    updatedAt: new Date(r.updated_at),
  };
}

export function parseTextConversationSummary(
  r: RawTextConversationSummary,
): TextConversationSummary {
  return {
    remotePhoneNumber: r.remote_phone_number ?? null,
    id: r.id ?? null,
    participants: r.participants ?? null,
    isGroup: r.is_group ?? false,
    latestText: r.latest_text,
    latestDirection: r.latest_direction,
    latestType: r.latest_type,
    latestHasMedia: r.latest_has_media ?? false,
    latestMessageAt: new Date(r.latest_message_at),
    unreadCount: r.unread_count,
    totalCount: r.total_count,
  };
}
