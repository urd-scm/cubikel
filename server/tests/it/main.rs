//! The backend against a real PostgreSQL: `DATABASE_URL` names it, and each test makes a
//! database of its own there. `URD_BIN` names the folder of a real `urdd`, for reviews.

#![allow(
    clippy::unwrap_used,
    clippy::panic,
    reason = "a test fails by panicking"
)]

mod accounts;
mod forge;
mod landing;
mod live;
mod owners;
mod races;
mod repositories;
mod reviews;
mod urdd;
