//! The backend against a real PostgreSQL: `DATABASE_URL` names it, and each test makes a
//! database of its own there.

#![allow(
    clippy::unwrap_used,
    clippy::panic,
    reason = "a test fails by panicking"
)]

mod accounts;
mod forge;
mod owners;
mod races;
