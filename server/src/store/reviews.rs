//! The queries about reviews.

use super::{Result, Store};

/// A review.
#[derive(Clone, Debug)]
pub struct Review {
    /// What names its row.
    pub id: i64,
    /// The repository it is in.
    pub repository: String,
    /// Its number there.
    pub number: i32,
    /// Its title.
    pub title: String,
    /// What its author says of it.
    pub message: String,
    /// The account that asked for it.
    pub author: String,
    /// The workspace it is of.
    pub workspace: String,
    /// The ref the workspace goes onto.
    pub onto: String,
    /// `open`, `landed` or `closed`.
    pub state: String,
    /// When it was asked for.
    pub made: i64,
    /// When it landed or was closed.
    pub ended: Option<i64>,
    /// Who closed it.
    pub ended_by: Option<String>,
    /// The number of its latest version.
    pub version: i32,
    /// How many of its threads are not resolved.
    pub open_threads: i64,
}

/// What a review held at one time.
#[derive(Clone, Debug)]
pub struct Version {
    /// Its number in the review.
    pub number: i32,
    /// The version of the workspace.
    pub workspace_version: i64,
    /// Its last changeset.
    pub head: Vec<u8>,
    /// The changeset it starts from.
    pub base: Vec<u8>,
    /// When the workspace came to it.
    pub made: i64,
}

/// How many reviews of a repository are in each state.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct ReviewCounts {
    /// Open.
    pub open: i64,
    /// Landed.
    pub landed: i64,
    /// Closed.
    pub closed: i64,
}

/// A review to make, with what the workspace holds.
#[derive(Clone, Copy, Debug)]
pub struct Asked<'a> {
    /// The repository.
    pub repository: &'a str,
    /// The account that asks.
    pub author: i64,
    /// The workspace.
    pub workspace: &'a str,
    /// The ref it goes onto.
    pub onto: &'a str,
    /// The title.
    pub title: &'a str,
    /// The message.
    pub message: &'a str,
    /// The version of the workspace.
    pub version: i64,
    /// Its head.
    pub head: &'a [u8],
    /// Where its work starts.
    pub base: &'a [u8],
}

/// An open review, for who follows its workspace.
#[derive(Clone, Debug)]
pub struct Followed {
    /// What names its row.
    pub id: i64,
    /// The repository.
    pub repository: String,
    /// The workspace.
    pub workspace: String,
    /// The ref it goes onto.
    pub onto: String,
    /// The version of the workspace up to which its moves are read.
    pub seen: i64,
}

/// What a move of a workspace is for a review.
#[derive(Clone, Copy, Debug)]
pub enum Moved<'a> {
    /// It has another head: a new version.
    To {
        /// The head.
        head: &'a [u8],
        /// Where its work starts.
        base: &'a [u8],
    },
    /// It landed.
    Landed,
    /// It is gone.
    Gone,
    /// Nothing to show.
    Same,
}

impl Store {
    /// Makes a review with its first version, and answers its number. `None` if one is open
    /// already of the workspace onto the ref.
    pub async fn ask(&self, asked: Asked<'_>) -> Result<Option<i32>> {
        let mut tx = self.pool.begin().await?;
        // The row is locked until the end: numbers have no gap, and two reviews of one
        // workspace are made one after the other.
        let number = sqlx::query_scalar!(
            "INSERT INTO review_numbers (repository, last) VALUES ($1, 1)
             ON CONFLICT (repository) DO UPDATE SET last = review_numbers.last + 1
             RETURNING last",
            asked.repository
        )
        .fetch_one(&mut *tx)
        .await?;
        let id = sqlx::query_scalar!(
            "INSERT INTO reviews (repository, number, author, workspace, onto, title, message, seen)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
             ON CONFLICT (repository, workspace, onto) WHERE state = 'open' DO NOTHING
             RETURNING id",
            asked.repository,
            number,
            asked.author,
            asked.workspace,
            asked.onto,
            asked.title,
            asked.message,
            asked.version
        )
        .fetch_optional(&mut *tx)
        .await?;
        let Some(id) = id else {
            return Ok(None);
        };
        sqlx::query!(
            "INSERT INTO review_versions (review, number, workspace_version, head, base, made)
             VALUES ($1, 1, $2, $3, $4, now())",
            id,
            asked.version,
            asked.head,
            asked.base
        )
        .execute(&mut *tx)
        .await?;
        tx.commit().await?;
        Ok(Some(number))
    }

    /// A review by its number.
    pub async fn review(&self, repository: &str, number: i32) -> Result<Option<Review>> {
        sqlx::query_as!(
            Review,
            r#"SELECT r.id, repository, number, title, message, a.name AS author, workspace, onto,
                 state, (extract(epoch FROM r.made) * 1000)::bigint AS "made!",
                 (extract(epoch FROM ended) * 1000)::bigint AS ended, e.name AS "ended_by?",
                 (SELECT max(number) FROM review_versions WHERE review = r.id) AS "version!",
                 (SELECT count(*) FROM threads WHERE review = r.id AND resolved IS NULL)
                   AS "open_threads!"
               FROM reviews r JOIN accounts a ON a.id = author LEFT JOIN accounts e ON e.id = ended_by
               WHERE repository = $1 AND number = $2"#,
            repository,
            number
        )
        .fetch_optional(&self.pool)
        .await
    }

    /// `limit` reviews of a repository in a state, the newest first, from below a number.
    pub async fn reviews(
        &self,
        repository: &str,
        state: &str,
        below: i32,
        limit: i64,
    ) -> Result<Vec<Review>> {
        sqlx::query_as!(
            Review,
            r#"SELECT r.id, repository, number, title, message, a.name AS author, workspace, onto,
                 state, (extract(epoch FROM r.made) * 1000)::bigint AS "made!",
                 (extract(epoch FROM ended) * 1000)::bigint AS ended, e.name AS "ended_by?",
                 (SELECT max(number) FROM review_versions WHERE review = r.id) AS "version!",
                 (SELECT count(*) FROM threads WHERE review = r.id AND resolved IS NULL)
                   AS "open_threads!"
               FROM reviews r JOIN accounts a ON a.id = author LEFT JOIN accounts e ON e.id = ended_by
               WHERE repository = $1 AND state = $2 AND number < $3
               ORDER BY number DESC LIMIT $4"#,
            repository,
            state,
            below,
            limit
        )
        .fetch_all(&self.pool)
        .await
    }

    /// How many reviews of a repository are in each state.
    pub async fn review_counts(&self, repository: &str) -> Result<ReviewCounts> {
        sqlx::query_as!(
            ReviewCounts,
            r#"SELECT count(*) FILTER (WHERE state = 'open') AS "open!",
                 count(*) FILTER (WHERE state = 'landed') AS "landed!",
                 count(*) FILTER (WHERE state = 'closed') AS "closed!"
               FROM reviews WHERE repository = $1"#,
            repository
        )
        .fetch_one(&self.pool)
        .await
    }

    /// The versions of a review, the oldest first.
    pub async fn versions(&self, review: i64) -> Result<Vec<Version>> {
        sqlx::query_as!(
            Version,
            r#"SELECT number, workspace_version, head, base,
                 (extract(epoch FROM made) * 1000)::bigint AS "made!"
               FROM review_versions WHERE review = $1 ORDER BY number"#,
            review
        )
        .fetch_all(&self.pool)
        .await
    }

    /// Closes a review. False if it isn't open.
    pub async fn close_review(&self, by: i64, review: i64) -> Result<bool> {
        let done = sqlx::query!(
            "UPDATE reviews SET state = 'closed', ended = now(), ended_by = $2
             WHERE id = $1 AND state = 'open'",
            review,
            by
        )
        .execute(&self.pool)
        .await?;
        Ok(done.rows_affected() == 1)
    }

    /// The open reviews, whose workspaces are followed.
    pub async fn followed(&self) -> Result<Vec<Followed>> {
        sqlx::query_as!(
            Followed,
            "SELECT id, repository, workspace, onto, seen FROM reviews v
             WHERE state = 'open' AND NOT EXISTS (SELECT FROM repositories r
               WHERE r.name = v.repository AND r.deleted IS NOT NULL)
             ORDER BY repository, workspace, id"
        )
        .fetch_all(&self.pool)
        .await
    }

    /// Records a move of the workspace of a review, to `version` at `millis`. A move read
    /// already, or of a review no longer open, changes nothing: reading a log twice is safe.
    pub async fn review_moved(
        &self,
        review: i64,
        version: i64,
        millis: i64,
        moved: Moved<'_>,
    ) -> Result<bool> {
        let mut tx = self.pool.begin().await?;
        let state = match moved {
            Moved::Landed => "landed",
            Moved::Gone => "closed",
            Moved::To { .. } | Moved::Same => "open",
        };
        let row = sqlx::query!(
            "UPDATE reviews SET seen = $2, state = $3,
               ended = CASE WHEN $3 = 'open' THEN NULL
                 ELSE to_timestamp($4::bigint / 1000.0) END
             WHERE id = $1 AND state = 'open' AND seen < $2",
            review,
            version,
            state,
            millis
        )
        .execute(&mut *tx)
        .await?;
        if row.rows_affected() == 0 {
            return Ok(false);
        }
        if let Moved::To { head, base } = moved {
            // The row of the review is locked: the numbers follow each other.
            sqlx::query!(
                "INSERT INTO review_versions (review, number, workspace_version, head, base, made)
                 SELECT $1, max(number) + 1, $2, $3, $4, to_timestamp($5::bigint / 1000.0)
                 FROM review_versions WHERE review = $1",
                review,
                version,
                head,
                base,
                millis
            )
            .execute(&mut *tx)
            .await?;
        }
        tx.commit().await?;
        Ok(true)
    }
}
