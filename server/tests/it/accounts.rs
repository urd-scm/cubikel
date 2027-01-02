//! What each call does, and to whom it is refused.

use sqlx::PgPool;
use urd_forge::pb::{self, Reason, SignUpPolicy};

use crate::forge::{As, Forge, PASSWORD, reason, signed, why};

fn sign_up(name: &str, password: &str, code: Option<&str>) -> pb::SignUpRequest {
    pb::SignUpRequest {
        name: name.into(),
        email: format!("{name}@example.com"),
        password: password.into(),
        code: code.map(Into::into),
        ..Default::default()
    }
}

fn set_admin(name: &str, admin: bool) -> pb::SetAdminRequest {
    pb::SetAdminRequest {
        name: name.into(),
        admin,
        ..Default::default()
    }
}

fn set_disabled(name: &str, disabled: bool) -> pb::SetDisabledRequest {
    pb::SetDisabledRequest {
        name: name.into(),
        disabled,
        ..Default::default()
    }
}

fn make(name: &str) -> pb::MakeAccountRequest {
    pb::MakeAccountRequest {
        name: name.into(),
        email: format!("{name}@example.com"),
        ..Default::default()
    }
}

fn make_link(name: &str) -> pb::MakeLinkRequest {
    pb::MakeLinkRequest {
        name: name.into(),
        ..Default::default()
    }
}

fn use_link(token: &str, password: &str) -> pb::UseLinkRequest {
    pb::UseLinkRequest {
        token: token.into(),
        password: password.into(),
        ..Default::default()
    }
}

fn change(current: &str, password: &str) -> pb::ChangePasswordRequest {
    pb::ChangePasswordRequest {
        current: current.into(),
        password: password.into(),
        ..Default::default()
    }
}

fn open_to(who: SignUpPolicy) -> pb::SetSignUpRequest {
    pb::SetSignUpRequest {
        sign_up: who.into(),
        ..Default::default()
    }
}

/// Calls `$method` of `$forge` as `$who`.
macro_rules! call {
    ($forge:expr, $method:ident, $who:expr, $request:expr) => {
        $forge
            .client()
            .$method($request, $who.options())
            .await
            .map(|answer| answer.into_owned())
    };
}

#[sqlx::test]
async fn the_first_account_needs_the_code_and_is_the_only_admin(pool: PgPool) {
    let forge = Forge::start(pool, "").await;
    let nobody = As::default();
    let instance = call!(
        forge,
        instance_with_options,
        nobody,
        pb::InstanceRequest::default()
    )
    .unwrap();
    assert!(instance.empty);
    assert_eq!(instance.sign_up, SignUpPolicy::Anyone);
    for code in [None, Some(""), Some("wrong")] {
        let ask = sign_up("alice", PASSWORD, code);
        assert_eq!(
            reason(call!(forge, sign_up_with_options, nobody, ask)),
            Reason::WrongCode
        );
    }
    let alice = forge.sign_up("alice").await;
    assert!(forge.me(&alice).await.unwrap().admin);
    let bob = call!(
        forge,
        sign_up_with_options,
        nobody,
        sign_up("bob", PASSWORD, None)
    )
    .unwrap();
    assert!(
        !forge
            .me(&signed(bob.session.as_option()))
            .await
            .unwrap()
            .admin
    );
    // The code makes the first account, not every admin.
    let carol = forge.sign_up("carol").await;
    assert!(!forge.me(&carol).await.unwrap().admin);
    let instance = call!(
        forge,
        instance_with_options,
        nobody,
        pb::InstanceRequest::default()
    )
    .unwrap();
    assert!(!instance.empty);
}

#[sqlx::test]
async fn names_and_passwords_that_are_refused(pool: PgPool) {
    let forge = Forge::start(pool, "reserved_names = ['dora']").await;
    let alice = forge.sign_up("alice").await;
    let nobody = As::default();
    for (name, password, expected) in [
        ("Bob", PASSWORD, Reason::BadName),
        ("", PASSWORD, Reason::BadName),
        ("bob", "short", Reason::BadPassword),
        ("alice", PASSWORD, Reason::NameTaken),
        ("urd", PASSWORD, Reason::NameTaken),
        ("dora", PASSWORD, Reason::NameTaken),
    ] {
        let ask = sign_up(name, password, None);
        assert_eq!(
            reason(call!(forge, sign_up_with_options, nobody, ask)),
            expected,
            "{name}"
        );
    }
    // An admin gives a name kept for someone, and never one that is never given.
    call!(forge, make_account_with_options, alice, make("dora")).unwrap();
    for name in ["urd", "alice", "dora"] {
        let answer = call!(forge, make_account_with_options, alice, make(name));
        assert_eq!(reason(answer), Reason::NameTaken, "{name}");
    }
}

/// Every call, by someone not signed in, someone signed in, someone disabled and an admin.
#[sqlx::test]
async fn who_may_call_what(pool: PgPool) {
    let forge = Forge::start(pool, "").await;
    let admin = forge.sign_up("admin").await;
    let bob = forge.sign_up("bob").await;
    let gone = forge.sign_up("gone").await;
    call!(
        forge,
        set_disabled_with_options,
        admin,
        set_disabled("gone", true)
    )
    .unwrap();
    let stranger = As {
        token: "not-a-session".into(),
        ..As::default()
    };

    /// What `$request` answers to the four, by its reason, or `None` when it is allowed.
    macro_rules! table {
        ($($method:ident($request:expr): $member:expr, $admin:expr;)*) => {$(
            for (who, caller, expected) in [
                ("nobody", &As::default(), Some(Reason::NotSignedIn)),
                ("stranger", &stranger, Some(Reason::NotSignedIn)),
                ("disabled", &gone, Some(Reason::NotSignedIn)),
                ("member", &bob, $member),
                ("admin", &admin, $admin),
            ] {
                let answer = call!(forge, $method, caller, $request);
                assert_eq!(answer.err().map(|e| why(&e).0), expected, "{} by {who}", stringify!($method));
            }
        )*};
    }
    let not_admin = Some(Reason::NotAdmin);
    table! {
        me_with_options(pb::MeRequest::default()): None, None;
        change_password_with_options(change("wrong password", PASSWORD)):
            Some(Reason::WrongCredentials), Some(Reason::WrongCredentials);
        sessions_with_options(pb::SessionsRequest::default()): None, None;
        end_session_with_options(pb::EndSessionRequest::default()): None, None;
        overview_with_options(pb::OverviewRequest::default()): not_admin, None;
        events_with_options(pb::EventsRequest::default()): not_admin, None;
        people_with_options(pb::PeopleRequest::default()): not_admin, None;
        make_account_with_options(make("new")): not_admin, None;
        make_link_with_options(make_link("new")): not_admin, None;
        set_admin_with_options(set_admin("new", true)): not_admin, None;
        set_disabled_with_options(set_disabled("new", true)): not_admin, None;
        set_sign_up_with_options(open_to(SignUpPolicy::Admins)): not_admin, None;
    }
}

#[sqlx::test]
async fn signing_in_and_out(pool: PgPool) {
    let forge = Forge::start(pool, "").await;
    let alice = forge.sign_up("alice").await;
    let nobody = As::default();
    // The same answer whether the name or the password is wrong.
    let wrong = forge
        .sign_in("alice", "not the password", &nobody)
        .await
        .err()
        .unwrap();
    let unknown = forge
        .sign_in("nobody", PASSWORD, &nobody)
        .await
        .err()
        .unwrap();
    assert_eq!(why(&wrong), why(&unknown));
    assert_eq!(wrong.message, unknown.message);
    assert_eq!(why(&wrong).0, Reason::WrongCredentials);

    let again = forge.sign_in("alice", PASSWORD, &nobody).await.unwrap();
    assert_ne!(again.token, alice.token);
    call!(
        forge,
        sign_out_with_options,
        again,
        pb::SignOutRequest::default()
    )
    .unwrap();
    assert_eq!(reason(forge.me(&again).await), Reason::NotSignedIn);
    call!(
        forge,
        sign_out_with_options,
        again,
        pb::SignOutRequest::default()
    )
    .unwrap();
    assert_eq!(forge.me(&alice).await.unwrap().name, "alice");
}

#[sqlx::test]
async fn neither_a_password_nor_a_token_is_kept(pool: PgPool) {
    let forge = Forge::start(pool, "").await;
    let alice = forge.sign_up("alice").await;
    let link = call!(forge, make_link_with_options, alice, make_link("alice")).unwrap();
    let kept: String = sqlx::query_scalar(
        "SELECT concat((SELECT string_agg(a::text, ' ') FROM accounts a),
                       (SELECT string_agg(s::text, ' ') FROM sessions s),
                       (SELECT string_agg(l::text, ' ') FROM password_links l),
                       (SELECT string_agg(g::text, ' ') FROM account_log g))",
    )
    .fetch_one(&forge.pool)
    .await
    .unwrap();
    assert!(kept.contains("$argon2id$"));
    for secret in [
        PASSWORD,
        &alice.token,
        &link.link.as_option().unwrap().token,
    ] {
        assert!(!kept.contains(secret));
    }
}

#[sqlx::test]
async fn a_session_ends_when_it_is_not_used(pool: PgPool) {
    let forge = Forge::start(pool, "").await;
    let alice = forge.sign_up("alice").await;
    // Used after 29 days, it lasts 30 more.
    forge
        .sql("UPDATE sessions SET used = now() - interval '29 days', expires = now() + interval '1 day'")
        .await;
    forge.me(&alice).await.unwrap();
    let sessions = call!(
        forge,
        sessions_with_options,
        alice,
        pb::SessionsRequest::default()
    )
    .unwrap();
    let session = &sessions.sessions[0];
    assert!(session.expires - session.used >= 29 * 86_400_000);
    assert_eq!((session.agent.as_str(), session.current), ("Firefox", true));
    forge.sql("UPDATE sessions SET expires = now()").await;
    assert_eq!(reason(forge.me(&alice).await), Reason::NotSignedIn);
    forge.store.clean().await.unwrap();
    let left: i64 = sqlx::query_scalar("SELECT count(*) FROM sessions")
        .fetch_one(&forge.pool)
        .await
        .unwrap();
    assert_eq!(left, 0);
}

#[sqlx::test]
async fn a_person_ends_their_own_sessions_only(pool: PgPool) {
    let forge = Forge::start(pool, "").await;
    let alice = forge.sign_up("alice").await;
    let bob = forge.sign_up("bob").await;
    let other = forge
        .sign_in("alice", PASSWORD, &As::default())
        .await
        .unwrap();
    let sessions = call!(
        forge,
        sessions_with_options,
        alice,
        pb::SessionsRequest::default()
    )
    .unwrap();
    assert_eq!(sessions.sessions.len(), 2);
    let id = sessions.sessions.iter().find(|s| !s.current).unwrap().id;
    let end = pb::EndSessionRequest {
        id,
        ..Default::default()
    };
    call!(forge, end_session_with_options, bob, end.clone()).unwrap();
    forge.me(&other).await.unwrap();
    call!(forge, end_session_with_options, alice, end).unwrap();
    assert_eq!(reason(forge.me(&other).await), Reason::NotSignedIn);
    forge.me(&alice).await.unwrap();
}

#[sqlx::test]
async fn changing_a_password_ends_the_other_sessions(pool: PgPool) {
    let forge = Forge::start(pool, "").await;
    let alice = forge.sign_up("alice").await;
    let other = forge
        .sign_in("alice", PASSWORD, &As::default())
        .await
        .unwrap();
    let new = "another password";
    for (current, password, expected) in [
        ("wrong", new, Reason::WrongCredentials),
        (PASSWORD, "short", Reason::BadPassword),
    ] {
        let answer = call!(
            forge,
            change_password_with_options,
            alice,
            change(current, password)
        );
        assert_eq!(reason(answer), expected);
    }
    call!(
        forge,
        change_password_with_options,
        alice,
        change(PASSWORD, new)
    )
    .unwrap();
    forge.me(&alice).await.unwrap();
    assert_eq!(reason(forge.me(&other).await), Reason::NotSignedIn);
    let old = forge.sign_in("alice", PASSWORD, &As::default()).await;
    assert_eq!(reason(old), Reason::WrongCredentials);
    forge.sign_in("alice", new, &As::default()).await.unwrap();
}

#[sqlx::test]
async fn a_link_chooses_a_password_once(pool: PgPool) {
    let forge = Forge::start(pool, "").await;
    let admin = forge.sign_up("admin").await;
    let nobody = As::default();
    let made = call!(forge, make_account_with_options, admin, make("bob")).unwrap();
    assert!(!made.account.as_option().unwrap().has_password);
    let first = made.link.as_option().unwrap().token.clone();
    assert_eq!(
        reason(forge.sign_in("bob", "", &nobody).await),
        Reason::WrongCredentials
    );
    // A new link takes the place of the one before.
    let link = call!(forge, make_link_with_options, admin, make_link("bob")).unwrap();
    let token = link.link.as_option().unwrap().token.clone();
    for bad in [first.as_str(), "", "nonsense"] {
        let answer = call!(
            forge,
            use_link_with_options,
            nobody,
            use_link(bad, PASSWORD)
        );
        assert_eq!(reason(answer), Reason::BadLink, "{bad}");
    }
    let ask = pb::LinkRequest {
        token: token.clone(),
        ..Default::default()
    };
    assert_eq!(
        call!(forge, link_with_options, nobody, ask).unwrap().name,
        "bob"
    );
    // A password that is refused doesn't use it up.
    let short = call!(
        forge,
        use_link_with_options,
        nobody,
        use_link(&token, "short")
    );
    assert_eq!(reason(short), Reason::BadPassword);
    let used = call!(
        forge,
        use_link_with_options,
        nobody,
        use_link(&token, PASSWORD)
    )
    .unwrap();
    let bob = signed(used.session.as_option());
    assert_eq!(forge.me(&bob).await.unwrap().name, "bob");
    let again = call!(
        forge,
        use_link_with_options,
        nobody,
        use_link(&token, PASSWORD)
    );
    assert_eq!(reason(again), Reason::BadLink);

    // For a password that was lost, it ends the sessions there were; and it gets too old.
    let link = call!(forge, make_link_with_options, admin, make_link("bob")).unwrap();
    let token = link.link.as_option().unwrap().token.clone();
    call!(
        forge,
        use_link_with_options,
        nobody,
        use_link(&token, "another password")
    )
    .unwrap();
    assert_eq!(reason(forge.me(&bob).await), Reason::NotSignedIn);
    let link = call!(forge, make_link_with_options, admin, make_link("bob")).unwrap();
    let token = link.link.as_option().unwrap().token.clone();
    forge.sql("UPDATE password_links SET expires = now()").await;
    let old = call!(
        forge,
        use_link_with_options,
        nobody,
        use_link(&token, PASSWORD)
    );
    assert_eq!(reason(old), Reason::BadLink);
}

#[sqlx::test]
async fn disabling_an_account_ends_all_it_can_do(pool: PgPool) {
    let forge = Forge::start(pool, "").await;
    let admin = forge.sign_up("admin").await;
    let bob = forge.sign_up("bob").await;
    let nobody = As::default();
    let link = call!(forge, make_link_with_options, admin, make_link("bob")).unwrap();
    let token = link.link.as_option().unwrap().token.clone();
    let done = call!(
        forge,
        set_disabled_with_options,
        admin,
        set_disabled("bob", true)
    )
    .unwrap();
    assert!(done.account.as_option().unwrap().disabled.is_some());
    assert_eq!(reason(forge.me(&bob).await), Reason::NotSignedIn);
    assert_eq!(
        reason(forge.sign_in("bob", PASSWORD, &nobody).await),
        Reason::Disabled
    );
    // Only who has the password learns that it is disabled.
    let wrong = forge.sign_in("bob", "not the password", &nobody).await;
    assert_eq!(reason(wrong), Reason::WrongCredentials);
    let used = call!(
        forge,
        use_link_with_options,
        nobody,
        use_link(&token, PASSWORD)
    );
    assert_eq!(reason(used), Reason::BadLink);
    let link = call!(forge, make_link_with_options, admin, make_link("bob"));
    assert_eq!(reason(link), Reason::Disabled);
    // Its name stays its own.
    let taken = call!(
        forge,
        sign_up_with_options,
        nobody,
        sign_up("bob", PASSWORD, None)
    );
    assert_eq!(reason(taken), Reason::NameTaken);
    call!(
        forge,
        set_disabled_with_options,
        admin,
        set_disabled("bob", false)
    )
    .unwrap();
    assert_eq!(reason(forge.me(&bob).await), Reason::NotSignedIn);
    forge.sign_in("bob", PASSWORD, &nobody).await.unwrap();
}

#[sqlx::test]
async fn the_last_admin_stays(pool: PgPool) {
    let forge = Forge::start(pool, "").await;
    let alice = forge.sign_up("alice").await;
    let bob = forge.sign_up("bob").await;
    let last = |answer: Result<_, _>| assert_eq!(reason(answer), Reason::LastAdmin);
    last(call!(
        forge,
        set_admin_with_options,
        alice,
        set_admin("alice", false)
    ));
    // An admin who can't sign in yet doesn't count.
    let mut carol = make("carol");
    carol.admin = true;
    call!(forge, make_account_with_options, alice, carol).unwrap();
    last(call!(
        forge,
        set_admin_with_options,
        alice,
        set_admin("alice", false)
    ));
    let disabled = call!(
        forge,
        set_disabled_with_options,
        alice,
        set_disabled("alice", true)
    );
    assert_eq!(reason(disabled), Reason::LastAdmin);
    call!(forge, set_admin_with_options, alice, set_admin("bob", true)).unwrap();
    call!(
        forge,
        set_admin_with_options,
        bob,
        set_admin("alice", false)
    )
    .unwrap();
    // At once: alice's session is no longer an admin's.
    let answer = call!(
        forge,
        people_with_options,
        alice,
        pb::PeopleRequest::default()
    );
    assert_eq!(reason(answer), Reason::NotAdmin);
    let missing = call!(
        forge,
        set_admin_with_options,
        bob,
        set_admin("nobody", true)
    );
    assert_eq!(reason(missing), Reason::NoAccount);
}

#[sqlx::test]
async fn admins_say_who_makes_accounts(pool: PgPool) {
    let forge = Forge::start(pool, "").await;
    let admin = forge.sign_up("admin").await;
    let nobody = As::default();
    call!(
        forge,
        set_sign_up_with_options,
        admin,
        open_to(SignUpPolicy::Admins)
    )
    .unwrap();
    let ask = sign_up("bob", PASSWORD, Some(&forge.code));
    assert_eq!(
        reason(call!(forge, sign_up_with_options, nobody, ask.clone())),
        Reason::SignUpClosed
    );
    call!(
        forge,
        set_sign_up_with_options,
        admin,
        open_to(SignUpPolicy::Anyone)
    )
    .unwrap();
    call!(forge, sign_up_with_options, nobody, ask).unwrap();
}

#[sqlx::test]
async fn the_configuration_wins_over_admins(pool: PgPool) {
    let forge = Forge::start(pool, "sign_up = 'admins'").await;
    // The first account is made all the same.
    let admin = forge.sign_up("admin").await;
    let nobody = As::default();
    let instance = call!(
        forge,
        instance_with_options,
        nobody,
        pb::InstanceRequest::default()
    )
    .unwrap();
    assert!(instance.sign_up_fixed);
    assert_eq!(instance.sign_up, SignUpPolicy::Admins);
    let bob = call!(
        forge,
        sign_up_with_options,
        nobody,
        sign_up("bob", PASSWORD, None)
    );
    assert_eq!(reason(bob), Reason::SignUpClosed);
    let set = call!(
        forge,
        set_sign_up_with_options,
        admin,
        open_to(SignUpPolicy::Anyone)
    );
    assert_eq!(reason(set), Reason::Fixed);
}

#[sqlx::test]
async fn people_come_in_pages(pool: PgPool) {
    let forge = Forge::start(pool, "").await;
    let admin = forge.sign_up("m").await;
    for name in ["a-b", "a", "z", "a.b"] {
        call!(forge, make_account_with_options, admin, make(name)).unwrap();
    }
    let page = |after: Option<&str>| pb::PeopleRequest {
        after: after.map(Into::into),
        limit: 2,
        ..Default::default()
    };
    let mut seen = Vec::new();
    let mut after = None;
    loop {
        let answer = call!(forge, people_with_options, admin, page(after.as_deref())).unwrap();
        seen.extend(answer.accounts.into_iter().map(|a| a.name));
        if !answer.more {
            break;
        }
        after = seen.last().cloned();
    }
    assert_eq!(seen, ["a", "a-b", "a.b", "m", "z"]);
}

#[sqlx::test]
async fn wrong_passwords_are_limited_by_place_and_account(pool: PgPool) {
    let forge = Forge::start(pool, "").await;
    forge.sign_up("alice").await;
    forge.sign_up("bob").await;
    let (here, there) = (As::from("192.0.2.1"), As::from("192.0.2.2"));
    // The right one doesn't count.
    for _ in 0..12 {
        forge.sign_in("alice", PASSWORD, &here).await.unwrap();
    }
    for _ in 0..10 {
        let wrong = forge.sign_in("alice", "not the password", &here).await;
        assert_eq!(reason(wrong), Reason::WrongCredentials);
    }
    let refused = forge.sign_in("alice", PASSWORD, &here).await.err().unwrap();
    let (reason, wait) = why(&refused);
    assert_eq!(reason, Reason::TooManyTries);
    assert!((1..=900).contains(&wait.unwrap()), "{wait:?}");
    // Others are not kept out: not this account elsewhere, nor another account here.
    forge.sign_in("alice", PASSWORD, &there).await.unwrap();
    forge.sign_in("bob", PASSWORD, &here).await.unwrap();
    forge
        .sql("UPDATE tries SET at = at - interval '15 minutes'")
        .await;
    forge.sign_in("alice", PASSWORD, &here).await.unwrap();
}

#[sqlx::test]
async fn one_place_makes_few_accounts(pool: PgPool) {
    let forge = Forge::start(pool, "").await;
    forge.sign_up("admin").await;
    let here = As::from("2001:db8::1");
    for n in 0..10 {
        let ask = sign_up(&format!("n{n}"), PASSWORD, None);
        call!(forge, sign_up_with_options, here, ask).unwrap();
    }
    // Another address of the same network.
    let same = As::from("2001:db8::2");
    let ask = sign_up("more", PASSWORD, None);
    let refused = call!(forge, sign_up_with_options, same, ask.clone());
    assert_eq!(reason(refused), Reason::TooManyTries);
    call!(
        forge,
        sign_up_with_options,
        As::from("2001:db8:0:1::1"),
        ask
    )
    .unwrap();
}

#[sqlx::test]
async fn what_admins_do_is_logged(pool: PgPool) {
    let forge = Forge::start(pool, "").await;
    let admin = forge.sign_up("admin").await;
    call!(forge, make_account_with_options, admin, make("bob")).unwrap();
    call!(forge, set_admin_with_options, admin, set_admin("bob", true)).unwrap();
    call!(
        forge,
        set_disabled_with_options,
        admin,
        set_disabled("bob", true)
    )
    .unwrap();
    let log: Vec<(Option<String>, Option<String>, String)> = sqlx::query_as(
        "SELECT b.name, a.name, what FROM account_log
         LEFT JOIN accounts b ON b.id = by LEFT JOIN accounts a ON a.id = account ORDER BY account_log.id",
    )
    .fetch_all(&forge.pool)
    .await
    .unwrap();
    let log: Vec<_> = log
        .iter()
        .map(|(by, of, what)| {
            format!(
                "{} {} {what}",
                by.as_deref().unwrap_or("-"),
                of.as_deref().unwrap_or("-")
            )
        })
        .collect();
    assert_eq!(
        log,
        [
            "admin admin signed up, first and admin",
            "admin bob made",
            "admin bob link to choose a password made",
            "admin bob made an admin",
            "admin bob disabled",
        ]
    );
}

#[sqlx::test]
async fn admins_see_how_many_accounts_there_are_and_what_was_done(pool: PgPool) {
    let forge = Forge::start(pool, "").await;
    let alice = forge.sign_up("alice").await;
    forge.sign_up("bob").await;
    call!(forge, make_account_with_options, alice, make("carol")).unwrap();
    call!(
        forge,
        set_disabled_with_options,
        alice,
        set_disabled("bob", true)
    )
    .unwrap();
    call!(
        forge,
        set_sign_up_with_options,
        alice,
        open_to(SignUpPolicy::Admins)
    )
    .unwrap();

    let ask = pb::OverviewRequest::default();
    let counts = call!(forge, overview_with_options, alice, ask).unwrap();
    assert_eq!(
        (
            counts.accounts,
            counts.admins,
            counts.disabled,
            counts.waiting
        ),
        (3, 1, 1, 1)
    );

    let mut seen = Vec::new();
    let mut before = None;
    loop {
        let ask = pb::EventsRequest {
            before,
            limit: 2,
            ..Default::default()
        };
        let answer = call!(forge, events_with_options, alice, ask).unwrap();
        before = answer.events.last().map(|e| e.id);
        seen.extend(answer.events.into_iter().map(|e| {
            let name = |who: Option<String>| who.unwrap_or_else(|| "-".into());
            format!("{} {}: {}", name(e.by), name(e.account), e.what)
        }));
        if !answer.more {
            break;
        }
    }
    assert_eq!(
        seen,
        [
            "alice -: sign-up closed: admins only",
            "alice bob: disabled",
            "alice carol: link to choose a password made",
            "alice carol: made",
            "bob bob: signed up",
            "alice alice: signed up, first and admin",
        ]
    );
}

#[sqlx::test]
async fn an_account_has_an_address_of_its_own(pool: PgPool) {
    let forge = Forge::start(pool, "").await;
    let admin = forge.sign_up("admin").await;
    let with = |name: &str, email: &str| pb::SignUpRequest {
        email: email.into(),
        ..sign_up(name, PASSWORD, None)
    };
    let nobody = As::from("192.0.2.1");
    for wrong in ["", "bob", "bob@example.com\r\nBcc: x@y"] {
        let refused = call!(forge, sign_up_with_options, nobody, with("bob", wrong));
        assert_eq!(reason(refused), Reason::BadEmail);
    }
    let taken = with("bob", "ADMIN@example.com");
    let taken = call!(forge, sign_up_with_options, nobody, taken);
    assert_eq!(reason(taken), Reason::EmailTaken);
    // The name isn't lost with the account that wasn't made.
    let bob = with("bob", " bob@example.com ");
    let bob = call!(forge, sign_up_with_options, nobody, bob).unwrap();
    let bob = signed(bob.session.as_option());
    let me = async |who: &As| {
        let me = call!(forge, me_with_options, who, pb::MeRequest::default());
        me.unwrap().account.as_option().unwrap().clone()
    };
    assert_eq!(me(&bob).await.email, "bob@example.com");
    assert_eq!(me(&bob).await.display_name, "bob");

    let change = |email: &str, current: &str| pb::ChangeEmailRequest {
        email: email.into(),
        current: current.into(),
        ..Default::default()
    };
    let refused = change("b@example.com", "not my password");
    let refused = call!(forge, change_email_with_options, bob, refused);
    assert_eq!(reason(refused), Reason::WrongCredentials);
    let refused = change("admin@Example.com", PASSWORD);
    let refused = call!(forge, change_email_with_options, bob, refused);
    assert_eq!(reason(refused), Reason::EmailTaken);
    // Only its letters change: it is still the same person's.
    for email in ["Bob@example.com", "b@example.com"] {
        let changed = change(email, PASSWORD);
        call!(forge, change_email_with_options, bob, changed).unwrap();
        assert_eq!(me(&bob).await.email, email);
    }

    // By an admin too.
    let none = pb::MakeAccountRequest {
        name: "cy".into(),
        ..Default::default()
    };
    let refused = call!(forge, make_account_with_options, admin, none);
    assert_eq!(reason(refused), Reason::BadEmail);
}
