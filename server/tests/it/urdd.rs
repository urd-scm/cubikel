//! A real Urd server, on a data folder of its own, stopped when dropped.
//!
//! `URD_BIN` names the folder of the program `urdd` (default: `.urd-bin`, at the top).

use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::atomic::{AtomicU32, Ordering};
use std::time::Duration;

use connectrpc::client::{ClientConfig, HttpClient};
use urd_proto::v1::{self as repo, RepoClient};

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

    /// The table of the backend's configuration for this server.
    pub(crate) fn config(&self) -> String {
        format!(
            "[urd]\nserver = '{}'\ntoken = '{}'\nrepositories = ['mono']\n",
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
        Work(RepoClient::new(HttpClient::plaintext(), config))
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
pub(crate) struct Work(RepoClient<HttpClient>);

impl Work {
    pub(crate) async fn info(&self, workspace: &str) -> Option<repo::WorkspaceInfo> {
        let request = repo::WorkspaceInfoRequest {
            name: workspace.into(),
            ..Default::default()
        };
        let answer = self.0.workspace_info(request).await.unwrap();
        answer.into_owned().workspace.into_option()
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
