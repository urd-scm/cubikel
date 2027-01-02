//! A forge served on a free port, over a database of its own.

use base64::Engine as _;
use base64::engine::general_purpose::STANDARD_NO_PAD;
use buffa::Message as _;
use connectrpc::client::{CallOptions, ClientConfig, HttpClient};
use connectrpc::{ConnectError, ErrorCode};
use sqlx::PgPool;
use tokio::net::TcpListener;
use urd_forge::accounts::{ADDRESS_HEADER, AGENT_HEADER, Accounts};
use urd_forge::config::Config;
use urd_forge::pb::{self, Reason};
use urd_forge::serve;
use urd_forge::store::Store;

pub(crate) const PASSWORD: &str = "a long password";

pub(crate) struct Forge {
    pub(crate) pool: PgPool,
    pub(crate) store: Store,
    pub(crate) code: String,
    url: String,
    served: tokio::task::JoinHandle<std::io::Result<()>>,
    stop: tokio::sync::oneshot::Sender<()>,
}

pub(crate) type Client = pb::AccountsClient<HttpClient>;

/// Who calls: a session, an address.
#[derive(Clone, Default)]
pub(crate) struct As {
    pub(crate) token: String,
    pub(crate) address: String,
}

impl As {
    pub(crate) fn from(address: &str) -> Self {
        Self {
            token: String::new(),
            address: address.into(),
        }
    }

    pub(crate) fn options(&self) -> CallOptions {
        let options = CallOptions::default()
            .with_header(ADDRESS_HEADER, &self.address)
            .with_header(AGENT_HEADER, "Firefox");
        if self.token.is_empty() {
            options
        } else {
            options.with_header("authorization", format!("Bearer {}", self.token))
        }
    }
}

impl Forge {
    pub(crate) async fn start(pool: PgPool, more: &str) -> Self {
        let text = format!("listen = '127.0.0.1:0'\ndatabase = 'unused'\n{more}");
        let config = Config::parse(&text, |_| unreachable!()).unwrap();
        let store = Store::new(pool.clone());
        let accounts = Accounts::new(store.clone(), &config).unwrap();
        let code = accounts.code().to_owned();
        let listener = TcpListener::bind(config.listen).await.unwrap();
        let url = format!("http://{}", listener.local_addr().unwrap());
        let (stop, stopped) = tokio::sync::oneshot::channel::<()>();
        let served = tokio::spawn(serve::serve(listener, store.clone(), accounts, async {
            // A test that ends without stopping it drops the other end.
            if stopped.await.is_err() {
                std::future::pending::<()>().await;
            }
        }));
        Self {
            pool,
            store,
            code,
            url,
            served,
            stop,
        }
    }

    /// Stops it, and waits until it has.
    pub(crate) async fn stop(self) {
        self.stop.send(()).unwrap();
        self.served.await.unwrap().unwrap();
    }

    pub(crate) fn reviews(&self) -> pb::reviews::ReviewsClient<HttpClient> {
        pb::reviews::ReviewsClient::new(
            HttpClient::plaintext(),
            ClientConfig::new(self.url.parse().unwrap()),
        )
    }

    pub(crate) fn client(&self) -> Client {
        Client::new(
            HttpClient::plaintext(),
            ClientConfig::new(self.url.parse().unwrap()),
        )
    }

    pub(crate) fn live(&self) -> pb::live::LiveClient<HttpClient> {
        pb::live::LiveClient::new(
            HttpClient::plaintext(),
            ClientConfig::new(self.url.parse().unwrap()),
        )
    }

    pub(crate) fn owners(&self) -> pb::OwnersClient<HttpClient> {
        pb::OwnersClient::new(
            HttpClient::plaintext(),
            ClientConfig::new(self.url.parse().unwrap()),
        )
    }

    pub(crate) fn repositories(&self) -> pb::repositories::RepositoriesClient<HttpClient> {
        pb::repositories::RepositoriesClient::new(
            HttpClient::plaintext(),
            ClientConfig::new(self.url.parse().unwrap()),
        )
    }

    /// Signs up, with the code, and answers a caller signed in.
    pub(crate) async fn sign_up(&self, name: &str) -> As {
        let request = pb::SignUpRequest {
            name: name.into(),
            email: format!("{name}@example.com"),
            password: PASSWORD.into(),
            code: Some(self.code.clone()),
            ..Default::default()
        };
        let options = As::default().options();
        let answer = self.client().sign_up_with_options(request, options).await;
        signed(answer.unwrap().into_owned().session.as_option())
    }

    pub(crate) async fn sign_in(
        &self,
        name: &str,
        password: &str,
        who: &As,
    ) -> Result<As, ConnectError> {
        let request = pb::SignInRequest {
            name: name.into(),
            password: password.into(),
            ..Default::default()
        };
        let answer = self
            .client()
            .sign_in_with_options(request, who.options())
            .await?;
        Ok(signed(answer.into_owned().session.as_option()))
    }

    pub(crate) async fn me(&self, who: &As) -> Result<pb::Account, ConnectError> {
        let request = pb::MeRequest::default();
        let answer = self
            .client()
            .me_with_options(request, who.options())
            .await?;
        Ok(answer.into_owned().account.as_option().unwrap().clone())
    }

    /// Runs SQL that moves the time of what is kept, instead of waiting.
    pub(crate) async fn sql(&self, sql: &'static str) {
        sqlx::query(sql).execute(&self.pool).await.unwrap();
    }
}

pub(crate) fn signed(session: Option<&pb::NewSession>) -> As {
    As {
        token: session.unwrap().token.clone(),
        address: String::new(),
    }
}

/// The reason of a refusal, and how long it says to wait.
pub(crate) fn why(error: &ConnectError) -> (Reason, Option<u32>) {
    assert_ne!(error.code, ErrorCode::Internal, "{error:?}");
    let detail = error
        .details
        .first()
        .unwrap_or_else(|| panic!("no detail: {error:?}"));
    assert_eq!(detail.type_url, "forge.accounts.v1.Refusal");
    let bytes = STANDARD_NO_PAD
        .decode(detail.value.as_ref().unwrap())
        .unwrap();
    let refusal = pb::Refusal::decode_from_slice(&bytes).unwrap();
    (refusal.reason.as_known().unwrap(), refusal.wait_seconds)
}

/// The reason a call was refused for.
pub(crate) fn reason<T>(answer: Result<T, ConnectError>) -> Reason {
    match answer {
        Ok(_) => panic!("it was not refused"),
        Err(error) => why(&error).0,
    }
}
