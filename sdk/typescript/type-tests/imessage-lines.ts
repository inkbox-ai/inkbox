import type {
  AgentIdentity, Inkbox, IMessageAddedLines, IMessageConnection, IMessageConnectionCounts, IMessageConnectionPage,
  IMessageConnectionSearchOptions, IMessageLine, IMessageLineList, IMessageWebhookReaction,
  WhatsAppWebhookPayload, PhoneIncomingCallWebhookPayload, WebhookPhoneCall,
} from "../dist/index.js";

declare const client: Inkbox;
declare const identity: AgentIdentity;
const options: IMessageConnectionSearchOptions = { q: "@agent", includeEnded: true, sort: "oldest" };
const inventory: Promise<IMessageLineList> = client.imessages.listLines();
const added: Promise<IMessageAddedLines> = client.imessages.addLines({ quantity: 2, idempotencyKey: "claim" });
const shared: Promise<IMessageLine> = client.imessages.shareLine("line-id");
const spare: Promise<IMessageLine> = client.imessages.stopSharingLine("line-id");
const page: Promise<IMessageConnectionPage> = client.imessages.searchConnections(options);
const exact: IMessageConnectionSearchOptions = { participants: ["+12025550101"], includeEnded: true };
const one: Promise<IMessageConnection> = client.imessages.getConnection("connection-id");
const counts: Promise<IMessageConnectionCounts> = client.imessages.getConnectionCounts();
declare const reaction: IMessageWebhookReaction;
declare const whatsapp: WhatsAppWebhookPayload;
declare const incoming: PhoneIncomingCallWebhookPayload;
declare const ended: WebhookPhoneCall;
const metadata: (string | null | undefined)[] = [
  reaction.local_number, reaction.line_type, whatsapp.data.message?.line_type, whatsapp.data.reaction?.local_number,
  incoming.local_phone_number, incoming.origin, incoming.line_type, ended.line_type,
];
void [inventory, added, shared, spare, page, exact, one, counts, metadata];
// @ts-expect-error A claim must have a stable key.
client.imessages.addLines({ quantity: 1 });
// @ts-expect-error Search is organization-wide, not an identity operation.
identity.searchConnections(options);
// @ts-expect-error A local number is not a send selector.
identity.sendIMessage({ to: "+12025550123", text: "Hello", localNumber: "+12025550101" });
