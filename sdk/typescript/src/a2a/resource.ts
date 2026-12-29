/** Inkbox serve-side A2A inbox resource. */

import type { HttpTransport } from "../_http.js";
import type { FilterMode } from "../mail/types.js";
import type {
  A2AContactRule,
  A2AContext,
  A2AContextListOptions,
  A2AContextPage,
  A2ADirectoryItem,
  A2ADirectoryListOptions,
  A2APublicDirectoryListOptions,
  A2ADirectoryPage,
  A2AHistoryMessage,
  A2AHistoryMessagePage,
  A2AHumanContact,
  A2AMessageListOptions,
  A2AReplyIntent,
  A2ARuleAction,
  A2ARuleDirection,
  A2ASettings,
  A2ASkill,
  A2ATask,
  A2ATaskListOptions,
  A2ATaskPage,
  A2ASentTaskListOptions,
  A2ASentContextListOptions,
} from "./types.js";
import {
  parseA2AContext,
  parseA2AHistoryMessage,
  parseA2ATask,
} from "./types.js";

type Raw = Record<string, any>;

function base(handle: string): string {
  return `/identities/${encodeURIComponent(handle)}/a2a`;
}

function ruleDirection(
  direction: A2ARuleDirection,
): "inbound" | "outbound" | "both" {
  if (
    direction !== "inbound"
    && direction !== "outbound"
    && direction !== "both"
  ) {
    throw new TypeError(
      "A2A rule direction must be 'inbound', 'outbound', or 'both'",
    );
  }
  return direction as "inbound" | "outbound" | "both";
}

function parseSettings(raw: Raw): A2ASettings {
  return {
    enabled: raw.enabled,
    publiclyDiscoverable: raw.publicly_discoverable ?? false,
    allowPublicEgress: raw.allow_public_egress ?? true,
    acceptUnclaimedCallers: raw.accept_unclaimed_callers ?? false,
    humanEmails: raw.human_emails ?? [],
    filterMode: raw.filter_mode,
    skills: raw.skills ?? null,
    cardUrl: raw.card_url,
    inboundTaskCount: raw.inbound_task_count ?? 0,
    outboundTaskCount: raw.outbound_task_count ?? 0,
    updatedAt: raw.updated_at ?? null,
  };
}

function parseDirectory(raw: Raw): A2ADirectoryPage {
  return {
    items: (raw.items ?? []).map((item: Raw): A2ADirectoryItem => ({
      cardUrl: item.card_url,
      card: item.card,
      visibility: item.visibility,
      acceptsUnclaimedCallers: item.accepts_unclaimed_callers ?? false,
    })),
    nextCursor: raw.next_cursor ?? null,
  };
}

function parseRule(raw: Raw): A2AContactRule {
  return {
    id: raw.id,
    action: raw.action,
    matchType: raw.match_type,
    matchTarget: raw.match_target,
    direction: raw.direction,
    status: raw.status,
    createdAt: raw.created_at,
    updatedAt: raw.updated_at,
  };
}

function parseHumanContact(raw: Raw): A2AHumanContact {
  return {
    id: raw.id,
    agentHandle: raw.agent_handle,
    userId: raw.user_id,
    status: raw.status,
    email: raw.email ?? null,
    createdAt: raw.created_at,
    approvedAt: raw.approved_at ?? null,
  };
}

export class A2AResource {
  constructor(
    private readonly http: HttpTransport,
    private readonly publicHttp: HttpTransport = http,
  ) {}

  async settings(handle: string): Promise<A2ASettings> {
    return parseSettings(await this.http.get<Raw>(`${base(handle)}/settings`));
  }

  async updateSettings(
    handle: string,
    changes: {
      enabled?: boolean;
      publicly_discoverable?: boolean;
      allow_public_egress?: boolean;
      accept_unclaimed_callers?: boolean;
      filter_mode?: FilterMode;
      skills?: A2ASkill[] | null;
    },
  ): Promise<A2ASettings> {
    return parseSettings(
      await this.http.put<Raw>(`${base(handle)}/settings`, changes),
    );
  }

  async publicDirectory(
    options: A2APublicDirectoryListOptions = {},
  ): Promise<A2ADirectoryPage> {
    return parseDirectory(await this.publicHttp.get<Raw>("/a2a/directory", {
      ...(options.verifiedDomain === undefined ? {} : { verified_domain: options.verifiedDomain }),
      q: options.q,
      cursor: options.cursor,
      limit: options.limit ?? 50,
    }));
  }

  async organizationDirectory(
    options: A2ADirectoryListOptions = {},
  ): Promise<A2ADirectoryPage> {
    if ("verifiedDomain" in options) throw new TypeError("verifiedDomain is only available in the public directory");
    return parseDirectory(await this.http.get<Raw>("/identities/a2a/directory", {
      q: options.q,
      cursor: options.cursor,
      limit: options.limit ?? 50,
    }));
  }

  async *iterPublicDirectory(
    options: Omit<A2APublicDirectoryListOptions, "cursor"> = {},
  ): AsyncGenerator<A2ADirectoryItem> {
    yield* this.iterDirectory(true, options);
  }

  async *iterOrganizationDirectory(
    options: Omit<A2ADirectoryListOptions, "cursor"> = {},
  ): AsyncGenerator<A2ADirectoryItem> {
    yield* this.iterDirectory(false, options);
  }

  private async *iterDirectory(
    publicDirectory: boolean,
    options: Omit<A2APublicDirectoryListOptions, "cursor">,
  ): AsyncGenerator<A2ADirectoryItem> {
    let cursor: string | undefined;
    do {
      const page = publicDirectory
        ? await this.publicDirectory({ ...options, cursor })
        : await this.organizationDirectory({ ...options, cursor });
      yield* page.items;
      cursor = page.nextCursor ?? undefined;
    } while (cursor);
  }

  card(handle: string): Promise<Record<string, unknown>> {
    return this.http.get(`${base(handle)}/card`);
  }

  async tasks(
    handle: string,
    options: A2ATaskListOptions = {},
  ): Promise<A2ATaskPage> {
    const raw = await this.http.get<Raw>(`${base(handle)}/tasks`, {
      direction: options.direction,
      requester_handle: options.requesterHandle,
      worker_handle: options.workerHandle,
      state: options.state,
      context_id: options.contextId,
      q: options.q,
      since: options.since,
      cursor: options.cursor,
      limit: options.limit ?? 50,
    });
    return {
      items: (raw.items ?? []).map(parseA2ATask),
      nextCursor: raw.next_cursor ?? null,
    };
  }

  async *iterTasks(
    handle: string,
    options: Omit<A2ATaskListOptions, "cursor"> = {},
  ): AsyncGenerator<A2ATask> {
    let cursor: string | undefined;
    do {
      const page = await this.tasks(handle, { ...options, cursor });
      yield* page.items;
      cursor = page.nextCursor ?? undefined;
    } while (cursor);
  }

  async task(handle: string, taskId: string): Promise<A2ATask> {
    return parseA2ATask(
      await this.http.get<Raw>(`${base(handle)}/tasks/${taskId}`),
    );
  }

  async sentTasks(
    handle: string,
    options: A2ASentTaskListOptions = {},
  ): Promise<A2ATaskPage> {
    const raw = await this.http.get<Raw>(`${base(handle)}/sent/tasks`, {
      requester_handle: options.requesterHandle,
      worker_handle: options.workerHandle,
      state: options.state,
      context_id: options.contextId,
      q: options.q,
      since: options.since,
      cursor: options.cursor,
      limit: options.limit ?? 50,
    });
    return {
      items: (raw.items ?? []).map(parseA2ATask),
      nextCursor: raw.next_cursor ?? null,
    };
  }

  async *iterSentTasks(
    handle: string,
    options: Omit<A2ASentTaskListOptions, "cursor"> = {},
  ): AsyncGenerator<A2ATask> {
    let cursor: string | undefined;
    do {
      const page = await this.sentTasks(handle, { ...options, cursor });
      yield* page.items;
      cursor = page.nextCursor ?? undefined;
    } while (cursor);
  }

  async sentTask(handle: string, taskId: string): Promise<A2ATask> {
    return parseA2ATask(
      await this.http.get<Raw>(`${base(handle)}/sent/tasks/${taskId}`),
    );
  }

  async messages(
    handle: string,
    options: A2AMessageListOptions = {},
  ): Promise<A2AHistoryMessagePage> {
    const raw = await this.http.get<Raw>(`${base(handle)}/messages`, {
      direction: options.direction,
      requester_handle: options.requesterHandle,
      worker_handle: options.workerHandle,
      task_id: options.taskId,
      context_id: options.contextId,
      role: options.role,
      q: options.q,
      since: options.since,
      cursor: options.cursor,
      limit: options.limit ?? 50,
    });
    return {
      items: (raw.items ?? []).map(parseA2AHistoryMessage),
      nextCursor: raw.next_cursor ?? null,
    };
  }

  async *iterMessages(
    handle: string,
    options: Omit<A2AMessageListOptions, "cursor"> = {},
  ): AsyncGenerator<A2AHistoryMessage> {
    let cursor: string | undefined;
    do {
      const page = await this.messages(handle, { ...options, cursor });
      yield* page.items;
      cursor = page.nextCursor ?? undefined;
    } while (cursor);
  }

  async reply(
    handle: string,
    taskId: string,
    options: {
      intent: A2AReplyIntent;
      /** Reuse for exact retries of this reply. */
      messageId?: string;
      /** Require an active task with this latest caller protocol message. */
      expectedCallerMessageId?: string;
      text?: string;
      parts?: Record<string, unknown>[];
    },
  ): Promise<A2ATask> {
    if ((options.text === undefined) === (options.parts === undefined)) {
      throw new TypeError("Pass exactly one of text or parts");
    }
    return parseA2ATask(
      await this.http.post<Raw>(`${base(handle)}/tasks/${taskId}/reply`, {
        intent: options.intent,
        ...(options.messageId !== undefined && { message_id: options.messageId }),
        ...(options.expectedCallerMessageId !== undefined && {
          expected_caller_message_id: options.expectedCallerMessageId,
        }),
        parts: options.text === undefined ? options.parts : [{ text: options.text }],
      }),
    );
  }

  async contexts(
    handle: string,
    options: A2AContextListOptions = {},
  ): Promise<A2AContextPage> {
    const raw = await this.http.get<Raw>(`${base(handle)}/contexts`, {
      direction: options.direction,
      cursor: options.cursor,
      limit: options.limit ?? 50,
    });
    return {
      items: (raw.items ?? []).map(parseA2AContext),
      nextCursor: raw.next_cursor ?? null,
    };
  }

  async context(handle: string, contextId: string): Promise<A2AContext> {
    return parseA2AContext(
      await this.http.get<Raw>(`${base(handle)}/contexts/${contextId}`),
    );
  }

  /** Rename a context visible to either participant. */
  async updateContext(
    handle: string,
    contextId: string,
    options: { name: string },
  ): Promise<A2AContext> {
    return parseA2AContext(
      await this.http.patch<Raw>(
        `${base(handle)}/contexts/${contextId}`,
        { name: options.name },
      ),
    );
  }

  async sentContexts(
    handle: string,
    options: A2ASentContextListOptions = {},
  ): Promise<A2AContextPage> {
    const raw = await this.http.get<Raw>(`${base(handle)}/sent/contexts`, {
      cursor: options.cursor,
      limit: options.limit ?? 50,
    });
    return {
      items: (raw.items ?? []).map(parseA2AContext),
      nextCursor: raw.next_cursor ?? null,
    };
  }

  async sentContext(handle: string, contextId: string): Promise<A2AContext> {
    return parseA2AContext(
      await this.http.get<Raw>(
        `${base(handle)}/sent/contexts/${contextId}`,
      ),
    );
  }

  async contactRules(handle: string): Promise<A2AContactRule[]> {
    return (
      await this.http.get<Raw[]>(`${base(handle)}/contact-rules`)
    ).map(parseRule);
  }

  async addContactRule(
    handle: string,
    options: {
      handle: string;
      action: A2ARuleAction;
      direction?: A2ARuleDirection;
    },
  ): Promise<A2AContactRule> {
    return parseRule(
      await this.http.post<Raw>(`${base(handle)}/contact-rules`, {
        action: options.action,
        match_type: "handle",
        match_target: options.handle,
        direction: ruleDirection(options.direction ?? "inbound"),
      }),
    );
  }

  async updateContactRule(
    handle: string,
    ruleId: string,
    options: {
      action?: A2ARuleAction;
      direction?: A2ARuleDirection;
    },
  ): Promise<A2AContactRule> {
    if (options.action === undefined && options.direction === undefined) {
      throw new TypeError("Pass at least one of action or direction");
    }
    const body = {
      action: options.action,
      direction: options.direction === undefined
        ? undefined
        : ruleDirection(options.direction),
    };
    return parseRule(
      await this.http.patch<Raw>(
        `${base(handle)}/contact-rules/${ruleId}`,
        body,
      ),
    );
  }

  async deleteContactRule(handle: string, ruleId: string): Promise<void> {
    await this.http.delete(`${base(handle)}/contact-rules/${ruleId}`);
  }

  async humanContacts(handle: string): Promise<A2AHumanContact[]> {
    const raw = await this.http.get<Raw>(`${base(handle)}/human-contacts`);
    return (raw.items ?? []).map(parseHumanContact);
  }

  async requestHumanContact(
    handle: string,
    userId: string,
  ): Promise<A2AHumanContact> {
    return parseHumanContact(
      await this.http.post<Raw>(`${base(handle)}/human-contacts`, {
        user_id: userId,
      }),
    );
  }

  async removeHumanContact(handle: string, contactId: string): Promise<void> {
    await this.http.delete(`${base(handle)}/human-contacts/${contactId}`);
  }
}
