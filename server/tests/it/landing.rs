//! Approving and landing for people, over a real Urd server.

use sqlx::PgPool;
use urd_forge::pb::reviews::{self as pb, State};
use urd_forge::pb::{Reason, SignUpRequest};
use urd_proto::attach::v1::{self as attach, Subject, subject};
use urd_proto::attest::v1::{About, Agent, AttestRequest};
use urd_proto::v1::{ApprovalRule, RefRules};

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

async fn landing(forge: &Forge, who: &As) -> pb::LandingResponse {
    let request = pb::LandingRequest {
        repository: "team/mono".into(),
        number: 1,
        ..Default::default()
    };
    call!(forge, landing_with_options, who, request).unwrap()
}

fn approve(version: u32, changes: Vec<Vec<u8>>) -> pb::ApproveRequest {
    pb::ApproveRequest {
        repository: "team/mono".into(),
        number: 1,
        version,
        changes,
        ..Default::default()
    }
}

fn withdraw(change: Vec<u8>) -> pb::WithdrawRequest {
    pb::WithdrawRequest {
        repository: "team/mono".into(),
        number: 1,
        version: 1,
        change,
        ..Default::default()
    }
}

fn land(version: u32) -> pb::LandRequest {
    pb::LandRequest {
        repository: "team/mono".into(),
        number: 1,
        version,
        ..Default::default()
    }
}

/// How many approvals of each change count, the newest first.
fn counts(landing: &pb::LandingResponse) -> Vec<(u32, u32)> {
    landing
        .changes
        .iter()
        .map(|change| (change.counted, change.needed))
        .collect()
}

fn needs(count: u32) -> RefRules {
    RefRules {
        approvals: Some(ApprovalRule {
            count,
            kind: "approval".into(),
            ..Default::default()
        })
        .into(),
        ..Default::default()
    }
}

struct Begun {
    urdd: Urdd,
    forge: Forge,
    alice: As,
    bob: As,
    work: Work,
    /// The changesets under review, the oldest first.
    changes: [Vec<u8>; 2],
}

/// Alice asks for a review of two changes; Bob writes the repository too.
async fn begin(pool: PgPool) -> Begun {
    let urdd = Urdd::start().await;
    let work = urdd.as_user("alice");
    let first = work.commit("start", "README.md", "one\n").await;
    work.make_ref("main", &first).await;
    let forge = Forge::start(pool, &urdd.acting_config()).await;
    let alice = forge.sign_up("alice").await;
    let bob = forge.sign_up("bob").await;
    urdd.user("alice", "write");
    urdd.user("bob", "write");
    let one = work.commit("retry", "src/a.txt", "1\n").await;
    let two = work.commit("retry", "b.txt", "2\n").await;
    let ask = pb::AskRequest {
        repository: "team/mono".into(),
        workspace: "retry".into(),
        title: "Retry".into(),
        ..Default::default()
    };
    call!(forge, ask_with_options, alice, ask).unwrap();
    Begun {
        urdd,
        forge,
        alice,
        bob,
        work,
        changes: [one, two],
    }
}

/// Waits until the review is at a version.
async fn at_version(forge: &Forge, version: u32) {
    for _ in 0..400 {
        if landing(forge, &As::default()).await.version == version {
            return;
        }
        tokio::time::sleep(std::time::Duration::from_millis(25)).await;
    }
    panic!("it never came");
}

#[sqlx::test]
async fn work_is_approved_and_lands_in_the_name_of_each(pool: PgPool) {
    let Begun {
        urdd,
        forge,
        alice,
        bob,
        work,
        changes: [one, two],
    } = begin(pool).await;
    // Without a rule nothing is needed.
    let shown = landing(&forge, &alice).await;
    assert_eq!(counts(&shown), [(0, 0), (0, 0)]);
    assert!(shown.approvable && shown.landable);

    urdd.rules(needs(1)).await;
    let shown = landing(&forge, &bob).await;
    assert_eq!(counts(&shown), [(0, 1), (0, 1)]);
    assert!(shown.approvable && !shown.landable);
    let visitor = landing(&forge, &As::default()).await;
    assert!(!visitor.approvable && !visitor.landable);
    let refused = call!(forge, land_with_options, alice, land(1));
    assert!(
        refused.as_ref().is_err_and(|why| why
            .message
            .as_deref()
            .is_some_and(|words| words.contains("2 changes lack approvals"))),
        "{refused:?}"
    );
    assert_eq!(reason(refused), Reason::NotLanded);

    call!(
        forge,
        approve_with_options,
        bob,
        approve(1, vec![one.clone()])
    )
    .unwrap();
    let shown = landing(&forge, &bob).await;
    assert_eq!(counts(&shown), [(0, 1), (1, 1)]);
    let change = &shown.changes[1];
    assert_eq!((&change.id, change.approved), (&one, true));
    let approval = &change.approvals[0];
    assert_eq!((approval.by.as_str(), &approval.model), ("bob", &None));
    assert!(!landing(&forge, &alice).await.changes[1].approved);

    // Taken back, and given again.
    call!(forge, withdraw_with_options, bob, withdraw(one.clone())).unwrap();
    assert_eq!(counts(&landing(&forge, &bob).await), [(0, 1), (0, 1)]);
    assert_eq!(
        reason(call!(
            forge,
            withdraw_with_options,
            bob,
            withdraw(two.clone())
        )),
        Reason::NoChange
    );
    call!(forge, approve_with_options, bob, approve(1, vec![one, two])).unwrap();
    assert_eq!(counts(&landing(&forge, &bob).await), [(1, 1), (1, 1)]);

    let landed = call!(forge, land_with_options, alice, land(1)).unwrap();
    let landed = landed.review.as_option().unwrap();
    assert_eq!(landed.state.as_known(), Some(State::Landed));
    assert_eq!(
        work.info("retry").await.unwrap().head,
        work.tip("main").await
    );
    // Nothing is left to say of it.
    let shown = landing(&forge, &alice).await;
    assert!(shown.changes.is_empty() && !shown.landable && !shown.approvable);
    assert_eq!(
        reason(call!(forge, land_with_options, alice, land(1))),
        Reason::NotOpen
    );
}

#[sqlx::test]
async fn who_may_approve_and_land(pool: PgPool) {
    let Begun {
        urdd,
        forge,
        alice,
        bob,
        work,
        changes: [one, two],
    } = begin(pool).await;
    let carol = forge.sign_up("carol").await;
    let dave = forge.sign_up("dave").await;
    urdd.user("dave", "read");
    let approve_as =
        async |who: &As, changes| call!(forge, approve_with_options, who, approve(1, changes));
    let nobody = As::default();
    assert_eq!(
        reason(approve_as(&nobody, vec![one.clone()]).await),
        Reason::NotSignedIn
    );
    assert_eq!(
        reason(call!(forge, land_with_options, nobody, land(1))),
        Reason::NotSignedIn
    );
    // Carol has an account here, and no right there.
    assert_eq!(
        reason(approve_as(&carol, vec![one.clone()]).await),
        Reason::NoRight
    );
    // Alice's work is hers to land, whoever writes the repository.
    assert_eq!(
        reason(call!(forge, land_with_options, bob, land(1))),
        Reason::NotYours
    );
    // Not changes of this review.
    let main = work.tip("main").await.unwrap();
    for changes in [
        vec![],
        vec![main],
        vec![one.clone(), vec![7; 32]],
        vec![vec![]],
    ] {
        assert_eq!(reason(approve_as(&bob, changes).await), Reason::NoChange);
    }
    assert_eq!(counts(&landing(&forge, &bob).await), [(0, 0), (0, 0)]);

    // Who only reads approves, and it counts for nothing.
    urdd.rules(needs(1)).await;
    approve_as(&dave, vec![two.clone()]).await.unwrap();
    let shown = landing(&forge, &dave).await;
    assert_eq!(counts(&shown), [(0, 1), (0, 1)]);
    assert!(shown.changes[0].approvals[0].discounted.is_some());

    // The rules may refuse one's own approval, and ask approvals of some files only.
    let mut own = needs(1);
    let rule = own.approvals.as_option_mut().unwrap();
    rule.refuse_self = true;
    rule.paths = vec!["src".into()];
    urdd.rules(own).await;
    let shown = landing(&forge, &alice).await;
    assert!(!shown.approvable && shown.landable);
    assert_eq!(counts(&shown), [(0, 0), (0, 1)]);
    approve_as(&bob, vec![one]).await.unwrap();
    call!(forge, land_with_options, alice, land(1)).unwrap();
}

#[sqlx::test]
async fn an_agent_and_its_person_count_apart(pool: PgPool) {
    let begun = begin(pool).await;
    let (forge, bob, one) = (&begun.forge, &begun.bob, &begun.changes[0]);
    begun.urdd.rules(needs(2)).await;
    let by_agent = AttestRequest {
        changeset: one.clone(),
        kind: "approval".into(),
        agent: Some(Agent {
            model: "acme,large,2.1".into(),
            ..Default::default()
        })
        .into(),
        ..Default::default()
    };
    begun.urdd.vouching("bob").attest(by_agent).await.unwrap();
    let shown = landing(forge, bob).await;
    assert_eq!(counts(&shown)[1], (1, 2));
    let change = &shown.changes[1];
    assert_eq!(change.approvals[0].model.as_deref(), Some("acme,large,2.1"));
    assert!(!change.approved, "their agent did, not they");
    call!(
        forge,
        approve_with_options,
        bob,
        approve(1, vec![one.clone()])
    )
    .unwrap();
    assert_eq!(counts(&landing(forge, bob).await)[1], (2, 2));
}

#[sqlx::test]
async fn what_was_not_read_is_not_approved_and_does_not_land(pool: PgPool) {
    let begun = begin(pool).await;
    let (forge, alice, bob) = (&begun.forge, &begun.alice, &begun.bob);
    let old = begun.changes.to_vec();
    begun.work.amend("retry", "b.txt", "3\n").await;
    // Whether what follows the workspace saw it yet or not.
    assert_eq!(
        reason(call!(forge, land_with_options, alice, land(1))),
        Reason::Moved
    );
    at_version(forge, 2).await;
    assert_eq!(
        reason(call!(forge, land_with_options, alice, land(1))),
        Reason::Moved
    );
    assert_eq!(
        reason(call!(forge, approve_with_options, bob, approve(1, old))),
        Reason::Moved
    );
    let landed = call!(forge, land_with_options, alice, land(2)).unwrap();
    assert_eq!(
        landed.review.as_option().unwrap().state.as_known(),
        Some(State::Landed)
    );
}

#[sqlx::test]
async fn a_refusal_says_what_to_do(pool: PgPool) {
    let begun = begin(pool).await;
    let (forge, alice, work) = (&begun.forge, &begun.alice, &begun.work);
    let refused = async || {
        let answer = call!(forge, land_with_options, alice, land(1));
        let words = answer.as_ref().unwrap_err().message.clone().unwrap();
        assert_eq!(reason(answer), Reason::NotLanded, "{words}");
        words
    };
    // The pass of a check, on what the ref would become.
    let tested = RefRules {
        tested: Some("ci".into()),
        tested_by: vec!["robot".into()],
        squash: true,
        ..Default::default()
    };
    begun.urdd.rules(tested).await;
    assert!(refused().await.contains("needs `ci` to pass"));
    let shown = landing(forge, alice).await;
    assert!(shown.tested.as_deref() == Some("ci") && shown.squash);
    let pass = AttestRequest {
        changeset: begun.changes[1].clone(),
        about: About::ABOUT_TREE.into(),
        kind: "ci".into(),
        ..Default::default()
    };
    // Of someone the rules don't name, then of who they do.
    for (user, counts) in [("bob", false), ("robot", true)] {
        begun
            .urdd
            .vouching(user)
            .attest(pass.clone())
            .await
            .unwrap();
        let shown = landing(forge, alice).await;
        let check = shown.checks.iter().find(|check| check.by == user).unwrap();
        assert_eq!(check.discounted.is_none(), counts, "{user}");
    }

    // Someone else lands the same file first.
    begun.urdd.rules(RefRules::default()).await;
    work.commit("aside", "b.txt", "another\n").await;
    work.land("aside", "main").await;
    let words = refused().await;
    assert!(words.contains("clashes with this work in b.txt"), "{words}");
    assert_eq!(landing(forge, alice).await.version, 1);
}

#[sqlx::test]
async fn a_forge_without_the_credential_acts_for_no_one(pool: PgPool) {
    let Begun {
        urdd,
        forge,
        alice,
        changes,
        ..
    } = begin(pool.clone()).await;
    forge.stop().await;
    let forge = Forge::start(pool, &urdd.config()).await;
    let shown = landing(&forge, &alice).await;
    assert!(!shown.approvable && !shown.landable);
    assert_eq!(
        reason(call!(forge, land_with_options, alice, land(1))),
        Reason::CannotAct
    );
    let request = approve(1, changes.to_vec());
    assert_eq!(
        reason(call!(forge, approve_with_options, alice, request)),
        Reason::CannotAct
    );
}

/// Whoever took the name of a user of the server would approve and land as them.
#[sqlx::test]
async fn the_name_of_a_user_of_the_server_is_not_taken_by_signing_up(pool: PgPool) {
    let begun = begin(pool).await;
    begun.urdd.user("erin", "read");
    let request = SignUpRequest {
        name: "erin".into(),
        email: "erin@example.com".into(),
        password: PASSWORD.into(),
        ..Default::default()
    };
    assert_eq!(
        reason(begun.forge.client().sign_up(request).await),
        Reason::NameTaken
    );
}

fn attached_to(subject: subject::Subject) -> Subject {
    Subject {
        subject: Some(subject),
        ..Default::default()
    }
}

/// The kinds and names of what is attached to a workspace or a change.
async fn attached(work: &Work, to: subject::Subject) -> Vec<(String, String)> {
    let request = attach::ListRequest {
        subject: Some(attached_to(to)).into(),
        ..Default::default()
    };
    let found = work.attachments().list(request).await.unwrap().into_owned();
    let names = found.attachments.into_iter();
    names.map(|found| (found.kind, found.name)).collect()
}

#[sqlx::test]
async fn the_plans_stay_on_the_change_and_the_workspace_may_go(pool: PgPool) {
    let begun = begin(pool).await;
    let (forge, alice, work) = (&begun.forge, &begun.alice, &begun.work);
    work.attach("retry", "plan", "plan.md", "# Retry\n").await;
    work.attach("retry", "notes", "seen.md", "one\n").await;
    let request = pb::LandRequest {
        delete_workspace: true,
        ..land(1)
    };
    let landed = call!(forge, land_with_options, alice, request).unwrap();
    assert_eq!(landed.undone, None);
    assert!(work.info("retry").await.is_none());
    let change = work.change_of(&begun.changes[0]).await;
    assert_eq!(
        attached(work, subject::Subject::Change(change)).await,
        [("plan".to_owned(), "plan.md".to_owned())]
    );
}

#[sqlx::test]
async fn a_workspace_that_landed_stays_unless_asked(pool: PgPool) {
    let begun = begin(pool).await;
    let (forge, alice, work) = (&begun.forge, &begun.alice, &begun.work);
    work.attach("retry", "plan", "plan.md", "# Retry\n").await;
    call!(forge, land_with_options, alice, land(1)).unwrap();
    assert!(work.info("retry").await.is_some());
    let change = work.change_of(&begun.changes[0]).await;
    assert_eq!(
        attached(work, subject::Subject::Change(change)).await.len(),
        1
    );
}

#[sqlx::test]
async fn only_its_owner_deletes_a_workspace_as_they_read_it(pool: PgPool) {
    let begun = begin(pool).await;
    let (forge, work) = (&begun.forge, &begun.work);
    let now = work.info("retry").await.unwrap().version;
    let delete = async |who: &As, workspace: &str, version| {
        let request = pb::DeleteWorkspaceRequest {
            repository: "team/mono".into(),
            workspace: workspace.into(),
            version,
            ..Default::default()
        };
        call!(forge, delete_workspace_with_options, who, request)
    };
    let nobody = As::default();
    assert_eq!(
        reason(delete(&nobody, "retry", now).await),
        Reason::NotSignedIn
    );
    assert_eq!(
        reason(delete(&begun.bob, "retry", now).await),
        Reason::NotYours
    );
    assert_eq!(
        reason(delete(&begun.alice, "retry", now - 1).await),
        Reason::Moved
    );
    assert_eq!(
        reason(delete(&begun.alice, "none", now).await),
        Reason::NoWorkspace
    );
    assert!(work.info("retry").await.is_some());
    delete(&begun.alice, "retry", now).await.unwrap();
    assert!(work.info("retry").await.is_none());
}
