/**
 * inkbox-phone/resources/senders.ts
 *
 * SMS senders: the businesses your US local numbers text as.
 *
 * Every organization has the shared sender (`"inkbox"`). Registered senders
 * are created and edited in the Inkbox Console; this resource lists them,
 * sets the default for new numbers, and moves numbers between them.
 */

import { HttpTransport } from "../../_http.js";
import {
  RawSender,
  RawSenderNumberMoveResult,
  Sender,
  SenderNumberMoveResult,
  parseSender,
  parseSenderNumberMoveResult,
} from "../types.js";

const BASE = "/compliance/senders";

export interface MoveNumbersToSenderOptions {
  /** The numbers to move. Pass this or `fromSenderId`. */
  phoneNumberIds?: string[];
  /** Move every number on this sender instead. */
  fromSenderId?: string;
  /**
   * Accept that numbers that can text now stop until the target sender is
   * approved. Without it such moves are refused with `sms_pause_not_acknowledged`.
   */
  acknowledgeSmsPause?: boolean;
}

export class SendersResource {
  constructor(private readonly http: HttpTransport) {}

  /** List the organization's senders, shared sender first. */
  async list(options: { limit?: number; offset?: number } = {}): Promise<Sender[]> {
    const data = await this.http.get<RawSender[]>(BASE, {
      limit: options.limit,
      offset: options.offset,
    });
    return data.map(parseSender);
  }

  /**
   * Get one sender.
   *
   * @param senderId - The sender's ID, or `"inkbox"` for the shared sender.
   *   Unknown IDs reject with 404 `sms_sender_not_found`.
   */
  async get(senderId: string): Promise<Sender> {
    const data = await this.http.get<RawSender>(`${BASE}/${senderId}`);
    return parseSender(data);
  }

  /**
   * Set the sender new numbers join when provisioning names none. Existing
   * numbers do not move. Only the shared sender or an approved sender can be
   * the default; others reject with 409 `sms_sender_not_approved`. Requires
   * an admin API key.
   *
   * @param senderId - The sender's ID, or `"inkbox"` for the shared sender.
   * @returns The new default sender.
   */
  async setDefault(senderId: string): Promise<Sender> {
    const data = await this.http.put<RawSender>(`${BASE}/default`, { sender_id: senderId });
    return parseSender(data);
  }

  /**
   * Move several numbers to a sender. Requires an admin API key. Each number
   * moves as with `inkbox.phoneNumbers.moveToSender` and is reported
   * separately.
   *
   * @param senderId - The target sender's ID, or `"inkbox"`.
   */
  async moveNumbers(
    senderId: string,
    options: MoveNumbersToSenderOptions,
  ): Promise<SenderNumberMoveResult[]> {
    if ((options.phoneNumberIds === undefined) === (options.fromSenderId === undefined)) {
      throw new Error("pass exactly one of phoneNumberIds or fromSenderId");
    }
    const body: Record<string, unknown> = {
      acknowledge_sms_pause: options.acknowledgeSmsPause ?? false,
    };
    if (options.phoneNumberIds !== undefined) body["phone_number_ids"] = options.phoneNumberIds;
    else body["from_sender_id"] = options.fromSenderId;
    const data = await this.http.post<
      { results?: RawSenderNumberMoveResult[] } | RawSenderNumberMoveResult[]
    >(`${BASE}/${senderId}/numbers`, body);
    const rows = Array.isArray(data) ? data : (data.results ?? []);
    return rows.map(parseSenderNumberMoveResult);
  }
}
