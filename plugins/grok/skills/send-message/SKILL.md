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

SMS needs a dedicated phone number on a paid Developer plan. Shared iMessage on the Free plan can message people who have already connected. WhatsApp needs a paid plan, and the recipient usually has to write first.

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
- If a send is blocked, explain the reason and the step that fixes it. Do not switch to another channel without asking.
- If the outcome is unclear, look at the conversation before trying again, so the person does not get the message twice.
