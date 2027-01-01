//! The repositories made on the forge, as the Urd server keeps them: made, renamed and deleted
//! with the create token, which reaches no other.

use base64::Engine as _;
use base64::alphabet;
use base64::engine::DecodePaddingMode;
use base64::engine::general_purpose::{GeneralPurpose, GeneralPurposeConfig};
use buffa::Message as _;
use connectrpc::client::HttpClient;
use connectrpc::{ConnectError, ErrorCode};
use urd_proto::repos::v1::{self as repos, ReposClient};
use urd_proto::users::v1::{self as users, UsersClient};

use super::{Right, TIMEOUT, Urd, UrdError};

/// The user the forge itself is there, who reads what anyone may. No account has its name.
pub(crate) const FORGE: &str = "forge";

/// How many seconds a token that reads lasts: the most the server gives.
pub(crate) const READS_FOR_S: u32 = 15 * 60;

/// The detail of a name taken, padded or not.
const BASE64: GeneralPurpose = GeneralPurpose::new(
    &alphabet::STANDARD,
    GeneralPurposeConfig::new().with_decode_padding_mode(DecodePaddingMode::Indifferent),
);

/// What a making answers.
#[derive(Debug)]
pub(crate) enum Making {
    /// It is made, with this id.
    Made(String),
    /// The forge made one of this name before, with this id.
    Ours(String),
    /// Another has the name.
    Taken,
}

/// Whether what was asked is done, or there is no such repository.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum Found {
    Done,
    Missing,
}

fn found<T>(answer: Result<T, ConnectError>) -> Result<Found, UrdError> {
    match answer {
        Ok(_) => Ok(Found::Done),
        Err(why) if why.code == ErrorCode::NotFound => Ok(Found::Missing),
        Err(why) => Err(why.into()),
    }
}

impl Urd {
    /// Whether the forge can make repositories.
    pub(crate) fn makes(&self) -> bool {
        self.config.create_token.is_some()
    }

    fn repos(&self) -> Result<ReposClient<HttpClient>, UrdError> {
        let config = self.config_with("", self.config.create_token.as_deref())?;
        let config = config.with_default_timeout(TIMEOUT);
        Ok(ReposClient::new(self.http.clone(), config))
    }

    fn users(&self) -> Result<UsersClient<HttpClient>, UrdError> {
        let config = self.config_with("", self.config.create_token.as_deref())?;
        let config = config.with_default_timeout(TIMEOUT);
        Ok(UsersClient::new(self.http.clone(), config))
    }

    /// Makes a user of the server, if there is none of this name.
    async fn add_user(&self, name: &str) -> Result<(), UrdError> {
        let request = users::AddRequest {
            name: name.into(),
            ..Default::default()
        };
        match self.users()?.add(request).await {
            Err(why) if why.code != ErrorCode::AlreadyExists => Err(why.into()),
            _ => Ok(()),
        }
    }

    /// Whether the server has a user of this name, as far as the create token sees.
    pub(super) async fn has_user(&self, name: &str) -> Result<bool, UrdError> {
        let request = users::ShowRequest {
            name: name.into(),
            ..Default::default()
        };
        Ok(found(self.users()?.show(request).await)? == Found::Done)
    }

    /// Makes an empty repository, which `user` writes and the forge reads.
    pub(crate) async fn make(
        &self,
        name: &str,
        public: bool,
        user: &str,
    ) -> Result<Making, UrdError> {
        for user in [FORGE, user] {
            self.add_user(user).await?;
        }
        let grant = |user: &str, op: &str| repos::Grant {
            user: user.into(),
            op: op.into(),
            ..Default::default()
        };
        let request = repos::CreateRequest {
            name: name.into(),
            public,
            grants: vec![grant(FORGE, "read"), grant(user, "write")],
            ..Default::default()
        };
        match self.repos()?.create(request).await {
            Ok(answer) => Ok(Making::Made(answer.into_owned().id)),
            Err(why) if why.code == ErrorCode::AlreadyExists => Ok(match ours(&why) {
                Some(id) => Making::Ours(id),
                None => Making::Taken,
            }),
            Err(why) => Err(why.into()),
        }
    }

    pub(crate) async fn set_public(&self, name: &str, public: bool) -> Result<Found, UrdError> {
        let request = repos::SetPublicRequest {
            name: name.into(),
            public,
            ..Default::default()
        };
        found(self.repos()?.set_public(request).await)
    }

    /// Gives a repository another name. `None` if the name is taken.
    pub(crate) async fn rename(&self, name: &str, new: &str) -> Result<Option<Found>, UrdError> {
        let request = repos::RenameRequest {
            name: name.into(),
            new_name: new.into(),
            ..Default::default()
        };
        match self.repos()?.rename(request).await {
            Err(why) if why.code == ErrorCode::AlreadyExists => Ok(None),
            answer => found(answer).map(Some),
        }
    }

    /// Puts a repository in the trash. Answers when it leaves it, in milliseconds since the Unix
    /// epoch; `None` if there is no such repository out of the trash.
    pub(crate) async fn delete(&self, name: &str) -> Result<Option<i64>, UrdError> {
        let request = repos::DeleteRequest {
            name: name.into(),
            ..Default::default()
        };
        match self.repos()?.delete(request).await {
            Ok(answer) => Ok(Some(answer.into_owned().purged)),
            Err(why) if why.code == ErrorCode::NotFound => Ok(None),
            Err(why) => Err(why.into()),
        }
    }

    pub(crate) async fn restore(&self, name: &str) -> Result<Found, UrdError> {
        let request = repos::RestoreRequest {
            name: name.into(),
            ..Default::default()
        };
        found(self.repos()?.restore(request).await)
    }

    pub(crate) async fn purge(&self, name: &str) -> Result<Found, UrdError> {
        let request = repos::PurgeRequest {
            name: name.into(),
            confirm: name.into(),
            ..Default::default()
        };
        found(self.repos()?.purge(request).await)
    }

    /// Says what a user may do in a repository the forge made: write, read, or nothing.
    ///
    /// Who has more there by the server's own administrator keeps it: it isn't the forge's.
    pub(crate) async fn grant(
        &self,
        repository: &str,
        user: &str,
        writes: Option<bool>,
    ) -> Result<(), UrdError> {
        let request = users::GrantRequest {
            name: user.into(),
            repo: repository.into(),
            op: match writes {
                Some(true) => "write",
                Some(false) => "read",
                None => "none",
            }
            .into(),
            ..Default::default()
        };
        let client = self.users()?;
        let mut done = client.grant(request.clone()).await.map(|_| ());
        if writes.is_some()
            && done
                .as_ref()
                .is_err_and(|why| why.code == ErrorCode::NotFound)
        {
            self.add_user(user).await?;
            done = client.grant(request).await.map(|_| ());
        }
        match done {
            // They have no right there to take away.
            Err(why) if why.code == ErrorCode::NotFound && writes.is_none() => Ok(()),
            Err(why) if why.code == ErrorCode::PermissionDenied => {
                tracing::warn!("the rights of {user} in {repository} are left as they are: {why}");
                Ok(())
            }
            done => Ok(done?),
        }
    }

    /// A token with which `user` reads some repositories the forge made.
    pub(crate) async fn reading(
        &self,
        user: &str,
        repositories: &[&str],
    ) -> Result<Option<String>, UrdError> {
        let credential = self.config.create_token.as_deref();
        self.mint_with(credential, user, repositories, Right::Read, READS_FOR_S)
            .await
    }
}

/// The id of the repository of a name taken, if the forge made it.
fn ours(why: &ConnectError) -> Option<String> {
    let detail = why
        .details
        .iter()
        .find(|detail| detail.type_url.ends_with("urd.repos.v1.Taken"))?;
    let bytes = BASE64.decode(detail.value.as_ref()?).ok()?;
    let taken = repos::Taken::decode_from_slice(&bytes).ok()?;
    taken.yours.then_some(taken.id)
}
