//! Profiles, organizations, and who owns a repository.

use sqlx::PgPool;
use urd_forge::pb::{self, Reason};

use crate::forge::{As, Forge, reason, why};

/// Calls `$method` of `$forge` as `$who`.
macro_rules! call {
    ($forge:expr, $method:ident, $who:expr, $request:expr) => {
        $forge
            .owners()
            .$method($request, $who.options())
            .await
            .map(|answer| answer.into_owned())
    };
}

fn organization(name: &str) -> pb::MakeOrganizationRequest {
    pb::MakeOrganizationRequest {
        name: name.into(),
        ..Default::default()
    }
}

fn member(organization: &str, name: &str, owner: bool) -> pb::SetMemberRequest {
    pb::SetMemberRequest {
        organization: organization.into(),
        name: name.into(),
        owner,
        ..Default::default()
    }
}

fn remove(organization: &str, name: &str) -> pb::RemoveMemberRequest {
    pb::RemoveMemberRequest {
        organization: organization.into(),
        name: name.into(),
        ..Default::default()
    }
}

fn give(repository: &str, owner: Option<&str>) -> pb::SetOwnerRequest {
    pb::SetOwnerRequest {
        repository: repository.into(),
        owner: owner.map(Into::into),
        ..Default::default()
    }
}

fn show(name: &str, display_name: &str, about: &str) -> pb::SetProfileRequest {
    pb::SetProfileRequest {
        name: name.into(),
        display_name: display_name.into(),
        about: about.into(),
        ..Default::default()
    }
}

async fn profile(forge: &Forge, who: &As, name: &str) -> pb::Profile {
    let ask = pb::ProfileRequest {
        name: name.into(),
        ..Default::default()
    };
    let answer = call!(forge, profile_with_options, who, ask).unwrap();
    answer.profile.as_option().unwrap().clone()
}

/// The memberships of a profile, as `name` or `name*` for who runs the organization.
fn memberships(profile: &pb::Profile) -> Vec<String> {
    let mark = |owner| if owner { "*" } else { "" };
    let all = profile.memberships.iter();
    all.map(|m| format!("{}{}", m.name, mark(m.owner)))
        .collect()
}

#[sqlx::test]
async fn a_name_is_of_one_person_or_one_organization(pool: PgPool) {
    let forge = Forge::start(pool, "reserved_names = ['kept']").await;
    let admin = forge.sign_up("admin").await;
    let bob = forge.sign_up("bob").await;
    let make = |name: &'static str| {
        let (forge, bob) = (&forge, &bob);
        async move {
            call!(
                forge,
                make_organization_with_options,
                bob,
                organization(name)
            )
        }
    };
    make("acme").await.unwrap();
    for name in ["acme", "bob", "admin", "kept", "urd"] {
        assert_eq!(reason(make(name).await), Reason::NameTaken, "{name}");
    }
    assert_eq!(reason(make("Acme!").await), Reason::BadName);
    call!(
        forge,
        make_organization_with_options,
        admin,
        organization("kept")
    )
    .unwrap();

    let sign_up = pb::SignUpRequest {
        name: "acme".into(),
        email: "acme@example.com".into(),
        password: crate::forge::PASSWORD.into(),
        ..Default::default()
    };
    let answer = forge
        .client()
        .sign_up_with_options(sign_up, As::default().options())
        .await;
    assert_eq!(reason(answer), Reason::NameTaken);
    let ask = pb::ProfileRequest::default();
    let nobody = call!(forge, profile_with_options, bob, ask);
    assert_eq!(reason(nobody), Reason::NoOwner);
}

#[sqlx::test]
async fn anyone_sees_a_profile_and_its_person_changes_it(pool: PgPool) {
    let forge = Forge::start(pool, "").await;
    let admin = forge.sign_up("admin").await;
    let bob = forge.sign_up("bob").await;
    let edit = show("bob", " Bob B. ", " Writes tests. ");
    call!(forge, set_profile_with_options, bob, edit).unwrap();
    let seen = profile(&forge, &As::default(), "bob").await;
    assert_eq!(
        (seen.display_name.as_str(), seen.about.as_str()),
        ("Bob B.", "Writes tests.")
    );
    assert!(!seen.organization && !seen.changeable && seen.made > 0);
    assert!(profile(&forge, &bob, "bob").await.changeable);
    // Not even by an admin.
    assert!(!profile(&forge, &admin, "bob").await.changeable);
    let edit = show("bob", "Changed", "");
    let answer = call!(forge, set_profile_with_options, admin, edit);
    assert_eq!(reason(answer), Reason::NoOwner);

    let long = "a".repeat(161);
    for (edit, expected) in [
        (show("bob", "a\nb", ""), Reason::BadDisplayName),
        (show("bob", "", "a\nb"), Reason::BadAbout),
        (show("bob", "", &long), Reason::BadAbout),
    ] {
        let answer = call!(forge, set_profile_with_options, bob, edit);
        assert_eq!(reason(answer), expected);
    }
    assert_eq!(profile(&forge, &bob, "bob").await.about, "Writes tests.");
}

#[sqlx::test]
async fn who_may_change_an_organization(pool: PgPool) {
    let forge = Forge::start(pool, "").await;
    let admin = forge.sign_up("admin").await;
    let owner = forge.sign_up("owner").await;
    let plain = forge.sign_up("plain").await;
    let other = forge.sign_up("other").await;
    forge.sign_up("new").await;
    call!(
        forge,
        make_organization_with_options,
        owner,
        organization("acme")
    )
    .unwrap();
    call!(
        forge,
        set_member_with_options,
        owner,
        member("acme", "plain", false)
    )
    .unwrap();

    let not_owner = Some(Reason::NotOwner);
    let not_signed_in = Some(Reason::NotSignedIn);
    for (who, caller, expected) in [
        ("nobody", &As::default(), not_signed_in),
        ("other", &other, not_owner),
        ("member", &plain, not_owner),
        ("owner", &owner, None),
        ("admin", &admin, None),
    ] {
        let answers = [
            call!(
                forge,
                set_profile_with_options,
                caller,
                show("acme", "Acme", "")
            )
            .err(),
            call!(
                forge,
                set_member_with_options,
                caller,
                member("acme", "new", true)
            )
            .err(),
            call!(
                forge,
                remove_member_with_options,
                caller,
                remove("acme", "new")
            )
            .err(),
        ];
        for answer in answers {
            assert_eq!(answer.map(|e| why(&e).0), expected, "{who}");
        }
        let changeable = profile(&forge, caller, "acme").await.changeable;
        assert_eq!(changeable, expected.is_none(), "{who}");
        let set = call!(
            forge,
            set_owner_with_options,
            caller,
            give("app", Some("acme"))
        );
        let list = pb::OrganizationsRequest::default();
        let listed = call!(forge, organizations_with_options, caller, list);
        assert_eq!(set.is_ok(), who == "admin", "{who}");
        assert_eq!(listed.is_ok(), who == "admin", "{who}");
    }
    let missing = call!(
        forge,
        set_member_with_options,
        admin,
        member("nothing", "plain", true)
    );
    assert_eq!(reason(missing), Reason::NoOwner);
    // A person isn't an organization.
    let person = call!(
        forge,
        set_member_with_options,
        owner,
        member("owner", "plain", true)
    );
    assert_eq!(reason(person), Reason::NoOwner);
    let missing = call!(
        forge,
        set_member_with_options,
        owner,
        member("acme", "nobody", true)
    );
    assert_eq!(reason(missing), Reason::NoAccount);
}

#[sqlx::test]
async fn an_organization_always_has_someone_to_run_it(pool: PgPool) {
    let forge = Forge::start(pool, "").await;
    let admin = forge.sign_up("admin").await;
    let alice = forge.sign_up("alice").await;
    let bob = forge.sign_up("bob").await;
    call!(
        forge,
        make_organization_with_options,
        alice,
        organization("acme")
    )
    .unwrap();
    call!(
        forge,
        set_member_with_options,
        alice,
        member("acme", "bob", false)
    )
    .unwrap();
    let demote = member("acme", "alice", false);
    let last = call!(forge, set_member_with_options, alice, demote.clone());
    assert_eq!(reason(last), Reason::LastOwner);
    let last = call!(
        forge,
        remove_member_with_options,
        alice,
        remove("acme", "alice")
    );
    assert_eq!(reason(last), Reason::LastOwner);

    // Someone disabled can't run it.
    call!(
        forge,
        set_member_with_options,
        alice,
        member("acme", "bob", true)
    )
    .unwrap();
    let disable = |disabled| pb::SetDisabledRequest {
        name: "bob".into(),
        disabled,
        ..Default::default()
    };
    let client = forge.client();
    client
        .set_disabled_with_options(disable(true), admin.options())
        .await
        .unwrap();
    let last = call!(forge, set_member_with_options, alice, demote.clone());
    assert_eq!(reason(last), Reason::LastOwner);
    client
        .set_disabled_with_options(disable(false), admin.options())
        .await
        .unwrap();
    let bob = forge
        .sign_in("bob", crate::forge::PASSWORD, &bob)
        .await
        .unwrap();

    call!(forge, set_member_with_options, alice, demote).unwrap();
    assert_eq!(
        memberships(&profile(&forge, &bob, "acme").await),
        ["bob*", "alice"]
    );
    assert_eq!(memberships(&profile(&forge, &bob, "alice").await), ["acme"]);
    // Anyone leaves by themselves.
    call!(
        forge,
        remove_member_with_options,
        alice,
        remove("acme", "alice")
    )
    .unwrap();
    let alone = profile(&forge, &bob, "alice").await;
    assert_eq!(memberships(&alone), [""; 0]);
}

#[sqlx::test]
async fn two_owners_leaving_at_once_leave_one(pool: PgPool) {
    let forge = Forge::start(pool, "").await;
    let alice = forge.sign_up("alice").await;
    let bob = forge.sign_up("bob").await;
    for round in 0..10 {
        let name = format!("acme{round}");
        call!(
            forge,
            make_organization_with_options,
            alice,
            organization(&name)
        )
        .unwrap();
        call!(
            forge,
            set_member_with_options,
            alice,
            member(&name, "bob", true)
        )
        .unwrap();
        let owners = forge.owners();
        let (one, two) = tokio::join!(
            owners.remove_member_with_options(remove(&name, "alice"), alice.options()),
            owners.remove_member_with_options(remove(&name, "bob"), bob.options()),
        );
        assert!(one.is_ok() != two.is_ok(), "round {round}");
    }
}

#[sqlx::test]
async fn an_admin_says_who_owns_a_repository(pool: PgPool) {
    let forge = Forge::start(pool, "").await;
    let admin = forge.sign_up("admin").await;
    call!(
        forge,
        make_organization_with_options,
        admin,
        organization("acme")
    )
    .unwrap();
    for (repository, owner) in [("b", "admin"), ("a/x", "acme"), ("a/y", "admin")] {
        call!(
            forge,
            set_owner_with_options,
            admin,
            give(repository, Some(owner))
        )
        .unwrap();
    }
    call!(
        forge,
        set_owner_with_options,
        admin,
        give("a/y", Some("acme"))
    )
    .unwrap();
    let missing = call!(
        forge,
        set_owner_with_options,
        admin,
        give("b", Some("nobody"))
    );
    assert_eq!(reason(missing), Reason::NoOwner);
    let bad = call!(
        forge,
        set_owner_with_options,
        admin,
        give("../b", Some("acme"))
    );
    assert_eq!(reason(bad), Reason::BadName);

    let owned = async || {
        let ask = pb::OwnedRepositoriesRequest::default();
        let answer = call!(forge, owned_repositories_with_options, As::default(), ask).unwrap();
        let all = answer.repositories.into_iter();
        all.map(|r| format!("{} {}", r.name, r.owner))
            .collect::<Vec<_>>()
    };
    assert_eq!(owned().await, ["a/x acme", "a/y acme", "b admin"]);
    let acme = profile(&forge, &As::default(), "acme").await;
    assert_eq!(acme.repositories, ["a/x", "a/y"]);
    let ask = pb::OrganizationsRequest::default();
    let list = call!(forge, organizations_with_options, admin, ask).unwrap();
    assert_eq!(
        (
            list.organizations[0].members,
            list.organizations[0].repositories
        ),
        (1, 2)
    );

    call!(forge, set_owner_with_options, admin, give("b", None)).unwrap();
    assert_eq!(owned().await, ["a/x acme", "a/y acme"]);

    let ask = pb::EventsRequest {
        limit: 1,
        ..Default::default()
    };
    let answer = forge
        .client()
        .events_with_options(ask, admin.options())
        .await
        .unwrap()
        .into_owned();
    let event = &answer.events[0];
    assert_eq!(
        (event.subject.as_deref(), event.what.as_str()),
        (Some("b"), "left without an owner")
    );
}

/// A red square, as a PNG file.
const RED: &str = "iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAEElEQVR4nGP4z8AARAwQCgAf7gP9i18U1AAAAABJRU5ErkJggg==";

fn picture(name: &str, banner: bool, content: &[u8]) -> pb::SetPictureRequest {
    pb::SetPictureRequest {
        name: name.into(),
        banner,
        content: content.to_vec(),
        ..Default::default()
    }
}

async fn pictured(forge: &Forge) -> Vec<(String, String)> {
    let answer = call!(
        forge,
        pictured_with_options,
        As::default(),
        pb::PicturedRequest::default()
    );
    let owners = answer.unwrap().owners;
    owners.into_iter().map(|of| (of.name, of.picture)).collect()
}

#[sqlx::test]
async fn people_and_organizations_choose_their_pictures(pool: PgPool) {
    use base64::Engine as _;
    let red = base64::engine::general_purpose::STANDARD
        .decode(RED)
        .unwrap();
    let forge = Forge::start(pool, "").await;
    let _admin = forge.sign_up("admin").await;
    let alice = forge.sign_up("alice").await;
    let bob = forge.sign_up("bob").await;
    let acme = organization("acme");
    call!(forge, make_organization_with_options, alice, acme).unwrap();

    for (name, banner) in [("alice", false), ("alice", true), ("acme", false)] {
        let set = picture(name, banner, &red);
        let id = call!(forge, set_picture_with_options, alice, set)
            .unwrap()
            .id;
        let shown = profile(&forge, &As::default(), name).await;
        assert_eq!(if banner { shown.banner } else { shown.picture }, id);
        let ask = pb::PictureRequest {
            id,
            ..Default::default()
        };
        let found = call!(forge, picture_with_options, As::default(), ask).unwrap();
        assert_eq!(found.media_type, "image/png");
        assert!(found.content.starts_with(b"\x89PNG"));
    }
    let names: Vec<_> = pictured(&forge).await.into_iter().map(|of| of.0).collect();
    assert_eq!(names, ["acme", "alice"]);

    // Of oneself, and of what one runs.
    let others = call!(
        forge,
        set_picture_with_options,
        bob,
        picture("alice", false, &red)
    );
    assert_eq!(reason(others), Reason::NoOwner);
    let others = call!(
        forge,
        set_picture_with_options,
        bob,
        picture("acme", false, &[])
    );
    assert_eq!(reason(others), Reason::NotOwner);
    let visitor = As::default();
    let others = call!(
        forge,
        set_picture_with_options,
        visitor,
        picture("bob", false, &red)
    );
    assert_eq!(reason(others), Reason::NotSignedIn);
    let text = call!(
        forge,
        set_picture_with_options,
        bob,
        picture("bob", false, b"<svg/>")
    );
    assert_eq!(reason(text), Reason::BadPicture);

    // A file as large as one may be is read: it is the forge that says it is none.
    let large = call!(
        forge,
        set_picture_with_options,
        bob,
        picture("bob", false, &vec![7; 8 * 1024 * 1024])
    );
    assert_eq!(reason(large), Reason::BadPicture);

    let none = picture("alice", false, &[]);
    call!(forge, set_picture_with_options, alice, none).unwrap();
    let shown = profile(&forge, &alice, "alice").await;
    assert_eq!(shown.picture, "");
    assert_ne!(shown.banner, "");
}

#[sqlx::test]
async fn an_organization_is_deleted_and_its_name_stays_taken(pool: PgPool) {
    use base64::Engine as _;
    let red = base64::engine::general_purpose::STANDARD
        .decode(RED)
        .unwrap();
    let forge = Forge::start(pool, "").await;
    let admin = forge.sign_up("admin").await;
    let alice = forge.sign_up("alice").await;
    let bob = forge.sign_up("bob").await;
    let acme = organization("acme");
    call!(forge, make_organization_with_options, alice, acme.clone()).unwrap();
    let join = member("acme", "bob", false);
    call!(forge, set_member_with_options, alice, join).unwrap();
    let face = picture("acme", false, &red);
    call!(forge, set_picture_with_options, alice, face).unwrap();
    call!(
        forge,
        set_owner_with_options,
        admin,
        give("tools", Some("acme"))
    )
    .unwrap();

    let delete = |confirm: &str| pb::DeleteOrganizationRequest {
        name: "acme".into(),
        confirm: confirm.into(),
        ..Default::default()
    };
    let refused = call!(forge, delete_organization_with_options, bob, delete("acme"));
    assert_eq!(reason(refused), Reason::NotOwner);
    let refused = call!(
        forge,
        delete_organization_with_options,
        alice,
        delete("acm")
    );
    assert_eq!(reason(refused), Reason::NotConfirmed);
    call!(
        forge,
        delete_organization_with_options,
        alice,
        delete("acme")
    )
    .unwrap();

    let ask = pb::ProfileRequest {
        name: "acme".into(),
        ..Default::default()
    };
    let gone = call!(forge, profile_with_options, alice, ask);
    assert_eq!(reason(gone), Reason::NoOwner);
    assert_eq!(pictured(&forge).await, []);
    let alone = profile(&forge, &bob, "bob").await;
    assert_eq!(memberships(&alone), [""; 0]);
    let owned = pb::OwnedRepositoriesRequest::default();
    let owned = call!(forge, owned_repositories_with_options, alice, owned).unwrap();
    assert_eq!(owned.repositories.len(), 0);
    let again = call!(forge, make_organization_with_options, alice, acme);
    assert_eq!(reason(again), Reason::NameTaken);
}
