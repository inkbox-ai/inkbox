use httpmock::prelude::*;
use inkbox::contacts::types::Contact;
use inkbox::phone::types::{
    PhoneContactRule, PhoneIdentityContactRule, PhoneRuleAction, PhoneRuleMatchType,
};
use inkbox::webhooks::WhatsAppWebhookMessage;
use inkbox::{
    Inkbox, WhatsAppConversation, WhatsAppConversationSummary, WhatsAppMember, WhatsAppMessage,
    WhatsAppReaction,
};
use serde_json::{json, Value};

fn load(raw: &str) -> Value {
    serde_json::from_str(raw).unwrap()
}
fn usernames() -> Value {
    load(include_str!(
        "../../../tests/fixtures/whatsapp-usernames.json"
    ))
}
fn groups() -> Value {
    load(include_str!("../../../tests/fixtures/whatsapp-groups.json"))
}
fn direct() -> Value {
    load(include_str!("../../../tests/fixtures/whatsapp.json"))
}
fn member(phone_number: Option<&str>, username: Option<&str>) -> WhatsAppMember {
    WhatsAppMember {
        phone_number: phone_number.map(str::to_string),
        username: username.map(str::to_string),
    }
}

#[test]
fn sender_mention_and_reaction_usernames_are_typed() {
    let f = usernames();
    let message: WhatsAppMessage = serde_json::from_value(f["message"].clone()).unwrap();
    assert!(message.sender_number.is_none() && !message.is_blocked);
    assert_eq!(message.sender_username.as_deref(), Some("oak_tree"));
    assert_eq!(message.mentions.len(), 2);
    assert_eq!(
        message.mentions[0].username.as_deref(),
        Some("garden.friend")
    );
    assert!(message.mentions[0].phone_number.is_none());
    assert!(message.mentions[1].username.is_none());
    assert_eq!(
        message.mentions[1].phone_number.as_deref(),
        Some("+15555550101")
    );
    assert!(message.reactions[0].remote_number.is_none());
    assert_eq!(
        message.reactions[0].remote_username.as_deref(),
        Some("garden.friend")
    );
    let reaction: WhatsAppReaction = serde_json::from_value(f["reaction"].clone()).unwrap();
    assert_eq!(reaction.remote_username.as_deref(), Some("garden.friend"));

    let webhook: WhatsAppWebhookMessage = serde_json::from_value(f["message"].clone()).unwrap();
    assert_eq!(webhook.sender_username.as_deref(), Some("oak_tree"));
    assert_eq!(
        webhook.mentions[0].username.as_deref(),
        Some("garden.friend")
    );
    assert_eq!(
        webhook.reactions[0].remote_username.as_deref(),
        Some("garden.friend")
    );
}

#[test]
fn responses_without_usernames_keep_defaults() {
    let group = groups();
    for payload in [
        group["message"].clone(),
        group["blocked_inbound_message"].clone(),
        direct()["message"].clone(),
    ] {
        let message: WhatsAppMessage = serde_json::from_value(payload.clone()).unwrap();
        assert!(message.sender_username.is_none());
        let webhook: WhatsAppWebhookMessage = serde_json::from_value(payload).unwrap();
        assert!(webhook.sender_username.is_none());
    }
    let reaction: WhatsAppReaction = serde_json::from_value(group["reaction"].clone()).unwrap();
    assert!(reaction.remote_username.is_none());
    let mut mentioned = group["message"].clone();
    mentioned["mentions"] = json!([{"text":"@123456789","phone_number":null,"is_agent":false}]);
    let message: WhatsAppMessage = serde_json::from_value(mentioned).unwrap();
    assert!(message.mentions[0].username.is_none());
    let conversation: WhatsAppConversation =
        serde_json::from_value(group["conversation"].clone()).unwrap();
    assert!(conversation.members.is_none());
    let summary: WhatsAppConversationSummary =
        serde_json::from_value(group["summary"].clone()).unwrap();
    assert!(summary.conversation.members.is_none());
    let mut explicit = group["conversation"].clone();
    explicit["members"] = Value::Null;
    let conversation: WhatsAppConversation = serde_json::from_value(explicit).unwrap();
    assert!(conversation.members.is_none());
}

#[test]
fn group_members_include_people_without_a_visible_number() {
    let f = usernames();
    let expected = vec![
        member(Some("+15555550101"), None),
        member(None, Some("oak_tree")),
        member(Some("+15555550102"), Some("garden.friend")),
        member(None, None),
    ];
    let conversation: WhatsAppConversation =
        serde_json::from_value(f["conversation"].clone()).unwrap();
    assert_eq!(conversation.members.as_ref(), Some(&expected));
    assert_eq!(conversation.participants, ["+15555550101", "+15555550102"]);
    assert_eq!(conversation.unresolved_participant_count, 2);
    let summary: WhatsAppConversationSummary =
        serde_json::from_value(f["summary"].clone()).unwrap();
    assert_eq!(summary.conversation.members, Some(expected));
}

#[test]
fn contact_whatsapp_usernames_are_separate_from_phones() {
    let f = usernames();
    let contact: Contact = serde_json::from_value(f["contact"].clone()).unwrap();
    assert_eq!(contact.whatsapp_usernames, ["oak_tree"]);
    assert!(contact.phones.is_empty() && contact.emails.is_empty());
    let mut absent = f["contact"].clone();
    absent.as_object_mut().unwrap().remove("whatsapp_usernames");
    let contact: Contact = serde_json::from_value(absent).unwrap();
    assert!(contact.whatsapp_usernames.is_empty());
    let mut null = f["contact"].clone();
    null["whatsapp_usernames"] = Value::Null;
    let contact: Contact = serde_json::from_value(null).unwrap();
    assert!(contact.whatsapp_usernames.is_empty());
}

#[test]
fn username_rules_are_created_and_filtered_with_the_target_unchanged() {
    let f = usernames();
    let handle = f["agent_handle"].as_str().unwrap();
    let path = format!("/api/v1/identities/{handle}/phone-contact-rules");
    let server = MockServer::start();
    let client = Inkbox::builder("synthetic-test-key")
        .base_url(server.base_url())
        .build()
        .unwrap();
    let create = server.mock(|when, then| {
        when.method(POST)
            .path(path.as_str())
            .json_body(f["create_rule"].clone());
        then.status(201).json_body(f["rule"].clone());
    });
    let rule = client
        .phone_identity_contact_rules()
        .create(
            handle,
            PhoneRuleAction::Block,
            f["create_rule"]["match_target"].as_str().unwrap(),
            PhoneRuleMatchType::WhatsappUsername,
        )
        .unwrap();
    create.assert();
    assert_eq!(rule.match_type, PhoneRuleMatchType::WhatsappUsername);
    assert_eq!(rule.match_target, "oak_tree");
    assert!(rule.contact.is_none());

    let list = server.mock(|when, then| {
        when.method(GET)
            .path(path.as_str())
            .query_param("match_type", "whatsapp_username");
        then.status(200).json_body(f["rules"].clone());
    });
    let rules = client
        .phone_identity_contact_rules()
        .list(
            handle,
            None,
            Some(PhoneRuleMatchType::WhatsappUsername),
            None,
            None,
        )
        .unwrap();
    list.assert();
    let match_types: Vec<PhoneRuleMatchType> = rules.iter().map(|rule| rule.match_type).collect();
    assert_eq!(
        match_types,
        [
            PhoneRuleMatchType::ExactNumber,
            PhoneRuleMatchType::WhatsappUsername,
            PhoneRuleMatchType::Unknown,
        ]
    );
    assert_eq!(rules[2].match_target, "example");
    assert_eq!(rules[0].renamed_to, None);
    assert_eq!(rules[1].renamed_to.as_deref(), Some("oak.grove"));
}

#[test]
fn unknown_match_types_decode_and_known_wire_values_are_stable() {
    let f = usernames();
    let future: PhoneIdentityContactRule = serde_json::from_value(f["rules"][2].clone()).unwrap();
    assert_eq!(future.match_type, PhoneRuleMatchType::Unknown);
    let legacy_future: PhoneContactRule =
        serde_json::from_value(f["legacy_future_rule"].clone()).unwrap();
    assert_eq!(legacy_future.match_type, PhoneRuleMatchType::Unknown);
    let legacy: PhoneContactRule = serde_json::from_value(f["legacy_rule"].clone()).unwrap();
    assert_eq!(legacy.match_type, PhoneRuleMatchType::WhatsappUsername);
    assert_eq!(PhoneRuleMatchType::ExactNumber.as_str(), "exact_number");
    assert_eq!(
        PhoneRuleMatchType::WhatsappUsername.as_str(),
        "whatsapp_username"
    );
    assert_eq!(
        serde_json::to_value(PhoneRuleMatchType::WhatsappUsername).unwrap(),
        json!("whatsapp_username")
    );
}
