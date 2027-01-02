//! The service `forge.repositories.v1.Repositories` (see its definition in `proto/`), and who is
//! let into the repositories made on the forge.
//!
//! The Urd server is what lets someone in: it has the rights of each, which the forge writes.
//! What changes is done there first, then kept here, one change at a time. If the forge stops
//! between the two, asking again finishes it.

use std::collections::HashMap;
use std::future::Future;
use std::sync::{Arc, Mutex, PoisonError};
use std::time::{Duration, Instant};

use connectrpc::{ConnectError, RequestContext, Response, ServiceRequest, ServiceResult};

use crate::accounts::{Accounts, Answer, Client, Inner, methods, refused, taken};
use crate::pb::Reason;
use crate::pb::repositories as pb;
use crate::reviews::now_millis;
use crate::rules;
use crate::store::{Account, Limit, Made, Repository};
use crate::urd::{FORGE, Found, Making, READS_FOR_S, Urd, UrdError};

/// How much of what is searched for counts, in characters.
const MAX_QUERY: usize = 100;
/// How many repositories a page holds unless asked otherwise, and at most: as many as one token
/// reads.
const PAGE: (u32, u32) = (50, 64);
/// How long a token is good for at least, when it is given to read with.
const GOOD_FOR: Duration = Duration::from_mins(3);
/// How often the rights on the Urd server are looked at.
const RIGHTS_EVERY: Duration = Duration::from_mins(5);
/// How long the Urd server keeps what is in its trash, if it didn't say: its own default.
const TRASH_MS: i64 = 30 * 24 * 3600 * 1000;

/// The service, over what the one of the accounts holds.
#[derive(Clone)]
pub struct Repositories(Arc<Inner>);

/// The tokens repositories are read with, by the id of the repository and the user. Each is
/// good until the server's clock says otherwise, and lets in only who has the right then.
#[derive(Default)]
pub(crate) struct Readers(Mutex<HashMap<(String, String), (String, Instant)>>);

impl Readers {
    fn get(&self, id: &str, user: &str) -> Option<String> {
        let kept = self.0.lock().unwrap_or_else(PoisonError::into_inner);
        let (token, until) = kept.get(&(id.to_owned(), user.to_owned()))?;
        (*until > Instant::now() + GOOD_FOR).then(|| token.clone())
    }

    fn keep(&self, ids: &[&str], user: &str, token: &str, until: Instant) {
        let mut kept = self.0.lock().unwrap_or_else(PoisonError::into_inner);
        let now = Instant::now();
        kept.retain(|_, (_, until)| *until > now);
        for id in ids {
            let key = ((*id).to_owned(), user.to_owned());
            kept.insert(key, (token.to_owned(), until));
        }
    }
}

/// In the same words for what isn't there and what the caller may not know of.
pub(crate) fn no_repository(name: &str) -> crate::accounts::Failure {
    refused(
        Reason::NoRepository,
        format!("There is no repository named {name}."),
    )
}

fn shown(of: Repository) -> pb::Repository {
    pb::Repository {
        name: of.name,
        owner: of.owner,
        description: of.description,
        public: of.public,
        made: of.made,
        changeable: of.runs,
        deleted: of.deleted,
        purged: of.purged,
        ..Default::default()
    }
}

fn described(description: &str) -> Answer<&str> {
    rules::about(description).ok_or_else(|| {
        refused(
            Reason::BadAbout,
            format!(
                "A description has {} characters at most, on one line.",
                rules::MAX_ABOUT
            ),
        )
    })
}

fn checked_name(name: &str) -> Answer<()> {
    if rules::is_repository_name(name) {
        return Ok(());
    }
    Err(refused(
        Reason::BadName,
        format!(
            "A name has 1 to {} lowercase letters, digits, dots, dashes or underscores, and \
             starts and ends with a letter or a digit.",
            rules::MAX_REPOSITORY_NAME
        ),
    ))
}

impl Inner {
    /// The repository of this name made here that `viewer` may read, out of the trash.
    pub(crate) async fn readable(
        &self,
        name: &str,
        viewer: Option<&Account>,
    ) -> Answer<Option<Repository>> {
        let viewer = viewer.map(|viewer| viewer.id);
        let found = self.store.repository(name, viewer).await?;
        Ok(found.filter(|found| found.deleted.is_none() && (found.public || found.belongs)))
    }

    /// The Urd server, if the forge makes repositories there.
    fn maker(&self) -> Answer<&Urd> {
        self.urd.as_ref().filter(|urd| urd.makes()).ok_or_else(|| {
            refused(
                Reason::CannotAct,
                "This forge makes no repositories: its configuration doesn't let it.",
            )
        })
    }

    /// Repositories with the token each is read with: of `viewer` for the private ones.
    async fn opened(
        &self,
        found: Vec<Repository>,
        viewer: Option<&Account>,
    ) -> Answer<Vec<pb::OpenResponse>> {
        let urd = self.maker()?;
        let reader = |of: &Repository| match viewer {
            Some(viewer) if !of.public => viewer.name.clone(),
            _ => FORGE.to_owned(),
        };
        let mut asked: HashMap<String, Vec<&Repository>> = HashMap::new();
        for of in &found {
            let user = reader(of);
            if self.readers.get(&of.id, &user).is_none() {
                asked.entry(user).or_default().push(of);
            }
        }
        for (user, of) in asked {
            let names: Vec<&str> = of.iter().map(|of| &*of.name).collect();
            let until = Instant::now() + Duration::from_secs(READS_FOR_S.into());
            if let Some(token) = urd.reading(&user, &names).await? {
                let ids: Vec<&str> = of.iter().map(|of| &*of.id).collect();
                self.readers.keep(&ids, &user, &token, until);
            }
        }
        let open = |of: Repository| pb::OpenResponse {
            token: self.readers.get(&of.id, &reader(&of)).unwrap_or_default(),
            repository: Some(shown(of)).into(),
            ..Default::default()
        };
        Ok(found.into_iter().map(open).collect())
    }

    async fn open(&self, client: &Client, ask: &pb::OpenRequest) -> Answer<pb::OpenResponse> {
        let viewer = self.viewer(client).await?;
        if let Some(found) = self.readable(&ask.name, viewer.as_ref()).await? {
            let mut opened = self.opened(vec![found], viewer.as_ref()).await?;
            return opened.pop().ok_or_else(|| no_repository(&ask.name));
        }
        // Where it moved is for who may read it there.
        if let Some(now) = self.store.renamed(&ask.name).await?
            && self.readable(&now, viewer.as_ref()).await?.is_some()
        {
            return Ok(pb::OpenResponse {
                moved_to: now,
                ..Default::default()
            });
        }
        Err(no_repository(&ask.name))
    }

    async fn list_repositories(
        &self,
        client: &Client,
        ask: &pb::ListRequest,
    ) -> Answer<pb::ListResponse> {
        if !self.urd.as_ref().is_some_and(Urd::makes) {
            return Ok(pb::ListResponse::default());
        }
        let viewer = self.viewer(client).await?;
        let limit = match ask.limit {
            0 => PAGE.0,
            limit => limit.min(PAGE.1),
        };
        let after = ask.after.as_deref().unwrap_or_default();
        let id = viewer.as_ref().map(|viewer| viewer.id);
        let words: Vec<String> = ask
            .query
            .chars()
            .take(MAX_QUERY)
            .collect::<String>()
            .split_whitespace()
            .map(Into::into)
            .collect();
        let mut found = self
            .store
            .repositories(id, &ask.owner, &words, after, i64::from(limit) + 1)
            .await?;
        let more = found.len() > limit as usize;
        found.truncate(limit as usize);
        Ok(pb::ListResponse {
            repositories: self.opened(found, viewer.as_ref()).await?,
            more,
            ..Default::default()
        })
    }

    async fn makers(&self, client: &Client) -> Answer<pb::MakersResponse> {
        let (caller, _) = self.caller(client).await?;
        if !self.urd.as_ref().is_some_and(Urd::makes) {
            return Ok(pb::MakersResponse::default());
        }
        let of = self.store.organizations_of(&caller.name).await?;
        let run = of.into_iter().filter(|of| of.owner).map(|of| of.name);
        Ok(pb::MakersResponse {
            owners: std::iter::once(caller.name).chain(run).collect(),
            ..Default::default()
        })
    }

    async fn make_repository(
        &self,
        client: &Client,
        ask: &pb::MakeRequest,
    ) -> Answer<pb::MakeResponse> {
        let (caller, _) = self.caller(client).await?;
        let urd = self.maker()?;
        if ask.owner != caller.name && !self.store.runs(caller.id, &ask.owner).await? {
            return Err(refused(
                Reason::NotOwner,
                format!("Only an owner of {} makes a repository there.", ask.owner),
            ));
        }
        checked_name(&ask.name)?;
        let description = described(&ask.description)?;
        let name = format!("{}/{}", ask.owner, ask.name);
        // The pages of a repository named as the owner would be in front of this one's.
        if urd.shows(&name) || urd.shows(&ask.owner) {
            return Err(taken(&name));
        }
        self.count_try(&[Limit {
            key: format!("repository {}", caller.id),
            most: 50,
            within_s: 86400.0,
        }])
        .await?;
        let _changing = self.store.change_repositories().await?;
        // The organization may have been deleted meanwhile.
        if self.store.profile(&ask.owner).await?.is_none() {
            return Err(refused(
                Reason::NoOwner,
                format!("There is no one named {}.", ask.owner),
            ));
        }
        if let Some(found) = self.store.repository(&name, None).await? {
            return Err(if found.deleted.is_some() {
                refused(
                    Reason::NameTaken,
                    format!("{name} is in the trash. Take it back, or delete it for good first."),
                )
            } else {
                taken(&name)
            });
        }
        let id = match urd.make(&name, ask.public, &caller.name).await? {
            Making::Made(id) => id,
            // Made there by a call that stopped before it was kept here; or on its way out.
            Making::Ours(id) => {
                if urd.set_public(&name, ask.public).await? == Found::Missing {
                    return Err(refused(
                        Reason::NameTaken,
                        format!("{name} is still being deleted. Try again in a moment."),
                    ));
                }
                urd.grant(&name, FORGE, Some(false)).await?;
                urd.grant(&name, &caller.name, Some(true)).await?;
                id
            }
            Making::Taken => return Err(taken(&name)),
        };
        let made = Made {
            id: &id,
            name: &name,
            owner: &ask.owner,
            description,
            public: ask.public,
        };
        if !self.store.repository_made(caller.id, made).await? {
            return Err(taken(&name));
        }
        // The other members of the organization. It is made: what is late comes later.
        if let Err(why) = self.give_rights(urd).await? {
            tracing::warn!("the rights in {name} wait: {why}");
        }
        let found = self.store.repository(&name, Some(caller.id)).await?;
        Ok(pb::MakeResponse {
            repository: found.map(shown).into(),
            ..Default::default()
        })
    }

    /// The caller and a repository they are the owner of, in the trash or not.
    async fn owned(&self, client: &Client, name: &str) -> Answer<(Account, Repository)> {
        let (caller, _) = self.caller(client).await?;
        let found = self.store.repository(name, Some(caller.id)).await?;
        match found {
            Some(found) if found.runs => Ok((caller, found)),
            Some(found) if found.deleted.is_none() && (found.public || found.belongs) => {
                Err(refused(
                    Reason::NotOwner,
                    format!("Only the owner of {name} can do this."),
                ))
            }
            _ => Err(no_repository(name)),
        }
    }

    /// The same, out of the trash.
    async fn live(&self, client: &Client, name: &str) -> Answer<(Account, Repository)> {
        let (caller, found) = self.owned(client, name).await?;
        if found.deleted.is_some() {
            return Err(no_repository(name));
        }
        Ok((caller, found))
    }

    async fn change_repository(
        &self,
        client: &Client,
        ask: &pb::ChangeRequest,
    ) -> Answer<pb::ChangeResponse> {
        let urd = self.maker()?;
        let description = described(&ask.description)?;
        let _changing = self.store.change_repositories().await?;
        let (caller, found) = self.live(client, &ask.repository).await?;
        if urd.set_public(&found.name, ask.public).await? == Found::Missing {
            return Err(no_repository(&ask.repository));
        }
        self.store
            .change_repository(caller.id, &found.id, description, ask.public)
            .await?;
        Ok(pb::ChangeResponse::default())
    }

    async fn rename_repository(
        &self,
        client: &Client,
        ask: &pb::RenameRequest,
    ) -> Answer<pb::RenameResponse> {
        let urd = self.maker()?;
        checked_name(&ask.name)?;
        let _changing = self.store.change_repositories().await?;
        let (caller, found) = self.live(client, &ask.repository).await?;
        let name = format!("{}/{}", found.owner, ask.name);
        if name != found.name {
            if urd.shows(&name) || self.store.repository(&name, None).await?.is_some() {
                return Err(taken(&name));
            }
            match urd.rename(&found.name, &name).await? {
                Some(Found::Done) => {}
                Some(Found::Missing) => return Err(no_repository(&ask.repository)),
                None => return Err(taken(&name)),
            }
            self.store
                .rename_repository(caller.id, &found.id, &found.name, &name)
                .await?;
            // What follows the reviews knows them by the name they had.
            self.asked.notify_waiters();
        }
        Ok(pb::RenameResponse {
            name,
            ..Default::default()
        })
    }

    async fn delete_repository(
        &self,
        client: &Client,
        ask: &pb::DeleteRequest,
    ) -> Answer<pb::DeleteResponse> {
        let urd = self.maker()?;
        let _changing = self.store.change_repositories().await?;
        let (caller, found) = self.live(client, &ask.repository).await?;
        // It is in the trash there already if a call before this one stopped halfway.
        let purged = urd.delete(&found.name).await?;
        let purged = purged.unwrap_or_else(|| now_millis() + TRASH_MS);
        self.store
            .delete_repository(caller.id, &found.id, purged)
            .await?;
        self.asked.notify_waiters();
        Ok(pb::DeleteResponse {
            purged,
            ..Default::default()
        })
    }

    async fn trash(&self, client: &Client) -> Answer<pb::TrashResponse> {
        let (caller, _) = self.caller(client).await?;
        let found = self.store.trash(caller.id).await?;
        Ok(pb::TrashResponse {
            repositories: found.into_iter().map(shown).collect(),
            ..Default::default()
        })
    }

    /// The caller and a repository of theirs in the trash.
    async fn thrown(&self, client: &Client, name: &str) -> Answer<(Account, Repository)> {
        let (caller, found) = self.owned(client, name).await?;
        if found.deleted.is_none() {
            return Err(refused(
                Reason::NoRepository,
                format!("{name} isn't in the trash."),
            ));
        }
        Ok((caller, found))
    }

    async fn restore_repository(
        &self,
        client: &Client,
        ask: &pb::RestoreRequest,
    ) -> Answer<pb::RestoreResponse> {
        let urd = self.maker()?;
        {
            let _changing = self.store.change_repositories().await?;
            let (caller, found) = self.thrown(client, &ask.repository).await?;
            if urd.restore(&found.name).await? == Found::Missing {
                return Err(refused(
                    Reason::NoRepository,
                    format!("{} was deleted for good.", found.name),
                ));
            }
            self.store.restore_repository(caller.id, &found.id).await?;
            // Who left the organization meanwhile has no right anymore.
            if let Err(why) = self.give_rights(urd).await? {
                tracing::warn!("the rights in {} wait: {why}", found.name);
            }
        }
        self.asked.notify_waiters();
        Ok(pb::RestoreResponse::default())
    }

    async fn purge_repository(
        &self,
        client: &Client,
        ask: &pb::PurgeRequest,
    ) -> Answer<pb::PurgeResponse> {
        let urd = self.maker()?;
        let _changing = self.store.change_repositories().await?;
        let (caller, found) = self.thrown(client, &ask.repository).await?;
        if ask.confirm != found.name {
            return Err(refused(
                Reason::NotConfirmed,
                format!("Type {} to delete it for good.", found.name),
            ));
        }
        // Missing: gone already, which is what is asked.
        urd.purge(&found.name).await?;
        self.store
            .forget_repository(Some(caller.id), &found.id)
            .await?;
        Ok(pb::PurgeResponse::default())
    }

    /// Deletes for good what an owner has in the trash, unless they have a repository out of
    /// it: false then. To call while the repositories change for no one else.
    pub(crate) async fn empty_trash_of(&self, by: i64, owner: &str) -> Answer<bool> {
        let found = self.store.repositories_made_of(owner).await?;
        if found.iter().any(|(.., deleted)| !deleted) {
            return Ok(false);
        }
        for (id, name, _) in found {
            self.maker()?.purge(&name).await?;
            self.store.forget_repository(Some(by), &id).await?;
        }
        Ok(true)
    }

    /// Writes on the Urd server the rights that aren't there as they should be, those to take
    /// away first. To call while the repositories change for no one else. Goes on after a
    /// failure, and answers the last one.
    async fn give_rights(&self, urd: &Urd) -> Answer<Result<(), UrdError>> {
        let mut failed = Ok(());
        for due in self.store.rights_due().await? {
            match urd.grant(&due.name, &due.user, due.writes).await {
                Ok(()) => self.store.right_given(&due).await?,
                Err(why) => failed = Err(why),
            }
        }
        Ok(failed)
    }

    /// Writes the rights of someone who came, left, or was disabled.
    pub(crate) async fn rights_changed(&self, name: &str) -> Answer<()> {
        let Some(urd) = self.urd.as_ref().filter(|urd| urd.makes()) else {
            return Ok(());
        };
        let _changing = self.store.change_repositories().await?;
        self.give_rights(urd).await?.map_err(|why| {
            tracing::warn!("the rights of {name} wait: {why}");
            refused(
                Reason::UrdUnreachable,
                format!(
                    "This is done, but the Urd server doesn't answer: what {name} may do in the \
                     repositories changes as soon as it does."
                ),
            )
        })
    }
}

impl Repositories {
    /// The service beside `accounts`.
    pub fn new(accounts: &Accounts) -> Self {
        Self(accounts.inner())
    }

    /// Writes the rights the Urd server should have and doesn't, without end: those a failure
    /// left.
    pub async fn keep_rights(self) {
        let Some(urd) = self.0.urd.as_ref().filter(|urd| urd.makes()) else {
            return;
        };
        let mut every = tokio::time::interval(RIGHTS_EVERY);
        loop {
            every.tick().await;
            let done = async {
                let _changing = self.0.store.change_repositories().await?;
                self.0.give_rights(urd).await?.map_err(Into::into)
            };
            if let Err(why) = done.await {
                let why: ConnectError = crate::accounts::Failure::into(why);
                tracing::warn!("the rights in the repositories wait: {why}");
            }
        }
    }
}

methods! { pb::Repositories as pb for Repositories:
    open(OpenRequest) -> OpenResponse: |this, client, ask| this.open(&client, &ask);
    list(ListRequest) -> ListResponse: |this, client, ask| this.list_repositories(&client, &ask);
    makers(MakersRequest) -> MakersResponse: |this, client, ask| this.makers(&client);
    make(MakeRequest) -> MakeResponse: |this, client, ask| this.make_repository(&client, &ask);
    change(ChangeRequest) -> ChangeResponse: |this, client, ask| this.change_repository(&client, &ask);
    rename(RenameRequest) -> RenameResponse: |this, client, ask| this.rename_repository(&client, &ask);
    delete(DeleteRequest) -> DeleteResponse: |this, client, ask| this.delete_repository(&client, &ask);
    trash(TrashRequest) -> TrashResponse: |this, client, ask| this.trash(&client);
    restore(RestoreRequest) -> RestoreResponse: |this, client, ask| this.restore_repository(&client, &ask);
    purge(PurgeRequest) -> PurgeResponse: |this, client, ask| this.purge_repository(&client, &ask);
}
