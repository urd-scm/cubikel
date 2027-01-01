//! The Urd server, as the backend reads it: the workspaces under review and who owns them.
//!
//! It is read with one token, of the forge itself. What a person does is never done with it, but
//! with a token of theirs, asked of the server for that one action and then forgotten.

use std::sync::Arc;
use std::time::Duration;

use connectrpc::client::{ClientConfig, HttpClient};
use connectrpc::{ConnectError, ErrorCode};
use urd_proto::attach::v1::AttachmentsClient;
use urd_proto::attest::v1::AttestationsClient;
use urd_proto::auth::v1::{MintRequest, TokensClient};
use urd_proto::v1::{self as repo, RepoClient};
use urd_proto::view::v1::ViewClient;
use urd_proto::watch::v1::WatchClient;

use crate::config::{Repository, UrdConfig};

mod repositories;
pub(crate) use repositories::{FORGE, Found, Making, READS_FOR_S};

/// The header that names the workspace a call is made in.
const WORKSPACE_HEADER: &str = "urd-workspace";

/// The longest a call may take.
const TIMEOUT: Duration = Duration::from_secs(15);

/// The largest file a line is read from: the largest whose changes a page shows.
const MAX_READ: u64 = 8 * 1024 * 1024;

/// The most repositories one token is asked for.
const MINTED_AT_ONCE: usize = 64;

/// What a person may do with the token asked for them.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Right {
    /// Read.
    Read,
    /// Write, or read where they may only read.
    Write,
}

/// The Urd server and the repositories the forge shows.
#[derive(Clone)]
pub struct Urd {
    http: HttpClient,
    config: UrdConfig,
    /// The workspace the calls are made in.
    workspace: Option<String>,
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
        let urd = Self {
            http,
            config,
            workspace: None,
        };
        // A URL that can't be used is said when the backend starts, not at the first call.
        urd.client_config("a")?;
        Ok(urd)
    }

    /// The same server, each call made in a workspace: what it holds that didn't land yet is
    /// known there, and nowhere else.
    #[must_use]
    pub fn within(&self, workspace: &str) -> Self {
        Self {
            workspace: Some(workspace.to_owned()),
            ..self.clone()
        }
    }

    /// The repositories the forge shows.
    pub fn repositories(&self) -> &[Repository] {
        &self.config.repositories
    }

    /// The name on the server of a repository of the forge.
    fn on_server<'a>(&'a self, repository: &'a str) -> &'a str {
        self.config
            .repositories
            .iter()
            .find(|r| r.name == repository)
            .map_or(repository, |r| &r.server_name)
    }

    /// Whether the forge shows a repository.
    pub fn shows(&self, repository: &str) -> bool {
        self.config
            .repositories
            .iter()
            .any(|r| r.name == repository)
    }

    /// Whether the forge can act for people in a repository.
    pub fn acts(&self, repository: &str) -> bool {
        self.credential(repository).is_some()
    }

    /// The token that asks for tokens of people in a repository: a repository the configuration
    /// doesn't name was made here.
    fn credential(&self, repository: &str) -> Option<&str> {
        if self.shows(repository) {
            self.config.mint_token.as_deref()
        } else {
            self.config.create_token.as_deref()
        }
    }

    fn client_config(&self, repository: &str) -> Result<ClientConfig, UrdError> {
        let path = format!("/{}", self.on_server(repository));
        let token = if self.shows(repository) {
            &self.config.token
        } else {
            &self.config.create_token
        };
        self.config_with(&path, token.as_deref())
    }

    /// The configuration of a client at a path of the server, with a token.
    fn config_with(&self, path: &str, token: Option<&str>) -> Result<ClientConfig, UrdError> {
        let url = format!("{}{path}", self.config.server);
        let uri = url
            .parse()
            .map_err(|_| UrdError::Client(format!("{url} is not a URL")))?;
        let mut config = ClientConfig::new(uri);
        if let Some(workspace) = &self.workspace {
            config = config.with_default_header(WORKSPACE_HEADER, workspace);
        }
        Ok(match token {
            Some(token) => config.with_default_header("authorization", format!("Bearer {token}")),
            None => config,
        })
    }

    pub(crate) fn repo(&self, repository: &str) -> Result<RepoClient<HttpClient>, UrdError> {
        let config = self
            .client_config(repository)?
            .with_default_timeout(TIMEOUT);
        Ok(RepoClient::new(self.http.clone(), config))
    }

    /// A client that acts for `user` in a repository: the attestations and the repository, with
    /// a token of theirs. `None` if the server lets them do nothing there, or if the forge
    /// can't act for people.
    ///
    /// # Errors
    ///
    /// If the server can't be called.
    pub async fn acting_for(
        &self,
        user: &str,
        repository: &str,
        right: Right,
    ) -> Result<Option<Acting>, UrdError> {
        let one = std::slice::from_ref(&repository);
        // As short as an action.
        let credential = self.credential(repository);
        let token = self.mint_with(credential, user, one, right, 60).await?;
        let Some(token) = token else {
            return Ok(None);
        };
        let config = self
            .config_with(&format!("/{}", self.on_server(repository)), Some(&token))?
            .with_default_timeout(TIMEOUT);
        Ok(Some(Acting {
            attachments: AttachmentsClient::new(self.http.clone(), config.clone()),
            attestations: AttestationsClient::new(self.http.clone(), config.clone()),
            repo: RepoClient::new(self.http.clone(), config),
        }))
    }

    /// A token of `user` on some repositories. `None` if they have no right on any.
    async fn mint_with(
        &self,
        credential: Option<&str>,
        user: &str,
        repositories: &[&str],
        right: Right,
        ttl_seconds: u32,
    ) -> Result<Option<String>, UrdError> {
        let Some(credential) = credential else {
            return Ok(None);
        };
        let config = self
            .config_with("", Some(credential))?
            .with_default_timeout(TIMEOUT);
        let request = MintRequest {
            user: user.into(),
            repositories: repositories
                .iter()
                .map(|name| self.on_server(name).into())
                .collect(),
            op: match right {
                Right::Read => "read".into(),
                Right::Write => "write".into(),
            },
            ttl_seconds,
            ..Default::default()
        };
        match TokensClient::new(self.http.clone(), config)
            .mint(request)
            .await
        {
            Ok(answer) => Ok(Some(answer.into_owned().token)),
            Err(why) if why.code == ErrorCode::PermissionDenied => Ok(None),
            Err(why) => Err(why.into()),
        }
    }

    /// The attestations of a repository, read by the forge.
    pub(crate) fn attestations(
        &self,
        repository: &str,
    ) -> Result<AttestationsClient<HttpClient>, UrdError> {
        let config = self
            .client_config(repository)?
            .with_default_timeout(TIMEOUT);
        Ok(AttestationsClient::new(self.http.clone(), config))
    }

    /// The views of a repository, read by the forge.
    pub(crate) fn view(&self, repository: &str) -> Result<ViewClient<HttpClient>, UrdError> {
        let config = self
            .client_config(repository)?
            .with_default_timeout(TIMEOUT);
        Ok(ViewClient::new(self.http.clone(), config))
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
                .within(workspace)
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
        Ok(self.reference(repository, name).await?.map(|r| r.head))
    }

    /// A ref: where it is, and its rules.
    pub(crate) async fn reference(
        &self,
        repository: &str,
        name: &str,
    ) -> Result<Option<repo::Ref>, UrdError> {
        let request = repo::ReferenceRequest {
            name: name.into(),
            ..Default::default()
        };
        let answer = self.repo(repository)?.reference(request).await?;
        Ok(answer.into_owned().r#ref.into_option())
    }

    /// A line of a text file at a changeset, from 1, without its end. `None` if there is no
    /// such line, or if the file is too large, isn't text, or is for some readers only.
    ///
    /// # Errors
    ///
    /// If the server can't be read.
    pub async fn line(
        &self,
        repository: &str,
        at: &[u8],
        path: &str,
        line: u32,
    ) -> Result<Option<String>, UrdError> {
        let client = self.repo(repository)?;
        let request = repo::EntryRequest {
            at: at.to_vec(),
            path: path.into(),
            ..Default::default()
        };
        let entry = client.entry(request).await?.into_owned().entry;
        let Some(entry) = entry.into_option() else {
            return Ok(None);
        };
        if entry.kind.as_known() == Some(repo::EntryKind::Dir) || entry.size > MAX_READ {
            return Ok(None);
        }
        // Not said to be of a region: what only some may read is not found.
        let request = repo::ReadContentRequest {
            id: entry.id,
            ..Default::default()
        };
        let content = client.read_content(request).await?.into_owned().content;
        Ok(content.and_then(|bytes| line_of(&bytes, line)))
    }

    /// Whether anyone of this name owns a workspace of a repository the forge shows, or is
    /// a user the server lets into one: an account of that name would act as them.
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
            let answer = self.repo(&repository.name)?.workspaces(request).await?;
            if !answer.into_owned().workspaces.is_empty() {
                return Ok(true);
            }
        }
        let all: Vec<&str> = self
            .config
            .repositories
            .iter()
            .map(|repository| &*repository.name)
            .collect();
        for some in all.chunks(MINTED_AT_ONCE) {
            let credential = self.config.mint_token.as_deref();
            let minted = self.mint_with(credential, name, some, Right::Read, 60);
            if minted.await?.is_some() {
                return Ok(true);
            }
        }
        Ok(self.makes() && self.has_user(name).await?)
    }
}

/// What acts for a person in a repository.
pub struct Acting {
    pub(crate) attachments: AttachmentsClient<HttpClient>,
    pub(crate) attestations: AttestationsClient<HttpClient>,
    pub(crate) repo: RepoClient<HttpClient>,
}

/// A line of a text, from 1. A last line that is empty isn't one, as in a diff.
fn line_of(bytes: &[u8], line: u32) -> Option<String> {
    if bytes.is_empty() || bytes.iter().take(8000).any(|byte| *byte == 0) {
        return None;
    }
    let at = usize::try_from(line).ok()?.checked_sub(1)?;
    let bytes = bytes.strip_suffix(b"\n").unwrap_or(bytes);
    let line = bytes.split(|byte| *byte == b'\n').nth(at)?;
    let line = line.strip_suffix(b"\r").unwrap_or(line);
    Some(String::from_utf8_lossy(line).into_owned())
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

#[cfg(test)]
mod tests {
    use super::line_of;

    #[test]
    fn lines_are_counted_as_a_diff_counts_them() {
        let of = |text: &[u8], n| line_of(text, n);
        assert_eq!(of(b"a\r\n\nc", 1).as_deref(), Some("a"));
        assert_eq!(of(b"a\n\nc", 2).as_deref(), Some(""));
        assert_eq!(of(b"a\n\nc", 3).as_deref(), Some("c"));
        assert_eq!(of(b"a\n", 1).as_deref(), Some("a"));
        assert_eq!(of(b"\n", 1).as_deref(), Some(""));
        for (text, n) in [(&b"a\n"[..], 2), (b"a\n", 0), (b"", 1), (b"a\0", 1)] {
            assert_eq!(of(text, n), None, "{text:?} {n}");
        }
        assert_eq!(of(b"\xff", 1).as_deref(), Some("\u{fffd}"));
    }
}
