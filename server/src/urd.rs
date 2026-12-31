//! The Urd server, as the backend reads it: the workspaces under review and who owns them.
//!
//! It is read with one token, of the forge itself. What a person does is never done with it.

use std::sync::Arc;
use std::time::Duration;

use connectrpc::ConnectError;
use connectrpc::client::{ClientConfig, HttpClient};
use urd_proto::v1::{self as repo, RepoClient};
use urd_proto::watch::v1::WatchClient;

use crate::config::UrdConfig;

/// The longest a call may take.
const TIMEOUT: Duration = Duration::from_secs(15);

/// The Urd server and the repositories the forge shows.
#[derive(Clone)]
pub struct Urd {
    http: HttpClient,
    config: UrdConfig,
}

/// Why the server can't be read.
#[derive(Debug, thiserror::Error)]
pub enum UrdError {
    /// The configuration makes no client.
    #[error("the Urd server can't be called: {0}")]
    Client(String),
    /// A call failed.
    #[error("the Urd server: {0}")]
    Call(#[from] ConnectError),
}

/// What a workspace holds onto a ref.
#[derive(Clone, Debug)]
pub struct Work {
    /// Its owner.
    pub owner: Option<String>,
    /// The ref it goes onto.
    pub onto: String,
    /// Its version.
    pub version: u64,
    /// Its last changeset, and the one its work starts from: the same if it has none of its own.
    pub ends: Option<(Vec<u8>, Vec<u8>)>,
}

impl Urd {
    /// The server `config` names.
    ///
    /// # Errors
    ///
    /// If its URL or its token can't be used.
    pub fn new(config: UrdConfig) -> Result<Self, UrdError> {
        let http = if config.server.starts_with("https:") {
            HttpClient::with_tls(Arc::new(tls()?))
        } else {
            HttpClient::plaintext()
        };
        let urd = Self { http, config };
        // A URL that can't be used is said when the backend starts, not at the first call.
        urd.client_config("a")?;
        Ok(urd)
    }

    /// The repositories the forge shows.
    pub fn repositories(&self) -> &[String] {
        &self.config.repositories
    }

    /// Whether the forge shows a repository.
    pub fn shows(&self, repository: &str) -> bool {
        self.config.repositories.iter().any(|r| r == repository)
    }

    fn client_config(&self, repository: &str) -> Result<ClientConfig, UrdError> {
        let url = format!("{}/{repository}", self.config.server);
        let uri = url
            .parse()
            .map_err(|_| UrdError::Client(format!("{url} is not a URL")))?;
        let config = ClientConfig::new(uri);
        Ok(match &self.config.token {
            Some(token) => config.with_default_header("authorization", format!("Bearer {token}")),
            None => config,
        })
    }

    fn repo(&self, repository: &str) -> Result<RepoClient<HttpClient>, UrdError> {
        let config = self
            .client_config(repository)?
            .with_default_timeout(TIMEOUT);
        Ok(RepoClient::new(self.http.clone(), config))
    }

    /// The client that watches a repository. A watch lasts: it has no timeout.
    ///
    /// # Errors
    ///
    /// If the configuration makes no client.
    pub fn watch(&self, repository: &str) -> Result<WatchClient<HttpClient>, UrdError> {
        Ok(WatchClient::new(
            self.http.clone(),
            self.client_config(repository)?,
        ))
    }

    /// What a workspace holds onto `onto`, or onto the ref it names if that is empty. `None` if
    /// there is no such workspace; no `ends` if it has no changeset, or if there is no such ref.
    ///
    /// # Errors
    ///
    /// If the server can't be read.
    pub async fn work(
        &self,
        repository: &str,
        workspace: &str,
        onto: &str,
    ) -> Result<Option<Work>, UrdError> {
        let request = repo::WorkspaceInfoRequest {
            name: workspace.into(),
            ..Default::default()
        };
        let answer = self.repo(repository)?.workspace_info(request).await?;
        let Some(info) = answer.into_owned().workspace.into_option() else {
            return Ok(None);
        };
        let onto = match onto {
            "" => info.onto.unwrap_or_else(|| "main".into()),
            onto => onto.to_owned(),
        };
        let ends = match info.head {
            Some(head) => self
                .base(repository, &head, &onto)
                .await?
                .map(|base| (head, base)),
            None => None,
        };
        Ok(Some(Work {
            owner: info.owner,
            onto,
            version: info.version,
            ends,
        }))
    }

    /// The changeset where the work that ends at `head` leaves the ref `onto`. `None` if there
    /// is no such ref, or nothing in common.
    ///
    /// # Errors
    ///
    /// If the server can't be read.
    pub async fn base(
        &self,
        repository: &str,
        head: &[u8],
        onto: &str,
    ) -> Result<Option<Vec<u8>>, UrdError> {
        let client = self.repo(repository)?;
        let Some(tip) = self.tip(repository, onto).await? else {
            return Ok(None);
        };
        let request = repo::MergeBasesRequest {
            a: head.to_vec(),
            b: tip,
            ..Default::default()
        };
        let answer = client.merge_bases(request).await?.into_owned();
        Ok(answer.bases.into_iter().next())
    }

    /// The changeset a ref is at.
    async fn tip(&self, repository: &str, name: &str) -> Result<Option<Vec<u8>>, UrdError> {
        let request = repo::ReferenceRequest {
            name: name.into(),
            ..Default::default()
        };
        let answer = self.repo(repository)?.reference(request).await?;
        Ok(answer
            .into_owned()
            .r#ref
            .into_option()
            .map(|found| found.head))
    }

    /// Whether anyone of this name owns a workspace of a repository the forge shows.
    ///
    /// # Errors
    ///
    /// If the server can't be read.
    pub async fn is_known(&self, name: &str) -> Result<bool, UrdError> {
        for repository in &self.config.repositories {
            let request = repo::WorkspacesRequest {
                owner: Some(name.into()),
                limit: 1,
                ..Default::default()
            };
            let answer = self.repo(repository)?.workspaces(request).await?;
            if !answer.into_owned().workspaces.is_empty() {
                return Ok(true);
            }
        }
        Ok(false)
    }
}

/// What the machine trusts.
fn tls() -> Result<rustls::ClientConfig, UrdError> {
    let mut roots = rustls::RootCertStore::empty();
    let found = rustls_native_certs::load_native_certs();
    roots.add_parsable_certificates(found.certs);
    if roots.is_empty() {
        return Err(UrdError::Client(
            "this machine has no certificate authority it trusts".into(),
        ));
    }
    #[expect(
        deprecated,
        reason = "Urd's own programs use it too; the other provider needs a C toolchain"
    )]
    let provider = Arc::new(rustls::crypto::ring::default_provider());
    Ok(rustls::ClientConfig::builder_with_provider(provider)
        .with_safe_default_protocol_versions()
        .map_err(|why| UrdError::Client(why.to_string()))?
        .with_root_certificates(roots)
        .with_no_client_auth())
}
