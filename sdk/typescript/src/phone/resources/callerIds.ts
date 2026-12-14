/**
 * inkbox-phone/resources/callerIds.ts
 *
 * Verified caller IDs: phone numbers your organization controls, outside
 * Inkbox, that its outbound calls can present.
 *
 * A number is verified with a one-time code texted to it. US and Canada
 * numbers only, and the number must be able to receive texts. Caller IDs
 * belong to the organization, not to one identity.
 */

import { HttpTransport } from "../../_http.js";
import {
  CallerId,
  CallerIdList,
  RawCallerId,
  RawCallerIdList,
  parseCallerId,
  parseCallerIdList,
} from "../types.js";

const BASE = "/caller-ids";

export class CallerIdsResource {
  constructor(private readonly http: HttpTransport) {}

  /**
   * Start verifying a number by texting it a one-time code.
   *
   * Call this again with the same number to send a new code while the
   * caller ID is still pending. The code lasts 10 minutes; the returned
   * `codeExpiresAt` says when it stops working.
   *
   * The API error's `detail` names the reason when it refuses, for example
   * `caller_id_country_not_supported` (422), `caller_id_number_not_eligible`
   * (422, the number is already an Inkbox line), `caller_id_already_verified`
   * (409), `caller_id_quota_exceeded` (402, plan cap reached), or
   * `caller_id_verification_rate_limited` (429).
   *
   * @param phoneNumber - The number to verify, in E.164 (`+14155550102`).
   * @returns The pending caller ID.
   */
  async create(phoneNumber: string): Promise<CallerId> {
    const data = await this.http.post<RawCallerId>(BASE, {
      phone_number: phoneNumber,
    });
    return parseCallerId(data);
  }

  /** List the organization's caller IDs, newest first, with the plan's `limit`. */
  async list(): Promise<CallerIdList> {
    const data = await this.http.get<RawCallerIdList>(BASE);
    return parseCallerIdList(data);
  }

  /**
   * Get one caller ID.
   *
   * @param callerIdId - UUID of the caller ID.
   */
  async get(callerIdId: string): Promise<CallerId> {
    const data = await this.http.get<RawCallerId>(`${BASE}/${callerIdId}`);
    return parseCallerId(data);
  }

  /**
   * Submit the code texted to the number.
   *
   * A code accepts 5 submissions. The API error's `detail` names the reason
   * when it refuses: `caller_id_invalid_code` (400, with
   * `attempts_remaining`), `caller_id_code_expired` (410),
   * `caller_id_too_many_attempts` (429), or
   * `caller_id_no_pending_verification` (409). For the last three, request a
   * new code with `create`.
   *
   * @param callerIdId - UUID of the caller ID.
   * @param code - The code from the text, 4 to 8 digits.
   * @returns The verified caller ID.
   */
  async verify(callerIdId: string, code: string): Promise<CallerId> {
    const data = await this.http.post<RawCallerId>(
      `${BASE}/${callerIdId}/verify`,
      { code },
    );
    return parseCallerId(data);
  }

  /**
   * Remove a caller ID.
   *
   * Any identity whose Voice AI default was this number goes back to
   * presenting its line's own number.
   *
   * @param callerIdId - UUID of the caller ID.
   */
  async delete(callerIdId: string): Promise<void> {
    await this.http.delete(`${BASE}/${callerIdId}`);
  }
}
