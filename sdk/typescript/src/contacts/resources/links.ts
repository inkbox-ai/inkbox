import { HttpTransport } from "../../_http.js";

/** Keep the original version when sending reviewed addresses for confirmation. */
export interface ContactLinkRef {
  contactId: string;
  kind: "email" | "phone" | "slack";
  value: string;
  version: string;
}

export interface ContactLink extends ContactLinkRef {
  contactName: string;
  trusted: boolean;
  confirmable: boolean;
  reason: string;
}

export interface ContactLinkPage {
  items: ContactLink[];
  nextCursor: string | null;
}

export interface ContactLinkOutcome extends Omit<ContactLinkRef, "version"> {
  status: "confirmed" | "already_trusted" | "skipped" | "conflict";
  reason: string;
}

export interface ContactLinkConfirmation {
  confirmed: number;
  alreadyTrusted: number;
  skipped: number;
  conflicts: number;
  results: ContactLinkOutcome[];
}

type RawLink = Omit<ContactLink, "contactId" | "contactName"> & { contact_id: string; contact_name: string };
type RawOutcome = Omit<ContactLinkOutcome, "contactId"> & { contact_id: string };

/** Admin-only review and confirmation of cross-channel contact links. */
export class ContactLinksResource {
  constructor(private readonly http: HttpTransport) {}

  /** Follow nextCursor with the same contact filter to review more results. */
  async list({ contactId, cursor, limit = 100 }: {
    contactId?: string; cursor?: string; limit?: number;
  } = {}): Promise<ContactLinkPage> {
    if (!Number.isInteger(limit) || limit < 1 || limit > 200) {
      throw new Error("limit must be an integer between 1 and 200");
    }
    const page = await this.http.get<{ items: RawLink[]; next_cursor: string | null }>(
      "/contacts/links", { contact_id: contactId, cursor, limit },
    );
    return {
      items: page.items.map(({ contact_id, contact_name, ...rest }) => ({
        contactId: contact_id, contactName: contact_name, ...rest,
      })),
      nextCursor: page.next_cursor ?? null,
    };
  }

  /** Confirm only reviewed versions. Inspect each result for conflicts. */
  async confirm(links: readonly ContactLinkRef[]): Promise<ContactLinkConfirmation> {
    if (!Array.isArray(links) || links.length < 1 || links.length > 200) {
      throw new Error("Provide 1 to 200 reviewed links");
    }
    const rows = links.map(({ contactId, kind, value, version }) => {
      if (!["email", "phone", "slack"].includes(kind) ||
          ![contactId, value, version].every(field => typeof field === "string" && field.trim())) {
        throw new Error("Each link requires contactId, kind, value and version");
      }
      return { contact_id: contactId, kind, value, version };
    });
    const data = await this.http.post<{
      confirmed: number; already_trusted: number; skipped: number; conflicts: number; results: RawOutcome[];
    }>("/contacts/links/confirm", { links: rows });
    return {
      confirmed: data.confirmed, alreadyTrusted: data.already_trusted,
      skipped: data.skipped, conflicts: data.conflicts,
      results: data.results.map(({ contact_id, ...rest }) => ({ ...rest, contactId: contact_id })),
    };
  }
}
