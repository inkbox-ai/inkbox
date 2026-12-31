---
name: send-message
description: Use when the user asks Grok Bot to send a text message, SMS, iMessage, WhatsApp, or Slack message, or to send email from Grok Bot's own Inkbox address. Not for sending from the user's personal email account.
user-invocable: true
---

# Send a message

Messages go out from the connected Inkbox identity, not from the user's personal accounts. If the user wants to send as themselves, say so and use their own account instead.

## Before sending

1. Find the recipient. Use `inkbox_contacts_list` when the user gives a name. If there is more than one match, ask.
2. Choose the channel the user named. If they named none, use the channel of the existing conversation, or ask.
3. Check that the channel is ready with `inkbox_channel_status_get`. Before a first SMS to someone, also call `inkbox_sms_consent_get`.
4. Confirm the recipient, channel, and text, unless the user already gave all three. These tools send right away.

What each channel needs:

- **iMessage on Inkbox shared or organization shared lines (one-to-one):** the person must have connected to this agent first. If they have not, use `inkbox_imessage_onboarding_get` and share the steps.
- **iMessage groups:** use a dedicated or organization shared line. Inkbox shared lines are one-to-one only.
- **iMessage on a dedicated line (Startup or Enterprise):** can message people first, and can start or reply in group chats of up to 20 people.
- **SMS:** a dedicated phone number (Developer plan) and the recipient's opt-in.
- **WhatsApp (Developer plan and up):** on a shared line, the person must connect to this agent first by sending the connect command. If they have not, follow the WhatsApp step in the `set-up-inkbox` skill. The agent can reply in an existing group after another member has posted, but cannot create a WhatsApp group.
- **Slack:** a workspace connected to this identity.

## Send

| Channel | Tool |
|---|---|
| New email | `inkbox_email_send` |
| Reply to or forward an email | `inkbox_email_reply`, `inkbox_email_forward` |
| SMS or MMS | `inkbox_text_send` |
| iMessage | `inkbox_imessage_send` |
| WhatsApp | `inkbox_whatsapp_send` |
| Slack | `inkbox_slack_send` |

To save an email without sending it, use `inkbox_email_draft_save`. To attach a file, use `inkbox_email_attachment_upload` for email or `inkbox_media_stage` for messages.

## After sending

- Report the status the tool returned. An accepted message is not always a delivered one.
- If the outcome is unclear, look at the conversation before trying again, so the person does not get the message twice.
- If a send is blocked, explain the reason and the step that fixes it. Do not switch to another channel to get around a block without asking.

Common blocks:

| The tool reports | What it means | What to do |
|---|---|---|
| Unanswered-message limit reached | The person has not replied to the agent's last messages | Wait for their reply. Do not resend. |
| iMessage connection expired | The person's Inkbox shared connection expired after inactivity | Ask them to connect again with `inkbox_imessage_onboarding_get` |
| No assignment or awaiting inbound | The person has not connected or written first | Share the connection steps; wait for their first message |
| Recipient not opted in | No SMS consent | Share the opt-in link from `inkbox_sms_onboarding_get` |
| Blocked by spam filter | The carrier rejected the SMS text | Tell the user; suggest plainer wording without links or promotions |
| WhatsApp not enabled | The plan does not include WhatsApp | Say which plan is needed; do not retry |
