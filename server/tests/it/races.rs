//! Calls made at the same moment.

use std::future::Future;

use sqlx::PgPool;
use tokio::task::JoinSet;
use urd_forge::pb::{self, Reason};

use crate::forge::{As, Forge, PASSWORD, reason};

/// Runs them all at once.
async fn together<T: Send + 'static>(
    all: impl IntoIterator<Item = impl Future<Output = T> + Send + 'static>,
) -> Vec<T> {
    all.into_iter().collect::<JoinSet<_>>().join_all().await
}

#[sqlx::test]
async fn one_first_account(pool: PgPool) {
    let forge = Forge::start(pool, "sign_up = 'admins'").await;
    let answers = together((0..8).map(|n| {
        let (client, code) = (forge.client(), forge.code.clone());
        async move {
            let request = pb::SignUpRequest {
                name: format!("n{n}"),
                email: format!("n{n}@example.com"),
                password: PASSWORD.into(),
                code: Some(code),
                ..Default::default()
            };
            client.sign_up(request).await.map(|_| ())
        }
    }))
    .await;
    let (made, refused): (Vec<_>, Vec<_>) = answers.into_iter().partition(Result::is_ok);
    assert_eq!(made.len(), 1);
    for answer in refused {
        assert_eq!(reason(answer), Reason::SignUpClosed);
    }
}

#[sqlx::test]
async fn two_admins_do_not_remove_each_other(pool: PgPool) {
    let forge = Forge::start(pool, "").await;
    let alice = forge.sign_up("alice").await;
    let bob = forge.sign_up("bob").await;
    for _ in 0..10 {
        forge.sql("UPDATE accounts SET admin = true").await;
        together(
            [(alice.clone(), "bob"), (bob.clone(), "alice")].map(|(who, name)| {
                let client = forge.client();
                async move {
                    let request = pb::SetAdminRequest {
                        name: name.into(),
                        ..Default::default()
                    };
                    client
                        .set_admin_with_options(request, who.options())
                        .await
                        .map(|_| ())
                }
            }),
        )
        .await;
        let admins: i64 = sqlx::query_scalar("SELECT count(*) FROM accounts WHERE admin")
            .fetch_one(&forge.pool)
            .await
            .unwrap();
        assert_eq!(admins, 1);
    }
}

#[sqlx::test]
async fn a_link_is_used_by_one(pool: PgPool) {
    let forge = Forge::start(pool, "").await;
    let admin = forge.sign_up("admin").await;
    let request = pb::MakeLinkRequest {
        name: "admin".into(),
        ..Default::default()
    };
    let link = forge
        .client()
        .make_link_with_options(request, admin.options())
        .await
        .unwrap();
    let token = link.into_owned().link.as_option().unwrap().token.clone();
    let answers = together((0..8).map(|n| {
        let (client, token) = (forge.client(), token.clone());
        async move {
            let request = pb::UseLinkRequest {
                token,
                password: format!("{PASSWORD} {n}"),
                ..Default::default()
            };
            client.use_link(request).await.map(|_| ())
        }
    }))
    .await;
    let (used, refused): (Vec<_>, Vec<_>) = answers.into_iter().partition(Result::is_ok);
    assert_eq!(used.len(), 1);
    for answer in refused {
        assert_eq!(reason(answer), Reason::BadLink);
    }
}

#[sqlx::test]
async fn tries_sent_together_are_all_counted(pool: PgPool) {
    let forge = Forge::start(pool, "").await;
    forge.sign_up("alice").await;
    let answers = together((0..30).map(|_| {
        let client = forge.client();
        async move {
            let request = pb::SignInRequest {
                name: "alice".into(),
                password: "not the password".into(),
                ..Default::default()
            };
            let who = As::from("192.0.2.1");
            reason(
                client
                    .sign_in_with_options(request, who.options())
                    .await
                    .map(|_| ()),
            )
        }
    }))
    .await;
    let checked = answers
        .iter()
        .filter(|r| **r == Reason::WrongCredentials)
        .count();
    assert_eq!(checked, 10, "{answers:?}");
}
