//! Repositories made on the forge: who sees them, who writes there, and what their owners do.

use std::time::Duration;

use connectrpc::ErrorCode;
use connectrpc::client::{ClientConfig, HttpClient};
use sqlx::PgPool;
use urd_forge::pb::{self as people, Reason, repositories as pb, reviews};
use urd_proto::v1::{self as repo, RepoClient};

use crate::forge::{As, Forge, reason};
use crate::urdd::Urdd;

/// Calls `$method` of the repositories of `$forge` as `$who`.
macro_rules! call {
    ($forge:expr, $method:ident, $who:expr, $request:expr) => {
        $forge
            .repositories()
            .$method($request, $who.options())
            .await
            .map(|answer| answer.into_owned())
    };
}

fn make(owner: &str, name: &str, public: bool) -> pb::MakeRequest {
    pb::MakeRequest {
        owner: owner.into(),
        name: name.into(),
        description: "What it is".into(),
        public,
        ..Default::default()
    }
}

/// A request that only names a repository.
macro_rules! of {
    ($request:ident, $name:expr) => {
        pb::$request {
            repository: $name.into(),
            ..Default::default()
        }
    };
}

fn rename(repository: &str, name: &str) -> pb::RenameRequest {
    pb::RenameRequest {
        repository: repository.into(),
        name: name.into(),
        ..Default::default()
    }
}

fn change(repository: &str, public: bool) -> pb::ChangeRequest {
    pb::ChangeRequest {
        repository: repository.into(),
        description: "Changed".into(),
        public,
        ..Default::default()
    }
}

fn purge(repository: &str, confirm: &str) -> pb::PurgeRequest {
    pb::PurgeRequest {
        repository: repository.into(),
        confirm: confirm.into(),
        ..Default::default()
    }
}

async fn open(forge: &Forge, who: &As, name: &str) -> Result<pb::OpenResponse, Reason> {
    let request = pb::OpenRequest {
        name: name.into(),
        ..Default::default()
    };
    let answer = call!(forge, open_with_options, who, request);
    answer.map_err(|why| reason::<()>(Err(why)))
}

async fn listed(forge: &Forge, who: &As) -> Vec<String> {
    let request = pb::ListRequest::default();
    let answer = call!(forge, list_with_options, who, request).unwrap();
    let all = answer.repositories.iter();
    all.map(|of| of.repository.as_option().unwrap().name.clone())
        .collect()
}

/// What a search for `query` gives `who`.
async fn searched(forge: &Forge, who: &As, query: &str) -> Vec<String> {
    let request = pb::ListRequest {
        query: query.into(),
        ..Default::default()
    };
    let answer = call!(forge, list_with_options, who, request).unwrap();
    let all = answer.repositories.iter();
    all.map(|of| of.repository.as_option().unwrap().name.clone())
        .collect()
}

/// A repository of the Urd server, with a token or none.
fn at(urdd: &Urdd, name: &str, token: &str) -> RepoClient<HttpClient> {
    let config = ClientConfig::new(format!("{}/{name}", urdd.url()).parse().unwrap());
    let config = if token.is_empty() {
        config
    } else {
        config.with_default_header("authorization", format!("Bearer {token}"))
    };
    RepoClient::new(HttpClient::plaintext(), config)
}

/// Whether the server lets this token read, or why not.
async fn reads(urdd: &Urdd, name: &str, token: &str) -> Result<(), ErrorCode> {
    let request = repo::RefsRequest {
        limit: 1,
        ..Default::default()
    };
    let answer = at(urdd, name, token).refs(request).await;
    let code = answer.map(|_| ()).map_err(|why| why.code);
    assert_ne!(code, Err(ErrorCode::InvalidArgument));
    code
}

/// What the Urd server lets a user do in a repository.
fn right(urdd: &Urdd, user: &str, repository: &str) -> Option<String> {
    let shown = urdd.command(&["user", "show", user]);
    let line = shown.lines().find(|line| {
        line.split_whitespace()
            .any(|word| word.trim_end_matches([':', ',']) == repository)
    })?;
    ["write", "read", "admin"]
        .into_iter()
        .find(|op| line.split_whitespace().any(|word| word == *op))
        .map(Into::into)
}

/// A server, a forge that makes repositories there, its admin Ada, Bob, Cy, and a visitor.
async fn begin(pool: PgPool) -> (Urdd, Forge, [As; 4]) {
    let urdd = Urdd::start().await;
    let forge = Forge::start(pool, &urdd.making_config()).await;
    let ada = forge.sign_up("ada").await;
    let bob = forge.sign_up("bob").await;
    let cy = forge.sign_up("cy").await;
    (urdd, forge, [ada, bob, cy, As::default()])
}

/// An organization `who` runs, with a member.
async fn organize(forge: &Forge, who: &As, name: &str, member: &str) {
    let request = people::MakeOrganizationRequest {
        name: name.into(),
        ..Default::default()
    };
    let owners = forge.owners();
    owners
        .make_organization_with_options(request, who.options())
        .await
        .unwrap();
    set_member(forge, who, name, member, false).await;
}

async fn set_member(forge: &Forge, who: &As, organization: &str, name: &str, owner: bool) {
    let request = people::SetMemberRequest {
        organization: organization.into(),
        name: name.into(),
        owner,
        ..Default::default()
    };
    let owners = forge.owners();
    owners
        .set_member_with_options(request, who.options())
        .await
        .unwrap();
}

async fn remove_member(forge: &Forge, who: &As, organization: &str, name: &str) {
    let request = people::RemoveMemberRequest {
        organization: organization.into(),
        name: name.into(),
        ..Default::default()
    };
    let owners = forge.owners();
    owners
        .remove_member_with_options(request, who.options())
        .await
        .unwrap();
}

#[sqlx::test]
async fn a_repository_is_made_and_its_owner_writes_in_it(pool: PgPool) {
    let (urdd, forge, [_, bob, cy, visitor]) = begin(pool).await;
    let made = call!(forge, make_with_options, bob, make("bob", "site", true)).unwrap();
    let made = made.repository.as_option().unwrap().clone();
    assert_eq!(
        (&*made.name, &*made.owner, &*made.description, made.public),
        ("bob/site", "bob", "What it is", true)
    );
    assert!(made.changeable && made.made > 0);
    assert_eq!(right(&urdd, "bob", "bob/site").as_deref(), Some("write"));

    for who in [&bob, &cy, &visitor] {
        let opened = open(&forge, who, "bob/site").await.unwrap();
        reads(&urdd, "bob/site", &opened.token).await.unwrap();
        // It is read as anyone reads it: the token is no one's.
        let caller = at(&urdd, "bob/site", &opened.token)
            .caller(repo::CallerRequest::default())
            .await
            .unwrap();
        assert_eq!(caller.into_owned().user.as_deref(), Some("forge"));
    }
    let seen = open(&forge, &cy, "bob/site").await.unwrap();
    assert!(!seen.repository.as_option().unwrap().changeable);

    for (owner, name, why) in [
        ("bob", "site", Reason::NameTaken),
        ("bob", "Site", Reason::BadName),
        ("bob", "a/b", Reason::BadName),
        ("ada", "site", Reason::NotOwner),
        ("nobody", "site", Reason::NotOwner),
    ] {
        let refused = call!(forge, make_with_options, bob, make(owner, name, true));
        assert_eq!(reason(refused), why, "{owner}/{name}");
    }
    let refused = call!(forge, make_with_options, visitor, make("bob", "b", true));
    assert_eq!(reason(refused), Reason::NotSignedIn);
}

/// Everyone by every answer: a private repository is as one that isn't there.
#[sqlx::test]
async fn a_private_repository_is_for_its_owner_alone(pool: PgPool) {
    let (urdd, forge, [ada, bob, cy, visitor]) = begin(pool).await;
    call!(forge, make_with_options, bob, make("bob", "diary", false)).unwrap();

    let opened = open(&forge, &bob, "bob/diary").await.unwrap();
    reads(&urdd, "bob/diary", &opened.token).await.unwrap();
    assert_eq!(listed(&forge, &bob).await, ["bob/diary"]);
    assert!(reads(&urdd, "bob/diary", "").await.is_err());

    // Ada is an admin of the forge: it lets her into no one's repository.
    for who in [&ada, &cy, &visitor] {
        assert_eq!(
            open(&forge, who, "bob/diary").await.unwrap_err(),
            Reason::NoRepository
        );
        assert_eq!(listed(&forge, who).await, [] as [String; 0]);
        let request = people::ProfileRequest {
            name: "bob".into(),
            ..Default::default()
        };
        let profile = forge
            .owners()
            .profile_with_options(request, who.options())
            .await
            .unwrap()
            .into_owned();
        assert_eq!(
            profile.profile.as_option().unwrap().repositories,
            [] as [String; 0]
        );
        let request = reviews::ListRequest {
            repository: "bob/diary".into(),
            ..Default::default()
        };
        let list = forge
            .reviews()
            .list_with_options(request, who.options())
            .await;
        assert_eq!(reason(list), Reason::NoRepository);
    }
    for who in [&ada, &cy] {
        let missing = Reason::NoRepository;
        let refused = call!(forge, change_with_options, who, change("bob/diary", true));
        assert_eq!(reason(refused), missing);
        let refused = call!(forge, rename_with_options, who, rename("bob/diary", "x"));
        assert_eq!(reason(refused), missing);
        let refused = call!(
            forge,
            delete_with_options,
            who,
            of!(DeleteRequest, "bob/diary")
        );
        assert_eq!(reason(refused), missing);
    }
    // The words say no more than the reason does.
    let words = async |name: &str| {
        let request = pb::OpenRequest {
            name: name.into(),
            ..Default::default()
        };
        let refused = call!(forge, open_with_options, cy, request).unwrap_err();
        refused.message.unwrap().replace(name, "")
    };
    assert_eq!(words("bob/diary").await, words("bob/nothing").await);
    // The log of the admins names its owner, and not what it is.
    let log = forge
        .client()
        .events_with_options(people::EventsRequest::default(), ada.options())
        .await
        .unwrap();
    assert!(!format!("{:?}", log.into_owned()).contains("diary"));

    // Public, then private again: the Urd server follows at once.
    call!(forge, change_with_options, bob, change("bob/diary", true)).unwrap();
    reads(&urdd, "bob/diary", "").await.unwrap();
    let public = open(&forge, &visitor, "bob/diary").await.unwrap();
    assert_eq!(
        public.repository.as_option().unwrap().description,
        "Changed"
    );
    let refused = call!(forge, change_with_options, cy, change("bob/diary", false));
    assert_eq!(reason(refused), Reason::NotOwner);
    call!(forge, change_with_options, bob, change("bob/diary", false)).unwrap();
    assert!(reads(&urdd, "bob/diary", "").await.is_err());
    assert!(open(&forge, &visitor, "bob/diary").await.is_err());
}

#[sqlx::test]
async fn the_members_of_an_organization_get_in_and_lose_it(pool: PgPool) {
    let (urdd, forge, [ada, bob, cy, _]) = begin(pool).await;
    organize(&forge, &bob, "crew", "cy").await;
    call!(forge, make_with_options, bob, make("crew", "app", false)).unwrap();
    let right = |user: &str| right(&urdd, user, "crew/app");
    assert_eq!(right("bob").as_deref(), Some("write"));
    assert_eq!(right("cy").as_deref(), Some("read"));

    let opened = open(&forge, &cy, "crew/app").await.unwrap();
    reads(&urdd, "crew/app", &opened.token).await.unwrap();
    assert!(!opened.repository.as_option().unwrap().changeable);
    let refused = call!(
        forge,
        delete_with_options,
        cy,
        of!(DeleteRequest, "crew/app")
    );
    assert_eq!(reason(refused), Reason::NotOwner);
    let refused = call!(forge, make_with_options, cy, make("crew", "b", true));
    assert_eq!(reason(refused), Reason::NotOwner);

    set_member(&forge, &bob, "crew", "cy", true).await;
    assert_eq!(right("cy").as_deref(), Some("write"));
    let makers = pb::MakersRequest::default();
    let makers = call!(forge, makers_with_options, cy, makers).unwrap();
    assert_eq!(makers.owners, ["cy", "crew"]);

    // The token they read with stops too: the server asks again at each call.
    remove_member(&forge, &bob, "crew", "cy").await;
    assert_eq!(right("cy"), None);
    assert!(open(&forge, &cy, "crew/app").await.is_err());
    assert!(reads(&urdd, "crew/app", &opened.token).await.is_err());

    // Disabled, then enabled.
    set_member(&forge, &bob, "crew", "cy", false).await;
    for (disabled, now) in [(true, None), (false, Some("read"))] {
        let request = people::SetDisabledRequest {
            name: "cy".into(),
            disabled,
            ..Default::default()
        };
        let client = forge.client();
        client
            .set_disabled_with_options(request, ada.options())
            .await
            .unwrap();
        assert_eq!(right("cy").as_deref(), now);
    }
}

#[sqlx::test]
async fn a_renamed_repository_keeps_its_reviews_and_its_old_name(pool: PgPool) {
    let (urdd, forge, [_, bob, cy, visitor]) = begin(pool).await;
    call!(forge, make_with_options, bob, make("bob", "one", true)).unwrap();
    call!(forge, make_with_options, bob, make("bob", "other", true)).unwrap();
    let work = urdd.of("bob", "bob/one");
    let first = work.commit("start", "README.md", "one\n").await;
    work.make_ref("main", &first).await;
    work.commit("retry", "a.txt", "1\n").await;
    let ask = reviews::AskRequest {
        repository: "bob/one".into(),
        workspace: "retry".into(),
        title: "Retry".into(),
        ..Default::default()
    };
    forge
        .reviews()
        .ask_with_options(ask, bob.options())
        .await
        .unwrap();

    for (name, why) in [("other", Reason::NameTaken), ("no/way", Reason::BadName)] {
        let refused = call!(forge, rename_with_options, bob, rename("bob/one", name));
        assert_eq!(reason(refused), why);
    }
    let refused = call!(forge, rename_with_options, cy, rename("bob/one", "mine"));
    assert_eq!(reason(refused), Reason::NotOwner);
    let now = call!(forge, rename_with_options, bob, rename("bob/one", "two")).unwrap();
    assert_eq!(now.name, "bob/two");

    let moved = open(&forge, &visitor, "bob/one").await.unwrap();
    assert_eq!((&*moved.moved_to, &*moved.token), ("bob/two", ""));
    let show = || reviews::ShowRequest {
        repository: "bob/two".into(),
        number: 1,
        ..Default::default()
    };
    forge.reviews().show(show()).await.unwrap();
    // The review still follows its workspace.
    let work = urdd.of("bob", "bob/two");
    work.commit("retry", "b.txt", "2\n").await;
    let mut version = 0;
    for _ in 0..400 {
        let shown = forge.reviews().show(show()).await.unwrap().into_owned();
        version = shown.review.as_option().unwrap().version;
        if version == 2 {
            break;
        }
        tokio::time::sleep(Duration::from_millis(25)).await;
    }
    assert_eq!(version, 2);

    // Where a private one moved is not said to who can't read it.
    call!(forge, change_with_options, bob, change("bob/two", false)).unwrap();
    assert!(open(&forge, &cy, "bob/one").await.is_err());
    assert_eq!(
        open(&forge, &bob, "bob/one").await.unwrap().moved_to,
        "bob/two"
    );
    // Its old name is free for another, and its own again after.
    call!(forge, make_with_options, bob, make("bob", "one", true)).unwrap();
    let opened = open(&forge, &cy, "bob/one").await.unwrap();
    assert_eq!(opened.moved_to, "");
    call!(forge, rename_with_options, bob, rename("bob/two", "three")).unwrap();
    call!(forge, rename_with_options, bob, rename("bob/three", "two")).unwrap();
    assert_eq!(
        open(&forge, &bob, "bob/three").await.unwrap().moved_to,
        "bob/two"
    );
}

#[sqlx::test]
async fn an_organization_with_repositories_is_not_deleted(pool: PgPool) {
    let (urdd, forge, [_, bob, ..]) = begin(pool).await;
    organize(&forge, &bob, "crew", "cy").await;
    let app = make("crew", "app", true);
    call!(forge, make_with_options, bob, app.clone()).unwrap();
    let delete = async || {
        let request = people::DeleteOrganizationRequest {
            name: "crew".into(),
            confirm: "crew".into(),
            ..Default::default()
        };
        let owners = forge.owners();
        owners
            .delete_organization_with_options(request, bob.options())
            .await
            .map(|_| ())
    };
    assert_eq!(reason(delete().await), Reason::HasRepositories);
    let throw = of!(DeleteRequest, "crew/app");
    call!(forge, delete_with_options, bob, throw).unwrap();
    delete().await.unwrap();
    assert_eq!(right(&urdd, "bob", "crew/app"), None);
    let trash = call!(forge, trash_with_options, bob, pb::TrashRequest::default());
    assert_eq!(trash.unwrap().repositories.len(), 0);
    let refused = call!(forge, make_with_options, bob, app);
    assert_eq!(reason(refused), Reason::NotOwner);
}

#[sqlx::test]
async fn a_deleted_repository_is_taken_back_or_gone_for_good(pool: PgPool) {
    let (urdd, forge, [_, bob, cy, visitor]) = begin(pool).await;
    organize(&forge, &bob, "crew", "cy").await;
    call!(forge, make_with_options, bob, make("crew", "app", false)).unwrap();
    let delete = || of!(DeleteRequest, "crew/app");
    let restore = || of!(RestoreRequest, "crew/app");

    let refused = call!(forge, restore_with_options, bob, restore());
    assert_eq!(reason(refused), Reason::NoRepository);
    let refused = call!(
        forge,
        purge_with_options,
        bob,
        purge("crew/app", "crew/app")
    );
    assert_eq!(reason(refused), Reason::NoRepository);

    let gone = call!(forge, delete_with_options, bob, delete()).unwrap();
    assert!(gone.purged > 0);
    for who in [&bob, &cy, &visitor] {
        assert!(open(&forge, who, "crew/app").await.is_err());
        assert_eq!(listed(&forge, who).await, [] as [String; 0]);
    }
    let refused = call!(forge, delete_with_options, bob, delete());
    assert_eq!(reason(refused), Reason::NoRepository);
    let refused = call!(forge, make_with_options, bob, make("crew", "app", true));
    assert_eq!(reason(refused), Reason::NameTaken);

    // Only who may take it back knows it is there.
    let trash = async |who: &As| {
        let request = pb::TrashRequest::default();
        let trash = call!(forge, trash_with_options, who, request).unwrap();
        trash.repositories.len()
    };
    assert_eq!((trash(&bob).await, trash(&cy).await), (1, 0));
    let refused = call!(forge, restore_with_options, cy, restore());
    assert_eq!(reason(refused), Reason::NoRepository);

    // Who left while it was in the trash doesn't come back with it.
    remove_member(&forge, &bob, "crew", "cy").await;
    call!(forge, restore_with_options, bob, restore()).unwrap();
    let opened = open(&forge, &bob, "crew/app").await.unwrap();
    reads(&urdd, "crew/app", &opened.token).await.unwrap();
    assert_eq!(right(&urdd, "cy", "crew/app"), None);

    call!(forge, delete_with_options, bob, delete()).unwrap();
    let refused = call!(forge, purge_with_options, bob, purge("crew/app", "app"));
    assert_eq!(reason(refused), Reason::NotConfirmed);
    call!(
        forge,
        purge_with_options,
        bob,
        purge("crew/app", "crew/app")
    )
    .unwrap();
    assert_eq!(trash(&bob).await, 0);
    // Its name is free once the server is done with it.
    let mut again = call!(forge, make_with_options, bob, make("crew", "app", true));
    for _ in 0..40 {
        if again.is_ok() {
            break;
        }
        tokio::time::sleep(Duration::from_millis(50)).await;
        again = call!(forge, make_with_options, bob, make("crew", "app", true));
    }
    again.unwrap();
}

/// The forge stopped between the Urd server and its database: asking again finishes it.
#[sqlx::test]
async fn what_stopped_halfway_is_finished(pool: PgPool) {
    let (urdd, forge, [_, bob, cy, _]) = begin(pool).await;
    let sure = make("bob", "site", false);
    call!(forge, make_with_options, bob, sure.clone()).unwrap();
    forge.sql("DELETE FROM repositories").await;
    call!(forge, make_with_options, bob, make("bob", "site", true)).unwrap();
    reads(&urdd, "bob/site", "").await.unwrap();

    // Renamed there, and not here.
    call!(forge, rename_with_options, bob, rename("bob/site", "home")).unwrap();
    forge.sql("UPDATE repositories SET name = 'bob/site'").await;
    forge.sql("DELETE FROM old_names").await;
    call!(forge, rename_with_options, bob, rename("bob/site", "home")).unwrap();
    assert!(open(&forge, &bob, "bob/home").await.is_ok());

    // Deleted there, and not here.
    let delete = || of!(DeleteRequest, "bob/home");
    call!(forge, delete_with_options, bob, delete()).unwrap();
    forge
        .sql("UPDATE repositories SET deleted = NULL, purged = NULL")
        .await;
    call!(forge, delete_with_options, bob, delete()).unwrap();
    call!(
        forge,
        restore_with_options,
        bob,
        of!(RestoreRequest, "bob/home")
    )
    .unwrap();
    assert!(open(&forge, &cy, "bob/home").await.is_ok());

    // What the trash kept for long enough is forgotten.
    call!(forge, delete_with_options, bob, delete()).unwrap();
    forge
        .sql("UPDATE repositories SET purged = now() - interval '1 day'")
        .await;
    forge.store.clean().await.unwrap();
    let refused = call!(
        forge,
        restore_with_options,
        bob,
        of!(RestoreRequest, "bob/home")
    );
    assert_eq!(reason(refused), Reason::NoRepository);
}

#[sqlx::test]
async fn a_forge_without_the_token_makes_none(pool: PgPool) {
    let urdd = Urdd::start().await;
    let forge = Forge::start(pool, &urdd.acting_config()).await;
    let ada = forge.sign_up("ada").await;
    let refused = call!(forge, make_with_options, ada, make("ada", "a", true));
    assert_eq!(reason(refused), Reason::CannotAct);
    let makers = call!(
        forge,
        makers_with_options,
        ada,
        pb::MakersRequest::default()
    );
    assert_eq!(makers.unwrap().owners, [] as [String; 0]);
    assert_eq!(listed(&forge, &ada).await, [] as [String; 0]);
}

#[sqlx::test]
async fn a_search_finds_what_its_caller_may_read(pool: PgPool) {
    let (_urdd, forge, [_, bob, cy, visitor]) = begin(pool).await;
    let parser = pb::MakeRequest {
        description: "Reads 100% of É and under_scores".into(),
        ..make("bob", "parser", true)
    };
    call!(forge, make_with_options, bob, parser).unwrap();
    call!(
        forge,
        make_with_options,
        bob,
        make("bob", "parser-notes", false)
    )
    .unwrap();

    for who in [&cy, &visitor] {
        // Its name, its owner and what it is said to be, whatever the order and the letters.
        for query in ["PARS", "  reads   bob ", "100%", "é", "under_"] {
            assert_eq!(
                searched(&forge, who, query).await,
                ["bob/parser"],
                "{query}"
            );
        }
        // No private one, and no character that stands for others.
        for query in ["notes", "parser compiler", "par%er", "p_rser"] {
            assert_eq!(
                searched(&forge, who, query).await,
                [] as [String; 0],
                "{query}"
            );
        }
    }
    let all = ["bob/parser", "bob/parser-notes"];
    assert_eq!(searched(&forge, &bob, "parser").await, all);
    assert_eq!(searched(&forge, &bob, " ").await, all);
}
