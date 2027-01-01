//! What people say of a review: the calls of `forge.reviews.v1.Reviews` about its threads.

use std::collections::BTreeMap;

use crate::accounts::{Answer, Client, Failure, Inner, refused};
use crate::pb::Reason;
use crate::pb::reviews as pb;
use crate::rules;
use crate::store::{Comment, Goes, Limit, NotSaid, Place, Review, Thread};

/// How much of the text of a line a thread keeps, in characters.
const QUOTED: usize = 300;

fn comment(of: Comment) -> pb::Comment {
    pb::Comment {
        number: of.number.unsigned_abs(),
        author: of.author,
        text: of.text,
        made: of.made,
        ..Default::default()
    }
}

fn thread(of: Thread, comments: Vec<pb::Comment>, resolvable: bool) -> pb::Thread {
    let place = match (of.version, of.path, of.before, of.line) {
        (Some(version), Some(path), Some(before), Some(line)) => Some(pb::Place {
            version: version.unsigned_abs(),
            path,
            before,
            line: line.unsigned_abs(),
            ..Default::default()
        }),
        _ => None,
    };
    pb::Thread {
        number: of.number.unsigned_abs(),
        place: place.into(),
        quote: of.quote.unwrap_or_default(),
        comments,
        resolved: of.resolved,
        resolved_by: of.resolved_by,
        resolvable,
        ..Default::default()
    }
}

/// What someone wrote, without the spaces around it.
fn said(text: &str) -> Answer<&str> {
    let text = text.trim();
    if text.is_empty() {
        return Err(refused(Reason::BadMessage, "Write something first."));
    }
    if text.len() > rules::MAX_MESSAGE || text.contains('\0') {
        return Err(refused(
            Reason::BadMessage,
            "This comment is too long, or has characters that can't be kept.",
        ));
    }
    Ok(text)
}

fn no_thread() -> Failure {
    refused(Reason::NoThread, "This review has no such thread.")
}

impl Inner {
    pub(crate) async fn threads(
        &self,
        client: &Client,
        ask: &pb::ThreadsRequest,
    ) -> Answer<pb::ThreadsResponse> {
        let review = self.found(client, &ask.repository, ask.number).await?;
        let caller = match self.caller(client).await {
            Ok((caller, _)) => Some(caller),
            Err(Failure::Refused(..)) => None,
            Err(broken) => return Err(broken),
        };
        // The threads first: a comment is then never of a thread that isn't there.
        let threads = self.store.threads(review.id).await?;
        let mut comments: BTreeMap<i32, Vec<pb::Comment>> = BTreeMap::new();
        for one in self.store.comments(review.id).await? {
            comments.entry(one.thread).or_default().push(comment(one));
        }
        let threads = threads.into_iter().map(|of| {
            let comments = comments.remove(&of.number).unwrap_or_default();
            let starter = comments.first().map(|first| first.author.as_str());
            let resolvable = caller.as_ref().is_some_and(|caller| {
                caller.admin
                    || caller.name == review.author
                    || Some(caller.name.as_str()) == starter
            });
            thread(of, comments, resolvable)
        });
        Ok(pb::ThreadsResponse {
            threads: threads.collect(),
            ..Default::default()
        })
    }

    pub(crate) async fn comment(
        &self,
        client: &Client,
        ask: &pb::CommentRequest,
    ) -> Answer<pb::CommentResponse> {
        let (caller, _) = self.caller(client).await?;
        let review = self.found(client, &ask.repository, ask.number).await?;
        let text = said(&ask.text)?;
        self.count_comment(caller.id).await?;
        let quote;
        let place = match ask.place.as_option() {
            None => None,
            Some(place) => {
                quote = self.quote(&review, place).await?;
                let kept = |number| i32::try_from(number).map_err(|_| no_line());
                Some(Place {
                    version: kept(place.version)?,
                    path: &place.path,
                    before: place.before,
                    line: kept(place.line)?,
                    quote: &quote,
                })
            }
        };
        let comment = self.say(&review, caller.id, text, Goes::New(place)).await?;
        Ok(pb::CommentResponse {
            comment,
            ..Default::default()
        })
    }

    pub(crate) async fn answer(
        &self,
        client: &Client,
        ask: &pb::AnswerRequest,
    ) -> Answer<pb::AnswerResponse> {
        let (caller, _) = self.caller(client).await?;
        let review = self.found(client, &ask.repository, ask.number).await?;
        let text = said(&ask.text)?;
        let thread = i32::try_from(ask.thread).map_err(|_| no_thread())?;
        self.count_comment(caller.id).await?;
        let comment = self.say(&review, caller.id, text, Goes::In(thread)).await?;
        Ok(pb::AnswerResponse {
            comment,
            ..Default::default()
        })
    }

    pub(crate) async fn resolve(
        &self,
        client: &Client,
        ask: &pb::ResolveRequest,
    ) -> Answer<pb::ResolveResponse> {
        let (caller, _) = self.caller(client).await?;
        let review = self.found(client, &ask.repository, ask.number).await?;
        let thread = i32::try_from(ask.thread).map_err(|_| no_thread())?;
        let starter = self.store.starter(review.id, thread).await?;
        let starter = starter.ok_or_else(no_thread)?;
        if !caller.admin && caller.name != review.author && caller.name != starter {
            return Err(refused(
                Reason::NotYours,
                format!(
                    "Only {starter}, {} or an admin says whether this is resolved.",
                    review.author
                ),
            ));
        }
        let by = ask.resolved.then_some(caller.id);
        self.store.resolve(review.id, thread, by).await?;
        Ok(pb::ResolveResponse::default())
    }

    async fn count_comment(&self, caller: i64) -> Answer<()> {
        self.count_try(&[Limit {
            key: format!("comment {caller}"),
            most: 200,
            within_s: 3600.0,
        }])
        .await
    }

    async fn say(&self, review: &Review, by: i64, text: &str, goes: Goes<'_>) -> Answer<u32> {
        match self.store.say(review.id, by, text, goes).await? {
            Ok(number) => Ok(number.unsigned_abs()),
            Err(NotSaid::NoThread) => Err(no_thread()),
            Err(NotSaid::Full) => Err(refused(
                Reason::Full,
                format!(
                    "This review has {} comments, the most one holds.",
                    rules::MAX_COMMENTS
                ),
            )),
        }
    }

    /// The text of the line a thread is started on, read from the Urd server: a thread is
    /// never on a line that isn't there, and never quotes what isn't in it.
    async fn quote(&self, review: &Review, place: &pb::Place) -> Answer<String> {
        let versions = self.store.versions(review.id).await?;
        let version = versions
            .iter()
            .find(|version| version.number.unsigned_abs() == place.version)
            .ok_or_else(no_line)?;
        let at = if place.before {
            &version.base
        } else {
            &version.head
        };
        if place.path.is_empty() || place.path.contains('\0') {
            return Err(no_line());
        }
        let line = self
            .urd
            .as_ref()
            .ok_or_else(no_line)?
            .within(&review.workspace)
            .line(&review.repository, at, &place.path, place.line)
            .await?
            .ok_or_else(no_line)?;
        // The database keeps no NUL.
        Ok(line.chars().filter(|c| *c != '\0').take(QUOTED).collect())
    }
}

fn no_line() -> Failure {
    refused(
        Reason::NoLine,
        "There is no such line of text in this version of the review.",
    )
}
