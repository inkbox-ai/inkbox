/**
 * inkbox-phone/resources/numbers.ts
 *
 * Phone number CRUD, provisioning, release, and transcript search.
 */

import { HttpTransport } from "../../_http.js";
import { FilterMode } from "../../mail/types.js";
import {
  AreaCodeAvailability,
  PhoneNumber,
  ForwardingTargetType,
  PhoneTranscript,
  RawAreaCodeAvailability,
  RawPhoneNumber,
  RawPhoneTranscript,
  parseAreaCodeAvailability,
  parsePhoneNumber,
  parsePhoneTranscript,
} from "../types.js";

const BASE = "/numbers";

export class PhoneNumbersResource {
  constructor(private readonly http: HttpTransport) {}

  /**
   * List all phone numbers for your organisation.
   *
   * @param options.senderId - Only numbers on this SMS sender (`"inkbox"` for the shared sender).
   */
  async list(options: { senderId?: string } = {}): Promise<PhoneNumber[]> {
    const data = options.senderId === undefined
      ? await this.http.get<RawPhoneNumber[]>(BASE)
      : await this.http.get<RawPhoneNumber[]>(BASE, { sender_id: options.senderId });
    return data.map(parsePhoneNumber);
  }

  /** Get a phone number by ID. */
  async get(phoneNumberId: string): Promise<PhoneNumber> {
    const data = await this.http.get<RawPhoneNumber>(
      `${BASE}/${phoneNumberId}`,
    );
    return parsePhoneNumber(data);
  }

  /**
   * Update phone number settings. Only provided fields are updated.
   * Pass a field as `null` to clear it. Clearing a forwarding target requires
   * switching `incomingCallAction` away from `"forward"` in the same update.
   *
   * @param phoneNumberId - UUID of the phone number.
   * @param options.incomingCallAction - `"auto_accept"`, `"auto_reject"`, `"webhook"`, `"hosted_agent"`, or `"forward"`.
   * @param options.clientWebsocketUrl - WebSocket URL (wss://) for audio bridging.
   * @param options.incomingCallWebhookUrl - Webhook URL called for incoming calls when action is `"webhook"`.
   * @param options.forwardingTargetType - `"phone"` or `"sip"`; use `null` only while switching away from `"forward"`.
   * @param options.forwardingPhoneNumber - Complete E.164 destination.
   * @param options.forwardingSipUri - Complete SIP URI using a public DNS hostname.
   */
  async update(
    phoneNumberId: string,
    options: {
      incomingCallAction?: string;
      clientWebsocketUrl?: string | null;
      incomingCallWebhookUrl?: string | null;
      forwardingTargetType?: ForwardingTargetType | null;
      forwardingPhoneNumber?: string | null;
      forwardingSipUri?: string | null;
      filterMode?: FilterMode;
    },
  ): Promise<PhoneNumber> {
    const body: Record<string, unknown> = {};
    if (options.incomingCallAction !== undefined) {
      body["incoming_call_action"] = options.incomingCallAction;
    }
    if ("clientWebsocketUrl" in options) {
      body["client_websocket_url"] = options.clientWebsocketUrl;
    }
    if ("incomingCallWebhookUrl" in options) {
      body["incoming_call_webhook_url"] = options.incomingCallWebhookUrl;
    }
    if (options.forwardingTargetType !== undefined) {
      body["forwarding_target_type"] = options.forwardingTargetType;
    }
    if (options.forwardingPhoneNumber !== undefined) {
      body["forwarding_phone_number"] = options.forwardingPhoneNumber;
    }
    if (options.forwardingSipUri !== undefined) {
      body["forwarding_sip_uri"] = options.forwardingSipUri;
    }
    if (options.filterMode !== undefined) {
      body["filter_mode"] = options.filterMode;
    }
    const data = await this.http.patch<RawPhoneNumber>(
      `${BASE}/${phoneNumberId}`,
      body,
    );
    return parsePhoneNumber(data);
  }

  /**
   * Check whether numbers are available in a specific 3-digit area code or mobile prefix.
   *
   * @param options.areaCode - 3-digit area code (`US`/`CA`) or 3-digit mobile prefix (`7xx` for `GB`, `4xx` for `AU`).
   * @param options.country - `"US"` (default), `"CA"`, `"GB"`, or `"AU"`.
   * @param options.senderId - SMS sender the number would join; pass the same value
   *   you will give `provision`. Omit for the organization's default sender.
   */
  async checkAvailability(options: {
    areaCode: string;
    country?: string;
    senderId?: string;
  }): Promise<AreaCodeAvailability> {
    const data = await this.http.get<RawAreaCodeAvailability>(
      `${BASE}/availability`,
      {
        area_code: options.areaCode,
        country: options.country ?? "US",
        ...(options.senderId !== undefined ? { sender_id: options.senderId } : {}),
      },
    );
    return parseAreaCodeAvailability(data);
  }

  /**
   * Provision a new phone number and link it to an agent identity.
   *
   * @param options.agentHandle - Handle of the agent identity to assign this number to.
   * @param options.type - Number type: `"local"` (US/CA default) or `"mobile"` (GB/AU default).
   * @param options.state - State or province code to request a number in (US/CA only). Cannot be combined with `areaCode`.
   * @param options.country - `"US"` (default), `"CA"`, `"GB"`, or `"AU"`.
   *   UK and Australia numbers require submitted country compliance verification
   *   and may return `status: "pending"` with `activation` details while activating.
   * @param options.areaCode - Optional 3-digit area code (US/CA) or 3-digit mobile
   *   prefix (`7xx` for GB, `4xx` for AU). Cannot be combined with `state`.
   * @param options.senderId - SMS sender for a US local number. Omit to use the
   *   organization's default sender. A number on a sender that is not approved
   *   yet waits (`smsErrorCode: "sender_not_approved"`) and starts texting once
   *   it is. Ignored for numbers other than US local. Rejects with 404
   *   `sms_sender_not_found`, or 409 `sms_sender_incomplete` or `sms_sender_full`.
   */
  async provision(options: {
    agentHandle: string;
    type?: string;
    state?: string;
    country?: string;
    areaCode?: string;
    senderId?: string;
  }): Promise<PhoneNumber> {
    const normalizedCountry = options.country?.toUpperCase();
    const resolvedType =
      options.type ??
      (normalizedCountry === "GB" || normalizedCountry === "AU"
        ? "mobile"
        : "local");
    const body: Record<string, unknown> = {
      agent_handle: options.agentHandle,
      type: resolvedType,
    };
    if (options.state !== undefined) {
      body["state"] = options.state;
    }
    if (options.country !== undefined) {
      body["country"] = options.country;
    }
    if (options.areaCode !== undefined) {
      body["area_code"] = options.areaCode;
    }
    if (options.senderId !== undefined) {
      body["sender_id"] = options.senderId;
    }
    const data = await this.http.post<RawPhoneNumber>(BASE, body);
    return parsePhoneNumber(data);
  }

  /**
   * Move a US local number to another SMS sender. Requires an admin API key.
   *
   * A number that has been texting pauses for about 24 hours while carriers
   * switch it over; `smsResumesAt` on the result says when texting resumes.
   * On a target sender that is not approved yet, it resumes only after the
   * sender is approved and that 24-hour switch-over is complete; a number that
   * has never been able to text starts once the sender is approved.
   * Calls are unaffected. Opt-ins and opt-outs stay with the old sender;
   * nothing is copied to the new one. Other refusals are 409
   * `sms_sender_move_in_progress`, `sms_sender_full`, `sms_sender_incomplete`
   * and `sms_sender_not_editable` (numbers other than US local always use the
   * shared sender). A number that is not yours, or is released, rejects with
   * 404 `phone_number_not_found`; an unknown sender with 404 `sms_sender_not_found`.
   *
   * @param phoneNumberId - UUID of the phone number.
   * @param senderId - The target sender's ID, or `"inkbox"` for the shared sender.
   * @param options.acknowledgeSmsPause - Accept that a number that can text now
   *   pauses: about 24 hours while carriers switch it over, or, on a target
   *   sender that is not approved yet, until it is approved and that 24-hour
   *   switch-over is complete. Without it that move rejects with 409
   *   `sms_pause_not_acknowledged`.
   */
  async moveToSender(
    phoneNumberId: string,
    senderId: string,
    options: { acknowledgeSmsPause?: boolean } = {},
  ): Promise<PhoneNumber> {
    const data = await this.http.put<RawPhoneNumber>(`${BASE}/${encodeURIComponent(phoneNumberId)}/sender`, {
      sender_id: senderId,
      acknowledge_sms_pause: options.acknowledgeSmsPause ?? false,
    });
    return parsePhoneNumber(data);
  }

  /**
   * Release a phone number or cancel a pending international number order.
   *
   * @param phoneNumberId - UUID of the phone number to release.
   * @param options.expectedStatus - Optional status guard (`"pending"` or `"active"`).
   */
  async release(
    phoneNumberId: string,
    options?: { expectedStatus?: "pending" | "active" },
  ): Promise<void> {
    const query = options?.expectedStatus
      ? `?expected_status=${encodeURIComponent(options.expectedStatus)}`
      : "";
    await this.http.delete(`${BASE}/${phoneNumberId}${query}`);
  }

  /**
   * Full-text search across transcripts for a phone number.
   *
   * @param phoneNumberId - UUID of the phone number.
   * @param options.q - Search query string.
   * @param options.party - Filter by speaker: `"local"` or `"remote"`.
   * @param options.limit - Maximum number of results (1–200). Defaults to 50.
   */
  async searchTranscripts(
    phoneNumberId: string,
    options: { q: string; party?: string; limit?: number },
  ): Promise<PhoneTranscript[]> {
    const data = await this.http.get<RawPhoneTranscript[]>(
      `${BASE}/${phoneNumberId}/search`,
      { q: options.q, party: options.party, limit: options.limit ?? 50 },
    );
    return data.map(parsePhoneTranscript);
  }
}
