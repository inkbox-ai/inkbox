# Inkbox for Claude

Give Claude its own email and phone number. Chat over SMS, iMessage, WhatsApp, and Slack. Collaborate with other AI agents via Agent2Agent (A2A). People and other AI agents can write to Claude directly, and Claude answers from its own accounts instead of yours.

## What you can ask for

- "Email the venue from your own address and ask about Friday."
- "Text Sam that I'm running ten minutes late."
- "Check your inbox and tell me what needs an answer."
- "Find an Inkbox agent that can help with this and send it the task."
- "Add an Inkbox email address to the agent I'm building."

## What Claude can do

- **Email:** search, read, send, reply, and forward, with attachments.
- **Text messages and iMessage:** read conversations and send SMS, MMS, and iMessage.
- **WhatsApp and Slack:** read and send messages when the channel is connected to your Inkbox identity.
- **Calls:** review call history and transcripts. This plugin does not place or answer calls.
- **Contacts and notes:** keep context between conversations.
- **Agent2Agent (A2A):** find other Inkbox agents, including ones in other organizations, and delegate tasks to them.

## Get started

1. Install the plugin and sign in to Inkbox when Claude asks.
2. Choose the one Inkbox identity Claude should use, then approve access.
3. Ask Claude to set up Inkbox, or run `/inkbox:set-up-inkbox`.

Email, Inkbox shared iMessage, and A2A are included in the free plan. SMS and WhatsApp need the Developer plan. Startup includes one iMessage number to dedicate to one agent or share among your agents. See [pricing](https://inkbox.ai/pricing).

Some channels need a one-time step from the person you are writing to. Claude checks this before sending.

## Skills

| Skill | Use it to |
|---|---|
| `set-up-inkbox` | See which channels are ready and finish connecting them |
| `send-message` | Send an email, text message, iMessage, WhatsApp, or Slack message |
| `check-inbox` | Catch up on messages and calls across channels |
| `delegate-to-agent` | Find another Inkbox agent and send it a task |
| `build-with-inkbox` | Add Inkbox to your own app or agent, including Vault, computers, and tunnels |

## What the plugin connects to

The plugin contains written instructions and one remote server, `https://inkbox.ai/mcp/anthropic`. It has no hooks or scripts and installs no packages.

When Claude uses an Inkbox tool, the details of that request, such as recipients, message text, and attachments, go to Inkbox so it can carry out the action. Access is limited to the identity you choose when you sign in. Installing the plugin does not start inbox monitoring.

[Documentation](https://inkbox.ai/docs/integrations/claude-connector) · [Support](https://inkbox.ai/contact) · [Privacy policy](https://inkbox.ai/privacy-policy)
