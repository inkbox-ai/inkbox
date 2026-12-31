/**
 * inkbox-phone/resources/calls.ts
 *
 * Identity-scoped call operations: list, get, hang up, transfer, transcripts, place.
 */

import { HttpTransport } from "../../_http.js";
import {
  CallMode,
  CallOrigin,
  HostedAgentAuthorityMode,
  HostedAgentToolInvocationPage,
  PhoneCall,
  PhoneCallConnection,
  PhoneCallWithRateLimit,
  PhoneTranscript,
  RawPhoneCall,
  RawPhoneCallConnection,
  RawPhoneCallWithRateLimit,
  RawHostedAgentToolInvocationPage,
  RawPhoneTranscript,
  OnScreener,
  OnVoicemail,
  VoicemailDetection,
  parsePhoneCall,
  parsePhoneCallConnection,
  parsePhoneCallWithRateLimit,
  parsePhoneTranscript,
  parseHostedAgentToolInvocationPage,
} from "../types.js";

/** Where to transfer a live call. Provide exactly one of `toNumber` and `contactId`. */
export interface TransferCallOptions {
  /** E.164 number to transfer to. */
  toNumber?: string;
  /** UUID of the contact to transfer to, instead of `toNumber`. */
  contactId?: string;
  /**
   * Makes retries return the same transfer instead of starting another.
   * 1–128 printable ASCII characters.
   */
  idempotencyKey?: string;
}

export class CallsResource {
  constructor(private readonly http: HttpTransport) {}

  /**
   * List calls, newest first.
   *
   * Identity-scoped API keys resolve their own identity and never see
   * contact-rule-blocked rows regardless of `isBlocked` (filtered
   * server-side). Admin/JWT callers must pass `agentIdentityId` (the
   * server returns 422 otherwise) and see everything by default; pass
   * `isBlocked=true` for the blocked-only listing or `isBlocked=false`
   * to exclude blocked rows.
   *
   * @param options.agentIdentityId - UUID of the agent identity to scope
   *   to. Optional for agent-scoped keys; required under admin/JWT.
   * @param options.limit - Max results (1–200). Defaults to 50.
   * @param options.offset - Pagination offset. Defaults to 0.
   * @param options.isBlocked - Tri-state filter. `true` for only blocked,
   *   `false` for only non-blocked, omit for all.
   */
  async list(options?: {
    agentIdentityId?: string;
    limit?: number;
    offset?: number;
    isBlocked?: boolean;
    startDatetime?: string;
    endDatetime?: string;
    tz?: string;
  }): Promise<PhoneCall[]> {
    const params: Record<string, string | number | boolean> = {
      limit: options?.limit ?? 50,
      offset: options?.offset ?? 0,
    };
    // Only scope by identity when explicitly supplied.
    if (options?.agentIdentityId !== undefined) {
      params["agent_identity_id"] = options.agentIdentityId;
    }
    if (options?.isBlocked !== undefined) {
      params["is_blocked"] = options.isBlocked;
    }
    if (options?.startDatetime !== undefined) params["start_datetime"] = options.startDatetime;
    if (options?.endDatetime !== undefined) params["end_datetime"] = options.endDatetime;
    if (options?.tz !== undefined) params["tz"] = options.tz;
    const data = await this.http.get<RawPhoneCall[]>("/calls", params);
    return data.map(parsePhoneCall);
  }

  /**
   * Get a single call by ID.
   *
   * @param callId - UUID of the call.
   */
  async get(callId: string): Promise<PhoneCall> {
    const data = await this.http.get<RawPhoneCall>(`/calls/${callId}`);
    return parsePhoneCall(data);
  }

  /**
   * Hang up a live call by ID, from outside the call.
   *
   * The lever for anything not on the call itself (tests, operators,
   * another process); the agent on the call keeps ending it in-band. The
   * carrier confirms the teardown asynchronously, so the returned call can
   * still show its live status for a moment. A call that has already ended
   * (or has no active carrier leg yet) surfaces the server's 409 verbatim.
   *
   * @param callId - UUID of the call.
   */
  async hangup(callId: string): Promise<PhoneCall> {
    const data = await this.http.post<RawPhoneCall>(`/calls/${callId}/hangup`);
    return parsePhoneCall(data);
  }

  /**
   * Transfer a live call from your own WebSocket agent to another number.
   *
   * The caller stays with the agent while the destination rings. Once the two
   * are connected the agent leaves and the call continues without it; if the
   * transfer fails, the caller stays with the agent. This resolves before
   * dialing starts: read `connections` on the call for the outcome.
   *
   * Voice AI calls are refused with a 409, as Voice AI transfers its own calls.
   *
   * @param callId - UUID of the call.
   * @param options - Destination and optional idempotency key.
   */
  async transfer(callId: string, options: TransferCallOptions): Promise<PhoneCallConnection> {
    const { toNumber, contactId, idempotencyKey } = options;
    if ((toNumber === undefined) === (contactId === undefined)) {
      throw new TypeError("Provide exactly one of toNumber or contactId");
    }
    const data = await this.http.post<RawPhoneCallConnection>(
      `/calls/${callId}/transfer`,
      toNumber !== undefined ? { to_number: toNumber } : { contact_id: contactId },
      idempotencyKey === undefined ? undefined : { headers: { "Idempotency-Key": idempotencyKey } },
    );
    return parsePhoneCallConnection(data);
  }

  /**
   * List all transcript segments for a call, ordered by sequence number.
   *
   * @param callId - UUID of the call.
   */
  async transcripts(callId: string): Promise<PhoneTranscript[]> {
    const data = await this.http.get<RawPhoneTranscript[]>(
      `/calls/${callId}/transcripts`,
    );
    return data.map(parsePhoneTranscript);
  }

  /**
   * List a page of Voice AI tool activity for a call.
   *
   * Each item includes the arguments the agent submitted to the tool. Arguments
   * can contain message text and keypad digits; full tool results are excluded.
   */
  async toolInvocations(
    callId: string,
    options?: { limit?: number; offset?: number },
  ): Promise<HostedAgentToolInvocationPage> {
    const data = await this.http.get<RawHostedAgentToolInvocationPage>(
      `/calls/${callId}/tool-invocations`,
      {
        limit: options?.limit ?? 50,
        offset: options?.offset ?? 0,
      },
    );
    return parseHostedAgentToolInvocationPage(data);
  }

  /**
   * Place an outbound call.
   *
   * The server enforces the conditional requirements: `fromNumber` is
   * required for `dedicated_number`, `agentIdentityId` for
   * either iMessage origination; `hosted_agent` mode requires `reason` and
   * excludes `clientWebsocketUrl`. This method never client-gates —
   * violations surface as a server 422.
   *
   * @param options.toNumber - E.164 number to call.
   * @param options.origination - Where the call originates. Defaults to
   *   `dedicated_number`.
   * @param options.fromNumber - E.164 number to call from (dedicated origination).
   * @param options.agentIdentityId - UUID of the placing identity (iMessage origination).
   * @param options.clientWebsocketUrl - WebSocket URL (wss://) for audio bridging.
   * @param options.mode - Who drives the call. Defaults to `client_websocket`.
   * @param options.hostedAgentAuthorityMode - Voice AI authority override.
   *   Omit to inherit the identity's saved Voice AI authority. Explicit
   *   `contact_scoped` downscopes the call. Explicit `yolo` requires an admin
   *   credential unless the saved authority is already `yolo`. `yolo` is
   *   valid only with `mode=hosted_agent`.
   * @param options.voicemailDetection - Deprecated alias for `onVoicemail`
   *   (`enabled` = `hang_up`, `disabled` = `ignore`). Sending both with
   *   conflicting values surfaces the server's 422 response.
   * @param options.onVoicemail - What to do when voicemail answers. Omit for
   *   the server default: `leave_message` with `mode=hosted_agent`, `hang_up`
   *   otherwise.
   * @param options.voicemailMessage - What Voice AI says on the voicemail
   *   (max 1000 characters). Valid only with `onVoicemail=leave_message`
   *   (server 422 otherwise). When omitted the agent composes a short
   *   message from `reason`.
   * @param options.onScreener - What to do when a call screener answers (an
   *   automated service that asks who is calling, or asks the caller to press
   *   a key, before connecting). Omit for `answer`. `hang_up` ends the call
   *   at the screener's next pause with `hangup_reason=voicemail` and
   *   requires `onVoicemail=hang_up`; any value requires `mode=hosted_agent`
   *   (server 422 otherwise).
   * @param options.outboundGreetingWaitSeconds - Outbound opening wait in seconds
   *   (0–60); omit for 1.5 seconds, or use zero for an immediate opening. Hosted calls only.
   * @param options.reason - Voice AI's task brief for the call.
   *   Required with `mode=hosted_agent`, invalid otherwise.
   * @param options.callerId - E.164 number the recipient sees instead of the
   *   line's own. Must be a verified caller ID of your organization (see
   *   `inkbox.callerIds`); the server answers 422 otherwise. Omit to present
   *   the line's own number, or, on a hosted-agent call, the identity's saved
   *   default caller ID. To present the line's own number on a hosted-agent
   *   call when a default is saved, pass the line's own number here. A saved
   *   default is not used on a call to that same number; that call presents
   *   the line's own number. Callbacks and texts to a caller ID reach that
   *   number's owner, not the agent.
   * @returns The created call record with current rate limit info.
   */
  async place(options: {
    toNumber: string;
    origination?: CallOrigin;
    fromNumber?: string;
    agentIdentityId?: string;
    clientWebsocketUrl?: string;
    mode?: CallMode;
    hostedAgentAuthorityMode?: HostedAgentAuthorityMode;
    voicemailDetection?: VoicemailDetection;
    onVoicemail?: OnVoicemail;
    voicemailMessage?: string;
    onScreener?: OnScreener;
    outboundGreetingWaitSeconds?: number;
    reason?: string;
    callerId?: string;
  }): Promise<PhoneCallWithRateLimit> {
    const body: Record<string, unknown> = {
      to_number: options.toNumber,
      // Always sent (defaults to dedicated_number).
      origination: options.origination ?? CallOrigin.DEDICATED_NUMBER,
      // Always sent (defaults to client_websocket).
      mode: options.mode ?? CallMode.CLIENT_WEBSOCKET,
    };
    if (options.hostedAgentAuthorityMode !== undefined) {
      body["hosted_agent_authority_mode"] = options.hostedAgentAuthorityMode;
    }
    if (options.voicemailDetection !== undefined) {
      body["voicemail_detection"] = options.voicemailDetection;
    }
    if (options.onVoicemail !== undefined) {
      body["on_voicemail"] = options.onVoicemail;
    }
    if (options.voicemailMessage !== undefined) {
      body["voicemail_message"] = options.voicemailMessage;
    }
    if (options.onScreener !== undefined) {
      body["on_screener"] = options.onScreener;
    }
    if (options.fromNumber !== undefined) {
      body["from_number"] = options.fromNumber;
    }
    if (options.agentIdentityId !== undefined) {
      body["agent_identity_id"] = options.agentIdentityId;
    }
    if (options.clientWebsocketUrl !== undefined) {
      body["client_websocket_url"] = options.clientWebsocketUrl;
    }
    if (options.outboundGreetingWaitSeconds !== undefined) {
      if (!Number.isFinite(options.outboundGreetingWaitSeconds)) {
        throw new RangeError("outboundGreetingWaitSeconds must be finite");
      }
      body["outbound_greeting_wait_seconds"] = options.outboundGreetingWaitSeconds;
    }
    if (options.reason !== undefined) {
      body["reason"] = options.reason;
    }
    if (options.callerId !== undefined) {
      body["caller_id"] = options.callerId;
    }
    const data = await this.http.post<RawPhoneCallWithRateLimit>("/place-call", body);
    return parsePhoneCallWithRateLimit(data);
  }
}
