//! The queries about the threads of reviews and their comments.

use super::{Result, Store};
use crate::rules::MAX_COMMENTS;

/// A thread, without its comments.
#[derive(Clone, Debug)]
pub struct Thread {
    /// The number of its first comment.
    pub number: i32,
    /// The version of the review its line is of; absent, as the rest of the place, for a
    /// thread on the review as a whole.
    pub version: Option<i32>,
    /// The file.
    pub path: Option<String>,
    /// Whether the line is of the file before the work.
    pub before: Option<bool>,
    /// The line.
    pub line: Option<i32>,
    /// Its text.
    pub quote: Option<String>,
    /// When it was resolved.
    pub resolved: Option<i64>,
    /// Who resolved it.
    pub resolved_by: Option<String>,
}

/// A comment.
#[derive(Clone, Debug)]
pub struct Comment {
    /// Its number in the review.
    pub number: i32,
    /// The thread it is in.
    pub thread: i32,
    /// Who wrote it.
    pub author: String,
    /// What it says.
    pub text: String,
    /// When.
    pub made: i64,
}

/// Where a new thread is.
#[derive(Clone, Copy, Debug)]
pub struct Place<'a> {
    /// The version of the review.
    pub version: i32,
    /// The file.
    pub path: &'a str,
    /// Whether it is of the file before the work.
    pub before: bool,
    /// The line.
    pub line: i32,
    /// Its text.
    pub quote: &'a str,
}

/// Where a new comment goes.
#[derive(Clone, Copy, Debug)]
pub enum Goes<'a> {
    /// A thread of its own, on a line or on the review as a whole.
    New(Option<Place<'a>>),
    /// A thread already there.
    In(i32),
}

/// Why a comment isn't made.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum NotSaid {
    /// The review has as many as one may.
    Full,
    /// It has no such thread.
    NoThread,
}

impl Store {
    /// Adds a comment to a review, and answers its number.
    pub async fn say(
        &self,
        review: i64,
        author: i64,
        text: &str,
        goes: Goes<'_>,
    ) -> Result<std::result::Result<i32, NotSaid>> {
        let mut tx = self.pool.begin().await?;
        // Two comments of one review are numbered one after the other.
        sqlx::query!("SELECT id FROM reviews WHERE id = $1 FOR UPDATE", review)
            .fetch_one(&mut *tx)
            .await?;
        let number = sqlx::query_scalar!(
            r#"SELECT coalesce(max(number), 0) + 1 AS "next!" FROM comments WHERE review = $1"#,
            review
        )
        .fetch_one(&mut *tx)
        .await?;
        if number > MAX_COMMENTS {
            return Ok(Err(NotSaid::Full));
        }
        let thread = match goes {
            Goes::New(place) => {
                sqlx::query!(
                    "INSERT INTO threads (review, number, version, path, before, line, quote)
                     VALUES ($1, $2, $3, $4, $5, $6, $7)",
                    review,
                    number,
                    place.map(|place| place.version),
                    place.map(|place| place.path),
                    place.map(|place| place.before),
                    place.map(|place| place.line),
                    place.map(|place| place.quote)
                )
                .execute(&mut *tx)
                .await?;
                number
            }
            Goes::In(thread) => {
                let found = sqlx::query!(
                    "SELECT number FROM threads WHERE review = $1 AND number = $2",
                    review,
                    thread
                )
                .fetch_optional(&mut *tx)
                .await?;
                if found.is_none() {
                    return Ok(Err(NotSaid::NoThread));
                }
                thread
            }
        };
        sqlx::query!(
            "INSERT INTO comments (review, number, thread, author, text) VALUES ($1, $2, $3, $4, $5)",
            review,
            number,
            thread,
            author,
            text
        )
        .execute(&mut *tx)
        .await?;
        tx.commit().await?;
        Ok(Ok(number))
    }

    /// The threads of a review, the oldest first.
    pub async fn threads(&self, review: i64) -> Result<Vec<Thread>> {
        sqlx::query_as!(
            Thread,
            r#"SELECT number, version, path, before, line, quote,
                 (extract(epoch FROM resolved) * 1000)::bigint AS resolved,
                 a.name AS "resolved_by?"
               FROM threads LEFT JOIN accounts a ON a.id = resolved_by
               WHERE review = $1 ORDER BY number"#,
            review
        )
        .fetch_all(&self.pool)
        .await
    }

    /// The comments of a review, the oldest first.
    pub async fn comments(&self, review: i64) -> Result<Vec<Comment>> {
        sqlx::query_as!(
            Comment,
            r#"SELECT number, thread, a.name AS author, text,
                 (extract(epoch FROM c.made) * 1000)::bigint AS "made!"
               FROM comments c JOIN accounts a ON a.id = author
               WHERE review = $1 ORDER BY number"#,
            review
        )
        .fetch_all(&self.pool)
        .await
    }

    /// Who started a thread of a review.
    pub async fn starter(&self, review: i64, thread: i32) -> Result<Option<String>> {
        sqlx::query_scalar!(
            "SELECT a.name FROM comments c JOIN accounts a ON a.id = author
             WHERE review = $1 AND number = $2 AND thread = $2",
            review,
            thread
        )
        .fetch_optional(&self.pool)
        .await
    }

    /// Says that a thread is resolved by someone, or that it isn't. One that is so already
    /// keeps who said it first.
    pub async fn resolve(&self, review: i64, thread: i32, by: Option<i64>) -> Result<()> {
        sqlx::query!(
            "UPDATE threads SET resolved_by = $3,
               resolved = CASE WHEN $3::bigint IS NOT NULL THEN now() END
             WHERE review = $1 AND number = $2 AND (resolved IS NULL) = ($3::bigint IS NOT NULL)",
            review,
            thread,
            by
        )
        .execute(&self.pool)
        .await?;
        Ok(())
    }
}
