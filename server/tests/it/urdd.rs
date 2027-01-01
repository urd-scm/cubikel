//! A real Urd server, on a data folder of its own, stopped when dropped.
//!
//! `URD_BIN` names the folder of the program `urdd` (default: `.urd-bin`, at the top).

use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::atomic::{AtomicU32, Ordering};
use std::time::Duration;

use connectrpc::client::{ClientConfig, HttpClient};
use urd_proto::attach::v1::{self as attach, AttachmentsClient, subject};
use urd_proto::attest::v1::AttestationsClient;
use urd_proto::v1::{self as repo, RepoClient};
use urd_proto::view::v1::{self as view, ViewClient};

pub(crate) struct Urdd {
    child: Child,
    folder: PathBuf,
    url: String,
}

fn program() -> PathBuf {
    let bin = std::env::var("URD_BIN").unwrap_or_else(|_| "../.urd-bin".into());
    Path::new(&bin).join("urdd")
}

fn run(args: &[&str], folder: &Path) -> String {
    let done = Command::new(program())
        .args(args)
        .current_dir(folder)
        .output()
        .unwrap();
    assert!(done.status.success(), "urdd {args:?}: {done:?}");
    String::from_utf8(done.stdout).unwrap()
}

/// Ports free a moment ago.
fn ports() -> [u16; 2] {
    let held = [(); 2].map(|()| std::net::TcpListener::bind("127.0.0.1:0").unwrap());
    held.map(|listener| listener.local_addr().unwrap().port())
}

impl Urdd {
    /// A server with the empty repositories `mono` and `other`.
    pub(crate) async fn start() -> Self {
        static MADE: AtomicU32 = AtomicU32::new(0);
        let n = MADE.fetch_add(1, Ordering::Relaxed);
        let folder = std::env::temp_dir().join(format!("forge-urdd-{}-{n}", std::process::id()));
        std::fs::create_dir_all(&folder).unwrap();
        let [listen, admin] = ports().map(|port| format!("127.0.0.1:{port}"));
        run(
            &["init", "--listen", &listen, "--admin", &admin, "."],
            &folder,
        );
        for name in ["mono", "other"] {
            run(&["repo", "create", name, "--dir", "."], &folder);
        }
        let child = Command::new(program())
            .args(["serve", "."])
            .current_dir(&folder)
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .spawn()
            .unwrap();
        for _ in 0..200 {
            if tokio::net::TcpStream::connect(&listen).await.is_ok() {
                break;
            }
            tokio::time::sleep(Duration::from_millis(25)).await;
        }
        Self {
            child,
            folder,
            url: format!("http://{listen}"),
        }
    }

    pub(crate) fn token(&self, user: &str, op: &str) -> String {
        let args = [
            "token", "mint", "--user", user, "--repo", "*", "--op", op, "--ttl", "1h",
        ];
        run(&args, &self.folder).trim().to_owned()
    }

    /// A user of the server, with a right on `mono`.
    pub(crate) fn user(&self, name: &str, op: &str) {
        run(&["user", "add", name, "--dir", "."], &self.folder);
        let grant = ["user", "grant", name, "--repo", "mono", "--op", op];
        run(&[&grant[..], &["--dir", "."]].concat(), &self.folder);
    }

    /// The same table, for a forge that acts for people in `mono`.
    pub(crate) fn acting_config(&self) -> String {
        let args = ["token", "mint", "--user", "forge", "--op", "mint"];
        let token = run(
            &[&args[..], &["--repo", "mono", "--ttl", "1h"]].concat(),
            &self.folder,
        );
        format!("{}mint_token = '{}'\n", self.config(), token.trim())
    }

    /// The same table, for a forge that makes repositories.
    pub(crate) fn making_config(&self) -> String {
        let rights = ["create", "read", "users", "mint", "manage"];
        let mut args = vec!["token", "mint", "--user", "forge", "--repo", "+created"];
        args.extend(rights.iter().flat_map(|right| ["--op", right]));
        let token = run(&[&args[..], &["--ttl", "1h"]].concat(), &self.folder);
        format!(
            "{}create_token = '{}'\n",
            self.acting_config(),
            token.trim()
        )
    }

    /// Where the server is.
    pub(crate) fn url(&self) -> &str {
        &self.url
    }

    /// The command of the server on its folder, as its administrator runs it.
    pub(crate) fn command(&self, args: &[&str]) -> String {
        run(&[args, &["--dir", "."]].concat(), &self.folder)
    }

    /// The attestations of the repository `mono`, as `user` who writes it, in the workspace
    /// `retry`.
    pub(crate) fn vouching(&self, user: &str) -> AttestationsClient<HttpClient> {
        let token = self.token(user, "write");
        let config = ClientConfig::new(format!("{}/mono", self.url).parse().unwrap())
            .with_default_header("authorization", format!("Bearer {token}"))
            .with_default_header("urd-workspace", "retry");
        AttestationsClient::new(HttpClient::plaintext(), config)
    }

    /// Sets the rules of `main`.
    pub(crate) async fn rules(&self, rules: repo::RefRules) {
        let token = self.token("root", "admin");
        let config = ClientConfig::new(format!("{}/mono", self.url).parse().unwrap())
            .with_default_header("authorization", format!("Bearer {token}"));
        let client = RepoClient::new(HttpClient::plaintext(), config);
        let request = repo::SetRefRulesRequest {
            name: "main".into(),
            rules: Some(rules).into(),
            expected: self.as_user("root").version("main").await,
            ..Default::default()
        };
        client.set_ref_rules(request).await.unwrap();
    }

    /// The table of the backend's configuration for this server.
    pub(crate) fn config(&self) -> String {
        format!(
            "[urd]\nserver = '{}'\ntoken = '{}'\nrepositories = ['mono', {{ name = 'team/mono', server_name = 'mono' }}]\n",
            self.url,
            self.token("forge", "read")
        )
    }

    /// The repository `mono`, as `user` who writes it.
    pub(crate) fn as_user(&self, user: &str) -> Work {
        self.of(user, "mono")
    }

    pub(crate) fn of(&self, user: &str, repository: &str) -> Work {
        let token = self.token(user, "write");
        let config = ClientConfig::new(format!("{}/{repository}", self.url).parse().unwrap())
            .with_default_header("authorization", format!("Bearer {token}"));
        let repo = RepoClient::new(HttpClient::plaintext(), config.clone());
        Work(repo, config)
    }
}

impl Drop for Urdd {
    fn drop(&mut self) {
        let _ = self.child.kill();
        let _ = self.child.wait();
        let _ = std::fs::remove_dir_all(&self.folder);
    }
}

/// What someone does in a repository.
pub(crate) struct Work(RepoClient<HttpClient>, ClientConfig);

impl Work {
    pub(crate) fn attachments(&self) -> AttachmentsClient<HttpClient> {
        AttachmentsClient::new(HttpClient::plaintext(), self.1.clone())
    }

    /// Attaches a text to a workspace.
    pub(crate) async fn attach(&self, workspace: &str, kind: &str, name: &str, text: &str) {
        let request = repo::PutContentsRequest {
            contents: vec![text.into()],
            ..Default::default()
        };
        let put = self.0.put_contents(request).await.unwrap().into_owned();
        let subject = attach::Subject {
            subject: Some(subject::Subject::Workspace(workspace.into())),
            ..Default::default()
        };
        let request = attach::SetRequest {
            subject: Some(subject).into(),
            kind: kind.into(),
            name: name.into(),
            content: put.ids[0].clone(),
            ..Default::default()
        };
        self.attachments().set(request).await.unwrap();
    }

    /// The change a changeset is a version of.
    pub(crate) async fn change_of(&self, changeset: &[u8]) -> Vec<u8> {
        let request = view::ChangesetsRequest {
            ids: vec![changeset.to_vec()],
            ..Default::default()
        };
        let client = ViewClient::new(HttpClient::plaintext(), self.1.clone());
        let found = client.changesets(request).await.unwrap().into_owned();
        let changeset = found.changesets[0].changeset.as_option().unwrap();
        changeset.change.as_option().unwrap().value.clone()
    }

    pub(crate) async fn info(&self, workspace: &str) -> Option<repo::WorkspaceInfo> {
        let request = repo::WorkspaceInfoRequest {
            name: workspace.into(),
            ..Default::default()
        };
        let answer = self.0.workspace_info(request).await.unwrap();
        answer.into_owned().workspace.into_option()
    }

    /// The version of a ref.
    async fn version(&self, name: &str) -> u64 {
        let request = repo::ReferenceRequest {
            name: name.into(),
            ..Default::default()
        };
        let answer = self.0.reference(request).await.unwrap().into_owned();
        answer.r#ref.as_option().unwrap().version
    }

    pub(crate) async fn tip(&self, name: &str) -> Option<Vec<u8>> {
        let request = repo::ReferenceRequest {
            name: name.into(),
            ..Default::default()
        };
        let answer = self.0.reference(request).await.unwrap().into_owned();
        answer.r#ref.into_option().map(|found| found.head)
    }

    /// Commits a file on a workspace, made at the head of `main` if there is none. Answers
    /// the changeset.
    pub(crate) async fn commit(&self, workspace: &str, path: &str, text: &str) -> Vec<u8> {
        let now = self.info(workspace).await;
        let base = if now.is_none() {
            self.tip("main").await
        } else {
            None
        };
        let request = repo::CommitFilesRequest {
            workspace: workspace.into(),
            expected: now.map_or(0, |now| now.version),
            base: base.map(base_at).into(),
            edits: vec![put(path, text)],
            message: format!("Write {path}"),
            ..Default::default()
        };
        self.0
            .commit_files(request)
            .await
            .unwrap()
            .into_owned()
            .head
    }

    pub(crate) async fn make_ref(&self, name: &str, head: &[u8]) {
        let request = repo::MakeRefRequest {
            name: name.into(),
            head: head.to_vec(),
            ..Default::default()
        };
        self.0.make_ref(request).await.unwrap();
    }

    pub(crate) async fn amend(&self, workspace: &str, path: &str, text: &str) -> Vec<u8> {
        let now = self.info(workspace).await.unwrap();
        let request = repo::AmendRequest {
            workspace: workspace.into(),
            expected: now.version,
            onto: Some("main".into()),
            target: now.head.unwrap(),
            edits: vec![put(path, text)],
            ..Default::default()
        };
        self.0.amend(request).await.unwrap();
        self.info(workspace).await.unwrap().head.unwrap()
    }

    pub(crate) async fn land(&self, workspace: &str, onto: &str) {
        let request = repo::LandRequest {
            workspace: workspace.into(),
            expected: self.info(workspace).await.unwrap().version,
            onto: onto.into(),
            ..Default::default()
        };
        self.0.land(request).await.unwrap();
    }

    pub(crate) async fn set_onto(&self, workspace: &str, onto: &str) {
        let request = repo::SetWorkspaceOntoRequest {
            name: workspace.into(),
            onto: Some(onto.into()),
            expected: self.info(workspace).await.unwrap().version,
            ..Default::default()
        };
        self.0.set_workspace_onto(request).await.unwrap();
    }

    pub(crate) async fn delete(&self, workspace: &str) {
        let request = repo::DeleteWorkspaceRequest {
            name: workspace.into(),
            expected: self.info(workspace).await.unwrap().version,
            ..Default::default()
        };
        self.0.delete_workspace(request).await.unwrap();
    }
}

fn base_at(changeset: Vec<u8>) -> repo::Base {
    repo::Base {
        base: Some(repo::base::Base::Changeset(changeset)),
        ..Default::default()
    }
}

fn put(path: &str, text: &str) -> repo::FileEdit {
    let file = repo::PutFile {
        contents: Some(repo::put_file::Contents::Bytes(text.into())),
        kind: repo::FileKind::Regular.into(),
        ..Default::default()
    };
    repo::FileEdit {
        path: path.into(),
        edit: Some(repo::file_edit::Edit::Put(Box::new(file))),
        ..Default::default()
    }
}
