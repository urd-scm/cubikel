//! The queries about the repositories made on the forge.

use std::sync::Arc;

use sqlx::{Postgres, Transaction};
use tokio::sync::OwnedMutexGuard;

use super::{Result, Store, log_of};

/// The key of the lock under which these repositories change. Any number no other lock has.
const LOCK: i64 = 0x7265_706f_7369;

/// A repository made on the forge, as someone sees it.
#[derive(Clone, Debug)]
pub struct Repository {
    /// Its id on the Urd server.
    pub id: String,
    /// Its name, with its owner's.
    pub name: String,
    /// Who owns it.
    pub owner: String,
    /// A line about it.
    pub description: String,
    /// Whether anyone reads it.
    pub public: bool,
    /// When it was made.
    pub made: i64,
    /// When it was put in the trash.
    pub deleted: Option<i64>,
    /// When it is deleted for good.
    pub purged: Option<i64>,
    /// Whether who looks is its owner, or runs the organization that is.
    pub runs: bool,
    /// Whether they are let in even if it is private.
    pub belongs: bool,
}

/// A repository to make.
#[derive(Clone, Copy, Debug)]
pub struct Made<'a> {
    /// Its id on the Urd server.
    pub id: &'a str,
    /// Its name, with its owner's.
    pub name: &'a str,
    /// Who owns it.
    pub owner: &'a str,
    /// A line about it.
    pub description: &'a str,
    /// Whether anyone reads it.
    pub public: bool,
}

/// A right the Urd server doesn't have as it should be.
#[derive(Clone, Debug)]
pub struct Due {
    /// The id of the repository.
    pub repository: String,
    /// Its name.
    pub name: String,
    /// The account.
    pub account: i64,
    /// Its name.
    pub user: String,
    /// Whether it writes, or reads; `None` for no right.
    pub writes: Option<bool>,
}

/// Held while repositories change, here and on the Urd server; released when dropped.
pub struct Changing {
    // One waits here, without a connection, for each that waits on the other backends.
    _turn: OwnedMutexGuard<()>,
    _held: Transaction<'static, Postgres>,
}

impl Store {
    /// Waits until no one else changes the repositories made here.
    pub async fn change_repositories(&self) -> Result<Changing> {
        let turn = Arc::clone(&self.turn).lock_owned().await;
        let mut held = self.pool.begin().await?;
        sqlx::query!("SELECT pg_advisory_xact_lock($1)", LOCK)
            .execute(&mut *held)
            .await?;
        Ok(Changing {
            _turn: turn,
            _held: held,
        })
    }

    /// The repository of this name made here, in the trash or not, as `viewer` sees it.
    pub async fn repository(&self, name: &str, viewer: Option<i64>) -> Result<Option<Repository>> {
        sqlx::query_as!(
            Repository,
            r#"SELECT r.id AS "id!", r.name, r.owner, r.description, r.public,
                 (extract(epoch FROM r.made) * 1000)::bigint AS "made!",
                 (extract(epoch FROM r.deleted) * 1000)::bigint AS deleted,
                 (extract(epoch FROM r.purged) * 1000)::bigint AS purged,
                 (a.id IS NOT NULL OR coalesce(m.owner, false)) AS "runs!",
                 (a.id IS NOT NULL OR m.account IS NOT NULL) AS "belongs!"
               FROM repositories r
               LEFT JOIN accounts a ON a.name = r.owner AND a.id = $2
               LEFT JOIN members m ON m.organization = r.owner AND m.account = $2
               WHERE r.name = $1 AND r.id IS NOT NULL"#,
            name,
            viewer
        )
        .fetch_optional(&self.pool)
        .await
    }

    /// The name of the repository that had this one.
    pub async fn renamed(&self, old: &str) -> Result<Option<String>> {
        sqlx::query_scalar!(
            "SELECT r.name FROM old_names o JOIN repositories r ON r.id = o.repository
             WHERE o.name = $1",
            old
        )
        .fetch_optional(&self.pool)
        .await
    }

    /// `limit` repositories made here that `viewer` reads, by name, from the one after `after`;
    /// of one owner, unless `owner` is empty.
    pub async fn repositories(
        &self,
        viewer: Option<i64>,
        owner: &str,
        words: &[String],
        after: &str,
        limit: i64,
    ) -> Result<Vec<Repository>> {
        sqlx::query_as!(
            Repository,
            r#"SELECT r.id AS "id!", r.name, r.owner, r.description, r.public,
                 (extract(epoch FROM r.made) * 1000)::bigint AS "made!",
                 NULL::bigint AS deleted, NULL::bigint AS purged,
                 (a.id IS NOT NULL OR coalesce(m.owner, false)) AS "runs!",
                 (a.id IS NOT NULL OR m.account IS NOT NULL) AS "belongs!"
               FROM repositories r
               LEFT JOIN accounts a ON a.name = r.owner AND a.id = $1
               LEFT JOIN members m ON m.organization = r.owner AND m.account = $1
               WHERE r.id IS NOT NULL AND r.deleted IS NULL
                 AND (r.public OR a.id IS NOT NULL OR m.account IS NOT NULL)
                 AND ($2 = '' OR r.owner = $2) AND r.name > $3
                 AND NOT EXISTS (
                   SELECT FROM unnest($5::text[]) AS word
                   WHERE strpos(lower((r.name || ' ' || r.description) COLLATE "und-x-icu"),
                                lower(word COLLATE "und-x-icu")) = 0)
               ORDER BY r.name LIMIT $4"#,
            viewer,
            owner,
            after,
            limit,
            words
        )
        .fetch_all(&self.pool)
        .await
    }

    /// The id and the name of each repository of an owner made here, and whether it is in the
    /// trash.
    pub async fn repositories_made_of(&self, owner: &str) -> Result<Vec<(String, String, bool)>> {
        let found = sqlx::query!(
            r#"SELECT id AS "id!", name, deleted IS NOT NULL AS "deleted!"
               FROM repositories WHERE owner = $1 AND id IS NOT NULL ORDER BY name"#,
            owner
        )
        .fetch_all(&self.pool)
        .await?;
        let found = found.into_iter();
        Ok(found.map(|of| (of.id, of.name, of.deleted)).collect())
    }

    /// The repositories in the trash that `viewer` may take back.
    pub async fn trash(&self, viewer: i64) -> Result<Vec<Repository>> {
        sqlx::query_as!(
            Repository,
            r#"SELECT r.id AS "id!", r.name, r.owner, r.description, r.public,
                 (extract(epoch FROM r.made) * 1000)::bigint AS "made!",
                 (extract(epoch FROM r.deleted) * 1000)::bigint AS deleted,
                 (extract(epoch FROM r.purged) * 1000)::bigint AS purged,
                 true AS "runs!", true AS "belongs!"
               FROM repositories r
               LEFT JOIN accounts a ON a.name = r.owner AND a.id = $1
               LEFT JOIN members m ON m.organization = r.owner AND m.account = $1
               WHERE r.deleted IS NOT NULL AND r.purged > now()
                 AND (a.id IS NOT NULL OR m.owner)
               ORDER BY r.name"#,
            viewer
        )
        .fetch_all(&self.pool)
        .await
    }

    /// Keeps a repository the Urd server made, and its maker's right. False if its name or its
    /// id is another's here.
    pub async fn repository_made(&self, by: i64, made: Made<'_>) -> Result<bool> {
        let mut tx = self.pool.begin().await?;
        let kept = sqlx::query!(
            "INSERT INTO repositories (name, owner, id, description, public, made)
             VALUES ($1, $2, $3, $4, $5, now()) ON CONFLICT DO NOTHING",
            made.name,
            made.owner,
            made.id,
            made.description,
            made.public
        )
        .execute(&mut *tx)
        .await?;
        if kept.rows_affected() == 0 {
            return Ok(false);
        }
        sqlx::query!("DELETE FROM old_names WHERE name = $1", made.name)
            .execute(&mut *tx)
            .await?;
        sqlx::query!(
            "INSERT INTO given_rights (repository, account, writes) VALUES ($1, $2, true)",
            made.id,
            by
        )
        .execute(&mut *tx)
        .await?;
        log_repository(&mut tx, by, made.id, "repository made").await?;
        tx.commit().await?;
        Ok(true)
    }

    /// Changes what a repository is said to be, and who reads it.
    pub async fn change_repository(
        &self,
        by: i64,
        id: &str,
        description: &str,
        public: bool,
    ) -> Result<()> {
        let mut tx = self.pool.begin().await?;
        let was = sqlx::query_scalar!(
            "SELECT public FROM repositories WHERE id = $1 FOR UPDATE",
            id
        )
        .fetch_optional(&mut *tx)
        .await?;
        // Said before it is private, and after it is public: with its name either way.
        if was == Some(true) && !public {
            log_repository(&mut tx, by, id, "repository made private").await?;
        }
        sqlx::query!(
            "UPDATE repositories SET description = $2, public = $3 WHERE id = $1",
            id,
            description,
            public
        )
        .execute(&mut *tx)
        .await?;
        if was == Some(false) && public {
            log_repository(&mut tx, by, id, "repository made public").await?;
        }
        tx.commit().await
    }

    /// Gives a repository another name, and its reviews with it.
    pub async fn rename_repository(&self, by: i64, id: &str, old: &str, new: &str) -> Result<()> {
        let mut tx = self.pool.begin().await?;
        sqlx::query!("DELETE FROM old_names WHERE name = $1", new)
            .execute(&mut *tx)
            .await?;
        sqlx::query!(
            "WITH reviewed AS (UPDATE reviews SET repository = $3 WHERE repository = $2),
                  numbered AS (UPDATE review_numbers SET repository = $3 WHERE repository = $2),
                  old AS (INSERT INTO old_names (name, repository) VALUES ($2, $1))
             UPDATE repositories SET name = $3 WHERE id = $1",
            id,
            old,
            new
        )
        .execute(&mut *tx)
        .await?;
        log_repository(&mut tx, by, id, "repository renamed").await?;
        tx.commit().await
    }

    /// Puts a repository in the trash, until `purged`.
    pub async fn delete_repository(&self, by: i64, id: &str, purged: i64) -> Result<()> {
        let mut tx = self.pool.begin().await?;
        sqlx::query!(
            "UPDATE repositories SET deleted = now(),
               purged = to_timestamp($2::bigint / 1000.0) WHERE id = $1",
            id,
            purged
        )
        .execute(&mut *tx)
        .await?;
        log_repository(&mut tx, by, id, "repository deleted").await?;
        tx.commit().await
    }

    /// Takes a repository back from the trash.
    pub async fn restore_repository(&self, by: i64, id: &str) -> Result<()> {
        let mut tx = self.pool.begin().await?;
        sqlx::query!(
            "UPDATE repositories SET deleted = NULL, purged = NULL WHERE id = $1",
            id
        )
        .execute(&mut *tx)
        .await?;
        log_repository(&mut tx, by, id, "repository restored").await?;
        tx.commit().await
    }

    /// Forgets a repository the Urd server deleted for good, and its reviews.
    pub async fn forget_repository(&self, by: Option<i64>, id: &str) -> Result<()> {
        let mut tx = self.pool.begin().await?;
        if let Some(by) = by {
            log_repository(&mut tx, by, id, "repository deleted for good").await?;
        }
        forget(&mut tx, id).await?;
        tx.commit().await
    }

    /// Forgets the repositories whose time in the trash is over.
    pub async fn clean_trash(&self) -> Result<()> {
        let over = sqlx::query_scalar!(
            r#"SELECT id AS "id!" FROM repositories WHERE deleted IS NOT NULL AND purged < now()"#
        )
        .fetch_all(&self.pool)
        .await?;
        for id in over {
            self.forget_repository(None, &id).await?;
        }
        Ok(())
    }

    /// The rights the Urd server doesn't have as they should be, of the repositories out of the
    /// trash: those to take away first.
    pub async fn rights_due(&self) -> Result<Vec<Due>> {
        sqlx::query_as!(
            Due,
            r#"SELECT r.id AS "repository!", r.name, a.id AS account, a.name AS user, d.writes AS "writes?"
               FROM due_rights d
               FULL JOIN given_rights g ON g.repository = d.repository AND g.account = d.account
               JOIN repositories r ON r.id = coalesce(d.repository, g.repository)
               JOIN accounts a ON a.id = coalesce(d.account, g.account)
               WHERE d.writes IS DISTINCT FROM g.writes AND r.deleted IS NULL
               ORDER BY d.writes NULLS FIRST, r.name, a.name"#
        )
        .fetch_all(&self.pool)
        .await
    }

    /// Notes what the Urd server was told.
    pub async fn right_given(&self, due: &Due) -> Result<()> {
        if let Some(writes) = due.writes {
            sqlx::query!(
                "INSERT INTO given_rights (repository, account, writes) VALUES ($1, $2, $3)
                 ON CONFLICT (repository, account) DO UPDATE SET writes = $3",
                due.repository,
                due.account,
                writes
            )
            .execute(&self.pool)
            .await?;
        } else {
            sqlx::query!(
                "DELETE FROM given_rights WHERE repository = $1 AND account = $2",
                due.repository,
                due.account
            )
            .execute(&self.pool)
            .await?;
        }
        Ok(())
    }
}

/// Logs what was done to a repository: with its name if anyone may read it, or else with its
/// owner's alone, as an admin of the forge isn't let into a private one.
async fn log_repository(
    tx: &mut Transaction<'_, Postgres>,
    by: i64,
    id: &str,
    what: &str,
) -> Result<()> {
    let found = sqlx::query!(
        "SELECT name, owner, public FROM repositories WHERE id = $1",
        id
    )
    .fetch_one(&mut **tx)
    .await?;
    if found.public {
        log_of(tx, Some(by), None, Some(&found.name), what).await
    } else {
        let what = format!("private {what}");
        log_of(tx, Some(by), None, Some(&found.owner), &what).await
    }
}

async fn forget(tx: &mut Transaction<'_, Postgres>, id: &str) -> Result<()> {
    let name = sqlx::query_scalar!("DELETE FROM repositories WHERE id = $1 RETURNING name", id)
        .fetch_optional(&mut **tx)
        .await?;
    let Some(name) = name else {
        return Ok(());
    };
    let of: Vec<i64> = sqlx::query_scalar!("SELECT id FROM reviews WHERE repository = $1", name)
        .fetch_all(&mut **tx)
        .await?;
    // From what refers to what is referred to.
    sqlx::query!("DELETE FROM comments WHERE review = ANY($1)", &of)
        .execute(&mut **tx)
        .await?;
    sqlx::query!("DELETE FROM threads WHERE review = ANY($1)", &of)
        .execute(&mut **tx)
        .await?;
    sqlx::query!("DELETE FROM review_versions WHERE review = ANY($1)", &of)
        .execute(&mut **tx)
        .await?;
    sqlx::query!("DELETE FROM reviews WHERE id = ANY($1)", &of)
        .execute(&mut **tx)
        .await?;
    sqlx::query!("DELETE FROM review_numbers WHERE repository = $1", name)
        .execute(&mut **tx)
        .await?;
    Ok(())
}
