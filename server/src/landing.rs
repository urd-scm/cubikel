//! Approving and landing: the calls of `forge.reviews.v1.Reviews` that act on the Urd server in
//! the name of a person, and what a review still needs.
//!
//! The server alone decides what lands. What is counted here is for people to read before: it
//! follows the same rules, on what the server answers.

use std::cmp::Ordering;
use std::collections::BTreeSet;

use base64::Engine as _;
use base64::engine::general_purpose::{STANDARD, STANDARD_NO_PAD};
use buffa::Message as _;
use connectrpc::{ConnectError, ErrorCode};
use tokio::task::JoinSet;
use urd_proto::attest::v1::{self as attest, Attestation};
use urd_proto::v1::error as why;
use urd_proto::v1::{self as repo, ApprovalRule, Approver, Counting};
use urd_proto::view::v1::{self as view, Changeset};

use crate::accounts::{Answer, Client, Failure, Inner, refused};
use crate::pb::Reason;
use crate::pb::reviews as pb;
use crate::reviews::{kept, now_millis, review};
use crate::store::{Moved, Review, Version};
use crate::urd::{Acting, Right, Urd, UrdError};

/// The most changes shown and approved at once.
const CHANGES: usize = 100;
/// How many calls about them are made at once.
const AT_ONCE: usize = 16;
/// How many files a page of a changeset's list holds.
const FILES: u64 = 1000;
/// The kind of an approval where the ref has no rule of them.
const APPROVAL: &str = "approval";
/// The most files a refusal names.
const NAMED: usize = 3;

/// Whether `user` is one of the own people of a changeset: its author, or the owner of the
/// workspace, who is the one who lands it.
fn is_own(user: &str, changeset: &Changeset, owner: &str) -> bool {
    let author = changeset.author.as_option();
    user == owner || author.is_some_and(|author| user == author.name || user == author.email)
}

/// Whether an agent's model is one `pattern` takes: `provider,family,version`, with a `+` at
/// its end for later versions too.
fn takes(pattern: &str, model: &str) -> bool {
    let (wanted, or_later) = match pattern.strip_suffix('+') {
        Some(wanted) => (wanted, true),
        None => (pattern, false),
    };
    let (Some((wanted, least)), Some((family, version))) =
        (wanted.rsplit_once(','), model.rsplit_once(','))
    else {
        return false;
    };
    let numbers = |version: &str| -> Vec<u64> {
        version.split('.').map(|n| n.parse().unwrap_or(0)).collect()
    };
    let (mut version, mut least) = (numbers(version), numbers(least));
    // A number that is missing is 0.
    let len = version.len().max(least.len());
    version.resize(len, 0);
    least.resize(len, 0);
    wanted == family
        && match version.cmp(&least) {
            Ordering::Equal => true,
            Ordering::Greater => or_later,
            Ordering::Less => false,
        }
}

/// Whether an attestation holds at `now`.
fn holds(of: &Attestation, now: i64) -> bool {
    of.revoked_at.is_none() && of.expires.is_none_or(|expires| expires > now)
}

/// Why an approval that holds doesn't count toward `rule`, if it doesn't.
fn discounted(rule: &ApprovalRule, of: &Attestation, own: bool) -> Option<&'static str> {
    if !of.writer {
        return Some("may only read the repository");
    }
    if !rule.approvers.is_empty() && !rule.approvers.contains(&of.by) {
        return Some("isn't one of those who approve here");
    }
    if rule.refuse_self && own {
        return Some("it's their own work");
    }
    let entry = rule
        .by
        .iter()
        .find(|entry| entry.user.as_ref() == Some(&of.by))
        .or_else(|| rule.by.iter().find(|entry| entry.user.is_none()));
    let entry = entry?;
    match (of.agent.as_option(), entry.approver.as_known()) {
        (None, Some(Approver::APPROVER_AGENT)) => Some("an agent must approve"),
        (Some(_), Some(Approver::APPROVER_PERSON)) => Some("a person must approve"),
        (Some(agent), _)
            if !entry.models.is_empty()
                && !entry.models.iter().any(|model| takes(model, &agent.model)) =>
        {
            Some("the rules don't take this model")
        }
        _ => None,
    }
}

fn vouch(of: &Attestation, discounted: Option<&str>) -> pb::Vouch {
    pb::Vouch {
        by: of.by.clone(),
        model: of.agent.as_option().map(|agent| agent.model.clone()),
        made: of.made,
        discounted: discounted.map(Into::into),
        kind: of.kind.clone(),
        ..Default::default()
    }
}

/// A change with its approvals, counted. `rule` is none where the ref has no rule of them, and
/// `asked` says whether it asks them of this change.
fn counted(
    rule: Option<&ApprovalRule>,
    asked: bool,
    changeset: &Changeset,
    found: &attest::ListResponse,
    owner: &str,
    caller: Option<&str>,
) -> pb::Change {
    let kind = rule.map_or(APPROVAL, |rule| rule.kind.as_str());
    let mut people = BTreeSet::new();
    let mut count = 0_u32;
    let mut approvals = Vec::new();
    let mut approved = false;
    let of_kind = found.of_change.iter().filter(|of| of.kind == kind);
    for of in of_kind.filter(|of| holds(of, found.now)) {
        approved |= of.agent.is_unset() && Some(of.by.as_str()) == caller;
        let why = rule.and_then(|rule| {
            discounted(rule, of, is_own(&of.by, changeset, owner)).or_else(|| {
                let again = !people.insert(of.by.as_str());
                let once = rule.counting.as_known() == Some(Counting::COUNTING_PER_PERSON);
                (once && again).then_some("they count once")
            })
        });
        count += u32::from(why.is_none());
        approvals.push(vouch(of, why));
    }
    pb::Change {
        id: id_of(changeset),
        needed: rule.filter(|_| asked).map_or(0, |rule| rule.count),
        counted: count,
        approvals,
        approved,
        ..Default::default()
    }
}

fn id_of(changeset: &Changeset) -> Vec<u8> {
    changeset
        .id
        .as_option()
        .map(|id| id.value.clone())
        .unwrap_or_default()
}

/// Whether a path is under one of `prefixes`, or is one.
fn covered(prefixes: &[String], path: &str) -> bool {
    prefixes.iter().any(|prefix| {
        path.strip_prefix(prefix.as_str())
            .is_some_and(|rest| rest.is_empty() || rest.starts_with('/'))
    })
}

/// Whether a changeset changes a path that needs approvals.
async fn needs(
    client: &repo::RepoClient<connectrpc::client::HttpClient>,
    changeset: Vec<u8>,
    prefixes: &[String],
) -> Result<bool, UrdError> {
    let mut after = None;
    loop {
        let request = repo::FileChangesRequest {
            of: changeset.clone(),
            after,
            limit: FILES,
            ..Default::default()
        };
        let page = client.file_changes(request).await?.into_owned();
        if page.changes.iter().any(|one| covered(prefixes, &one.path)) {
            return Ok(true);
        }
        after = page.changes.last().map(|last| last.path.clone());
        if !page.more || after.is_none() {
            return Ok(false);
        }
    }
}

/// Runs calls, a few at a time, and gives their answers in order.
async fn all<T: Send + 'static>(
    calls: Vec<impl Future<Output = Result<T, UrdError>> + Send + 'static>,
) -> Result<Vec<T>, UrdError> {
    let mut answers = Vec::with_capacity(calls.len());
    let mut calls = calls.into_iter();
    loop {
        let mut some = JoinSet::new();
        for (n, call) in calls.by_ref().take(AT_ONCE).enumerate() {
            some.spawn(async move { (n, call.await) });
        }
        if some.is_empty() {
            return Ok(answers);
        }
        let mut done = some.join_all().await;
        done.sort_by_key(|(n, _)| *n);
        for (_, answer) in done {
            answers.push(answer?);
        }
    }
}

/// The changesets of a version, the newest first, and whether there are more.
async fn changesets(
    urd: &Urd,
    repository: &str,
    version: &Version,
) -> Result<(Vec<Changeset>, bool), UrdError> {
    let request = view::HistoryRequest {
        include: vec![version.head.clone()],
        exclude: vec![version.base.clone()],
        limit: CHANGES as u64,
        ..Default::default()
    };
    let page = urd.view(repository)?.history(request).await?.into_owned();
    Ok((page.changesets, page.rest.is_set()))
}

/// `a, b, c and 4 more files`.
fn some_of(paths: &[&str]) -> String {
    let named = paths
        .iter()
        .take(NAMED)
        .copied()
        .collect::<Vec<_>>()
        .join(", ");
    match paths.len().saturating_sub(NAMED) {
        0 => named,
        1 => format!("{named} and 1 more file"),
        more => format!("{named} and {more} more files"),
    }
}

/// What the Urd server says of a call that failed, if it says it.
fn detail(error: &ConnectError) -> Option<why::repo_error::Error> {
    let detail = error
        .details
        .iter()
        .find(|detail| detail.type_url.ends_with("urd.repo.v1.RepoError"))?;
    let text = detail.value.as_ref()?;
    let bytes = STANDARD_NO_PAD
        .decode(text)
        .or_else(|_| STANDARD.decode(text))
        .ok()?;
    why::RepoError::decode_from_slice(&bytes).ok()?.error
}

/// Why a version didn't land, in words that say what to do.
fn not_landed(error: ConnectError, workspace: &str, onto: &str) -> Failure {
    use why::land_refused::Why;
    use why::refusal::Refusal;
    use why::repo_error::Error;

    let no = |words: String| refused(Reason::NotLanded, format!("Nothing landed. {words}"));
    let refusal = match detail(&error) {
        Some(Error::Moved(_)) => return moved(),
        Some(Error::RefMoved(_)) => {
            return no(format!("{onto} moved at the same moment. Land again."));
        }
        Some(Error::Refused(refusal)) => refusal.refusal,
        _ => None,
    };
    let why = match refusal {
        Some(Refusal::Land(land)) => land.why,
        Some(Refusal::NotOwner(_)) => {
            return refused(
                Reason::NotYours,
                format!("Only the owner of {workspace} lands it."),
            );
        }
        Some(Refusal::NotWriter(region)) => {
            return no(format!("You can't change the files of {region}."));
        }
        _ if error.code == ErrorCode::PermissionDenied => return no_right(),
        _ => return UrdError::from(error).into(),
    };
    match why {
        Some(Why::Conflicts(found)) => {
            let paths: Vec<_> = found.conflicts.iter().map(|c| c.path.as_str()).collect();
            no(format!(
                "{onto} changed since, and clashes with this work in {}. In the working copy, \
                 run `urd sync`, settle it with `urd resolve`, and a new version comes here.",
                some_of(&paths)
            ))
        }
        Some(Why::Conflicted(held)) => {
            let paths: Vec<_> = held.paths.iter().map(String::as_str).collect();
            no(format!(
                "This work still holds conflicts in {}. Settle them with `urd resolve`.",
                some_of(&paths)
            ))
        }
        Some(Why::Unapproved(lacking)) => {
            let count = lacking.changesets.len();
            no(if count == 1 {
                "A change lacks approvals: see which below.".into()
            } else {
                format!("{count} changes lack approvals: see which below.")
            })
        }
        Some(Why::Untested(untested)) => {
            let tree: String = untested.tree.iter().take(6).fold(String::new(), |hex, b| {
                use std::fmt::Write as _;
                let mut hex = hex;
                let _ = write!(hex, "{b:02x}");
                hex
            });
            no(format!(
                "{onto} needs `{}` to pass on what it would become, the tree {tree}. Land again \
                 once it has.",
                untested.kind
            ))
        }
        Some(Why::Busy(_)) => no(format!("Others are landing onto {onto} now. Land again.")),
        Some(Why::AlreadyLanded(_)) => no(format!(
            "A change of this work is in {onto} already. Run `urd sync` in the working copy."
        )),
        Some(Why::StackHasMerge(_)) => no("This work holds a merge, which can't land.".into()),
        Some(Why::Snapshot(_)) => no("This work holds a snapshot, which can't land.".into()),
        Some(Why::FileTooLarge(file)) => no(format!("{} is too large to land.", file.path)),
        Some(Why::TooManyFiles(files)) => no(format!(
            "It changes {} files, and {} at most land at once.",
            files.count, files.max
        )),
        Some(Why::StackTooLong(stack)) => no(format!(
            "It has {} changes, and {} at most land at once.",
            stack.count, stack.max
        )),
        Some(Why::SquashRequired(_)) => no(format!(
            "The rules of {onto} changed at the same moment. Land again."
        )),
        Some(Why::Unsupported(_)) | None => UrdError::from(error).into(),
    }
}

fn moved() -> Failure {
    refused(
        Reason::Moved,
        "The work changed since you opened this page. Read what it is now, then try again.",
    )
}

fn no_right() -> Failure {
    refused(
        Reason::NoRight,
        "The Urd server doesn't let you do this in this repository. Ask who runs it for the right.",
    )
}

/// The failure of a call about an approval.
fn not_attested(error: ConnectError) -> Failure {
    if error.code == ErrorCode::PermissionDenied {
        no_right()
    } else {
        UrdError::from(error).into()
    }
}

/// An open review a caller acts on.
struct Act<'a> {
    caller: String,
    urd: &'a Urd,
    review: Review,
    version: Version,
}

impl Act<'_> {
    /// What acts for the caller.
    async fn acting(&self) -> Answer<Acting> {
        if !self.urd.acts() {
            return Err(refused(
                Reason::CannotAct,
                "This forge can't approve or land for people: who runs it has to give it a \
                 credential for that.",
            ));
        }
        self.urd
            .acting_for(&self.caller, &self.review.repository, Right::Write)
            .await?
            .ok_or_else(no_right)
    }

    /// The kind of an approval onto the ref.
    async fn kind(&self) -> Answer<String> {
        let Review {
            repository, onto, ..
        } = &self.review;
        let rules = self.urd.reference(repository, onto).await?;
        let rule = rules
            .and_then(|found| found.rules.into_option())
            .and_then(|rules| rules.approvals.into_option());
        Ok(rule.map_or_else(|| APPROVAL.into(), |rule| rule.kind))
    }

    /// Refuses a change the version doesn't have.
    async fn has(&self, changes: &[Vec<u8>]) -> Answer<()> {
        let (found, _) = changesets(self.urd, &self.review.repository, &self.version).await?;
        let ids: BTreeSet<_> = found.iter().map(id_of).collect();
        if changes.is_empty() {
            return Err(refused(Reason::NoChange, "Choose a change to approve."));
        }
        if changes.iter().any(|id| !ids.contains(id)) {
            return Err(refused(Reason::NoChange, "This review has no such change."));
        }
        Ok(())
    }
}

impl Inner {
    /// The review a caller acts on, if it is open and still at the version they read.
    async fn act(
        &self,
        client: &Client,
        repository: &str,
        number: u32,
        version: u32,
    ) -> Answer<Act<'_>> {
        let (caller, _) = self.caller(client).await?;
        let review = self.found(repository, number).await?;
        if review.state != "open" {
            return Err(refused(Reason::NotOpen, "This review isn't open anymore."));
        }
        let latest = self.store.versions(review.id).await?.pop();
        let latest = latest.filter(|latest| latest.number.unsigned_abs() == version);
        Ok(Act {
            caller: caller.name,
            urd: self.urd_of(repository)?,
            review,
            version: latest.ok_or_else(moved)?,
        })
    }

    pub(crate) async fn landing(
        &self,
        client: &Client,
        ask: &pb::LandingRequest,
    ) -> Answer<pb::LandingResponse> {
        let review = self.found(&ask.repository, ask.number).await?;
        let Some(version) = self.store.versions(review.id).await?.pop() else {
            return Err(Failure::Broken("a review has no version".into()));
        };
        let answer = pb::LandingResponse {
            version: version.number.unsigned_abs(),
            ..Default::default()
        };
        if review.state != "open" {
            return Ok(answer);
        }
        let caller = match self.caller(client).await {
            Ok((caller, _)) => Some(caller.name),
            Err(Failure::Refused(..)) => None,
            Err(broken) => return Err(broken),
        };
        let urd = self.urd_of(&ask.repository)?;
        let (found, (changes, more)) = tokio::try_join!(
            urd.reference(&review.repository, &review.onto),
            changesets(urd, &review.repository, &version)
        )?;
        let rules = found.and_then(|found| found.rules.into_option());
        let rules = rules.unwrap_or_default();
        let rule = rules.approvals.as_option();

        let attestations = urd.attestations(&review.repository)?;
        let lists = all(changes
            .iter()
            .map(|change| {
                let (client, changeset) = (attestations.clone(), id_of(change));
                async move {
                    let request = attest::ListRequest {
                        changeset,
                        ..Default::default()
                    };
                    Ok(client.list(request).await?.into_owned())
                }
            })
            .collect());
        let prefixes = rule.map(|rule| rule.paths.clone()).unwrap_or_default();
        let needing = async {
            if prefixes.is_empty() {
                return Ok(vec![rule.is_some(); changes.len()]);
            }
            let repo = urd.repo(&review.repository)?;
            let calls = changes.iter().map(|change| {
                let (repo, id, prefixes) = (repo.clone(), id_of(change), prefixes.clone());
                async move { needs(&repo, id, &prefixes).await }
            });
            all(calls.collect()).await
        };
        let (lists, needing) = tokio::try_join!(lists, needing)?;

        let tested = rules.tested.as_deref();
        // Of the head, the first: what the work is as a whole.
        let checks = lists.first().map(|head| {
            let held = head.of_tree.iter().filter(|of| holds(of, head.now));
            held.map(|of| {
                let named = tested != Some(of.kind.as_str()) || rules.tested_by.contains(&of.by);
                vouch(of, (!named).then_some("isn't one of those who test here"))
            })
            .collect()
        });
        let who = caller.as_deref();
        let own = who == Some(review.author.as_str());
        Ok(pb::LandingResponse {
            changes: changes
                .iter()
                .zip(&lists)
                .zip(needing)
                .map(|((change, found), asked)| {
                    counted(rule, asked, change, found, &review.author, who)
                })
                .collect(),
            more,
            tested: rules.tested.clone(),
            checks: checks.unwrap_or_default(),
            squash: rules.squash,
            // Their own approval would never count.
            approvable: urd.acts()
                && who.is_some()
                && !(own && rule.is_some_and(|rule| rule.refuse_self)),
            landable: urd.acts() && own,
            ..answer
        })
    }

    pub(crate) async fn approve(
        &self,
        client: &Client,
        ask: &pb::ApproveRequest,
    ) -> Answer<pb::ApproveResponse> {
        let act = self
            .act(client, &ask.repository, ask.number, ask.version)
            .await?;
        act.has(&ask.changes).await?;
        let (acting, kind) = tokio::try_join!(act.acting(), act.kind())?;
        for changeset in &ask.changes {
            let request = attest::AttestRequest {
                changeset: changeset.clone(),
                about: attest::About::ABOUT_CHANGE.into(),
                kind: kind.clone(),
                ..Default::default()
            };
            let made = acting.attestations.attest(request).await;
            made.map_err(not_attested)?;
        }
        Ok(pb::ApproveResponse::default())
    }

    pub(crate) async fn withdraw(
        &self,
        client: &Client,
        ask: &pb::WithdrawRequest,
    ) -> Answer<pb::WithdrawResponse> {
        let act = self
            .act(client, &ask.repository, ask.number, ask.version)
            .await?;
        act.has(std::slice::from_ref(&ask.change)).await?;
        let (acting, kind) = tokio::try_join!(act.acting(), act.kind())?;
        let request = attest::RevokeRequest {
            changeset: ask.change.clone(),
            about: attest::About::ABOUT_CHANGE.into(),
            kind,
            by: act.caller.clone(),
            ..Default::default()
        };
        match acting.attestations.revoke(request).await {
            Ok(_) => Ok(pb::WithdrawResponse::default()),
            Err(why) if why.code == ErrorCode::NotFound => Err(refused(
                Reason::NoChange,
                "You have no approval of this change to take back.",
            )),
            Err(why) => Err(not_attested(why)),
        }
    }

    pub(crate) async fn land(
        &self,
        client: &Client,
        ask: &pb::LandRequest,
    ) -> Answer<pb::LandResponse> {
        let act = self
            .act(client, &ask.repository, ask.number, ask.version)
            .await?;
        let Review {
            id,
            repository,
            workspace,
            onto,
            ..
        } = &act.review;
        if act.caller != act.review.author {
            return Err(refused(
                Reason::NotYours,
                format!("Only {} lands this work.", act.review.author),
            ));
        }
        let acting = act.acting().await?;
        // The workspace may have moved without its head: the version that lands is read now,
        // for the head the caller read.
        let (now, found) = tokio::try_join!(
            act.urd.work(repository, workspace, onto),
            act.urd.reference(repository, onto)
        )?;
        let Some(now) = now.filter(|now| {
            now.ends
                .as_ref()
                .is_some_and(|(head, _)| *head == act.version.head)
        }) else {
            return Err(moved());
        };
        let rules = found.and_then(|found| found.rules.into_option());
        let request = repo::LandRequest {
            workspace: workspace.clone(),
            expected: now.version,
            onto: onto.clone(),
            squash: rules.is_some_and(|rules| rules.squash),
            ..Default::default()
        };
        let landed = match acting.repo.land(request).await {
            Ok(landed) => landed.into_owned(),
            Err(why) => return Err(not_landed(why, workspace, onto)),
        };
        // What follows the workspaces would say it too, a moment later.
        let version = landed
            .workspace
            .as_option()
            .map_or(now.version, |w| w.version);
        self.store
            .review_moved(*id, kept(version), now_millis(), Moved::Landed)
            .await?;
        let landed = self.found(repository, ask.number).await?;
        Ok(pb::LandResponse {
            review: Some(review(landed)).into(),
            ..Default::default()
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use urd_proto::v1::ApproveBy;

    fn by(user: &str, model: Option<&str>) -> Attestation {
        Attestation {
            by: user.into(),
            kind: APPROVAL.into(),
            writer: true,
            agent: model
                .map(|model| attest::Agent {
                    model: model.into(),
                    ..Default::default()
                })
                .into(),
            ..Default::default()
        }
    }

    fn rule() -> ApprovalRule {
        ApprovalRule {
            count: 2,
            kind: APPROVAL.into(),
            ..Default::default()
        }
    }

    fn entry(user: Option<&str>, approver: Approver, models: &[&str]) -> ApproveBy {
        ApproveBy {
            user: user.map(Into::into),
            approver: approver.into(),
            models: models.iter().map(|&model| model.into()).collect(),
            ..Default::default()
        }
    }

    /// How many of `found` count, on work of alice.
    fn count(rule: &ApprovalRule, found: Vec<Attestation>) -> u32 {
        let list = attest::ListResponse {
            of_change: found,
            now: 100,
            ..Default::default()
        };
        counted(
            Some(rule),
            true,
            &Changeset::default(),
            &list,
            "alice",
            None,
        )
        .counted
    }

    #[test]
    fn approvals_count_as_the_rules_say() {
        const MODEL: &str = "acme,large,2.1";
        let all = || {
            vec![
                by("alice", None),
                by("alice", Some(MODEL)),
                by("bob", None),
                by("bob", Some(MODEL)),
            ]
        };
        assert_eq!(count(&rule(), all()), 4);
        let with = |change: &dyn Fn(&mut ApprovalRule)| {
            let mut rule = rule();
            change(&mut rule);
            count(&rule, all())
        };
        assert_eq!(with(&|r| r.refuse_self = true), 2);
        assert_eq!(with(&|r| r.approvers = vec!["bob".into()]), 2);
        assert_eq!(
            with(&|r| r.counting = Counting::COUNTING_PER_PERSON.into()),
            2
        );
        for (approver, expected) in [
            (Approver::APPROVER_PERSON, 2),
            (Approver::APPROVER_AGENT, 2),
            (Approver::APPROVER_EITHER, 4),
        ] {
            assert_eq!(with(&|r| r.by = vec![entry(None, approver, &[])]), expected);
        }
        // The entry of a user wins over everyone's.
        let entries = || {
            vec![
                entry(None, Approver::APPROVER_AGENT, &["acme,large,3+"]),
                entry(Some("bob"), Approver::APPROVER_EITHER, &[]),
            ]
        };
        assert_eq!(with(&|r| r.by = entries()), 2);
    }

    #[test]
    fn what_no_longer_holds_or_is_not_a_writers_does_not_count() {
        let change = |change: &dyn Fn(&mut Attestation)| {
            let mut of = by("bob", None);
            change(&mut of);
            count(&rule(), vec![of])
        };
        assert_eq!(change(&|_| {}), 1);
        assert_eq!(change(&|of| of.expires = Some(101)), 1);
        assert_eq!(change(&|of| of.expires = Some(100)), 0);
        assert_eq!(change(&|of| of.revoked_at = Some(1)), 0);
        assert_eq!(change(&|of| of.writer = false), 0);
        assert_eq!(change(&|of| of.kind = "ci".into()), 0);
    }

    #[test]
    fn models_are_taken_by_family_and_version() {
        for (pattern, model, expected) in [
            ("a,b,2.1", "a,b,2.1", true),
            ("a,b,2", "a,b,2.0", true),
            ("a,b,2.1", "a,b,2.2", false),
            ("a,b,2.1+", "a,b,2.10", true),
            ("a,b,2.1+", "a,b,3", true),
            ("a,b,2.1+", "a,b,2", false),
            ("a,b,2+", "a,c,3", false),
            ("a,b,2+", "c,b,3", false),
        ] {
            assert_eq!(takes(pattern, model), expected, "{pattern} {model}");
        }
    }

    #[test]
    fn a_path_is_covered_by_its_folders() {
        let prefixes = ["src".to_owned(), "a/b".to_owned()];
        for (path, expected) in [
            ("src", true),
            ("src/x", true),
            ("srcs/x", false),
            ("a", false),
            ("a/b/c", true),
        ] {
            assert_eq!(covered(&prefixes, path), expected, "{path}");
        }
    }

    #[test]
    fn a_refusal_names_a_few_files() {
        assert_eq!(some_of(&["a"]), "a");
        assert_eq!(some_of(&["a", "b", "c", "d"]), "a, b, c and 1 more file");
        assert_eq!(
            some_of(&["a", "b", "c", "d", "e"]),
            "a, b, c and 2 more files"
        );
    }
}
