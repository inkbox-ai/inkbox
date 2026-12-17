/**
 * inkbox-phone/resources/smsOptIns.ts
 *
 * SMS opt-in / opt-out registry, kept per SMS sender.
 *
 * Each sender has its own consent list; on the shared sender (`"inkbox"`)
 * the list covers all of the organization's shared-sender numbers. Reads
 * (`list`, `get`) are available to any admin or JWT caller. Writes are
 * admin-only. Opt-ins can be recorded only on an approved registered
 * sender: the shared sender accepts opt-ins by keyword only (409
 * `sms_sender_keyword_only`) and an unapproved sender rejects with 409
 * `sms_sender_not_approved`. Opt-outs can be recorded on any sender.
 * Records stay with their sender when a number moves; when a registered
 * sender is deleted, its opt-outs move to the shared sender and its opt-ins
 * end.
 */

import { HttpTransport } from "../../_http.js";
import {
  RawSmsOptIn,
  SmsOptIn,
  SmsOptInStatus,
  parseSmsOptIn,
} from "../types.js";

const BASE = "/sms-opt-ins";

function path(receiverNumber?: string, action?: string): string {
  if (!receiverNumber) return BASE;
  if (!action) return `${BASE}/${receiverNumber}`;
  return `${BASE}/${receiverNumber}/${action}`;
}

export interface ListSmsOptInsOptions {
  status?: SmsOptInStatus;
  limit?: number;
  offset?: number;
  /** Only rows for this sender. Omit for every sender. */
  senderId?: string;
}

/** Selects the SMS sender for a single opt-in record. */
export interface SmsOptInSenderOptions {
  /** The sender's ID, or `"inkbox"` for the shared sender. */
  senderId?: string;
}

function senderParams(options: SmsOptInSenderOptions): { params?: Record<string, string> } {
  return options.senderId === undefined ? {} : { params: { sender_id: options.senderId } };
}

export class SmsOptInsResource {
  constructor(private readonly http: HttpTransport) {}

  /** List the calling org's opt-in rows, newest-updated first. */
  async list(options: ListSmsOptInsOptions = {}): Promise<SmsOptIn[]> {
    const params: Record<string, string | number | undefined> = {};
    if (options.status !== undefined) params.status = options.status;
    if (options.limit !== undefined) params.limit = options.limit;
    if (options.offset !== undefined) params.offset = options.offset;
    if (options.senderId !== undefined) params.sender_id = options.senderId;
    const data = await this.http.get<RawSmsOptIn[]>(path(), params);
    return data.map(parseSmsOptIn);
  }

  /**
   * Get the opt-in row for one E.164 recipient. 404 if no row exists.
   * Without `senderId` this reads the organization's one registered sender;
   * with several, the API rejects with 400 `sender_id_required`.
   */
  async get(receiverNumber: string, options: SmsOptInSenderOptions = {}): Promise<SmsOptIn> {
    const data = await this.http.get<RawSmsOptIn>(
      path(receiverNumber),
      senderParams(options).params,
    );
    return parseSmsOptIn(data);
  }

  /**
   * Mark a recipient as opted in on an approved registered sender
   * (admin-only). Without `senderId` this uses the organization's one
   * registered sender: with none the API rejects with 409
   * `customer_campaign_required`, with several 400 `sender_id_required`. The
   * opt-in replaces an earlier opt-out on that sender, including one the
   * recipient texted. Server records an audit event with `source=api`.
   */
  async optIn(receiverNumber: string, options: SmsOptInSenderOptions = {}): Promise<SmsOptIn> {
    const data = await this.http.post<RawSmsOptIn>(
      path(receiverNumber, "opt-in"),
      {},
      senderParams(options),
    );
    return parseSmsOptIn(data);
  }

  /**
   * Mark a recipient as opted out (admin-only). Without `senderId` the
   * opt-out applies to every sender of the organization. Any sender accepts
   * opt-outs, including the shared one.
   */
  async optOut(receiverNumber: string, options: SmsOptInSenderOptions = {}): Promise<SmsOptIn> {
    const data = await this.http.post<RawSmsOptIn>(
      path(receiverNumber, "opt-out"),
      {},
      senderParams(options),
    );
    return parseSmsOptIn(data);
  }
}
