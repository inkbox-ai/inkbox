#!/usr/bin/env node

import { registerComputersCommands } from "./commands/computers.js";
import { Command } from "commander";
import { EnvHttpProxyAgent, setGlobalDispatcher } from "undici";
import { CLI_VERSION } from "./client.js";
import { registerWhoamiCommand } from "./commands/whoami.js";
import { registerSignupCommands } from "./commands/signup.js";
import { registerIdentityCommands } from "./commands/identity.js";
import { registerEmailCommands } from "./commands/email.js";
import { registerPhoneCommands } from "./commands/phone.js";
import { registerTextCommands } from "./commands/text.js";
import { registerSendLookupCommand } from "./commands/send-lookup.js";
import { registerWhatsAppCommands } from "./commands/whatsapp.js";
import { registerIMessageCommands } from "./commands/imessage.js";
import { registerSmsOptInCommands } from "./commands/sms-opt-in.js";
import { registerSenderCommands } from "./commands/sender.js";
import { registerVaultCommands } from "./commands/vault.js";
import { registerMailboxCommands } from "./commands/mailbox.js";
import { registerTunnelCommands } from "./commands/tunnel.js";
import { registerNumberCommands } from "./commands/number.js";
import { registerSigningKeyCommands } from "./commands/signing-key.js";
import { registerApiKeysCommands } from "./commands/api-keys.js";
import { registerWebhookCommands } from "./commands/webhook.js";
import { registerInboundCommands } from "./commands/inbound.js";
import { registerContactsCommands } from "./commands/contacts.js";
import { registerNotesCommands } from "./commands/notes.js";
import { registerBillingCommands } from "./commands/billing.js";
import { registerDomainCommands } from "./commands/domain.js";
import { registerOrganizationDomainCommands } from "./commands/organization-domain.js";
import { registerSlackCommands } from "./commands/slack.js";
import { registerA2ACommands } from "./commands/a2a.js";

// Node's fetch ignores HTTP(S)_PROXY/NO_PROXY unless NODE_USE_ENV_PROXY is
// enabled — a flag that only exists on Node 22.21+/24+ — which strands the
// CLI in sandboxed/proxied environments. Install the env-proxy dispatcher
// ourselves whenever proxy vars are present, on every supported Node
// (NODE_USE_ENV_PROXY=0 opts out, matching Node's own semantics), and mark
// it active so the SDK skips its proxy hint on connection errors.
const proxyVars = ["HTTPS_PROXY", "https_proxy", "HTTP_PROXY", "http_proxy"];
if (
  process.env.NODE_USE_ENV_PROXY !== "0" &&
  proxyVars.some((name) => process.env[name])
) {
  setGlobalDispatcher(new EnvHttpProxyAgent());
  process.env.INKBOX_ENV_PROXY_ACTIVE = "1";
}

const program = new Command()
  .name("inkbox")
  .description("CLI for the Inkbox API — email, phone, identities, and vault for AI agents")
  .version(CLI_VERSION)
  .option("--api-key <key>", "Inkbox API key (or set INKBOX_API_KEY)")
  .option("--vault-key <key>", "Vault key for decrypt operations (or set INKBOX_VAULT_KEY)")
  .option("--base-url <url>", "Override API base URL (or set INKBOX_BASE_URL)")
  .option("--json", "Output as JSON", false)
  .option("--with-response-metadata", "Include response notices in a JSON result envelope (requires --json)", false);

registerComputersCommands(program);
registerWhoamiCommand(program);
registerSignupCommands(program);
registerIdentityCommands(program);
registerEmailCommands(program);
registerPhoneCommands(program);
registerTextCommands(program);
registerSendLookupCommand(program);
registerIMessageCommands(program);
registerWhatsAppCommands(program);
registerSmsOptInCommands(program);
registerSenderCommands(program);
registerVaultCommands(program);
registerMailboxCommands(program);
registerTunnelCommands(program);
registerNumberCommands(program);
registerSigningKeyCommands(program);
registerApiKeysCommands(program);
registerWebhookCommands(program);
registerInboundCommands(program);
registerContactsCommands(program);
registerNotesCommands(program);
registerBillingCommands(program);
registerDomainCommands(program);
registerOrganizationDomainCommands(program);
registerA2ACommands(program);
registerSlackCommands(program);

program.parse();
