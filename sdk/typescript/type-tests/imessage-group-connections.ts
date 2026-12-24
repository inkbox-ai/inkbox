import type {
  AgentIdentity, IMessage, IMessageGroupConnection, IMessageGroupConnectionOptions, Inkbox,
} from "../dist/index.js";

declare const client: Inkbox;
declare const identity: AgentIdentity;
declare const connection: IMessageGroupConnection;
const options: IMessageGroupConnectionOptions = { agentIdentityId: identity.id };
const pending: Promise<IMessageGroupConnection> = client.imessages.createGroupConnection(options);
const current: Promise<IMessageGroupConnection> = client.imessages.getGroupConnection(connection.id);
const all: Promise<IMessageGroupConnection[]> = client.imessages.listGroupConnections();
const filtered: Promise<IMessageGroupConnection[]> = client.imessages.listGroupConnections(options);
const changed: Promise<IMessageGroupConnection> = client.imessages.changeGroupConnectionNumber(connection.id);
const deleted: Promise<void> = client.imessages.deleteGroupConnection(connection.id);
const first: Promise<IMessage> = identity.sendIMessage({ to: ["+12025550101", "+12025550102"], text: "Hello" });
const deadline: Date | null = connection.expiresAt;
const code: string | null = connection.code;
void [pending, current, all, filtered, changed, deleted, first, deadline, code];

// @ts-expect-error An agent ID is required to request a code.
client.imessages.createGroupConnection({});
// @ts-expect-error Management is only exposed on the client resource.
identity.createGroupConnection(options);
// @ts-expect-error Direct connections have no deadline.
connection.expiresAt.toISOString();
