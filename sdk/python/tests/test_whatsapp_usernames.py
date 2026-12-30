"""WhatsApp usernames on messages, groups, contacts, and phone contact rules."""
import json
from pathlib import Path
from typing import NotRequired, get_type_hints
from unittest.mock import MagicMock

import pytest

import inkbox
from inkbox.contacts.types import Contact
from inkbox.phone.resources.contact_rules import PhoneContactRulesResource
from inkbox.phone.resources.identity_contact_rules import PhoneIdentityContactRulesResource
from inkbox.phone.types import PhoneContactRule, PhoneIdentityContactRule, PhoneRuleMatchType
from inkbox.webhooks import WhatsAppWebhookMention, WhatsAppWebhookMessage, WhatsAppWebhookReaction
from inkbox.whatsapp import (
    WhatsAppConversation,
    WhatsAppConversationSummary,
    WhatsAppMember,
    WhatsAppMessage,
    WhatsAppReaction,
)

ROOT = Path(__file__).parents[3] / "tests/fixtures"
F = json.loads((ROOT / "whatsapp-usernames.json").read_text(encoding="utf-8"))
GROUP = json.loads((ROOT / "whatsapp-groups.json").read_text(encoding="utf-8"))
DIRECT = json.loads((ROOT / "whatsapp.json").read_text(encoding="utf-8"))


def test_message_sender_mention_and_reaction_usernames():
    message = WhatsAppMessage._from_dict(F["message"])
    assert message.sender_number is None and message.sender_username == "oak_tree"
    assert not message.is_blocked
    assert [(m.text, m.phone_number, m.username) for m in message.mentions] == [
        ("@garden.friend", None, "garden.friend"),
        ("@+15555550101", "+15555550101", None),
    ]
    assert message.reactions[0].remote_number is None
    assert message.reactions[0].remote_username == "garden.friend"
    assert WhatsAppReaction._from_dict(F["reaction"]).remote_username == "garden.friend"


def test_responses_without_usernames_keep_defaults():
    for payload in (GROUP["message"], GROUP["blocked_inbound_message"], DIRECT["message"]):
        assert WhatsAppMessage._from_dict(payload).sender_username is None
    assert WhatsAppReaction._from_dict(GROUP["reaction"]).remote_username is None
    mention = {"text": "@123456789", "phone_number": None, "is_agent": False}
    parsed = WhatsAppMessage._from_dict({**GROUP["message"], "mentions": [mention]})
    assert parsed.mentions[0].username is None
    assert WhatsAppConversation._from_dict(GROUP["conversation"]).members is None
    assert WhatsAppConversationSummary._from_dict(GROUP["summary"]).members is None
    assert WhatsAppConversation._from_dict(DIRECT["conversation"]).members is None
    assert WhatsAppConversation._from_dict({**GROUP["conversation"], "members": None}).members is None


@pytest.mark.parametrize("cls, key", [(WhatsAppConversation, "conversation"), (WhatsAppConversationSummary, "summary")])
def test_group_members_include_people_without_a_visible_number(cls, key):
    conversation = cls._from_dict(F[key])
    assert conversation.members == [
        WhatsAppMember(phone_number="+15555550101", username=None),
        WhatsAppMember(phone_number=None, username="oak_tree"),
        WhatsAppMember(phone_number="+15555550102", username="garden.friend"),
        WhatsAppMember(phone_number=None, username=None),
    ]
    assert conversation.participants == ["+15555550101", "+15555550102"]
    assert conversation.unresolved_participant_count == 2
    assert inkbox.WhatsAppMember is WhatsAppMember


def test_contact_whatsapp_usernames_are_separate_from_phones():
    contact = Contact._from_dict(F["contact"])
    assert contact.whatsapp_usernames == ["oak_tree"]
    assert contact.phones == [] and contact.emails == []
    without = {k: v for k, v in F["contact"].items() if k != "whatsapp_usernames"}
    assert Contact._from_dict(without).whatsapp_usernames == []
    assert Contact._from_dict({**F["contact"], "whatsapp_usernames": None}).whatsapp_usernames == []


def test_username_rule_create_sends_target_unchanged():
    http = MagicMock()
    http.post.return_value = F["rule"]
    rule = PhoneIdentityContactRulesResource(http).create(
        F["agent_handle"],
        action="block",
        match_target=F["create_rule"]["match_target"],
        match_type=PhoneRuleMatchType.WHATSAPP_USERNAME,
    )
    http.post.assert_called_once_with(
        f"/identities/{F['agent_handle']}/phone-contact-rules", json=F["create_rule"]
    )
    assert rule.match_type is PhoneRuleMatchType.WHATSAPP_USERNAME
    assert rule.match_target == "oak_tree" and rule.contact is None

    http.post.return_value = F["legacy_rule"]
    legacy = PhoneContactRulesResource(http).create(
        F["legacy_rule"]["phone_number_id"],
        action="block",
        match_target=F["create_rule"]["match_target"],
        match_type="whatsapp_username",
    )
    assert http.post.call_args.kwargs["json"] == F["create_rule"]
    assert legacy.match_type is PhoneRuleMatchType.WHATSAPP_USERNAME


def test_rule_lists_keep_unknown_match_types_as_strings():
    http = MagicMock()
    http.get.return_value = F["rules"]
    rules = PhoneIdentityContactRulesResource(http).list(
        F["agent_handle"], match_type=PhoneRuleMatchType.WHATSAPP_USERNAME
    )
    assert http.get.call_args.kwargs["params"] == {"match_type": "whatsapp_username"}
    assert [rule.match_type for rule in rules] == ["exact_number", "whatsapp_username", "future_match"]
    assert rules[0].match_type is PhoneRuleMatchType.EXACT_NUMBER
    assert rules[1].match_type is PhoneRuleMatchType.WHATSAPP_USERNAME
    assert not isinstance(rules[2].match_type, PhoneRuleMatchType)
    assert rules[2].match_target == "example"
    assert [rule.renamed_to for rule in rules] == [None, "oak.grove", None]

    assert PhoneIdentityContactRule._from_dict(F["rules"][2]).match_type == "future_match"
    assert PhoneContactRule._from_dict(F["legacy_future_rule"]).match_type == "future_match"
    assert PhoneContactRule._from_dict(F["legacy_rule"]).match_type is PhoneRuleMatchType.WHATSAPP_USERNAME


def test_webhook_types_declare_optional_usernames():
    for typed, name in (
        (WhatsAppWebhookMessage, "sender_username"),
        (WhatsAppWebhookMention, "username"),
        (WhatsAppWebhookReaction, "remote_username"),
    ):
        assert get_type_hints(typed, include_extras=True)[name] == NotRequired[str | None]
    assert "members" not in get_type_hints(WhatsAppWebhookMessage)
