//! Who reads a repository is told when something changes in it.

use std::time::Duration;

use sqlx::PgPool;
use urd_forge::pb::{Reason, live};

use crate::forge::{As, Forge, reason};
use crate::reviews::{begin_threads, on_line};

/// Waits for what comes after `seen` in `mono`.
async fn after(forge: &Forge, seen: u64) -> u64 {
    let request = live::ChangedRequest {
        repository: "mono".into(),
        seen,
        ..Default::default()
    };
    forge
        .live()
        .changed(request)
        .await
        .unwrap()
        .into_owned()
        .now
}

#[sqlx::test]
async fn a_change_is_told_to_who_waits(pool: PgPool) {
    let (_urdd, forge, _alice, bob, _work) = begin_threads(pool.clone()).await;
    let first = after(&forge, 0).await;
    assert_ne!(first, 0);

    let waiting = after(&forge, first);
    tokio::pin!(waiting);
    let quiet = tokio::time::timeout(Duration::from_millis(300), &mut waiting).await;
    assert!(quiet.is_err(), "nothing changed");
    let said = forge
        .reviews()
        .comment_with_options(on_line("Why?", None), bob.options())
        .await;
    said.unwrap();
    let second = waiting.await;
    assert!(second > first);

    // One made by another process, heard even between two calls.
    sqlx::query("UPDATE reviews SET title = 'Another'")
        .execute(&pool)
        .await
        .unwrap();
    assert!(after(&forge, second).await > second);

    // Another repository's is not one of this.
    let now = after(&forge, 0).await;
    forge.store.announce("other").await.unwrap();
    let other = tokio::time::timeout(Duration::from_millis(300), after(&forge, now)).await;
    assert!(other.is_err());
}

#[sqlx::test]
async fn waiting_does_not_keep_the_forge_from_stopping(pool: PgPool) {
    let (_urdd, forge, _alice, _bob, _work) = begin_threads(pool).await;
    let now = after(&forge, 0).await;
    let client = forge.live();
    let waiting = tokio::spawn(async move {
        let request = live::ChangedRequest {
            repository: "mono".into(),
            seen: now,
            ..Default::default()
        };
        client
            .changed(request)
            .await
            .map(|answer| answer.into_owned().now)
    });
    tokio::time::sleep(Duration::from_millis(200)).await;
    tokio::time::timeout(Duration::from_secs(5), forge.stop())
        .await
        .expect("it stops at once");
    assert_eq!(waiting.await.unwrap().unwrap(), now);
}

#[sqlx::test]
async fn a_repository_that_is_not_shown_tells_nothing(pool: PgPool) {
    let (_urdd, forge, ..) = begin_threads(pool).await;
    let request = live::ChangedRequest {
        repository: "secret".into(),
        ..Default::default()
    };
    let answer = forge
        .live()
        .changed_with_options(request, As::default().options())
        .await;
    assert_eq!(reason(answer), Reason::NoRepository);
}
