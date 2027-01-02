# Inkbox channel for Eve

An Eve agent whose conversations arrive through the Inkbox Chat SDK adapter.
Incoming email, SMS/MMS, iMessage, Slack, and A2A messages start or resume the Eve
session for their conversation. Replies return through Inkbox in that same
conversation.

## Setup

1. Use Node.js 26. For a standalone project, replace the `file:` dependency with
   a published adapter version and run `npm install`. In a repository checkout,
   follow the [packed-package installation](../chat-sdk/#install-local-packages),
   substituting `examples/eve-agent` for `examples/chat-sdk`. This installs the
   local SDK and adapter tarballs into the application's dependency tree so they
   share its Chat SDK peer dependency.
2. Configure the variables in `.env.example` using your deployment's environment
   management. Use an identity-scoped `INKBOX_API_KEY` matching
   `INKBOX_AGENT_HANDLE`. Configure model access according to the [Eve setup
   guide](https://eve.dev/docs/getting-started), and set `EVE_MODEL` to your chosen
   model ID.
3. Configure a persistent Redis service at `REDIS_URL`. Set `INKBOX_WEBHOOK_URL`
   to this application's own reachable `/eve/v1/inkbox` URL. The included
   every-minute `voice-notes` schedule signs a recovery request to that route
   so Eve establishes the same channel context as an incoming webhook. Run a
   deployment supporting one-minute Eve schedules (for example, `eve start`).
   HTTP-only hosts need an external scheduled job; `eve dev` does not fire cron
   automatically. For local recovery, send a POST to
   `http://localhost:2000/eve/v1/dev/schedules/voice-notes`. See [Eve schedules](https://eve.dev/docs/schedules).
4. Start with `npm run dev`, which uses `eve dev --resume` so local restarts
   attempt to recover retained conversation workflows. Keep both Redis state and
   Eve's local `.eve` workflow data; Redis alone cannot restore an Eve run.
   For deployment, use Eve's supported build/start or
   deployment workflow. The channel mounts at `POST /eve/v1/inkbox`.
5. Create an identity webhook subscription targeting your deployment's public
   HTTPS `/eve/v1/inkbox` URL. The [Chat SDK setup example](../chat-sdk/#subscribe-once)
   can create it without replacing an existing signing key. Configure the same
   signing secret in this Eve application's environment.

Channel registration lives in `agent/channels/inkbox.ts`; Eve discovers its default
export. No modification to Eve itself or separate MCP connection is needed for
receiving and replying to messages.

## Behavior

- `streaming: false` sends completed text replies, because email and phone-message
  transports cannot edit an already-sent reply for every streamed token.
- The custom public channel event handlers in `agent/lib/inkbox-events.ts`
  buffer A2A reply text and complete the task only after `turn.settled` reports
  success with no already-admitted same-task follow-up. Failed turns/sessions send `a2aIntent: "fail"`; cancelled turns leave
  the task open. A successful turn with no text result fails explicitly instead
  of reporting an empty success, unless an admitted same-task follow-up can
  supply the result; in that case completion waits for the follow-up.
- Interaction prompts use `"ask_caller"` and plain-text numbered choices;
  typed answers resume the pending interaction. Sign-in challenges appear only
  in A2A conversations or confirmed direct messages. Shared conversations receive
  a link-free notice to continue privately; this example does not send a separate DM. Ordinary channels receive the same text prompt format,
  final replies, and concise failure notices.
- Handlers accept new mentions and subscribed conversations, not every
  unmentioned Slack channel post. Slack DMs/group DMs and service-authorized
  phone-message groups are accepted input; configure `onMessage` for a stricter
  application policy.
- `concurrency: "concurrent"` lets Eve manage new input during an active turn.
  A2A uses one session per identity/context and a distinct webhook-authenticated
  input principal per task. Same-task follow-ups steer the active turn; different
  tasks wait for their own turn. A later task cannot
  answer an earlier task's pending approval. Public delivery snapshots bind each
  turn to its originating task; replies and failure notices use that saved
  binding, never the newest inbound message. Completing one task leaves the
  context available for subsequent tasks. If a same-task follow-up is already
  admitted when a successful turn settles, its text is sent as progress and the task stays
  open until that follow-up is handled.
- The follow-up check sees committed delivery facts, not Eve's runtime inbox.
  A message arriving while the final answer is being produced may not appear in
  the settlement snapshot. If the task completes first, that late same-task
  message may go unanswered; the example does not provide an atomic completion
  barrier against concurrent input. After completion, start a new task in the
  same context to continue the conversation.
- Thread IDs preserve the Inkbox identity, channel, and conversation. A stable
  message-based idempotency key is passed to Eve on every inbound send. This
  deduplicates Eve admission, not outbound Inkbox sends: a retried completion
  may still send twice. Persist and recover outbound operations explicitly when
  your workflow requires that guarantee; A2A replies have their own task semantics.
- Eve manages the webhook's `waitUntil` lifecycle. Input-handler failures are
  reported and rethrown. Monitor both webhook delivery and Eve handoff failures:
  Chat SDK can deduplicate a replay after the original handler failed. Recover a
  failed handoff explicitly using its original Eve idempotency key; do not assume
  a webhook replay will re-execute it.
- Event handlers await `channel.bot.initialize()` before outbound sends so a
  resumed turn works in a fresh worker that has not handled a webhook. Custom
  deferred handlers must initialize Chat before using state-backed adapter sends.
- Redis stores Chat SDK state; Eve owns durable agent execution and session
  history. Configure both according to your hosting requirements.
- MMS and iMessage voice notes stay in their original conversation. Eve receives
  the caption and recording, with any transcript labeled as the sender’s speech.
  If transcription is pending, the adapter waits up to 60 seconds for
  `message.transcription_finished`, then checks the original message once. If no
  transcript is available, Eve still receives the original message. A late
  completion does not start another turn.
- Completed-call transcripts enter the caller’s existing SMS or iMessage
  conversation when the adapter resolves one unambiguous direct destination on
  the call’s originating channel. An iMessage number on the call is not enough;
  the conversation must still be active. A matched transcript triggers an Eve
  turn. Any reply is a text in that conversation, not speech on the finished call. The instructions ask
  Eve to follow up only when useful, rather than acknowledge every call.
- **Exchange a message first on the channel you intend to call.** A call without
  existing message history has no discoverable messaging destination. Calls with
  missing or ambiguous destinations, inactive iMessage assignments, unsupported
  origins, additional connected parties, or no transcript remain separate voice
  observations. This example saves them as `lastCall` without starting an Eve
  turn. It never silently falls back from iMessage to SMS or starts a conversation.
  This is not a live voice streaming adapter.
- Deferred email replies and failure notices use the bound message from the
  thread's public serialized snapshot as `replyToMessageId`, preserving that
  message's reply-all audience. If no bound message is available and the thread's
  recipients changed, the ambiguous send is refused rather than choosing another
  audience. Preserve the triggering message ID with custom deferred workflows.
- After reconciling external effects, a deliberate webhook recovery may use Chat
  SDK's `deduplicate: false`. Never make that the default: it bypasses suppression
  and does not make external sends exactly once.
- The sample provides no privileged tools. Add only the tools your application
  needs, with explicit authorization for external actions. A remote sender is
  not automatically the owner of the agent.

The [adapter documentation](../../adapters/chat-sdk/README.md) describes transport
capabilities. See [Eve channels](https://eve.dev/docs/channels) for host behavior.

## Messages from other Slack apps

The sample's `onMessage` hook ignores Slack bot-authored input so two automated
responders do not keep replying to each other. The adapter supports those inputs;
replace the sample check only with an explicit policy identifying which apps may
trigger your agent. This Slack-only policy does not block A2A agent messages.
