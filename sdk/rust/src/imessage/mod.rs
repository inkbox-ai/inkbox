//! Inkbox iMessage messaging, number management and connection search.
//!
//! Messages and conversations are identity-scoped. One-to-one conversations may
//! carry assignment state; groups use the agent's own line or a shared line
//! belonging to its organization.
//! Numbers your organization owns are listed and claimed through
//! [`IMessagesResource`].

pub mod resources;
pub mod types;

pub use resources::{IMessageContactRulesResource, IMessageRecipients, IMessagesResource};
pub use types::{
    ContactRuleStatus, IMessage, IMessageAddedLines, IMessageAgentConnectionCount,
    IMessageAssignment, IMessageAssignmentStatus, IMessageConnection, IMessageConnectionCounts,
    IMessageConnectionPage, IMessageConnectionSearchOptions, IMessageContactRule,
    IMessageConversation, IMessageConversationSummary, IMessageDeliveryStatus,
    IMessageGroupConnection, IMessageGroupCreationStatus, IMessageInkboxShared, IMessageLine,
    IMessageLineList, IMessageMarkReadResult, IMessageMediaItem, IMessageMediaUpload,
    IMessageMessageReaction, IMessageNumber, IMessageNumberStatus, IMessageReaction,
    IMessageReactionType, IMessageRecipient, IMessageRuleAction, IMessageRuleMatchType,
    IMessageSendStyle, IMessageService, IMessageThread, IMessageThreadListOptions,
    IMessageTriageNumber, IdentityIMessageNumber, ThreadedIMessage, WithIMessageThread,
};
