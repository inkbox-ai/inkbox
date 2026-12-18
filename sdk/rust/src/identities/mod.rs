//! The Inkbox **identities** domain: agent identities and their linked
//! channels (mailbox, phone number, tunnel).
//!
//! Ported from `inkbox/identities/` in the Python SDK. The wire shape (JSON
//! field names, enum string values, request bodies, query params, paths)
//! matches the Python source exactly.
//!
//! Mailbox and tunnel are provisioned atomically by
//! [`resources::IdentitiesResource::create`];
//! [`resources::IdentitiesResource::create_tunnel`] adds a tunnel to an
//! identity that has none. The per-identity facade with convenience methods lives at
//! [`crate::agent_identity::AgentIdentity`].

pub mod directional;
pub mod exceptions;
pub mod hosting;
pub mod resources;
pub mod types;
pub use directional::*;
pub use hosting::{
    ExecutionGrant, ExecutionMode, ExecutionOperation, HostingConfiguration, HostingDeliveries,
    HostingDelivery, HostingExecution, HostingExecutionPage, HostingExecutionTool, HostingPort,
    HostingPortSetting, HostingPorts, HostingPortsUpdate, HostingQuotaBlocker, HostingUpdate,
};

// Re-export the public types.
pub use types::{
    AgentIdentityData, AgentIdentitySummary, IdentityMailbox, IdentityMailboxCreateOptions,
    IdentityPhoneNumber, IdentityPhoneNumberCreateOptions, IdentityTunnelCreateOptions, Unset,
    UrlManagement, VaultSecretIds,
};

// Re-export the domain exceptions.
pub use exceptions::{map_identity_conflict_error, BlockingNamespace, HandleUnavailableError};

// Re-export the resource.
pub use resources::IdentitiesResource;
