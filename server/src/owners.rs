//! The service `forge.accounts.v1.Owners` (see its definition in `proto/`).

use std::future::Future;
use std::sync::Arc;

use connectrpc::{ConnectError, RequestContext, Response, ServiceRequest, ServiceResult};

use crate::accounts::{Accounts, Answer, Client, Inner, methods, no_account, page, refused, taken};
use crate::pb::{self, Reason};
use crate::pictures::{self, Use};
use crate::rules;
use crate::store::{Account, Limit, Membered, Membership};

/// The service, over what the one of the accounts holds.
#[derive(Clone)]
pub struct Owners(Arc<Inner>);

impl Owners {
    /// The service beside `accounts`.
    pub fn new(accounts: &Accounts) -> Self {
        Self(accounts.inner())
    }
}

fn no_organization(name: &str) -> crate::accounts::Failure {
    refused(
        Reason::NoOwner,
        format!("There is no organization named {name}."),
    )
}

fn membership(of: Membership) -> pb::Membership {
    pb::Membership {
        name: of.name,
        display_name: of.display_name,
        owner: of.owner,
        ..Default::default()
    }
}

fn shown(name: &str) -> Answer<&str> {
    rules::display_name(name).ok_or_else(|| {
        refused(
            Reason::BadDisplayName,
            format!(
                "A display name has {} characters at most, all of them visible.",
                rules::MAX_DISPLAY_NAME
            ),
        )
    })
}

impl Inner {
    async fn profile(
        &self,
        client: &Client,
        ask: &pb::ProfileRequest,
    ) -> Answer<pb::ProfileResponse> {
        let found = self.store.profile(&ask.name).await?;
        let Some(profile) = found else {
            return Err(refused(
                Reason::NoOwner,
                format!("There is no one named {}.", ask.name),
            ));
        };
        let viewer = self.viewer(client).await?;
        let changeable = match &viewer {
            Some(viewer) if profile.organization => {
                viewer.admin || self.store.runs(viewer.id, &profile.name).await?
            }
            Some(viewer) => viewer.name == profile.name,
            None => false,
        };
        let viewer = viewer.map(|viewer| viewer.id);
        let memberships = if profile.organization {
            self.store.members(&profile.name).await?
        } else {
            self.store.organizations_of(&profile.name).await?
        };
        let profile = pb::Profile {
            memberships: memberships.into_iter().map(membership).collect(),
            repositories: self.store.repositories_of(&profile.name, viewer).await?,
            changeable,
            name: profile.name,
            organization: profile.organization,
            display_name: profile.display_name,
            about: profile.about,
            made: profile.made,
            picture: profile.picture.unwrap_or_default(),
            banner: profile.banner.unwrap_or_default(),
            ..Default::default()
        };
        Ok(pb::ProfileResponse {
            profile: Some(profile).into(),
            ..Default::default()
        })
    }

    async fn owned_repositories(&self) -> Answer<pb::OwnedRepositoriesResponse> {
        let owned = self.store.owned().await?.into_iter();
        Ok(pb::OwnedRepositoriesResponse {
            repositories: owned
                .map(|repository| pb::OwnedRepository {
                    name: repository.name,
                    owner: repository.owner,
                    ..Default::default()
                })
                .collect(),
            ..Default::default()
        })
    }

    /// The caller, who runs `organization` or is an admin of the forge.
    async fn runner(&self, client: &Client, organization: &str) -> Answer<Account> {
        let (caller, _) = self.caller(client).await?;
        let found = self.store.profile(organization).await?;
        if !found.is_some_and(|found| found.organization) {
            return Err(no_organization(organization));
        }
        if caller.admin || self.store.runs(caller.id, organization).await? {
            return Ok(caller);
        }
        Err(refused(
            Reason::NotOwner,
            format!("Only an owner of {organization} can do this."),
        ))
    }

    async fn set_profile(
        &self,
        client: &Client,
        ask: &pb::SetProfileRequest,
    ) -> Answer<pb::SetProfileResponse> {
        let (caller, _) = self.caller(client).await?;
        if ask.name != caller.name {
            self.runner(client, &ask.name).await?;
        }
        let display_name = shown(&ask.display_name)?;
        let about = rules::about(&ask.about).ok_or_else(|| {
            refused(
                Reason::BadAbout,
                format!(
                    "It has {} characters at most, on one line.",
                    rules::MAX_ABOUT
                ),
            )
        })?;
        self.store
            .set_profile(&ask.name, display_name, about)
            .await?;
        Ok(pb::SetProfileResponse::default())
    }

    async fn set_picture(
        &self,
        client: &Client,
        ask: pb::SetPictureRequest,
    ) -> Answer<pb::SetPictureResponse> {
        let (caller, _) = self.caller(client).await?;
        if ask.name != caller.name {
            self.runner(client, &ask.name).await?;
        }
        if ask.content.is_empty() {
            self.store.remove_picture(&ask.name, ask.banner).await?;
            return Ok(pb::SetPictureResponse::default());
        }
        // Each is some work.
        self.count_try(&[Limit {
            key: format!("picture {}", caller.id),
            most: 60,
            within_s: 3600.0,
        }])
        .await?;
        let used = if ask.banner { Use::Banner } else { Use::Face };
        let drawn = pictures::draw(ask.content.clone(), used)
            .await
            .map_err(|why| refused(Reason::BadPicture, why.to_string()))?;
        let id = drawn.id();
        if !self
            .store
            .set_picture(&ask.name, ask.banner, &id, &drawn)
            .await?
        {
            return Err(no_organization(&ask.name));
        }
        Ok(pb::SetPictureResponse {
            id,
            ..Default::default()
        })
    }

    async fn picture(&self, ask: &pb::PictureRequest) -> Answer<pb::PictureResponse> {
        let Some(found) = self.store.picture(&ask.id).await? else {
            return Err(refused(Reason::NoOwner, "There is no such picture."));
        };
        Ok(pb::PictureResponse {
            media_type: found.media_type,
            content: found.content,
            ..Default::default()
        })
    }

    async fn pictured(&self) -> Answer<pb::PicturedResponse> {
        let found = self.store.pictured().await?.into_iter();
        Ok(pb::PicturedResponse {
            owners: found
                .map(|(name, picture)| pb::PicturedOwner {
                    name,
                    picture,
                    ..Default::default()
                })
                .collect(),
            ..Default::default()
        })
    }

    async fn delete_organization(
        &self,
        client: &Client,
        ask: &pb::DeleteOrganizationRequest,
    ) -> Answer<pb::DeleteOrganizationResponse> {
        let caller = self.runner(client, &ask.name).await?;
        if ask.confirm != ask.name {
            return Err(refused(
                Reason::NotConfirmed,
                format!("Type {} to delete it for good.", ask.name),
            ));
        }
        // None is made for it meanwhile.
        let _changing = self.store.change_repositories().await?;
        let none_left = self.empty_trash_of(caller.id, &ask.name).await?;
        if !none_left || !self.store.delete_organization(caller.id, &ask.name).await? {
            return Err(refused(
                Reason::HasRepositories,
                format!(
                    "{} still has repositories. Delete each of them first.",
                    ask.name
                ),
            ));
        }
        Ok(pb::DeleteOrganizationResponse::default())
    }

    async fn make_organization(
        &self,
        client: &Client,
        ask: &pb::MakeOrganizationRequest,
    ) -> Answer<pb::MakeOrganizationResponse> {
        let (caller, _) = self.caller(client).await?;
        self.checked_name(&ask.name, caller.admin)?;
        let display_name = shown(&ask.display_name)?;
        // A name is given once and for all: no one must take many.
        self.count_try(&[Limit {
            key: format!("organization {}", caller.id),
            most: 20,
            within_s: 86400.0,
        }])
        .await?;
        if !caller.admin {
            self.not_known(&ask.name).await?;
        }
        if !self
            .store
            .make_organization(caller.id, &ask.name, display_name)
            .await?
        {
            return Err(taken(&ask.name));
        }
        Ok(pb::MakeOrganizationResponse::default())
    }

    async fn set_member(
        &self,
        client: &Client,
        ask: &pb::SetMemberRequest,
    ) -> Answer<pb::SetMemberResponse> {
        let by = self.runner(client, &ask.organization).await?;
        let done = self
            .store
            .set_member(by.id, &ask.organization, &ask.name, ask.owner)
            .await?;
        membered(done, &ask.organization, &ask.name)?;
        self.rights_changed(&ask.name).await?;
        Ok(pb::SetMemberResponse::default())
    }

    async fn remove_member(
        &self,
        client: &Client,
        ask: &pb::RemoveMemberRequest,
    ) -> Answer<pb::RemoveMemberResponse> {
        let (caller, _) = self.caller(client).await?;
        if caller.name != ask.name {
            self.runner(client, &ask.organization).await?;
        }
        let done = self
            .store
            .remove_member(caller.id, &ask.organization, &ask.name)
            .await?;
        membered(done, &ask.organization, &ask.name)?;
        self.rights_changed(&ask.name).await?;
        Ok(pb::RemoveMemberResponse::default())
    }

    async fn organizations(
        &self,
        client: &Client,
        ask: &pb::OrganizationsRequest,
    ) -> Answer<pb::OrganizationsResponse> {
        self.admin(client).await?;
        let limit = page(ask.limit);
        let after = ask.after.as_deref().unwrap_or_default();
        let mut found = self
            .store
            .organizations(after, i64::from(limit) + 1)
            .await?;
        let more = found.len() > limit as usize;
        found.truncate(limit as usize);
        let organizations = found
            .into_iter()
            .map(|organization| pb::Organization {
                name: organization.name,
                display_name: organization.display_name,
                made: organization.made,
                members: organization.members,
                repositories: organization.repositories,
                ..Default::default()
            })
            .collect();
        Ok(pb::OrganizationsResponse {
            organizations,
            more,
            ..Default::default()
        })
    }

    async fn set_owner(
        &self,
        client: &Client,
        ask: &pb::SetOwnerRequest,
    ) -> Answer<pb::SetOwnerResponse> {
        let admin = self.admin(client).await?;
        if !rules::is_repository(&ask.repository) {
            return Err(refused(
                Reason::BadName,
                "This can't be the name of a repository.",
            ));
        }
        if self
            .store
            .repository(&ask.repository, None)
            .await?
            .is_some()
        {
            return Err(refused(
                Reason::NoRight,
                "This repository was made here: its name says who owns it.",
            ));
        }
        let owner = ask.owner.as_deref();
        if !self
            .store
            .set_owner(admin.id, &ask.repository, owner)
            .await?
        {
            return Err(refused(
                Reason::NoOwner,
                format!(
                    "There is no person or organization named {}.",
                    owner.unwrap_or_default()
                ),
            ));
        }
        Ok(pb::SetOwnerResponse::default())
    }
}

fn membered(done: Membered, organization: &str, name: &str) -> Answer<()> {
    match done {
        Membered::Done => Ok(()),
        Membered::Missing => Err(no_account(name)),
        Membered::LastOwner => Err(refused(
            Reason::LastOwner,
            format!(
                "{name} is the only owner of {organization}. Make someone else an owner first."
            ),
        )),
    }
}

methods! { pb::Owners as pb for Owners:
    profile(ProfileRequest) -> ProfileResponse: |this, client, ask| this.profile(&client, &ask);
    owned_repositories(OwnedRepositoriesRequest) -> OwnedRepositoriesResponse: |this, client, ask| this.owned_repositories();
    set_profile(SetProfileRequest) -> SetProfileResponse: |this, client, ask| this.set_profile(&client, &ask);
    set_picture(SetPictureRequest) -> SetPictureResponse: |this, client, ask| this.set_picture(&client, ask);
    picture(PictureRequest) -> PictureResponse: |this, client, ask| this.picture(&ask);
    pictured(PicturedRequest) -> PicturedResponse: |this, client, ask| this.pictured();
    delete_organization(DeleteOrganizationRequest) -> DeleteOrganizationResponse: |this, client, ask| this.delete_organization(&client, &ask);
    make_organization(MakeOrganizationRequest) -> MakeOrganizationResponse: |this, client, ask| this.make_organization(&client, &ask);
    set_member(SetMemberRequest) -> SetMemberResponse: |this, client, ask| this.set_member(&client, &ask);
    remove_member(RemoveMemberRequest) -> RemoveMemberResponse: |this, client, ask| this.remove_member(&client, &ask);
    organizations(OrganizationsRequest) -> OrganizationsResponse: |this, client, ask| this.organizations(&client, &ask);
    set_owner(SetOwnerRequest) -> SetOwnerResponse: |this, client, ask| this.set_owner(&client, &ask);
}
