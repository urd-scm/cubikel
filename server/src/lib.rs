//! The backend of the forge: what a forge knows that Urd doesn't. For now its accounts
//! and who owns the repositories.
//!
//! - [`config`]: what the machine's administrator sets, in a file.
//! - [`store`]: the database. Every query of the backend is in it.
//! - [`rules`]: which names, passwords and display names are taken.
//! - [`secret`]: passwords, and the tokens of sessions and links.
//! - [`accounts`]: the service `forge.accounts.v1.Accounts`.
//! - [`owners`]: the service `forge.accounts.v1.Owners`.
//! - [`serve`]: the server.
//!
//! The web part of the forge calls it for a person, with the token of their session, and
//! names the address and the browser the person comes from in two headers
//! ([`accounts::ADDRESS_HEADER`], [`accounts::AGENT_HEADER`]). They are believed: only the
//! web part should reach the backend, which listens on the loopback unless told otherwise.

pub mod accounts;
pub mod config;
pub mod owners;
pub mod rules;
pub mod secret;
pub mod serve;
pub mod store;

/// The services and their messages, generated from `proto/`.
#[allow(
    missing_docs,
    unreachable_pub,
    clippy::all,
    clippy::pedantic,
    reason = "generated"
)]
pub mod pb {
    connectrpc::include_generated!("_forge.rs");
    pub use forge::accounts::v1::*;
}
