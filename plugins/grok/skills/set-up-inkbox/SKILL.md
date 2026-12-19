---
name: set-up-inkbox
description: Use when the user wants to give Grok Bot its own agent email address, phone number, texting, or iMessage, or asks which Inkbox channels are ready or why one is not working.
user-invocable: true
---

# Set up Inkbox

1. Call `inkbox_identity_get`. If the Inkbox tools are unavailable, ask the user to connect Inkbox and sign in, then stop.
2. Call `inkbox_channel_status_get`. Check each channel separately: a working mailbox does not mean texting or iMessage is ready.
3. Tell the user the identity's email address and phone number, if it has one, and which channels are ready.
4. For a channel the user wants that is not ready, get the current instructions:
   - SMS: `inkbox_sms_onboarding_get` returns the link a recipient uses to opt in. Without a phone number on the identity, point the user to the [Inkbox Console](https://inkbox.ai/console). Dedicated phone numbers and SMS need a paid Developer plan. The Free plan includes email and shared iMessage, not a dedicated number.
   - iMessage: `inkbox_imessage_onboarding_get` returns the connection steps.
   - WhatsApp: `inkbox_whatsapp_onboarding_get` returns the message link, when WhatsApp is enabled for the identity. WhatsApp needs a paid plan.
   - Slack: `inkbox_slack_connections_list` shows connected workspaces. Connect a new one in the Console.
5. Show links, numbers, and connect commands exactly as returned. They can change, so do not reuse old ones.
6. Offer one test message. Send it only after the user confirms the recipient and the text.

Connecting Inkbox does not start inbox monitoring. If the user wants automatic replies to incoming messages, use the `auto-reply-routine` skill. If they want recurring checks instead, agree on the schedule, the channels, and whether replies are allowed before creating anything.
