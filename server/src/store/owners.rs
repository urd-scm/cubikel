//! The queries about who owns repositories: people and organizations.

use sqlx::{Postgres, Transaction};

use super::{Result, Store, log_of};
use crate::pictures::Drawn;

/// What everyone sees of a person or an organization.
#[derive(Clone, Debug)]
pub struct Profile {
    /// Its name.
    pub name: String,
    /// Whether it is an organization.
    pub organization: bool,
    /// The name it is shown with; empty for its name.
    pub display_name: String,
    /// A line about it.
    pub about: String,
    /// When it was made.
    pub made: i64,
    /// The id of the picture beside its name.
    pub picture: Option<String>,
    /// The id of the one at the top of its page.
    pub banner: Option<String>,
}

/// A member of an organization, or an organization of a person.
#[derive(Clone, Debug)]
pub struct Membership {
    /// Its name.
    pub name: String,
    /// The name it is shown with; empty for its name.
    pub display_name: String,
    /// Whether the member runs the organization.
    pub owner: bool,
}

/// An organization, as admins see it in a list.
#[derive(Clone, Debug)]
pub struct Organization {
    /// Its name.
    pub name: String,
    /// The name it is shown with; empty for its name.
    pub display_name: String,
    /// When it was made.
    pub made: i64,
    /// How many people are in it.
    pub members: i64,
    /// How many repositories it owns.
    pub repositories: i64,
}

/// A repository and its owner.
#[derive(Clone, Debug)]
pub struct Owned {
    /// Its name on the Urd server.
    pub name: String,
    /// Who owns it.
    pub owner: String,
}

/// A picture, as it is served.
#[derive(Clone, Debug)]
pub struct Picture {
    /// What it is: `image/png` or `image/jpeg`.
    pub media_type: String,
    /// The file.
    pub content: Vec<u8>,
}

/// What a change of the members of an organization answers.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Membered {
    /// It is done.
    Done,
    /// There is no such account, or it isn't a member.
    Missing,
    /// No one would run the organization.
    LastOwner,
}

impl Store {
    /// The person or the organization of this name.
    pub async fn profile(&self, name: &str) -> Result<Option<Profile>> {
        sqlx::query_as!(
            Profile,
            r#"SELECT o.name AS "name!", organization AS "organization!",
                 display_name AS "display_name!", about AS "about!",
                 (extract(epoch FROM made) * 1000)::bigint AS "made!",
                 (SELECT id FROM pictures WHERE owner = $1 AND NOT banner) AS picture,
                 (SELECT id FROM pictures WHERE owner = $1 AND banner) AS banner
               FROM (SELECT name, false AS organization, display_name, about, made FROM accounts
                     UNION ALL
                     SELECT name, true, display_name, about, made FROM organizations) o
               WHERE o.name = $1"#,
            name
        )
        .fetch_optional(&self.pool)
        .await
    }

    /// The members of an organization, those who run it first.
    pub async fn members(&self, organization: &str) -> Result<Vec<Membership>> {
        sqlx::query_as!(
            Membership,
            "SELECT a.name, a.display_name, m.owner
             FROM members m JOIN accounts a ON a.id = m.account
             WHERE m.organization = $1 ORDER BY m.owner DESC, a.name",
            organization
        )
        .fetch_all(&self.pool)
        .await
    }

    /// The organizations of a person.
    pub async fn organizations_of(&self, person: &str) -> Result<Vec<Membership>> {
        sqlx::query_as!(
            Membership,
            "SELECT o.name, o.display_name, m.owner
             FROM members m JOIN organizations o ON o.name = m.organization
             WHERE m.account = (SELECT id FROM accounts WHERE name = $1) ORDER BY o.name",
            person
        )
        .fetch_all(&self.pool)
        .await
    }

    /// The names of the repositories of an owner that `viewer` may read.
    pub async fn repositories_of(&self, owner: &str, viewer: Option<i64>) -> Result<Vec<String>> {
        sqlx::query_scalar!(
            "SELECT name FROM repositories r WHERE owner = $1 AND deleted IS NULL
               AND (public OR EXISTS (SELECT FROM accounts WHERE id = $2 AND name = r.owner)
                 OR EXISTS (SELECT FROM members WHERE organization = r.owner AND account = $2))
             ORDER BY name",
            owner,
            viewer
        )
        .fetch_all(&self.pool)
        .await
    }

    /// Every repository made elsewhere that has an owner.
    pub async fn owned(&self) -> Result<Vec<Owned>> {
        sqlx::query_as!(
            Owned,
            "SELECT name, owner FROM repositories WHERE id IS NULL ORDER BY name"
        )
        .fetch_all(&self.pool)
        .await
    }

    /// Whether an account runs an organization.
    pub async fn runs(&self, account: i64, organization: &str) -> Result<bool> {
        sqlx::query_scalar!(
            r#"SELECT EXISTS (SELECT FROM members
                 WHERE organization = $1 AND account = $2 AND owner) AS "runs!""#,
            organization,
            account
        )
        .fetch_one(&self.pool)
        .await
    }

    /// Changes how a person or an organization is shown.
    pub async fn set_profile(&self, name: &str, display_name: &str, about: &str) -> Result<()> {
        // A name is of one or the other.
        sqlx::query!(
            "WITH person AS (UPDATE accounts SET display_name = $2, about = $3 WHERE name = $1)
             UPDATE organizations SET display_name = $2, about = $3 WHERE name = $1",
            name,
            display_name,
            about
        )
        .execute(&self.pool)
        .await?;
        Ok(())
    }

    /// Keeps a picture of a person or an organization, in place of the one before. False if it
    /// is there no more.
    pub async fn set_picture(
        &self,
        owner: &str,
        banner: bool,
        id: &str,
        drawn: &Drawn,
    ) -> Result<bool> {
        let kept = sqlx::query!(
            "INSERT INTO pictures (owner, banner, id, media_type, content)
             SELECT name, $2, $3, $4, $5 FROM (
               SELECT name FROM accounts WHERE name = $1
               UNION ALL (SELECT name FROM organizations WHERE name = $1)) o
             ON CONFLICT (owner, banner)
               DO UPDATE SET id = excluded.id, media_type = excluded.media_type,
                 content = excluded.content",
            owner,
            banner,
            id,
            drawn.media_type,
            drawn.content
        )
        .execute(&self.pool)
        .await?;
        Ok(kept.rows_affected() == 1)
    }

    /// Removes a picture, if there is one.
    pub async fn remove_picture(&self, owner: &str, banner: bool) -> Result<()> {
        sqlx::query!(
            "DELETE FROM pictures WHERE owner = $1 AND banner = $2",
            owner,
            banner
        )
        .execute(&self.pool)
        .await?;
        Ok(())
    }

    /// The picture of this id.
    pub async fn picture(&self, id: &str) -> Result<Option<Picture>> {
        sqlx::query_as!(
            Picture,
            "SELECT media_type, content FROM pictures WHERE id = $1 LIMIT 1",
            id
        )
        .fetch_optional(&self.pool)
        .await
    }

    /// Who has a picture beside their name, with its id.
    pub async fn pictured(&self) -> Result<Vec<(String, String)>> {
        let found = sqlx::query!("SELECT owner, id FROM pictures WHERE NOT banner ORDER BY owner")
            .fetch_all(&self.pool)
            .await?;
        Ok(found.into_iter().map(|of| (of.owner, of.id)).collect())
    }

    /// Deletes an organization; its name stays taken. False if it has repositories made here.
    /// Those made elsewhere are left without an owner.
    pub async fn delete_organization(&self, by: i64, name: &str) -> Result<bool> {
        let mut tx = self.pool.begin().await?;
        lock(&mut tx, name).await?;
        let owns = sqlx::query_scalar!(
            r#"SELECT EXISTS (SELECT FROM repositories
                 WHERE owner = $1 AND id IS NOT NULL) AS "owns!""#,
            name
        )
        .fetch_one(&mut *tx)
        .await?;
        if owns {
            return Ok(false);
        }
        sqlx::query!("DELETE FROM repositories WHERE owner = $1", name)
            .execute(&mut *tx)
            .await?;
        sqlx::query!("DELETE FROM pictures WHERE owner = $1", name)
            .execute(&mut *tx)
            .await?;
        sqlx::query!("DELETE FROM members WHERE organization = $1", name)
            .execute(&mut *tx)
            .await?;
        sqlx::query!("DELETE FROM organizations WHERE name = $1", name)
            .execute(&mut *tx)
            .await?;
        log_of(&mut tx, Some(by), None, Some(name), "organization deleted").await?;
        tx.commit().await?;
        Ok(true)
    }

    /// Makes an organization, which `by` runs. False if the name is taken.
    pub async fn make_organization(&self, by: i64, name: &str, display_name: &str) -> Result<bool> {
        let mut tx = self.pool.begin().await?;
        if !super::take_name(&mut tx, name).await? {
            return Ok(false);
        }
        sqlx::query!(
            "INSERT INTO organizations (name, display_name) VALUES ($1, $2)",
            name,
            display_name
        )
        .execute(&mut *tx)
        .await?;
        sqlx::query!(
            "INSERT INTO members (organization, account, owner) VALUES ($1, $2, true)",
            name,
            by
        )
        .execute(&mut *tx)
        .await?;
        log_of(&mut tx, Some(by), None, Some(name), "organization made").await?;
        tx.commit().await?;
        Ok(true)
    }

    /// Adds someone to an organization, or changes whether they run it.
    pub async fn set_member(
        &self,
        by: i64,
        organization: &str,
        name: &str,
        owner: bool,
    ) -> Result<Membered> {
        let mut tx = self.pool.begin().await?;
        lock(&mut tx, organization).await?;
        if !owner && is_last_owner(&mut tx, organization, name).await? {
            return Ok(Membered::LastOwner);
        }
        let account = sqlx::query_scalar!(
            "INSERT INTO members (organization, account, owner)
             SELECT $1, id, $3 FROM accounts WHERE name = $2 AND disabled IS NULL
             ON CONFLICT (organization, account) DO UPDATE SET owner = $3
             RETURNING account",
            organization,
            name,
            owner
        )
        .fetch_optional(&mut *tx)
        .await?;
        let what = if owner {
            "made an owner of the organization"
        } else {
            "made a member of the organization"
        };
        finish(tx, by, account, organization, what).await
    }

    /// Removes someone from an organization.
    pub async fn remove_member(&self, by: i64, organization: &str, name: &str) -> Result<Membered> {
        let mut tx = self.pool.begin().await?;
        lock(&mut tx, organization).await?;
        if is_last_owner(&mut tx, organization, name).await? {
            return Ok(Membered::LastOwner);
        }
        let account = sqlx::query_scalar!(
            "DELETE FROM members WHERE organization = $1
               AND account = (SELECT id FROM accounts WHERE name = $2) RETURNING account",
            organization,
            name
        )
        .fetch_optional(&mut *tx)
        .await?;
        finish(
            tx,
            by,
            account,
            organization,
            "removed from the organization",
        )
        .await
    }

    /// `limit` organizations by name, from the one after `after`.
    pub async fn organizations(&self, after: &str, limit: i64) -> Result<Vec<Organization>> {
        sqlx::query_as!(
            Organization,
            r#"SELECT name, display_name, (extract(epoch FROM made) * 1000)::bigint AS "made!",
                 (SELECT count(*) FROM members WHERE organization = o.name) AS "members!",
                 (SELECT count(*) FROM repositories
                  WHERE owner = o.name AND public AND deleted IS NULL) AS "repositories!"
               FROM organizations o WHERE name > $1 ORDER BY name LIMIT $2"#,
            after,
            limit
        )
        .fetch_all(&self.pool)
        .await
    }

    /// Says who owns a repository: `None` for no one. False if there is no such owner.
    pub async fn set_owner(&self, by: i64, repository: &str, owner: Option<&str>) -> Result<bool> {
        let mut tx = self.pool.begin().await?;
        let what = if let Some(owner) = owner {
            let set = sqlx::query!(
                "INSERT INTO repositories (name, owner) SELECT $1, name FROM names WHERE name = $2
                 ON CONFLICT (name) DO UPDATE SET owner = excluded.owner WHERE repositories.id IS NULL",
                repository,
                owner
            )
            .execute(&mut *tx)
            .await?
            .rows_affected();
            if set == 0 {
                return Ok(false);
            }
            format!("given to {owner}")
        } else {
            sqlx::query!(
                "DELETE FROM repositories WHERE name = $1 AND id IS NULL",
                repository
            )
            .execute(&mut *tx)
            .await?;
            "left without an owner".to_owned()
        };
        log_of(&mut tx, Some(by), None, Some(repository), &what).await?;
        tx.commit().await?;
        Ok(true)
    }
}

/// Takes the lock on an organization: its members change one at a time.
async fn lock(tx: &mut Transaction<'_, Postgres>, organization: &str) -> Result<()> {
    sqlx::query!(
        "SELECT name FROM organizations WHERE name = $1 FOR UPDATE",
        organization
    )
    .fetch_optional(&mut **tx)
    .await?;
    Ok(())
}

/// Whether `name` runs the organization and no one else does. Who is disabled doesn't count.
async fn is_last_owner(
    tx: &mut Transaction<'_, Postgres>,
    organization: &str,
    name: &str,
) -> Result<bool> {
    sqlx::query_scalar!(
        r#"SELECT coalesce(bool_or(a.name = $2), false)
             AND NOT coalesce(bool_or(a.name <> $2 AND a.disabled IS NULL), false) AS "last!"
           FROM members m JOIN accounts a ON a.id = m.account
           WHERE m.organization = $1 AND m.owner"#,
        organization,
        name
    )
    .fetch_one(&mut **tx)
    .await
}

async fn finish(
    mut tx: Transaction<'_, Postgres>,
    by: i64,
    account: Option<i64>,
    organization: &str,
    what: &str,
) -> Result<Membered> {
    if account.is_none() {
        return Ok(Membered::Missing);
    }
    log_of(&mut tx, Some(by), account, Some(organization), what).await?;
    tx.commit().await?;
    Ok(Membered::Done)
}
