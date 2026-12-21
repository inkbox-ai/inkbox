---
name: build-with-inkbox
description: Use when the user is building an app, Grok Bot, or other AI agent that needs its own email address, phone number, SMS, voice calls, iMessage, WhatsApp, A2A, encrypted credential storage (Vault), a sandbox computer, or a public URL (tunnel).
user-invocable: true
---

# Build with Inkbox

This skill is for code the user is writing. To send or read messages in this conversation, use the Inkbox tools instead.

1. Look at the project first and match its language. Inkbox has SDKs for Python (`inkbox`), TypeScript (`@inkbox/sdk`), and Rust (`inkbox`), a CLI (`@inkbox/cli`), and a REST API.
2. Read the current page for the feature before writing code. Do not guess method names.

| The user needs | Read |
|---|---|
| A first API call | https://inkbox.ai/docs/get-started/quickstart.md |
| An agent that signs itself up | https://inkbox.ai/docs/get-started/agent-signup.md |
| Agent identities | https://inkbox.ai/docs/capabilities/identities.md |
| Email | https://inkbox.ai/docs/capabilities/email.md |
| Phone numbers, calls, and texts | https://inkbox.ai/docs/capabilities/phone.md |
| iMessage | https://inkbox.ai/docs/capabilities/imessage.md |
| WhatsApp | https://inkbox.ai/docs/capabilities/whatsapp.md |
| Agent2Agent (A2A) | https://inkbox.ai/docs/capabilities/a2a.md |
| Encrypted credentials (Vault) | https://inkbox.ai/docs/capabilities/vault.md |
| Sandbox computers | https://inkbox.ai/docs/capabilities/computers.md |
| A public URL for local code (tunnels) | https://inkbox.ai/docs/capabilities/tunnels.md |
| Incoming events | https://inkbox.ai/docs/webhooks.md |

3. Keep API keys in environment variables or the project's secret store. Never print, log, or commit them.
4. Ask before creating a phone number, changing incoming routing, or sending test messages. These affect the user's account or reach real people. Dedicated phone numbers, SMS, and WhatsApp need the Developer plan; dedicated iMessage numbers need the Startup plan.
5. Verify webhook signatures against the raw request body.

Vault is available through the SDKs and CLI, not through this plugin's connected tools.
