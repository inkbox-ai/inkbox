//! Retained literal and positional contracts, plus current identity update calls.

use inkbox::{
    contacts::*,
    identities::*,
    imessage::types::{IMessageContactRule, IMessageRuleAction, IMessageRuleMatchType},
    mail::types::*,
    phone::types::{
        PhoneContactRule, PhoneIdentityContactRule, PhoneRuleAction, PhoneRuleMatchType,
    },
    Inkbox,
};
use uuid::Uuid;

#[test]
fn personal_line_roles_preserve_existing_struct_literals() {
    use inkbox::imessage::types::{IMessageNumber, IMessageNumberStatus, IdentityIMessageNumber};

    let line = IMessageNumber {
        id: Uuid::nil(),
        number: "+15555550123".into(),
        r#type: "dedicated_outbound".into(),
        status: IMessageNumberStatus::Active,
        agent_identity_id: None,
        agent_handle: None,
    };
    let attached = IdentityIMessageNumber {
        id: line.id,
        number: line.number.clone(),
        r#type: line.r#type.clone(),
    };
    assert_eq!(line.line_role(), "personal");
    assert_eq!(attached.line_role(), "personal");
    let mut response = serde_json::to_value(&line).unwrap();
    response["line_role"] = serde_json::json!("personal");
    let parsed: IMessageNumber = serde_json::from_value(response).unwrap();
    assert_eq!(parsed.r#type, "dedicated_outbound");
}

#[test]
fn legacy_slack_literals_remain_constructible() {
    let id = Uuid::nil();
    let connection = inkbox::SlackConnection {
        id,
        identity_id: id,
        workspace_id: "TEXAMPLE".into(),
        workspace_name: "Example".into(),
        bot_user_id: "UBOT".into(),
        status: inkbox::SlackConnectionStatus::Connected,
        scopes: vec![],
        created_at: String::new(),
    };
    let message = inkbox::SlackArchivedMessage {
        id,
        connection_id: connection.id,
        conversation_id: "CEXAMPLE".into(),
        message_ts: "1700000000.000001".into(),
        thread_ts: None,
        user_id: None,
        text: "Example".into(),
        files: vec![],
        mentioned: false,
        source: inkbox::SlackArchiveSource::Event,
        captured_at: String::new(),
    };
    let page = inkbox::SlackArchiveMessagesResponse {
        messages: vec![message],
        next_cursor: None,
        source: "archive".into(),
        page_boundary: None,
    };
    let options = inkbox::SlackArchiveMessagesOptions {
        latest_per_conversation: None,
        conversation_id: None,
        thread_ts: None,
        before_ts: None,
        after_ts: None,
        cursor: None,
        limit: None,
    };
    assert_eq!(page.messages[0].connection_id, connection.id);
    assert!(options.limit.is_none());
}

#[test]
fn response_literals_include_current_required_fields() {
    let id = Uuid::nil();
    let mailbox = IdentityMailbox {
        signature_html: None,
        signature_text: None,
        signature_enabled: false,
        id,
        email_address: "x@example.com".into(),
        filter_mode: FilterMode::Whitelist,
        created_at: String::new(),
        updated_at: String::new(),
        sending_domain: "example.com".into(),
        agent_identity_id: None,
        filter_mode_change_notice: None,
    };
    let phone_number = IdentityPhoneNumber {
        id,
        number: "+15555550123".into(),
        r#type: "local".into(),
        status: "active".into(),
        sms_status: inkbox::phone::types::SmsStatus::Ready,
        incoming_call_action: "auto_reject".into(),
        client_websocket_url: None,
        incoming_call_webhook_url: None,
        forwarding_target_type: None,
        forwarding_phone_number: None,
        forwarding_sip_uri: None,
        filter_mode: FilterMode::Whitelist,
        created_at: String::new(),
        updated_at: String::new(),
        sms_error_code: None,
        sms_error_detail: None,
        sms_ready_at: None,
        state: None,
        country: "US".into(),
        activation: None,
        sender_id: None,
        sender_status: None,
        sms_resumes_at: None,
        agent_identity_id: None,
        filter_mode_change_notice: None,
    };
    let summary = AgentIdentitySummary {
        id,
        organization_id: "org_example".into(),
        agent_handle: "example".into(),
        display_name: None,
        description: None,
        email_address: None,
        created_at: String::new(),
        updated_at: String::new(),
        imessage_enabled: false,
        whatsapp_configured: false,
        contact_sharing_enabled: true,
        url_management: UrlManagement::Agent,
        imessage_filter_mode: FilterMode::Whitelist,
        mail_filter_mode: FilterMode::Whitelist,
        phone_filter_mode: FilterMode::Whitelist,
        signing_key_configured: false,
        signing_key_created_at: None,
        mailbox: Some(mailbox),
        phone_number: Some(phone_number),
        imessage_number: None,
        tunnel: None,
    };
    let _ = AgentIdentityData { summary };
    let _ = MailContactRule {
        id,
        mailbox_id: id,
        action: MailRuleAction::Allow,
        match_type: MailRuleMatchType::ExactEmail,
        match_target: "x@example.com".into(),
        status: ContactRuleStatus::Active,
        created_at: String::new(),
        updated_at: String::new(),
    };
    let _ = MailIdentityContactRule {
        contact: None,
        id,
        agent_identity_id: id,
        action: MailRuleAction::Allow,
        match_type: MailRuleMatchType::ExactEmail,
        match_target: "x@example.com".into(),
        status: ContactRuleStatus::Active,
        created_at: String::new(),
        updated_at: String::new(),
    };
    let _ = PhoneContactRule {
        id,
        phone_number_id: id,
        action: PhoneRuleAction::Allow,
        match_type: PhoneRuleMatchType::ExactNumber,
        match_target: "+15555550123".into(),
        status: inkbox::phone::types::ContactRuleStatus::Active,
        created_at: String::new(),
        updated_at: String::new(),
    };
    let _ = PhoneIdentityContactRule {
        contact: None,
        id,
        agent_identity_id: id,
        action: PhoneRuleAction::Allow,
        match_type: PhoneRuleMatchType::ExactNumber,
        match_target: "+15555550123".into(),
        status: inkbox::phone::types::ContactRuleStatus::Active,
        created_at: String::new(),
        updated_at: String::new(),
    };
    let _ = IMessageContactRule {
        contact: None,
        id,
        agent_identity_id: id,
        action: IMessageRuleAction::Allow,
        match_type: IMessageRuleMatchType::ExactNumber,
        match_target: "+15555550123".into(),
        status: inkbox::imessage::types::ContactRuleStatus::Active,
        created_at: String::new(),
        updated_at: String::new(),
    };
    let channel = ContactChannelAccess {
        visible: true,
        contactable: vec![],
    };
    let _ = ContactAccessSettings {
        email: channel.clone(),
        phone: channel,
        profile: true,
        memories: false,
    };
    let group = ContactChannelAccessUpdate {
        visible: None,
        contactable: Some(vec![]),
    };
    let _ = UpdateContactAccess {
        email: Some(group.clone()),
        phone: None,
        profile: None,
        memories: None,
    };
    let _ = ContactCreatePermissions {
        identity_id: id,
        emails: None,
        phones: None,
        profile: None,
        memories: None,
        email: Some(group),
        phone: None,
    };
    let _ = ContactAddressPermission {
        kind: ContactAddressKind::Email,
        value: "x@example.com".into(),
        label: None,
        action: ContactDecision::Allow,
        allowed: true,
    };
    let _ = ContactAddressUpdate {
        kind: ContactAddressKind::Email,
        value: "x@example.com".into(),
        action: ContactDecision::Allow,
        expected_action: ContactDecision::Inherit,
    };
    let _ = ContactPermissions {
        emails: Default::default(),
        phones: Default::default(),
        profile: true,
        memories: false,
    };
    let _ = inkbox::http::BinaryResponse {
        bytes: vec![],
        filename: None,
        content_type: None,
    };
    let _ = inkbox::InkboxError::DuplicateContactRule {
        status_code: 409,
        existing_rule_id: id,
        detail: Box::new(serde_json::Value::Null),
        agent_support: None,
    };
}

#[test]
fn sms_sender_literals_remain_constructible() {
    use inkbox::phone::types::{SmsOptIn, SmsOptInSource, SmsOptInStatus};

    let _ = SmsOptIn {
        id: Uuid::nil(),
        organization_id: "org_example".into(),
        receiver_number: "+15555550123".into(),
        status: SmsOptInStatus::OptedIn,
        source: SmsOptInSource::Api,
        opted_in_at: None,
        opted_out_at: None,
        created_at: String::new(),
        updated_at: String::new(),
        sender_id: None,
    };
    let before_senders = IdentityPhoneNumberCreateOptions {
        r#type: "local".into(),
        state: None,
        incoming_call_action: "auto_reject".into(),
        client_websocket_url: None,
        incoming_call_webhook_url: None,
        forwarding_target_type: None,
        forwarding_phone_number: None,
        forwarding_sip_uri: None,
        country: None,
        area_code: None,
        ..Default::default()
    };
    assert!(before_senders.sender_id.is_none());
    let on_sender = IdentityPhoneNumberCreateOptions {
        sender_id: Some(inkbox::phone::SHARED_SENDER_ID.into()),
        ..Default::default()
    };
    assert_eq!(on_sender.sender_id.as_deref(), Some("inkbox"));
}

#[allow(dead_code, deprecated)]
fn legacy_positional_calls(client: &Inkbox, agent: &inkbox::AgentIdentity) -> inkbox::Result<()> {
    let mail = client.mail_contact_rules();
    mail.create(
        "x@example.com",
        MailRuleAction::Allow,
        MailRuleMatchType::ExactEmail,
        "y@example.com",
    )?;
    mail.update("x@example.com", "rule", MailRuleAction::Block)?;
    mail.list("x@example.com", None, None, None, None)?;
    mail.list_all(None, None, None, None, None)?;
    mail.get("x@example.com", "rule")?;
    let phone = client.phone_contact_rules();
    phone.create(
        "number",
        PhoneRuleAction::Allow,
        "+15555550123",
        PhoneRuleMatchType::ExactNumber,
    )?;
    phone.update("number", "rule", PhoneRuleAction::Block)?;
    phone.list("number", None, None, None, None)?;
    phone.list_all(None, None, None, None, None)?;
    phone.get("number", "rule")?;
    client.mail_identity_contact_rules().create(
        "agent",
        MailRuleAction::Allow,
        MailRuleMatchType::ExactEmail,
        "x@example.com",
    )?;
    client.phone_identity_contact_rules().create(
        "agent",
        PhoneRuleAction::Allow,
        "+15555550123",
        PhoneRuleMatchType::ExactNumber,
    )?;
    client.imessage_contact_rules().create(
        "agent",
        IMessageRuleAction::Allow,
        "+15555550123",
        IMessageRuleMatchType::ExactNumber,
    )?;
    agent.list_mail_contact_rules(None, None, None, None)?;
    agent.list_phone_contact_rules(None, None, None, None)?;
    client
        .identities()
        .update("agent", Unset::Omit, Unset::Omit, None, None, None, None)?;
    client.contacts().access().get("agent", "contact")?;
    client
        .contacts()
        .access()
        .update("agent", "contact", &UpdateContactAccess::default())?;
    Ok(())
}

#[allow(dead_code)]
fn legacy_slack_method_signatures(client: &Inkbox, id: Uuid) -> inkbox::Result<()> {
    let slack = client.slack();
    let _: inkbox::SlackConnectionsResponse = slack.list_connections(id)?;
    let _: inkbox::SlackConnection = slack.disconnect(id)?;
    let _: inkbox::SlackArchiveMessagesResponse =
        slack.list_archived_messages(id, &inkbox::SlackArchiveMessagesOptions::default())?;
    let _: inkbox::SlackArchiveMessagesResponse = slack.search_archived_messages(
        id,
        "example",
        &inkbox::SlackArchiveSearchOptions::default(),
    )?;
    let _: inkbox::SlackArchiveMessagesResponse =
        slack.search_messages("example", &inkbox::SlackSearchMessagesOptions::default())?;
    Ok(())
}
