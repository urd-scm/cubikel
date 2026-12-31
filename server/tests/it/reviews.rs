//! Reviews, over a real Urd server.

use std::time::Duration;

use sqlx::PgPool;
use urd_forge::pb::reviews::{self as pb, State};
use urd_forge::pb::{MakeOrganizationRequest, Reason, SignUpRequest};

use crate::forge::{As, Forge, PASSWORD, reason};
use crate::urdd::{Urdd, Work};

macro_rules! call {
    ($forge:expr, $method:ident, $who:expr, $request:expr) => {
        $forge
            .reviews()
            .$method($request, $who.options())
            .await
            .map(|answer| answer.into_owned())
    };
}

fn ask(workspace: &str) -> pb::AskRequest {
    pb::AskRequest {
        repository: "mono".into(),
        workspace: workspace.into(),
        title: "  Retry uploads ".into(),
        message: "Why\n".into(),
        ..Default::default()
    }
}

async fn show(forge: &Forge, who: &As, number: u32) -> pb::ShowResponse {
    let request = pb::ShowRequest {
        repository: "mono".into(),
        number,
        ..Default::default()
    };
    call!(forge, show_with_options, who, request).unwrap()
}

async fn list(forge: &Forge, state: State, below: u32, limit: u32) -> pb::ListResponse {
    let request = pb::ListRequest {
        repository: "mono".into(),
        state: state.into(),
        below,
        limit,
        ..Default::default()
    };
    call!(forge, list_with_options, As::default(), request).unwrap()
}

fn close(number: u32) -> pb::CloseRequest {
    pb::CloseRequest {
        repository: "mono".into(),
        number,
        ..Default::default()
    }
}

/// Waits until the review is as `is` says: moves are followed, not asked for.
async fn until(
    forge: &Forge,
    number: u32,
    is: impl Fn(&pb::ShowResponse) -> bool,
) -> pb::ShowResponse {
    for _ in 0..400 {
        let shown = show(forge, &As::default(), number).await;
        if is(&shown) {
            return shown;
        }
        tokio::time::sleep(Duration::from_millis(25)).await;
    }
    panic!(
        "it never came: {:?}",
        show(forge, &As::default(), number).await
    );
}

fn state(shown: &pb::ShowResponse) -> State {
    shown.review.as_option().unwrap().state.as_known().unwrap()
}

/// A server whose `main` has a file, a forge over it, and Alice, the admin, who writes.
async fn begin(pool: PgPool) -> (Urdd, Forge, As, Work) {
    let urdd = Urdd::start().await;
    let work = urdd.as_user("alice");
    let first = work.commit("start", "README.md", "one\n").await;
    work.make_ref("main", &first).await;
    let forge = Forge::start(pool, &urdd.config()).await;
    let alice = forge.sign_up("alice").await;
    (urdd, forge, alice, work)
}

#[sqlx::test]
async fn a_review_follows_its_workspace_until_it_lands(pool: PgPool) {
    let (_urdd, forge, alice, work) = begin(pool).await;
    let main = work.tip("main").await.unwrap();
    let one = work.commit("retry", "a.txt", "1\n").await;
    let made = call!(forge, ask_with_options, alice, ask("retry")).unwrap();
    let made = made.review.as_option().unwrap().clone();
    assert_eq!((made.number, made.version), (1, 1));
    assert_eq!(
        (made.title.as_str(), made.message.as_str()),
        ("Retry uploads", "Why")
    );
    assert_eq!(
        (made.author.as_str(), made.onto.as_str()),
        ("alice", "main")
    );

    let shown = show(&forge, &alice, 1).await;
    assert!(shown.closable);
    assert_eq!(
        (&shown.versions[0].head, &shown.versions[0].base),
        (&one, &main)
    );
    assert!(!show(&forge, &As::default(), 1).await.closable);

    let two = work.commit("retry", "b.txt", "2\n").await;
    until(&forge, 1, |r| r.versions.len() == 2).await;
    let three = work.amend("retry", "b.txt", "3\n").await;
    let shown = until(&forge, 1, |r| r.versions.len() == 3).await;
    let heads: Vec<_> = shown.versions.iter().map(|v| v.head.clone()).collect();
    assert_eq!(heads, [one, two, three]);
    assert!(shown.versions.iter().all(|v| v.base == main));
    assert!(
        shown
            .versions
            .is_sorted_by_key(|v| (v.number, v.workspace_version, v.made))
    );

    // `main` moves meanwhile: what lands is rebased.
    work.commit("aside", "c.txt", "c\n").await;
    work.land("aside", "main").await;
    work.land("retry", "main").await;
    let shown = until(&forge, 1, |r| state(r) != State::Open).await;
    assert_eq!(state(&shown), State::Landed);
    assert_eq!(shown.versions.len(), 3, "landing makes no version");
    let ended = shown.review.as_option().unwrap();
    assert!(ended.ended.is_some() && ended.ended_by.is_none());
    assert_eq!(
        reason(call!(forge, close_with_options, alice, close(1))),
        Reason::NotOpen
    );

    // The same workspace, asked for again.
    work.commit("retry", "d.txt", "d\n").await;
    let again = call!(forge, ask_with_options, alice, ask("retry")).unwrap();
    assert_eq!(again.review.as_option().unwrap().number, 2);
}

#[sqlx::test]
async fn what_happened_while_the_backend_was_stopped_is_read(pool: PgPool) {
    let (urdd, forge, alice, work) = begin(pool.clone()).await;
    for name in ["moves", "lands", "goes"] {
        work.commit(name, &format!("{name}.txt"), "1\n").await;
        call!(forge, ask_with_options, alice, ask(name)).unwrap();
    }
    forge.stop().await;
    work.commit("moves", "x.txt", "2\n").await;
    work.commit("moves", "x.txt", "3\n").await;
    work.land("lands", "main").await;
    work.delete("goes").await;

    let forge = Forge::start(pool, &urdd.config()).await;
    let moved = until(&forge, 1, |r| r.versions.len() >= 3).await;
    assert_eq!((state(&moved), moved.versions.len()), (State::Open, 3));
    let landed = until(&forge, 2, |r| state(r) != State::Open).await;
    assert_eq!(state(&landed), State::Landed);
    let gone = until(&forge, 3, |r| state(r) != State::Open).await;
    assert_eq!(state(&gone), State::Closed);
    assert!(gone.review.as_option().unwrap().ended_by.is_none());
}

#[sqlx::test]
async fn landing_onto_another_ref_does_not_end_a_review(pool: PgPool) {
    let (_urdd, forge, alice, work) = begin(pool).await;
    let main = work.tip("main").await.unwrap();
    work.make_ref("release", &main).await;
    work.commit("fix", "a.txt", "1\n").await;
    call!(forge, ask_with_options, alice, ask("fix")).unwrap();
    let release = pb::AskRequest {
        onto: "release".into(),
        ..ask("fix")
    };
    call!(forge, ask_with_options, alice, release).unwrap();
    work.land("fix", "release").await;
    let landed = until(&forge, 2, |r| state(r) != State::Open).await;
    assert_eq!(state(&landed), State::Landed);
    assert_eq!(state(&show(&forge, &alice, 1).await), State::Open);
    // What it goes onto by itself changes: the review keeps its own, and shows no version.
    let versions = show(&forge, &alice, 1).await.versions.len();
    work.set_onto("fix", "release").await;
    work.commit("fix", "b.txt", "2\n").await;
    let shown = until(&forge, 1, |r| r.versions.len() > versions).await;
    assert_eq!(shown.versions.len(), versions + 1);
    assert_eq!(shown.review.as_option().unwrap().onto, "main");
}

#[sqlx::test]
async fn who_may_ask_and_close(pool: PgPool) {
    let (urdd, forge, alice, work) = begin(pool).await;
    let bob = forge.sign_up("bob").await;
    work.commit("retry", "a.txt", "1\n").await;
    let refused = async |who: &As, request| reason(call!(forge, ask_with_options, who, request));
    assert_eq!(
        refused(&As::default(), ask("retry")).await,
        Reason::NotSignedIn
    );
    assert_eq!(refused(&bob, ask("retry")).await, Reason::NotYours);
    assert_eq!(refused(&alice, ask("nothing")).await, Reason::NoWorkspace);
    // Its work is in `main` already.
    assert_eq!(refused(&alice, ask("start")).await, Reason::NothingToReview);
    let onto = pb::AskRequest {
        onto: "nowhere".into(),
        ..ask("retry")
    };
    assert_eq!(refused(&alice, onto).await, Reason::NothingToReview);
    // On the server, and not shown by the forge.
    let other = pb::AskRequest {
        repository: "other".into(),
        ..ask("retry")
    };
    assert_eq!(refused(&alice, other).await, Reason::NoRepository);
    let title = pb::AskRequest {
        title: " ".into(),
        ..ask("retry")
    };
    assert_eq!(refused(&alice, title).await, Reason::BadTitle);
    let message = pb::AskRequest {
        message: "a".repeat(70_000),
        ..ask("retry")
    };
    assert_eq!(refused(&alice, message).await, Reason::BadMessage);

    call!(forge, ask_with_options, alice, ask("retry")).unwrap();
    assert_eq!(refused(&alice, ask("retry")).await, Reason::AlreadyOpen);
    let close_as = async |who: &As, n| call!(forge, close_with_options, who, close(n));
    assert_eq!(
        reason(close_as(&As::default(), 1).await),
        Reason::NotSignedIn
    );
    assert_eq!(reason(close_as(&bob, 1).await), Reason::NotYours);
    assert_eq!(reason(close_as(&alice, 7).await), Reason::NoReview);
    let closed = close_as(&alice, 1).await.unwrap().review;
    assert_eq!(
        closed.as_option().unwrap().ended_by.as_deref(),
        Some("alice")
    );

    // A refusal takes no number, and an admin closes anyone's.
    urdd.as_user("bob").commit("bobs", "b.txt", "1\n").await;
    let made = call!(forge, ask_with_options, bob, ask("bobs")).unwrap();
    assert_eq!(made.review.as_option().unwrap().number, 2);
    close_as(&alice, 2).await.unwrap();
}

#[sqlx::test]
async fn the_list_is_by_state_and_in_pages(pool: PgPool) {
    let (_urdd, forge, alice, work) = begin(pool).await;
    for n in 1..=5 {
        let name = format!("w{n}");
        work.commit(&name, &format!("{n}.txt"), "1\n").await;
        call!(forge, ask_with_options, alice, ask(&name)).unwrap();
    }
    call!(forge, close_with_options, alice, close(3)).unwrap();
    let numbers = |of: &pb::ListResponse| of.reviews.iter().map(|r| r.number).collect::<Vec<_>>();
    let first = list(&forge, State::Open, 0, 2).await;
    assert_eq!((numbers(&first), first.more), (vec![5, 4], true));
    assert_eq!((first.open, first.landed, first.closed), (4, 0, 1));
    let last = list(&forge, State::Open, 4, 2).await;
    assert_eq!((numbers(&last), last.more), (vec![2, 1], false));
    assert_eq!(numbers(&list(&forge, State::Closed, 0, 0).await), [3]);
}

#[sqlx::test]
async fn a_name_someone_works_under_is_not_taken_by_signing_up(pool: PgPool) {
    let (urdd, forge, alice, _) = begin(pool.clone()).await;
    urdd.as_user("carol").commit("carols", "c.txt", "1\n").await;
    let carol = SignUpRequest {
        name: "carol".into(),
        password: PASSWORD.into(),
        ..Default::default()
    };
    let client = forge.client();
    assert_eq!(
        reason(client.sign_up(carol.clone()).await),
        Reason::NameTaken
    );
    let dave = forge.sign_up("dave").await;
    let organization = MakeOrganizationRequest {
        name: "carol".into(),
        ..Default::default()
    };
    let made = forge
        .owners()
        .make_organization_with_options(organization, dave.options())
        .await;
    assert_eq!(reason(made), Reason::NameTaken);
    // An admin gives it.
    let request = urd_forge::pb::MakeAccountRequest {
        name: "carol".into(),
        ..Default::default()
    };
    client
        .make_account_with_options(request, alice.options())
        .await
        .unwrap();

    // While the server doesn't answer, no one can tell: no account is made.
    drop(urdd);
    let erin = SignUpRequest {
        name: "erin".into(),
        ..carol
    };
    assert_eq!(reason(client.sign_up(erin).await), Reason::UrdUnreachable);
}

#[sqlx::test]
async fn a_forge_without_an_urd_server_has_no_reviews(pool: PgPool) {
    let forge = Forge::start(pool, "").await;
    let alice = forge.sign_up("alice").await;
    assert_eq!(
        reason(call!(forge, ask_with_options, alice, ask("w"))),
        Reason::NoRepository
    );
}
