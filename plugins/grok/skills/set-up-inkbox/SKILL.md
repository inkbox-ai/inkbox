---
name: set-up-inkbox
description: Use when the user wants to give Grok Bot its own agent email address, phone number, texting, iMessage, WhatsApp, or Slack, asks what Inkbox can do, or asks which Inkbox channels are ready or why one is not working.
user-invocable: true
---

# Set up Inkbox

1. Call `inkbox_identity_get`. If the Inkbox tools are unavailable, ask the user to connect Inkbox and sign in, then stop.
2. Call `inkbox_channel_status_get`. Check each channel separately: a working mailbox does not mean texting, iMessage, or WhatsApp is ready.
3. Tell the user the identity's email address, its phone number if it has one, and which channels are ready.
4. For a channel the user wants that is not ready, get the current instructions:
   - **iMessage (shared number or Inkbox shared number):** call `inkbox_imessage_onboarding_get`. If it says the connection instructions need to be set up or refreshed, call `inkbox_imessage_onboarding_setup` once, then read again. Each person connects their own phone by sending the prefilled message. Until they do, the agent cannot message them. If an Inkbox shared connection expires, the person repeats this step.
   - **SMS:** needs a dedicated phone number on the identity. `inkbox_sms_onboarding_get` returns the link a recipient uses to opt in. Without a number, point the user to the [Inkbox Console](https://inkbox.ai/console).
   - **WhatsApp:** call `inkbox_whatsapp_onboarding_get`. It returns a link and QR code only when the agent has a dedicated WhatsApp number. If there is no link, call `inkbox_whatsapp_onboarding_setup` once and show the router number, connect command, link, and QR code it returns. Each person connects by sending the prefilled message from their own phone. Stop only if setup says WhatsApp is not enabled; say so and do not retry.
   - **Slack:** `inkbox_slack_connections_list` shows connected workspaces. Connect a new one in the Console.
   - **Calls:** use the `phone-calls` skill.
5. Show links, numbers, and connect commands exactly as returned. They can change, so do not reuse old ones.
6. Offer one test message. Send it only after the user confirms the recipient and the text.

## What each plan includes

- **Free:** agent email, Inkbox shared iMessage, a one-time allowance of call minutes over shared iMessage, and A2A.
- **Developer:** adds a dedicated phone number for calls and SMS, and shared WhatsApp.
- **Startup:** includes one iMessage number. Dedicate it to one agent or share it among your agents. Each person can text one of your agents per number.

When a channel needs a different plan, say which plan and point the user to [pricing](https://inkbox.ai/pricing). Do not promise a channel the current plan does not include.

Connecting Inkbox does not start inbox monitoring. If the user wants automatic replies to incoming messages, use the `auto-reply-routine` skill. If they want recurring checks instead, agree on the schedule, the channels, and whether replies are allowed before creating anything.
