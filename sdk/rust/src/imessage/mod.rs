//! Inkbox iMessage messaging and dedicated line management.
//!
//! Messages and conversations are identity-scoped. One-to-one conversations may
//! carry assignment state; groups use the agent's own line or a shared line
//! belonging to its organization.
//! Organization-owned dedicated lines are listed and claimed through
//! [`IMessagesResource`].

pub mod resources;
pub mod types;

pub use resources::{IMessageContactRulesResource, IMessageRecipients, IMessagesResource};
pub use types::{
    ContactRuleStatus, IMessage, IMessageAssignment, IMessageAssignmentStatus, IMessageContactRule,
    IMessageConversation, IMessageConversationSummary, IMessageDeliveryStatus,
    IMessageGroupConnection, IMessageGroupCreationStatus, IMessageMarkReadResult,
    IMessageMediaItem, IMessageMediaUpload, IMessageMessageReaction, IMessageNumber,
    IMessageNumberStatus, IMessageReaction, IMessageReactionType, IMessageRecipient,
    IMessageRuleAction, IMessageRuleMatchType, IMessageSendStyle, IMessageService, IMessageThread,
    IMessageThreadListOptions, IMessageTriageNumber, IdentityIMessageNumber, ThreadedIMessage,
    WithIMessageThread,
};
