//! The database of the forge. Every query of the backend is here, checked when compiling
//! against the schema of `migrations/`.
//!
//! Times leave it as milliseconds since the Unix epoch, and every one is by the clock of the
//! database, so that several backends agree.
//!
//! What could leave the forge without an admin, or give it two first accounts, is decided
//! under a lock on the one row of `settings`: one such change at a time.

#![allow(
    clippy::missing_errors_doc,
    reason = "every method fails when the database does"
)]

use std::sync::Arc;

use sqlx::postgres::{PgListener, PgPoolOptions};
use sqlx::{PgPool, Postgres, Transaction};

use crate::config::SignUp;

/// How long a session lasts without being used, in seconds.
pub const SESSION_S: f64 = 30.0 * 86400.0;
/// How long a link to choose a password works, in seconds.
pub const LINK_S: f64 = 86400.0;
/// The channel changes are announced on, which the schema names too.
const CHANGED: &str = "forge_changed";
/// A session is marked as used at most this often, in seconds.
const TOUCH_S: f64 = 300.0;

/// An account.
#[derive(Clone, Debug)]
pub struct Account {
    /// What names its row.
    pub id: i64,
    /// Its name.
    pub name: String,
    /// The name it is shown with; empty for its name.
    pub display_name: String,
    /// Its email address; none until its person gives one.
    pub email: Option<String>,
    /// Whether it is an admin.
    pub admin: bool,
    /// When it was made.
    pub made: i64,
    /// When it was disabled.
    pub disabled: Option<i64>,
    /// What is kept of its password, once chosen.
    pub password_hash: Option<String>,
}

/// A session, as its person sees it.
#[derive(Clone, Debug)]
pub struct Session {
    /// What names it.
    pub id: i64,
    /// The program that made it.
    pub agent: String,
    /// When it was made.
    pub made: i64,
    /// When it was last used, to a few minutes.
    pub used: i64,
    /// When it ends.
    pub expires: i64,
}

/// How many accounts there are.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Counts {
    /// All of them.
    pub accounts: i64,
    /// The admins that aren't disabled.
    pub admins: i64,
    /// Those that are disabled.
    pub disabled: i64,
    /// Those not disabled whose password isn't chosen yet.
    pub waiting: i64,
}

/// Something that was done.
#[derive(Clone, Debug)]
pub struct Event {
    /// What names it.
    pub id: i64,
    /// When.
    pub at: i64,
    /// Who did it, unless it was done on the machine itself.
    pub by: Option<String>,
    /// Whose account it is about, if it is about one.
    pub account: Option<String>,
    /// The organization or the repository it is about, if it is about one.
    pub subject: Option<String>,
    /// What.
    pub what: String,
}

/// How a new account is made.
pub enum Making<'a> {
    /// By signing up. `code` says whether the code of the first account was given.
    SignUp {
        /// Its password's hash.
        password_hash: &'a str,
        /// Whether the right code was given.
        code: bool,
        /// Who makes accounts, if the configuration says it.
        fixed: Option<SignUp>,
    },
    /// By the admin of this id, or on the machine itself.
    Admin {
        /// Who.
        by: Option<i64>,
        /// Whether the account is an admin.
        admin: bool,
    },
}

/// Why an account isn't made.
#[derive(Debug, PartialEq, Eq)]
pub enum NotMade {
    /// The name is taken.
    Taken,
    /// The address is another account's.
    EmailTaken,
    /// Only admins make accounts.
    Closed,
    /// It would be the first, and the code wasn't given.
    NeedsCode,
}

/// What a change of an account answers.
#[derive(Debug)]
pub enum Changed {
    /// The account as it is now.
    Done(Account),
    /// There is no such account.
    Missing,
    /// It is the last admin.
    LastAdmin,
}

/// The database.
#[derive(Clone, Debug)]
pub struct Store {
    pool: PgPool,
    /// Whose turn it is to change the repositories made here.
    turn: Arc<tokio::sync::Mutex<()>>,
}

type Result<T> = std::result::Result<T, sqlx::Error>;

/// The columns of an [`Account`], in the queries that answer one.
macro_rules! account {
    ($sql:literal $(+ $more:literal)* $(, $value:expr)*) => {
        sqlx::query_as!(
            Account,
            $sql + r#" id, name, display_name, email, admin, password_hash,
                (extract(epoch FROM made) * 1000)::bigint AS "made!",
                (extract(epoch FROM disabled) * 1000)::bigint AS disabled "# $(+ $more)*
            $(, $value)*
        )
    };
}

mod comments;
mod owners;
mod repositories;
mod reviews;
pub use comments::{Comment, Goes, NotSaid, Place, Thread};
pub use owners::{Membered, Membership, Organization, Owned, Profile};
pub use repositories::{Changing, Due, Made, Repository};
pub use reviews::{Asked, Followed, Moved, Review, ReviewCounts, Version};

impl Store {
    /// Connects to the database at `url`, and brings its schema up to date.
    ///
    /// # Errors
    ///
    /// If it can't be reached, or if its schema is newer than this program.
    pub async fn open(
        url: &str,
    ) -> std::result::Result<Self, Box<dyn std::error::Error + Send + Sync>> {
        let pool = PgPoolOptions::new()
            // One of them listens to the announcements.
            .max_connections(11)
            .connect(url)
            .await?;
        sqlx::migrate!().run(&pool).await?;
        Ok(Self::new(pool))
    }

    /// A store over connections already made, whose schema is up to date.
    pub fn new(pool: PgPool) -> Self {
        Self {
            pool,
            turn: Arc::default(),
        }
    }

    /// The changes of repositories as they are announced, each by the name of its repository.
    pub async fn changes(&self) -> Result<PgListener> {
        let mut listener = PgListener::connect_with(&self.pool).await?;
        listener.listen(CHANGED).await?;
        Ok(listener)
    }

    /// Announces a change of a repository that is not in the database.
    pub async fn announce(&self, repository: &str) -> Result<()> {
        sqlx::query("SELECT pg_notify($1, $2)")
            .bind(CHANGED)
            .bind(repository)
            .execute(&self.pool)
            .await?;
        Ok(())
    }

    /// Whether the database answers.
    pub async fn is_up(&self) -> bool {
        sqlx::query("SELECT 1").execute(&self.pool).await.is_ok()
    }

    /// Whether there is no account at all.
    pub async fn is_empty(&self) -> Result<bool> {
        sqlx::query_scalar!(r#"SELECT NOT EXISTS (SELECT FROM accounts) AS "empty!""#)
            .fetch_one(&self.pool)
            .await
    }

    /// Who makes accounts, by the admins' setting.
    pub async fn sign_up(&self) -> Result<SignUp> {
        let kept = sqlx::query_scalar!("SELECT sign_up FROM settings")
            .fetch_one(&self.pool)
            .await?;
        Ok(policy(&kept))
    }

    /// Says who makes accounts.
    pub async fn set_sign_up(&self, by: i64, who: SignUp) -> Result<()> {
        let (kept, what) = match who {
            SignUp::Anyone => ("anyone", "sign-up opened to anyone"),
            SignUp::Admins => ("admins", "sign-up closed: admins only"),
        };
        let mut tx = self.pool.begin().await?;
        sqlx::query!("UPDATE settings SET sign_up = $1", kept)
            .execute(&mut *tx)
            .await?;
        log(&mut tx, Some(by), None, what).await?;
        tx.commit().await
    }

    /// The account of this name.
    pub async fn account(&self, name: &str) -> Result<Option<Account>> {
        account!("SELECT" + "FROM accounts WHERE name = $1", name)
            .fetch_optional(&self.pool)
            .await
    }

    /// `limit` accounts by name, from the one after `after`.
    pub async fn accounts(&self, after: &str, limit: i64) -> Result<Vec<Account>> {
        account!(
            "SELECT" + "FROM accounts WHERE name > $1 ORDER BY name LIMIT $2",
            after,
            limit
        )
        .fetch_all(&self.pool)
        .await
    }

    /// How many accounts there are.
    pub async fn counts(&self) -> Result<Counts> {
        sqlx::query_as!(
            Counts,
            r#"SELECT count(*) AS "accounts!",
                 count(*) FILTER (WHERE admin AND disabled IS NULL) AS "admins!",
                 count(*) FILTER (WHERE disabled IS NOT NULL) AS "disabled!",
                 count(*) FILTER (WHERE disabled IS NULL AND password_hash IS NULL) AS "waiting!"
               FROM accounts"#
        )
        .fetch_one(&self.pool)
        .await
    }

    /// `limit` events, the latest first, from the one before `before`.
    pub async fn events(&self, before: i64, limit: i64) -> Result<Vec<Event>> {
        sqlx::query_as!(
            Event,
            r#"SELECT l.id, (extract(epoch FROM l.at) * 1000)::bigint AS "at!",
                 b.name AS "by?", a.name AS "account?", l.subject, l.what
               FROM account_log l
               LEFT JOIN accounts b ON b.id = l.by
               LEFT JOIN accounts a ON a.id = l.account
               WHERE l.id < $1 ORDER BY l.id DESC LIMIT $2"#,
            before,
            limit
        )
        .fetch_all(&self.pool)
        .await
    }

    /// Makes an account.
    pub async fn make(
        &self,
        name: &str,
        email: Option<&str>,
        making: Making<'_>,
    ) -> Result<std::result::Result<Account, NotMade>> {
        let mut tx = self.pool.begin().await?;
        let kept = lock(&mut tx).await?;
        let (admin, hash, by, what) = match making {
            Making::SignUp {
                password_hash,
                code,
                fixed,
            } => {
                let first =
                    sqlx::query_scalar!(r#"SELECT NOT EXISTS (SELECT FROM accounts) AS "first!""#)
                        .fetch_one(&mut *tx)
                        .await?;
                if first && !code {
                    return Ok(Err(NotMade::NeedsCode));
                }
                if !first && fixed.unwrap_or(kept) == SignUp::Admins {
                    return Ok(Err(NotMade::Closed));
                }
                let what = if first {
                    "signed up, first and admin"
                } else {
                    "signed up"
                };
                (first, Some(password_hash), None, what)
            }
            Making::Admin { by, admin } => {
                let what = if admin { "made, admin" } else { "made" };
                (admin, None, by, what)
            }
        };
        if !take_name(&mut tx, name).await? {
            return Ok(Err(NotMade::Taken));
        }
        let made = account!(
            "INSERT INTO accounts (name, display_name, admin, password_hash, email)
             VALUES ($1, $1, $2, $3, $4) ON CONFLICT (lower(email)) DO NOTHING RETURNING",
            name,
            admin,
            hash,
            email
        )
        .fetch_optional(&mut *tx)
        .await?;
        let Some(account) = made else {
            return Ok(Err(NotMade::EmailTaken));
        };
        // Who signs up is who made the account.
        let by = by.or(hash.is_some().then_some(account.id));
        log(&mut tx, by, Some(account.id), what).await?;
        tx.commit().await?;
        Ok(Ok(account))
    }

    /// Changes the address of an account. False if it is another's.
    pub async fn change_email(&self, id: i64, email: &str) -> Result<bool> {
        let mut tx = self.pool.begin().await?;
        let changed = sqlx::query!("UPDATE accounts SET email = $2 WHERE id = $1", id, email)
            .execute(&mut *tx)
            .await;
        match changed {
            Err(sqlx::Error::Database(why)) if why.is_unique_violation() => return Ok(false),
            changed => changed?,
        };
        log(&mut tx, Some(id), Some(id), "email address changed").await?;
        tx.commit().await?;
        Ok(true)
    }

    /// Changes the password of an account, and ends its sessions but the one kept under
    /// `but`. False if its password is no longer the one kept as `was`.
    pub async fn change_password(
        &self,
        id: i64,
        was: &str,
        hash: &str,
        but: &[u8],
    ) -> Result<bool> {
        let mut tx = self.pool.begin().await?;
        let changed = sqlx::query!(
            "UPDATE accounts SET password_hash = $3 WHERE id = $1 AND password_hash = $2",
            id,
            was,
            hash
        )
        .execute(&mut *tx)
        .await?
        .rows_affected();
        if changed == 0 {
            return Ok(false);
        }
        sqlx::query!(
            "DELETE FROM sessions WHERE account = $1 AND token_hash <> $2",
            id,
            but
        )
        .execute(&mut *tx)
        .await?;
        sqlx::query!("DELETE FROM password_links WHERE account = $1", id)
            .execute(&mut *tx)
            .await?;
        log(&mut tx, Some(id), Some(id), "password changed").await?;
        tx.commit().await?;
        Ok(true)
    }

    /// Makes an account an admin, or no longer one.
    pub async fn set_admin(&self, by: Option<i64>, name: &str, admin: bool) -> Result<Changed> {
        let mut tx = self.pool.begin().await?;
        lock(&mut tx).await?;
        if !admin && is_last_admin(&mut tx, name).await? {
            return Ok(Changed::LastAdmin);
        }
        let changed = account!(
            "UPDATE accounts SET admin = $2 WHERE name = $1 RETURNING",
            name,
            admin
        )
        .fetch_optional(&mut *tx)
        .await?;
        let what = if admin {
            "made an admin"
        } else {
            "no longer an admin"
        };
        finish(tx, by, changed, what).await
    }

    /// Disables an account, which ends its sessions and its links, or enables it again.
    pub async fn set_disabled(&self, by: i64, name: &str, disabled: bool) -> Result<Changed> {
        let mut tx = self.pool.begin().await?;
        lock(&mut tx).await?;
        if disabled && is_last_admin(&mut tx, name).await? {
            return Ok(Changed::LastAdmin);
        }
        let changed = account!(
            "UPDATE accounts SET disabled = CASE WHEN $2 THEN coalesce(disabled, now()) END
             WHERE name = $1 RETURNING",
            name,
            disabled
        )
        .fetch_optional(&mut *tx)
        .await?;
        if let (Some(account), true) = (&changed, disabled) {
            sqlx::query!("DELETE FROM sessions WHERE account = $1", account.id)
                .execute(&mut *tx)
                .await?;
            sqlx::query!("DELETE FROM password_links WHERE account = $1", account.id)
                .execute(&mut *tx)
                .await?;
        }
        let what = if disabled {
            "disabled"
        } else {
            "enabled again"
        };
        finish(tx, Some(by), changed, what).await
    }

    /// Makes a session of an account; answers when it ends, or nothing if the account is
    /// disabled, or its password is no longer the one kept as `was`.
    pub async fn start_session(
        &self,
        id: i64,
        was: &str,
        token_hash: &[u8],
        agent: &str,
    ) -> Result<Option<i64>> {
        // The row is locked, so that a password changed or an account disabled meanwhile
        // ends this session with the others, or refuses it.
        sqlx::query_scalar!(
            r#"WITH account AS (
                 SELECT id FROM accounts
                 WHERE id = $1 AND password_hash = $2 AND disabled IS NULL FOR UPDATE
               )
               INSERT INTO sessions (token_hash, account, agent, expires)
               SELECT $3, id, $4, now() + make_interval(secs => $5) FROM account
               RETURNING (extract(epoch FROM expires) * 1000)::bigint AS "expires!""#,
            id,
            was,
            token_hash,
            agent,
            SESSION_S
        )
        .fetch_optional(&self.pool)
        .await
    }

    /// The account of a session that still holds, and marks the session as used.
    pub async fn session_account(&self, token_hash: &[u8]) -> Result<Option<Account>> {
        let account = account!(
            "SELECT"
                + "FROM accounts WHERE disabled IS NULL AND id =
               (SELECT account FROM sessions WHERE token_hash = $1 AND expires > now())",
            token_hash
        )
        .fetch_optional(&self.pool)
        .await?;
        if account.is_some() {
            sqlx::query!(
                "UPDATE sessions SET used = now(), expires = now() + make_interval(secs => $2)
                 WHERE token_hash = $1 AND used < now() - make_interval(secs => $3)",
                token_hash,
                SESSION_S,
                TOUCH_S
            )
            .execute(&self.pool)
            .await?;
        }
        Ok(account)
    }

    /// The sessions of an account that still hold, the last used first, each with whether it
    /// is the one kept under `current`.
    pub async fn sessions(&self, id: i64, current: &[u8]) -> Result<Vec<(Session, bool)>> {
        let rows = sqlx::query!(
            r#"SELECT id, agent, token_hash = $2 AS "current!",
                 (extract(epoch FROM made) * 1000)::bigint AS "made!",
                 (extract(epoch FROM used) * 1000)::bigint AS "used!",
                 (extract(epoch FROM expires) * 1000)::bigint AS "expires!"
               FROM sessions WHERE account = $1 AND expires > now()
               ORDER BY sessions.used DESC, id DESC"#,
            id,
            current
        )
        .fetch_all(&self.pool)
        .await?;
        Ok(rows
            .into_iter()
            .map(|row| {
                let session = Session {
                    id: row.id,
                    agent: row.agent,
                    made: row.made,
                    used: row.used,
                    expires: row.expires,
                };
                (session, row.current)
            })
            .collect())
    }

    /// Ends the session kept under `token_hash`.
    pub async fn end_session(&self, token_hash: &[u8]) -> Result<()> {
        sqlx::query!("DELETE FROM sessions WHERE token_hash = $1", token_hash)
            .execute(&self.pool)
            .await?;
        Ok(())
    }

    /// Ends the session `session` of an account, if it has it.
    pub async fn end_session_of(&self, id: i64, session: i64) -> Result<()> {
        sqlx::query!(
            "DELETE FROM sessions WHERE account = $1 AND id = $2",
            id,
            session
        )
        .execute(&self.pool)
        .await?;
        Ok(())
    }

    /// Makes a link to choose the password of an account, in place of those it had. Answers
    /// when it stops working.
    pub async fn make_link(&self, by: Option<i64>, id: i64, token_hash: &[u8]) -> Result<i64> {
        let mut tx = self.pool.begin().await?;
        sqlx::query!("SELECT id FROM accounts WHERE id = $1 FOR UPDATE", id)
            .fetch_one(&mut *tx)
            .await?;
        sqlx::query!("DELETE FROM password_links WHERE account = $1", id)
            .execute(&mut *tx)
            .await?;
        let expires = sqlx::query_scalar!(
            r#"INSERT INTO password_links (token_hash, account, expires)
               VALUES ($1, $2, now() + make_interval(secs => $3))
               RETURNING (extract(epoch FROM expires) * 1000)::bigint AS "expires!""#,
            token_hash,
            id,
            LINK_S
        )
        .fetch_one(&mut *tx)
        .await?;
        log(&mut tx, by, Some(id), "link to choose a password made").await?;
        tx.commit().await?;
        Ok(expires)
    }

    /// The account a link that still works is for.
    pub async fn link_account(&self, token_hash: &[u8]) -> Result<Option<Account>> {
        account!(
            "SELECT"
                + "FROM accounts WHERE disabled IS NULL AND id =
               (SELECT account FROM password_links WHERE token_hash = $1 AND expires > now())",
            token_hash
        )
        .fetch_optional(&self.pool)
        .await
    }

    /// Chooses the password of the account of a link that still works, uses the link up, and
    /// ends the sessions of the account.
    pub async fn use_link(&self, token_hash: &[u8], hash: &str) -> Result<Option<Account>> {
        let mut tx = self.pool.begin().await?;
        // The account first, as everything that ends its sessions does.
        let account = account!(
            "UPDATE accounts SET password_hash = $2 WHERE disabled IS NULL AND id =
               (SELECT account FROM password_links WHERE token_hash = $1 AND expires > now())
             RETURNING",
            token_hash,
            hash
        )
        .fetch_optional(&mut *tx)
        .await?;
        let Some(account) = account else {
            return Ok(None);
        };
        // Used at the same moment by another call: that one won.
        let used = sqlx::query!(
            "DELETE FROM password_links WHERE token_hash = $1",
            token_hash
        )
        .execute(&mut *tx)
        .await?
        .rows_affected();
        if used == 0 {
            return Ok(None);
        }
        sqlx::query!("DELETE FROM sessions WHERE account = $1", account.id)
            .execute(&mut *tx)
            .await?;
        log(
            &mut tx,
            Some(account.id),
            Some(account.id),
            "password chosen with a link",
        )
        .await?;
        tx.commit().await?;
        Ok(Some(account))
    }

    /// Counts one try under each key, unless one of them has had its limit of tries within
    /// its window: then nothing is counted, and it answers how many seconds to wait. The
    /// keys are given in one order by every caller.
    pub async fn count_try(&self, limits: &[Limit]) -> Result<Option<u32>> {
        let mut tx = self.pool.begin().await?;
        for limit in limits {
            // One at a time for a key: tries sent together are all counted.
            sqlx::query!(
                "SELECT pg_advisory_xact_lock(hashtextextended($1, 0))",
                limit.key
            )
            .fetch_one(&mut *tx)
            .await?;
            let wait = sqlx::query_scalar!(
                r#"SELECT ceil(extract(epoch FROM at + make_interval(secs => $2) - now()))::int AS "wait!"
                   FROM tries WHERE key = $1 AND at > now() - make_interval(secs => $2)
                   ORDER BY at DESC OFFSET $3 LIMIT 1"#,
                limit.key,
                limit.within_s,
                limit.most - 1
            )
            .fetch_optional(&mut *tx)
            .await?;
            if let Some(wait) = wait {
                return Ok(Some(u32::try_from(wait).unwrap_or(0).max(1)));
            }
        }
        for limit in limits {
            sqlx::query!("INSERT INTO tries (key) VALUES ($1)", limit.key)
                .execute(&mut *tx)
                .await?;
        }
        tx.commit().await?;
        Ok(None)
    }

    /// Takes back the last try counted under each key: it wasn't a wrong one.
    pub async fn forget_try(&self, limits: &[Limit]) -> Result<()> {
        for limit in limits {
            sqlx::query!(
                "DELETE FROM tries WHERE ctid =
                   (SELECT ctid FROM tries WHERE key = $1 ORDER BY at DESC LIMIT 1)",
                limit.key
            )
            .execute(&self.pool)
            .await?;
        }
        Ok(())
    }

    /// Deletes what no longer counts: sessions and links that ended, old tries, and the
    /// repositories whose time in the trash is over.
    pub async fn clean(&self) -> Result<()> {
        sqlx::query!("DELETE FROM sessions WHERE expires <= now()")
            .execute(&self.pool)
            .await?;
        sqlx::query!("DELETE FROM password_links WHERE expires <= now()")
            .execute(&self.pool)
            .await?;
        sqlx::query!("DELETE FROM tries WHERE at <= now() - interval '1 day'")
            .execute(&self.pool)
            .await?;
        self.clean_trash().await
    }
}

/// How many tries a key has within a window.
#[derive(Clone, Debug)]
pub struct Limit {
    /// What is counted together.
    pub key: String,
    /// The most tries.
    pub most: i64,
    /// The window, in seconds: a day at most.
    pub within_s: f64,
}

fn policy(kept: &str) -> SignUp {
    if kept == "anyone" {
        SignUp::Anyone
    } else {
        SignUp::Admins
    }
}

/// Takes the lock on `settings`, and answers who makes accounts.
async fn lock(tx: &mut Transaction<'_, Postgres>) -> Result<SignUp> {
    let kept = sqlx::query_scalar!("SELECT sign_up FROM settings FOR UPDATE")
        .fetch_one(&mut **tx)
        .await?;
    Ok(policy(&kept))
}

/// Whether `name` is an admin and no one else could act as one. An admin who has no password
/// yet doesn't count: they can't sign in.
async fn is_last_admin(tx: &mut Transaction<'_, Postgres>, name: &str) -> Result<bool> {
    sqlx::query_scalar!(
        r#"SELECT EXISTS (SELECT FROM accounts WHERE name = $1 AND admin AND disabled IS NULL)
             AND NOT EXISTS (SELECT FROM accounts WHERE name <> $1 AND admin
                               AND disabled IS NULL AND password_hash IS NOT NULL) AS "last!""#,
        name
    )
    .fetch_one(&mut **tx)
    .await
}

/// Takes a name for an account or an organization. False if it was given already.
async fn take_name(tx: &mut Transaction<'_, Postgres>, name: &str) -> Result<bool> {
    let taken = sqlx::query!(
        "INSERT INTO names (name) VALUES ($1) ON CONFLICT DO NOTHING",
        name
    )
    .execute(&mut **tx)
    .await?;
    Ok(taken.rows_affected() == 1)
}

async fn log(
    tx: &mut Transaction<'_, Postgres>,
    by: Option<i64>,
    account: Option<i64>,
    what: &str,
) -> Result<()> {
    log_of(tx, by, account, None, what).await
}

/// Logs what was done to an organization or a repository, `subject`.
async fn log_of(
    tx: &mut Transaction<'_, Postgres>,
    by: Option<i64>,
    account: Option<i64>,
    subject: Option<&str>,
    what: &str,
) -> Result<()> {
    sqlx::query!(
        "INSERT INTO account_log (by, account, subject, what) VALUES ($1, $2, $3, $4)",
        by,
        account,
        subject,
        what
    )
    .execute(&mut **tx)
    .await?;
    Ok(())
}

async fn finish(
    mut tx: Transaction<'_, Postgres>,
    by: Option<i64>,
    changed: Option<Account>,
    what: &str,
) -> Result<Changed> {
    let Some(account) = changed else {
        return Ok(Changed::Missing);
    };
    log(&mut tx, by, Some(account.id), what).await?;
    tx.commit().await?;
    Ok(Changed::Done(account))
}
