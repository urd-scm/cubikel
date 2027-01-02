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
        email: "carol@example.com".into(),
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
        email: "carol@example.com".into(),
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

pub(crate) fn on_line(text: &str, place: Option<(u32, &str, bool, u32)>) -> pb::CommentRequest {
    pb::CommentRequest {
        repository: "mono".into(),
        number: 1,
        place: place
            .map(|(version, path, before, line)| pb::Place {
                version,
                path: path.into(),
                before,
                line,
                ..Default::default()
            })
            .into(),
        text: text.into(),
        ..Default::default()
    }
}

fn answer(thread: u32, text: &str) -> pb::AnswerRequest {
    pb::AnswerRequest {
        repository: "mono".into(),
        number: 1,
        thread,
        text: text.into(),
        ..Default::default()
    }
}

fn resolve(thread: u32, resolved: bool) -> pb::ResolveRequest {
    pb::ResolveRequest {
        repository: "mono".into(),
        number: 1,
        thread,
        resolved,
        ..Default::default()
    }
}

async fn threads(forge: &Forge, who: &As, number: u32) -> Vec<pb::Thread> {
    let request = pb::ThreadsRequest {
        repository: "mono".into(),
        number,
        ..Default::default()
    };
    call!(forge, threads_with_options, who, request)
        .unwrap()
        .threads
}

/// `begin`, with Bob, and a review by Bob whose version 1 changes `README.md`.
pub(crate) async fn begin_threads(pool: PgPool) -> (Urdd, Forge, As, As, Work) {
    let (urdd, forge, alice, _) = begin(pool).await;
    let bob = forge.sign_up("bob").await;
    let work = urdd.as_user("bob");
    work.commit("retry", "README.md", "zero\nun\r\n").await;
    call!(forge, ask_with_options, bob, ask("retry")).unwrap();
    (urdd, forge, alice, bob, work)
}

#[sqlx::test]
async fn threads_are_on_lines_or_on_the_review(pool: PgPool) {
    let (_urdd, forge, _alice, bob, work) = begin_threads(pool).await;
    let carol = forge.sign_up("carol").await;
    let start = async |who: &As, request| {
        call!(forge, comment_with_options, who, request)
            .unwrap()
            .comment
    };
    let say = async |who: &As, request| {
        call!(forge, answer_with_options, who, request)
            .unwrap()
            .comment
    };
    assert_eq!(start(&carol, on_line(" Why?\n", None)).await, 1);
    let after = Some((1, "README.md", false, 2));
    assert_eq!(start(&carol, on_line("In French?", after)).await, 2);
    assert_eq!(say(&bob, answer(1, "Because.")).await, 3);
    let before = Some((1, "README.md", true, 1));
    assert_eq!(start(&bob, on_line("It was this", before)).await, 4);

    let found = threads(&forge, &As::default(), 1).await;
    let numbers: Vec<Vec<_>> = found
        .iter()
        .map(|t| t.comments.iter().map(|c| c.number).collect())
        .collect();
    assert_eq!(numbers, [vec![1, 3], vec![2], vec![4]]);
    assert_eq!(
        found.iter().map(|t| t.number).collect::<Vec<_>>(),
        [1, 2, 4]
    );
    assert!(found[0].place.as_option().is_none());
    let first = &found[0].comments[0];
    assert_eq!(
        (first.author.as_str(), first.text.as_str()),
        ("carol", "Why?")
    );
    // The text of the line is Urd's, of the side it is on.
    assert_eq!(found[1].quote, "un");
    assert_eq!(found[2].quote, "one");
    let place = found[1].place.as_option().unwrap();
    assert_eq!(
        (place.version, place.path.as_str(), place.before, place.line),
        (1, "README.md", false, 2)
    );

    // The work changes: a thread stays on the version it was started on.
    work.commit("retry", "README.md", "zero\n").await;
    until(&forge, 1, |r| r.versions.len() == 2).await;
    assert_eq!(threads(&forge, &bob, 1).await[1].quote, "un");
    let gone = on_line("?", Some((2, "README.md", false, 2)));
    assert_eq!(
        reason(call!(forge, comment_with_options, bob, gone)),
        Reason::NoLine
    );

    // A review that ended is still talked about.
    call!(forge, close_with_options, bob, close(1)).unwrap();
    assert_eq!(say(&carol, answer(2, "Too bad.")).await, 5);
}

#[sqlx::test]
async fn who_may_comment_and_resolve(pool: PgPool) {
    let (urdd, forge, alice, bob, work) = begin_threads(pool).await;
    let carol = forge.sign_up("carol").await;
    let dave = forge.sign_up("dave").await;
    let nobody = As::default();
    let start = async |who: &As, request| call!(forge, comment_with_options, who, request);
    let settle = async |who: &As, request| call!(forge, resolve_with_options, who, request);
    let say = async |who: &As, request| call!(forge, answer_with_options, who, request);

    assert_eq!(
        reason(start(&nobody, on_line("a", None)).await),
        Reason::NotSignedIn
    );
    for text in ["  \n", "a\0b", &"a".repeat(70_000)] {
        assert_eq!(
            reason(start(&carol, on_line(text, None)).await),
            Reason::BadMessage
        );
    }
    let nowhere = [
        (1, "README.md", false, 0),
        (1, "README.md", false, 3),
        (1, "README.md", true, 2),
        (1, "nothing", false, 1),
        (1, "", false, 1),
        (1, "a\0", false, 1),
        (2, "README.md", false, 1),
        (0, "README.md", false, 1),
        (1, "README.md", false, u32::MAX),
        (u32::MAX, "README.md", false, 1),
    ];
    for place in nowhere {
        assert_eq!(
            reason(start(&carol, on_line("a", Some(place))).await),
            Reason::NoLine,
            "{place:?}"
        );
    }
    assert_eq!(start(&carol, on_line("a", None)).await.unwrap().comment, 1);
    assert_eq!(say(&bob, answer(1, "b")).await.unwrap().comment, 2);
    assert_eq!(
        reason(say(&nobody, answer(1, "b")).await),
        Reason::NotSignedIn
    );
    assert_eq!(reason(say(&bob, answer(1, " ")).await), Reason::BadMessage);
    // A thread is named by its first comment, and by no other.
    for thread in [0, 2, 3, u32::MAX] {
        assert_eq!(
            reason(say(&bob, answer(thread, "b")).await),
            Reason::NoThread
        );
        assert_eq!(
            reason(settle(&alice, resolve(thread, true)).await),
            Reason::NoThread
        );
    }

    let may = async |who: &As| threads(&forge, who, 1).await[0].resolvable;
    let open = async || {
        let shown = show(&forge, &As::default(), 1).await;
        shown.review.as_option().unwrap().open_threads
    };
    assert_eq!(
        reason(settle(&nobody, resolve(1, true)).await),
        Reason::NotSignedIn
    );
    assert_eq!(
        reason(settle(&dave, resolve(1, true)).await),
        Reason::NotYours
    );
    assert!(!may(&nobody).await && !may(&dave).await);
    // Who started it, the author of the review, and an admin.
    for (who, name) in [(&carol, "carol"), (&bob, "bob"), (&alice, "alice")] {
        assert!(may(who).await);
        assert_eq!(open().await, 1);
        settle(who, resolve(1, true)).await.unwrap();
        // Said twice, it keeps who said it first.
        settle(&alice, resolve(1, true)).await.unwrap();
        let found = &threads(&forge, &nobody, 1).await[0];
        assert_eq!(found.resolved_by.as_deref(), Some(name));
        assert!(found.resolved.is_some());
        assert_eq!(open().await, 0);
        settle(who, resolve(1, false)).await.unwrap();
        let found = &threads(&forge, &nobody, 1).await[0];
        assert!(found.resolved.is_none() && found.resolved_by.is_none());
    }

    // The threads of one review are not those of another.
    work.commit("other", "b.txt", "1\n").await;
    call!(forge, ask_with_options, bob, ask("other")).unwrap();
    assert_eq!(threads(&forge, &bob, 2).await.len(), 0);
    let elsewhere = pb::AnswerRequest {
        number: 2,
        ..answer(1, "b")
    };
    assert_eq!(reason(say(&bob, elsewhere).await), Reason::NoThread);
    let missing = pb::CommentRequest {
        number: 9,
        ..on_line("a", None)
    };
    assert_eq!(reason(start(&bob, missing).await), Reason::NoReview);

    drop(urdd);
    // The review as a whole needs no line, so no server.
    start(&bob, on_line("a", None)).await.unwrap();
    let line = on_line("a", Some((1, "README.md", false, 1)));
    assert_eq!(reason(start(&bob, line).await), Reason::UrdUnreachable);
}

#[sqlx::test]
async fn comments_made_at_once_have_numbers_of_their_own(pool: PgPool) {
    let (_urdd, forge, _alice, bob, _work) = begin_threads(pool.clone()).await;
    let mut made = tokio::task::JoinSet::new();
    for n in 0..16 {
        let (client, options) = (forge.reviews(), bob.options());
        made.spawn(async move {
            let request = on_line(&format!("{n}"), None);
            let answer = client.comment_with_options(request, options).await;
            answer.unwrap().into_owned().comment
        });
    }
    let mut numbers = made.join_all().await;
    numbers.sort_unstable();
    assert_eq!(numbers, (1..=16).collect::<Vec<_>>());

    // As many as a review holds, and no more.
    sqlx::query(
        "INSERT INTO comments (review, number, thread, author, text)
         SELECT review, 1000, 1, author, 'last' FROM comments WHERE number = 1",
    )
    .execute(&pool)
    .await
    .unwrap();
    assert_eq!(
        reason(call!(forge, comment_with_options, bob, on_line("a", None))),
        Reason::Full
    );
}
