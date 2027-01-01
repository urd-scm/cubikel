//! The server: the services, and `/healthz`, which says whether the database answers.

use std::future::Future;
use std::time::Duration;

use axum::Router;
use axum::extract::State;
use axum::http::StatusCode;
use axum::routing::get;
use connectrpc::ConnectRpcService;
use tokio::net::TcpListener;

use crate::accounts::Accounts;
use crate::owners::Owners;
use crate::pb;
use crate::repositories::Repositories;
use crate::reviews::Reviews;
use crate::store::Store;

/// How often what no longer counts is deleted.
const CLEAN_EVERY: Duration = Duration::from_hours(1);

/// The router of the services.
pub fn router(store: Store, accounts: Accounts) -> Router {
    let owners = pb::OwnersServer::new(Owners::new(&accounts));
    let reviews = pb::reviews::ReviewsServer::new(Reviews::new(&accounts));
    let repositories = pb::repositories::RepositoriesServer::new(Repositories::new(&accounts));
    Router::new()
        .route("/healthz", get(health))
        .route_service(
            "/forge.accounts.v1.Owners/{method}",
            ConnectRpcService::new(owners),
        )
        .route_service(
            "/forge.repositories.v1.Repositories/{method}",
            ConnectRpcService::new(repositories),
        )
        .route_service(
            "/forge.reviews.v1.Reviews/{method}",
            ConnectRpcService::new(reviews),
        )
        .with_state(store)
        .fallback_service(ConnectRpcService::new(pb::AccountsServer::new(accounts)))
}

async fn health(State(store): State<Store>) -> (StatusCode, &'static str) {
    if store.is_up().await {
        (StatusCode::OK, "ok\n")
    } else {
        (
            StatusCode::SERVICE_UNAVAILABLE,
            "the database does not answer\n",
        )
    }
}

/// Serves until `stop`, then answers the calls under way.
///
/// # Errors
///
/// If the listener fails.
pub async fn serve(
    listener: TcpListener,
    store: Store,
    accounts: Accounts,
    stop: impl Future<Output = ()> + Send + 'static,
) -> std::io::Result<()> {
    let cleaned = store.clone();
    let cleaning = tokio::spawn(async move {
        let mut every = tokio::time::interval(CLEAN_EVERY);
        loop {
            every.tick().await;
            if let Err(why) = cleaned.clean().await {
                tracing::warn!("what no longer counts is not deleted: {why}");
            }
        }
    });
    let following = tokio::spawn(Reviews::new(&accounts).follow());
    let rights = tokio::spawn(Repositories::new(&accounts).keep_rights());
    let served = axum::serve(listener, router(store, accounts))
        .with_graceful_shutdown(stop)
        .await;
    cleaning.abort();
    following.abort();
    rights.abort();
    served
}
