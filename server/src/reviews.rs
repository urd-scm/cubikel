//! The service `forge.reviews.v1.Reviews` (see its definition in `proto/`), and what follows
//! the workspaces of open reviews: each of their moves makes a version, or ends the review.

use std::collections::BTreeMap;
use std::future::Future;
use std::sync::Arc;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use connectrpc::{ConnectError, RequestContext, Response, ServiceRequest, ServiceResult};
use tokio::task::JoinSet;
use urd_proto::watch::v1 as watch;

use crate::accounts::{Accounts, Answer, Client, Failure, Inner, methods, refused};
use crate::pb::Reason;
use crate::pb::reviews::{self as pb, State};
use crate::repositories::no_repository;
use crate::rules;
use crate::store::{Asked, Followed, Limit, Moved, Review, Version};
use crate::urd::{Urd, UrdError};

/// How many reviews a page holds unless asked otherwise, and at most.
const PAGE: (u32, u32) = (50, 200);
/// How many workspaces one watch takes, by the Urd server.
const WATCHED: usize = 64;
/// A watch says something every 15 seconds: one silent for this long is cut.
const SILENCE: Duration = Duration::from_secs(45);
/// How long to wait before watching again after a failure.
const AGAIN: Duration = Duration::from_secs(5);
/// How often what is watched is read again: another backend may have made a review.
const REFRESH: Duration = Duration::from_mins(5);

/// The service, over what the one of the accounts holds.
#[derive(Clone)]
pub struct Reviews(Arc<Inner>);

impl From<UrdError> for Failure {
    fn from(why: UrdError) -> Self {
        tracing::warn!("{why}");
        refused(
            Reason::UrdUnreachable,
            "The Urd server doesn't answer. Try again in a moment.",
        )
    }
}

fn state(name: &str) -> State {
    match name {
        "landed" => State::Landed,
        "closed" => State::Closed,
        _ => State::Open,
    }
}

pub(crate) fn review(of: Review) -> pb::Review {
    pb::Review {
        repository: of.repository,
        number: of.number.unsigned_abs(),
        title: of.title,
        message: of.message,
        author: of.author,
        workspace: of.workspace,
        onto: of.onto,
        state: state(&of.state).into(),
        made: of.made,
        ended: of.ended,
        ended_by: of.ended_by,
        version: of.version.unsigned_abs(),
        open_threads: u32::try_from(of.open_threads).unwrap_or(u32::MAX),
        ..Default::default()
    }
}

fn version(of: Version) -> pb::Version {
    pb::Version {
        number: of.number.unsigned_abs(),
        workspace_version: of.workspace_version.unsigned_abs(),
        head: of.head,
        base: of.base,
        made: of.made,
        ..Default::default()
    }
}

/// A version of a workspace, as the database keeps it.
pub(crate) fn kept(version: u64) -> i64 {
    i64::try_from(version).unwrap_or(i64::MAX)
}

impl Inner {
    /// The Urd server, if the forge shows the caller this repository.
    pub(crate) async fn urd_of(&self, client: &Client, repository: &str) -> Answer<&Urd> {
        let Some(urd) = &self.urd else {
            return Err(no_repository(repository));
        };
        if !urd.shows(repository) {
            let viewer = self.viewer(client).await?;
            if self.readable(repository, viewer.as_ref()).await?.is_none() {
                return Err(no_repository(repository));
            }
        }
        Ok(urd)
    }

    pub(crate) async fn found(
        &self,
        client: &Client,
        repository: &str,
        number: u32,
    ) -> Answer<Review> {
        self.urd_of(client, repository).await?;
        let found = match i32::try_from(number) {
            Ok(number) => self.store.review(repository, number).await?,
            Err(_) => None,
        };
        found.ok_or_else(|| {
            refused(
                Reason::NoReview,
                format!("There is no review {number} of {repository}."),
            )
        })
    }

    async fn ask(&self, client: &Client, ask: &pb::AskRequest) -> Answer<pb::AskResponse> {
        let (caller, _) = self.caller(client).await?;
        let urd = self.urd_of(client, &ask.repository).await?;
        let title = rules::title(&ask.title).ok_or_else(|| {
            refused(
                Reason::BadTitle,
                format!(
                    "A review needs a title, of {} characters at most.",
                    rules::MAX_TITLE
                ),
            )
        })?;
        let message = ask.message.trim();
        if message.len() > rules::MAX_MESSAGE || message.contains('\0') {
            return Err(refused(
                Reason::BadMessage,
                "This message is too long, or has characters that can't be kept.",
            ));
        }
        self.count_try(&[Limit {
            key: format!("review {}", caller.id),
            most: 60,
            within_s: 3600.0,
        }])
        .await?;
        let name = &ask.workspace;
        let work = urd.work(&ask.repository, name, &ask.onto).await?;
        let Some(work) = work else {
            return Err(refused(
                Reason::NoWorkspace,
                format!("There is no workspace named {name}."),
            ));
        };
        if work.owner.as_deref() != Some(caller.name.as_str()) {
            return Err(refused(
                Reason::NotYours,
                format!("Only the owner of {name} asks for its review."),
            ));
        }
        let onto = &work.onto;
        let Some((head, base)) = work.ends.filter(|(head, base)| head != base) else {
            return Err(refused(
                Reason::NothingToReview,
                format!("{name} has no change that {onto} doesn't have."),
            ));
        };
        let number = self
            .store
            .ask(Asked {
                repository: &ask.repository,
                author: caller.id,
                workspace: name,
                onto,
                title,
                message,
                version: kept(work.version),
                head: &head,
                base: &base,
            })
            .await?;
        let Some(number) = number else {
            return Err(refused(
                Reason::AlreadyOpen,
                format!("{name} has an open review onto {onto} already."),
            ));
        };
        // What follows the workspaces takes this one too.
        self.asked.notify_waiters();
        let made = self
            .found(client, &ask.repository, number.unsigned_abs())
            .await?;
        Ok(pb::AskResponse {
            review: Some(review(made)).into(),
            ..Default::default()
        })
    }

    async fn list(&self, client: &Client, ask: &pb::ListRequest) -> Answer<pb::ListResponse> {
        self.urd_of(client, &ask.repository).await?;
        let state = match ask.state.as_known() {
            Some(State::Landed) => "landed",
            Some(State::Closed) => "closed",
            _ => "open",
        };
        let below = match ask.below {
            0 => i32::MAX,
            below => i32::try_from(below).unwrap_or(i32::MAX),
        };
        let limit = match ask.limit {
            0 => PAGE.0,
            limit => limit.min(PAGE.1),
        } as usize;
        let more = i64::try_from(limit + 1).unwrap_or(i64::MAX);
        let (found, counts) = tokio::try_join!(
            self.store.reviews(&ask.repository, state, below, more),
            self.store.review_counts(&ask.repository)
        )?;
        let count = |n: i64| u32::try_from(n).unwrap_or(u32::MAX);
        Ok(pb::ListResponse {
            more: found.len() > limit,
            reviews: found.into_iter().take(limit).map(review).collect(),
            open: count(counts.open),
            landed: count(counts.landed),
            closed: count(counts.closed),
            ..Default::default()
        })
    }

    async fn show(&self, client: &Client, ask: &pb::ShowRequest) -> Answer<pb::ShowResponse> {
        let found = self.found(client, &ask.repository, ask.number).await?;
        let versions = self.store.versions(found.id).await?;
        let closable = found.state == "open"
            && match self.caller(client).await {
                Ok((caller, _)) => caller.admin || caller.name == found.author,
                Err(Failure::Refused(..)) => false,
                Err(broken) => return Err(broken),
            };
        Ok(pb::ShowResponse {
            review: Some(review(found)).into(),
            versions: versions.into_iter().map(version).collect(),
            closable,
            ..Default::default()
        })
    }

    async fn close(&self, client: &Client, ask: &pb::CloseRequest) -> Answer<pb::CloseResponse> {
        let (caller, _) = self.caller(client).await?;
        let found = self.found(client, &ask.repository, ask.number).await?;
        if !caller.admin && caller.name != found.author {
            return Err(refused(
                Reason::NotYours,
                format!("Only {} or an admin closes this review.", found.author),
            ));
        }
        if !self.store.close_review(caller.id, found.id).await? {
            return Err(refused(Reason::NotOpen, "This review isn't open anymore."));
        }
        let closed = self.found(client, &ask.repository, ask.number).await?;
        Ok(pb::CloseResponse {
            review: Some(review(closed)).into(),
            ..Default::default()
        })
    }
}

impl Reviews {
    /// The service beside `accounts`.
    pub fn new(accounts: &Accounts) -> Self {
        Self(accounts.inner())
    }

    /// Follows the workspaces of the open reviews, without end. Nothing is missed while the
    /// backend is stopped: a watch starts from the last move read.
    pub async fn follow(self) {
        let Some(urd) = self.0.urd.clone() else {
            return;
        };
        loop {
            // Listened to before the reviews are read: one asked for meanwhile isn't missed.
            let asked = self.0.asked.notified();
            tokio::pin!(asked);
            asked.as_mut().enable();
            let mut watches = JoinSet::new();
            match self.0.store.followed().await {
                Ok(followed) => {
                    for (repository, workspaces) in by_watch(followed) {
                        let (this, urd) = (self.clone(), urd.clone());
                        watches.spawn(async move {
                            loop {
                                if let Err(why) = this.watch(&urd, &repository, &workspaces).await {
                                    tracing::warn!("reviews of {repository}: {why}");
                                }
                                tokio::time::sleep(AGAIN).await;
                            }
                        });
                    }
                }
                Err(why) => {
                    tracing::error!("the open reviews can't be read: {why}");
                    tokio::time::sleep(AGAIN).await;
                    continue;
                }
            }
            tokio::select! {
                () = asked => {}
                () = tokio::time::sleep(REFRESH) => {}
            }
            // The watches are dropped with `watches`: a move half read is read again, once.
        }
    }

    /// Watches some workspaces of a repository, until the watch is cut.
    async fn watch(
        &self,
        urd: &Urd,
        repository: &str,
        workspaces: &Workspaces,
    ) -> Result<(), String> {
        let words = |why: &dyn std::fmt::Display| why.to_string();
        // From where the database is: this may be a watch opened again.
        let followed = self.0.store.followed().await.map_err(|why| words(&why))?;
        let mut of: Workspaces = BTreeMap::new();
        for review in followed {
            if review.repository == repository && workspaces.contains_key(&review.workspace) {
                of.entry(review.workspace.clone()).or_default().push(review);
            }
        }
        if of.is_empty() {
            return Ok(());
        }
        let request = watch::WatchWorkspacesRequest {
            workspaces: of
                .iter()
                .map(|(name, reviews)| watch::WatchedWorkspace {
                    name: name.clone(),
                    since: reviews.iter().map(|r| r.seen.unsigned_abs()).min(),
                    ..Default::default()
                })
                .collect(),
            ..Default::default()
        };
        let client = urd.watch(repository).map_err(|why| words(&why))?;
        let mut stream = client
            .watch_workspaces(request)
            .await
            .map_err(|why| words(&why))?;
        loop {
            let part = tokio::time::timeout(SILENCE, stream.message())
                .await
                .map_err(|_| "the watch went silent".to_owned())?
                .map_err(|why| words(&why))?;
            let Some(part) = part else {
                return Ok(());
            };
            for event in part.to_owned_message().events {
                let Some(reviews) = of.get(&event.name) else {
                    continue;
                };
                for review in reviews {
                    self.moved(urd, review, event.event.as_ref()).await?;
                }
            }
        }
    }

    /// Records what an event of its workspace is for a review.
    async fn moved(
        &self,
        urd: &Urd,
        review: &Followed,
        event: Option<&watch::workspace_event::Event>,
    ) -> Result<(), String> {
        use watch::workspace_event::Event;
        let (version, millis, before, after, landed) = match event {
            Some(Event::Moved(moved)) => (
                moved.version,
                moved.millis,
                moved.before.as_ref(),
                moved.after.as_ref(),
                moved.cause.as_known() == Some(watch::Cause::Landed),
            ),
            // What its log no longer holds: only where it is now can be told.
            Some(Event::Now(now)) => (now.version, now_millis(), None, now.head.as_ref(), false),
            None => return Ok(()),
        };
        let base = match after {
            Some(head) => urd
                .within(&review.workspace)
                .base(&review.repository, head, &review.onto)
                .await
                .map_err(|why| why.to_string())?,
            None => None,
        };
        let moved = match (after, &base) {
            (None, _) => Moved::Gone,
            // Landed onto this ref, and not onto another: the ref has all of it.
            (Some(head), Some(base)) if landed && head == base => Moved::Landed,
            (Some(head), _) if before == Some(head) => Moved::Same,
            (Some(head), Some(base)) => Moved::To { head, base },
            // The ref is gone, or shares nothing with it: there is no telling what changed.
            (Some(_), None) => Moved::Same,
        };
        self.0
            .store
            .review_moved(review.id, kept(version), millis, moved)
            .await
            .map_err(|why| why.to_string())?;
        Ok(())
    }
}

/// The open reviews of each workspace.
type Workspaces = BTreeMap<String, Vec<Followed>>;

/// The watches to open: a repository, and as many of its workspaces as one watch takes.
fn by_watch(followed: Vec<Followed>) -> Vec<(String, Workspaces)> {
    let mut repositories: BTreeMap<String, Workspaces> = BTreeMap::new();
    for review in followed {
        repositories
            .entry(review.repository.clone())
            .or_default()
            .entry(review.workspace.clone())
            .or_default()
            .push(review);
    }
    let mut watches = Vec::new();
    for (repository, mut workspaces) in repositories {
        while workspaces.len() > WATCHED {
            let Some(at) = workspaces.keys().nth(WATCHED).cloned() else {
                break;
            };
            let rest = workspaces.split_off(&at);
            watches.push((repository.clone(), std::mem::replace(&mut workspaces, rest)));
        }
        watches.push((repository, workspaces));
    }
    watches
}

pub(crate) fn now_millis() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |since| {
            i64::try_from(since.as_millis()).unwrap_or(i64::MAX)
        })
}

methods! { pb::Reviews as pb for Reviews:
    ask(AskRequest) -> AskResponse: |this, client, ask| this.ask(&client, &ask);
    list(ListRequest) -> ListResponse: |this, client, ask| this.list(&client, &ask);
    show(ShowRequest) -> ShowResponse: |this, client, ask| this.show(&client, &ask);
    close(CloseRequest) -> CloseResponse: |this, client, ask| this.close(&client, &ask);
    threads(ThreadsRequest) -> ThreadsResponse: |this, client, ask| this.threads(&client, &ask);
    comment(CommentRequest) -> CommentResponse: |this, client, ask| this.comment(&client, &ask);
    answer(AnswerRequest) -> AnswerResponse: |this, client, ask| this.answer(&client, &ask);
    resolve(ResolveRequest) -> ResolveResponse: |this, client, ask| this.resolve(&client, &ask);
    landing(LandingRequest) -> LandingResponse: |this, client, ask| this.landing(&client, &ask);
    approve(ApproveRequest) -> ApproveResponse: |this, client, ask| this.approve(&client, &ask);
    withdraw(WithdrawRequest) -> WithdrawResponse: |this, client, ask| this.withdraw(&client, &ask);
    land(LandRequest) -> LandResponse: |this, client, ask| this.land(&client, &ask);
    delete_workspace(DeleteWorkspaceRequest) -> DeleteWorkspaceResponse: |this, client, ask| this.delete_workspace(&client, &ask);
}
