/**
 * inkbox-phone/resources/senders.ts
 *
 * SMS senders: the businesses your US local numbers text as.
 *
 * Every organization has the shared sender (`"inkbox"`). This resource lists
 * senders, sets the default for new numbers, and moves numbers between them.
 * It does not create, rename, resubmit or delete senders: registered senders
 * are created and edited in the Inkbox Console.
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

/**
 * Pass `phoneNumberIds`, `fromSenderId`, or both. With both, every listed
 * number must be on `fromSenderId`; if any is not, the request rejects with
 * 404 `phone_number_not_found` and none move.
 */
export interface MoveNumbersToSenderOptions {
  phoneNumberIds?: string[];
  /** Move the numbers on this sender; with `phoneNumberIds`, the sender every listed number must be on. */
  fromSenderId?: string;
  /**
   * Accept that numbers that can text now pause: about 24 hours while
   * carriers switch them over, or, on a target sender that is not approved
   * yet, until it is approved and that 24-hour switch-over is complete.
   * Without it such a move rejects with 409 `sms_pause_not_acknowledged`.
   */
  acknowledgeSmsPause?: boolean;
}

/**
 * List SMS senders, set the default, and move numbers between them.
 * Creating, renaming, resubmitting and deleting senders is done in the
 * Inkbox Console, not through this SDK.
 */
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
   * Get one sender, with its full registration records
   * (`businessDetails`, `campaignDetails`).
   *
   * @param senderId - The sender's ID, or `"inkbox"` for the shared sender.
   *   Unknown IDs reject with 404 `sms_sender_not_found`.
   */
  async get(senderId: string): Promise<Sender> {
    const data = await this.http.get<RawSender>(`${BASE}/${encodeURIComponent(senderId)}`);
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
   * Move several numbers to a sender, all or nothing. Requires an admin API
   * key. Each number moves as with `inkbox.phoneNumbers.moveToSender`; if any
   * cannot, the request rejects and none move. A number that is not yours, or is
   * released, rejects with 404 `phone_number_not_found`.
   *
   * @param senderId - The target sender's ID, or `"inkbox"`.
   * @returns One result per selected number.
   */
  async moveNumbers(
    senderId: string,
    options: MoveNumbersToSenderOptions,
  ): Promise<SenderNumberMoveResult[]> {
    if (options.phoneNumberIds === undefined && options.fromSenderId === undefined) {
      throw new Error("pass phoneNumberIds, fromSenderId, or both");
    }
    const body: Record<string, unknown> = {
      acknowledge_sms_pause: options.acknowledgeSmsPause ?? false,
    };
    if (options.phoneNumberIds !== undefined) body["phone_number_ids"] = options.phoneNumberIds;
    if (options.fromSenderId !== undefined) body["from_sender_id"] = options.fromSenderId;
    const data = await this.http.post<{ results: RawSenderNumberMoveResult[] }>(
      `${BASE}/${encodeURIComponent(senderId)}/numbers`,
      body,
    );
    return data.results.map(parseSenderNumberMoveResult);
  }
}
