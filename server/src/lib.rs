//! The backend of the forge: what a forge knows that Urd doesn't. Its accounts,
//! who owns the repositories, and their reviews.
//!
//! - [`config`]: what the machine's administrator sets, in a file.
//! - [`store`]: the database. Every query of the backend is in it.
//! - [`rules`]: which names, passwords and display names are taken.
//! - [`secret`]: passwords, and the tokens of sessions and links.
//! - [`accounts`]: the service `forge.accounts.v1.Accounts`.
//! - [`owners`]: the service `forge.accounts.v1.Owners`.
//! - [`repositories`]: the service `forge.repositories.v1.Repositories`, and who is let into
//!   the repositories made on the forge.
//! - [`live`]: the service `forge.live.v1.Live`.
//! - [`reviews`]: the service `forge.reviews.v1.Reviews`, and what follows the workspaces.
//! - [`urd`]: the Urd server, as the backend reads it.
//! - [`serve`]: the server.
//!
//! The web part of the forge calls it for a person, with the token of their session, and
//! names the address and the browser the person comes from in two headers
//! ([`accounts::ADDRESS_HEADER`], [`accounts::AGENT_HEADER`]). They are believed: only the
//! web part should reach the backend, which listens on the loopback unless told otherwise.

pub mod accounts;
mod comments;
pub mod config;
mod landing;
pub mod live;
pub mod owners;
mod pictures;
pub mod repositories;
pub mod reviews;
pub mod rules;
pub mod secret;
pub mod serve;
pub mod store;
pub mod urd;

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
    pub use forge::live::v1 as live;
    pub use forge::repositories::v1 as repositories;
    pub use forge::reviews::v1 as reviews;
}
