//! The service `forge.accounts.v1.Accounts` (see its definition in `proto/`).

use std::error::Error;
use std::future::Future;
use std::sync::Arc;

use base64::Engine as _;
use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use connectrpc::{
    ConnectError, ErrorDetail, RequestContext, Response, ServiceRequest, ServiceResult,
};
use subtle::ConstantTimeEq as _;
use tokio::sync::Notify;

use crate::config::{Config, SignUp};
use crate::live::Changes;
use crate::pb::{self, Reason};
use crate::repositories::Readers;
use crate::rules;
use crate::secret::{self, Passwords, SecretError};
use crate::store::{Account, Changed, Limit, Making, NotMade, Store};
use crate::urd::Urd;

/// The header that holds the address a person comes from, set by the web part.
pub const ADDRESS_HEADER: &str = "forge-client-address";
/// The header that names the browser of a person, set by the web part.
pub const AGENT_HEADER: &str = "forge-client-agent";

/// The most characters kept of what a browser says it is.
const MAX_AGENT: usize = 200;
/// How many passwords are hashed at once.
const PASSWORDS_AT_ONCE: usize = 4;

const MINUTE: f64 = 60.0;
const HOUR: f64 = 60.0 * MINUTE;

/// The service.
#[derive(Clone)]
pub struct Accounts(Arc<Inner>);

pub(crate) struct Inner {
    pub(crate) store: Store,
    passwords: Passwords,
    /// Who makes accounts, if the configuration says it.
    fixed: Option<SignUp>,
    reserved: Vec<String>,
    /// The code of the first account.
    code: String,
    /// The Urd server, if the configuration names one.
    pub(crate) urd: Option<Urd>,
    /// Told when a review is asked for.
    pub(crate) asked: Notify,
    /// The tokens repositories are read with.
    pub(crate) readers: Readers,
    /// What changes in the repositories.
    pub(crate) changes: Changes,
}

/// Why a call fails: refused, with words for a person, or broken.
pub(crate) enum Failure {
    Refused(Reason, String, Option<u32>),
    Broken(String),
}

impl From<sqlx::Error> for Failure {
    fn from(why: sqlx::Error) -> Self {
        Self::Broken(format!("the database failed: {why}"))
    }
}

impl From<SecretError> for Failure {
    fn from(why: SecretError) -> Self {
        Self::Broken(format!("a secret failed: {why}"))
    }
}

impl From<Failure> for ConnectError {
    fn from(failure: Failure) -> Self {
        let (reason, words, wait_seconds) = match failure {
            Failure::Refused(reason, words, wait) => (reason, words, wait),
            Failure::Broken(why) => {
                // For the log only: the answer goes to anyone.
                tracing::error!("{why}");
                return Self::internal("something broke in the forge, and its log says what");
            }
        };
        let error = match reason {
            Reason::BadName
            | Reason::BadPassword
            | Reason::BadDisplayName
            | Reason::BadAbout
            | Reason::NotConfirmed
            | Reason::BadTitle
            | Reason::BadMessage => Self::invalid_argument(words),
            Reason::NameTaken | Reason::AlreadyOpen => Self::already_exists(words),
            Reason::NotSignedIn | Reason::WrongCredentials => Self::unauthenticated(words),
            Reason::TooManyTries => Self::resource_exhausted(words),
            Reason::NoAccount
            | Reason::BadLink
            | Reason::NoOwner
            | Reason::NoRepository
            | Reason::NoWorkspace
            | Reason::NoReview
            | Reason::NoChange => Self::not_found(words),
            Reason::LastAdmin
            | Reason::LastOwner
            | Reason::Fixed
            | Reason::NothingToReview
            | Reason::NotOpen
            | Reason::NotLanded
            | Reason::CannotAct => Self::failed_precondition(words),
            Reason::Moved => Self::aborted(words),
            Reason::UrdUnreachable => Self::unavailable(words),
            _ => Self::permission_denied(words),
        };
        let detail = pb::Refusal {
            reason: reason.into(),
            wait_seconds,
            ..Default::default()
        };
        error.with_detail(ErrorDetail::from_message(
            "forge.accounts.v1.Refusal",
            &detail,
        ))
    }
}

pub(crate) fn refused(reason: Reason, words: impl Into<String>) -> Failure {
    Failure::Refused(reason, words.into(), None)
}

pub(crate) type Answer<T> = Result<T, Failure>;

/// Who calls: what the headers of a call say.
#[derive(Default)]
pub(crate) struct Client {
    /// What is kept of the token of their session.
    token_hash: Option<Vec<u8>>,
    address: String,
    agent: String,
}

/// What counts as one address for the limits: an IPv6 network is given to one place whole.
fn place(address: &str) -> String {
    match address
        .parse::<std::net::IpAddr>()
        .map(|a| a.to_canonical())
    {
        Ok(std::net::IpAddr::V6(v6)) => {
            let [a, b, c, d, ..] = v6.segments();
            format!("{a:x}:{b:x}:{c:x}:{d:x}::/64")
        }
        Ok(v4) => v4.to_string(),
        Err(_) => "unknown".to_owned(),
    }
}

impl Client {
    pub(crate) fn of(context: &RequestContext) -> Self {
        let header = |name: &str| context.header(name).and_then(|value| value.to_str().ok());
        Self {
            token_hash: header("authorization")
                .and_then(|value| value.strip_prefix("Bearer "))
                .map(secret::hash_of),
            address: place(header(ADDRESS_HEADER).unwrap_or_default()),
            agent: header(AGENT_HEADER)
                .unwrap_or_default()
                .chars()
                .filter(|c| !c.is_control())
                .take(MAX_AGENT)
                .collect(),
        }
    }
}

fn checked_email(email: &str) -> Answer<&str> {
    rules::email(email).ok_or_else(|| {
        refused(
            Reason::BadEmail,
            "This isn't an email address, such as ada@example.com.",
        )
    })
}

fn email_taken() -> Failure {
    refused(
        Reason::EmailTaken,
        "An account of this forge has this address already.",
    )
}

fn wrong_password() -> Failure {
    refused(
        Reason::WrongCredentials,
        "This isn't your current password.",
    )
}

fn account(account: Account) -> pb::Account {
    pb::Account {
        name: account.name,
        display_name: account.display_name,
        admin: account.admin,
        made: account.made,
        disabled: account.disabled,
        has_password: account.password_hash.is_some(),
        email: account.email.unwrap_or_default(),
        ..Default::default()
    }
}

/// How many items a page holds, when `asked` are asked for.
pub(crate) fn page(asked: u32) -> u32 {
    match asked {
        0 => 100,
        asked => asked.min(1000),
    }
}

fn checked_password(password: &str) -> Answer<()> {
    if rules::is_password(password) {
        return Ok(());
    }
    let words = if password.len() > rules::MAX_PASSWORD {
        "This password is too long.".to_owned()
    } else {
        format!(
            "A password needs {} characters or more.",
            rules::MIN_PASSWORD
        )
    };
    Err(refused(Reason::BadPassword, words))
}

pub(crate) fn taken(name: &str) -> Failure {
    refused(Reason::NameTaken, format!("The name {name} is taken."))
}

pub(crate) fn no_account(name: &str) -> Failure {
    refused(
        Reason::NoAccount,
        format!("There is no account named {name}."),
    )
}

fn changed(name: &str, changed: Changed) -> Answer<pb::Account> {
    match changed {
        Changed::Done(done) => Ok(account(done)),
        Changed::Missing => Err(no_account(name)),
        Changed::LastAdmin => Err(refused(
            Reason::LastAdmin,
            format!("{name} is the only admin. Make someone else an admin first."),
        )),
    }
}

impl Accounts {
    /// The service over `store`, as `config` says.
    ///
    /// # Errors
    ///
    /// If the machine gives no randomness, or if the Urd server can't be called.
    pub fn new(store: Store, config: &Config) -> Result<Self, Box<dyn Error + Send + Sync>> {
        let mut code = [0; 15];
        code.copy_from_slice(&secret::token()?.hash[..15]);
        Ok(Self(Arc::new(Inner {
            store,
            passwords: Passwords::new(PASSWORDS_AT_ONCE)?,
            fixed: config.sign_up,
            reserved: config.reserved_names.clone(),
            code: URL_SAFE_NO_PAD.encode(code),
            urd: config.urd.clone().map(Urd::new).transpose()?,
            asked: Notify::new(),
            readers: Readers::default(),
            changes: Changes::default(),
        })))
    }

    /// The code that makes the first account, which only who runs the forge reads.
    pub fn code(&self) -> &str {
        &self.0.code
    }

    pub(crate) fn inner(&self) -> Arc<Inner> {
        Arc::clone(&self.0)
    }
}

impl Inner {
    /// The caller's account, and what is kept of the token of their session.
    pub(crate) async fn caller(&self, client: &Client) -> Answer<(Account, Vec<u8>)> {
        if let Some(hash) = &client.token_hash
            && let Some(account) = self.store.session_account(hash).await?
        {
            return Ok((account, hash.clone()));
        }
        Err(refused(Reason::NotSignedIn, "Sign in first."))
    }

    /// Who looks, if they are signed in.
    pub(crate) async fn viewer(&self, client: &Client) -> Answer<Option<Account>> {
        match self.caller(client).await {
            Ok((account, _)) => Ok(Some(account)),
            Err(Failure::Refused(..)) => Ok(None),
            Err(broken) => Err(broken),
        }
    }

    pub(crate) async fn admin(&self, client: &Client) -> Answer<Account> {
        let (account, _) = self.caller(client).await?;
        if account.admin {
            Ok(account)
        } else {
            Err(refused(Reason::NotAdmin, "Only an admin can do this."))
        }
    }

    pub(crate) async fn count_try(&self, limits: &[Limit]) -> Answer<()> {
        let Some(wait) = self.store.count_try(limits).await? else {
            return Ok(());
        };
        let minutes = wait.div_ceil(60);
        let s = if minutes == 1 { "" } else { "s" };
        Err(Failure::Refused(
            Reason::TooManyTries,
            format!("Too many tries. Wait {minutes} minute{s}, then try again."),
            Some(wait),
        ))
    }

    /// Makes a session of `account`, whose password is the one kept in it.
    async fn session(&self, account: Account, client: &Client) -> Answer<pb::NewSession> {
        let token = secret::token()?;
        let was = account.password_hash.as_deref().unwrap_or_default();
        let expires = self
            .store
            .start_session(account.id, was, &token.hash, &client.agent)
            .await?;
        let Some(expires) = expires else {
            return Err(refused(
                Reason::WrongCredentials,
                "This account changed at the same moment. Sign in again.",
            ));
        };
        Ok(pb::NewSession {
            token: token.text,
            expires,
            account: Some(self::account(account)).into(),
            ..Default::default()
        })
    }

    pub(crate) fn checked_name(&self, name: &str, by_admin: bool) -> Answer<()> {
        if !rules::is_name(name) {
            return Err(refused(
                Reason::BadName,
                format!(
                    "A name has 1 to {} lowercase letters, digits, dots, dashes or underscores, \
                     and starts and ends with a letter or a digit.",
                    rules::MAX_NAME
                ),
            ));
        }
        let kept = !by_admin && self.reserved.iter().any(|reserved| reserved == name);
        if rules::is_never_given(name) || kept {
            return Err(taken(name));
        }
        Ok(())
    }

    /// Refuses a name that someone works under on the Urd server: whoever took it here would
    /// pass for them. An admin gives it.
    pub(crate) async fn not_known(&self, name: &str) -> Answer<()> {
        match &self.urd {
            Some(urd) if urd.is_known(name).await? => Err(taken(name)),
            _ => Ok(()),
        }
    }

    async fn sign_up_policy(&self) -> Answer<SignUp> {
        Ok(match self.fixed {
            Some(fixed) => fixed,
            None => self.store.sign_up().await?,
        })
    }

    async fn instance(&self) -> Answer<pb::InstanceResponse> {
        let sign_up = match self.sign_up_policy().await? {
            SignUp::Anyone => pb::SignUpPolicy::Anyone,
            SignUp::Admins => pb::SignUpPolicy::Admins,
        };
        Ok(pb::InstanceResponse {
            empty: self.store.is_empty().await?,
            sign_up: sign_up.into(),
            sign_up_fixed: self.fixed.is_some(),
            ..Default::default()
        })
    }

    async fn sign_up(&self, client: &Client, ask: pb::SignUpRequest) -> Answer<pb::SignUpResponse> {
        let closed = || {
            refused(
                Reason::SignUpClosed,
                "Only an admin of this forge makes accounts. Ask one for yours.",
            )
        };
        let wrong_code = || {
            refused(
                Reason::WrongCode,
                "The first account needs the code this forge printed when it started.",
            )
        };
        // Asked again when the account is made: here so that no password is hashed for
        // nothing.
        let empty = self.store.is_empty().await?;
        let given = ask.code.as_deref().unwrap_or_default().trim();
        let code = bool::from(given.as_bytes().ct_eq(self.code.as_bytes()));
        if empty && !code {
            return Err(wrong_code());
        }
        if !empty && self.sign_up_policy().await? == SignUp::Admins {
            return Err(closed());
        }
        // Who holds the code runs the forge: a name kept for someone may be theirs.
        self.checked_name(&ask.name, empty)?;
        let email = checked_email(&ask.email)?;
        checked_password(&ask.password)?;
        if !empty {
            self.count_try(&[Limit {
                key: format!("sign-up {}", client.address),
                most: 10,
                within_s: HOUR,
            }])
            .await?;
            self.not_known(&ask.name).await?;
        }
        let hash = self.passwords.hash(&ask.password).await?;
        let making = Making::SignUp {
            password_hash: &hash,
            code: empty && code,
            fixed: self.fixed,
        };
        let account = match self.store.make(&ask.name, Some(email), making).await? {
            Ok(account) => account,
            Err(NotMade::EmailTaken) => return Err(email_taken()),
            Err(NotMade::Taken) => return Err(taken(&ask.name)),
            Err(NotMade::Closed) => return Err(closed()),
            Err(NotMade::NeedsCode) => return Err(wrong_code()),
        };
        Ok(pb::SignUpResponse {
            session: Some(self.session(account, client).await?).into(),
            ..Default::default()
        })
    }

    async fn sign_in(&self, client: &Client, ask: pb::SignInRequest) -> Answer<pb::SignInResponse> {
        let wrong = || {
            refused(
                Reason::WrongCredentials,
                "This name and this password don't go together.",
            )
        };
        // Not one an account can have: nothing to look for, or to count under it.
        if !rules::is_name(&ask.name) || ask.password.len() > rules::MAX_PASSWORD {
            return Err(wrong());
        }
        let window = 15.0 * MINUTE;
        let limit = |key: String, most: i64| Limit {
            key,
            most,
            within_s: window,
        };
        // A place guessing at one account, a place guessing at many, and many places at one.
        // The last is high: others must not easily keep a person from signing in.
        let limits = [
            limit(format!("sign-in {} {}", client.address, ask.name), 10),
            limit(format!("sign-in-from {}", client.address), 100),
            limit(format!("sign-in-to {}", ask.name), 500),
        ];
        self.count_try(&limits).await?;
        let account = self.store.account(&ask.name).await?;
        let kept = account.as_ref().and_then(|a| a.password_hash.as_deref());
        let right = self.passwords.check(&ask.password, kept).await?;
        let Some(account) = account.filter(|_| right) else {
            return Err(wrong());
        };
        self.store.forget_try(&limits).await?;
        if account.disabled.is_some() {
            return Err(refused(
                Reason::Disabled,
                "This account is disabled. An admin of this forge can enable it.",
            ));
        }
        Ok(pb::SignInResponse {
            session: Some(self.session(account, client).await?).into(),
            ..Default::default()
        })
    }

    async fn sign_out(&self, client: &Client) -> Answer<pb::SignOutResponse> {
        if let Some(hash) = &client.token_hash {
            self.store.end_session(hash).await?;
        }
        Ok(pb::SignOutResponse::default())
    }

    async fn link(&self, ask: &pb::LinkRequest) -> Answer<pb::LinkResponse> {
        let found = self
            .store
            .link_account(&secret::hash_of(&ask.token))
            .await?;
        let account = found.ok_or_else(bad_link)?;
        Ok(pb::LinkResponse {
            name: account.name,
            ..Default::default()
        })
    }

    async fn use_link(
        &self,
        client: &Client,
        ask: pb::UseLinkRequest,
    ) -> Answer<pb::UseLinkResponse> {
        let token = secret::hash_of(&ask.token);
        if self.store.link_account(&token).await?.is_none() {
            return Err(bad_link());
        }
        checked_password(&ask.password)?;
        let hash = self.passwords.hash(&ask.password).await?;
        let used = self.store.use_link(&token, &hash).await?;
        let account = used.ok_or_else(bad_link)?;
        Ok(pb::UseLinkResponse {
            session: Some(self.session(account, client).await?).into(),
            ..Default::default()
        })
    }

    async fn me(&self, client: &Client) -> Answer<pb::MeResponse> {
        let (caller, _) = self.caller(client).await?;
        Ok(pb::MeResponse {
            account: Some(account(caller)).into(),
            ..Default::default()
        })
    }

    /// Makes sure that `current` is the password of the caller.
    async fn confirmed(&self, caller: &Account, current: &str) -> Answer<()> {
        if current.len() > rules::MAX_PASSWORD {
            return Err(wrong_password());
        }
        // Who found a session open must not guess the password with it.
        let limits = [Limit {
            key: format!("password {}", caller.id),
            most: 10,
            within_s: 15.0 * MINUTE,
        }];
        self.count_try(&limits).await?;
        let kept = caller.password_hash.as_deref();
        if !self.passwords.check(current, kept).await? {
            return Err(wrong_password());
        }
        self.store.forget_try(&limits).await?;
        Ok(())
    }

    async fn change_email(
        &self,
        client: &Client,
        ask: pb::ChangeEmailRequest,
    ) -> Answer<pb::ChangeEmailResponse> {
        let (caller, _) = self.caller(client).await?;
        let email = checked_email(&ask.email)?;
        // Who holds the address will be able to choose a new password.
        self.confirmed(&caller, &ask.current).await?;
        if !self.store.change_email(caller.id, email).await? {
            return Err(email_taken());
        }
        Ok(pb::ChangeEmailResponse::default())
    }

    async fn change_password(
        &self,
        client: &Client,
        ask: pb::ChangePasswordRequest,
    ) -> Answer<pb::ChangePasswordResponse> {
        let (caller, session) = self.caller(client).await?;
        checked_password(&ask.password)?;
        self.confirmed(&caller, &ask.current).await?;
        let hash = self.passwords.hash(&ask.password).await?;
        let was = caller.password_hash.as_deref().unwrap_or_default();
        if !self
            .store
            .change_password(caller.id, was, &hash, &session)
            .await?
        {
            return Err(wrong_password());
        }
        Ok(pb::ChangePasswordResponse::default())
    }

    async fn sessions(&self, client: &Client) -> Answer<pb::SessionsResponse> {
        let (caller, hash) = self.caller(client).await?;
        let sessions = self.store.sessions(caller.id, &hash).await?;
        let sessions = sessions
            .into_iter()
            .map(|(session, current)| pb::Session {
                id: session.id,
                made: session.made,
                used: session.used,
                expires: session.expires,
                agent: session.agent,
                current,
                ..Default::default()
            })
            .collect();
        Ok(pb::SessionsResponse {
            sessions,
            ..Default::default()
        })
    }

    async fn end_session(
        &self,
        client: &Client,
        ask: &pb::EndSessionRequest,
    ) -> Answer<pb::EndSessionResponse> {
        let (caller, _) = self.caller(client).await?;
        self.store.end_session_of(caller.id, ask.id).await?;
        Ok(pb::EndSessionResponse::default())
    }

    async fn overview(&self, client: &Client) -> Answer<pb::OverviewResponse> {
        self.admin(client).await?;
        let counts = self.store.counts().await?;
        Ok(pb::OverviewResponse {
            accounts: counts.accounts,
            admins: counts.admins,
            disabled: counts.disabled,
            waiting: counts.waiting,
            ..Default::default()
        })
    }

    async fn events(&self, client: &Client, ask: &pb::EventsRequest) -> Answer<pb::EventsResponse> {
        self.admin(client).await?;
        let limit = page(ask.limit);
        let before = ask.before.unwrap_or(i64::MAX);
        let mut events = self.store.events(before, i64::from(limit) + 1).await?;
        let more = events.len() > limit as usize;
        events.truncate(limit as usize);
        let events = events
            .into_iter()
            .map(|event| pb::Event {
                id: event.id,
                at: event.at,
                by: event.by,
                account: event.account,
                subject: event.subject,
                what: event.what,
                ..Default::default()
            })
            .collect();
        Ok(pb::EventsResponse {
            events,
            more,
            ..Default::default()
        })
    }

    async fn people(&self, client: &Client, ask: &pb::PeopleRequest) -> Answer<pb::PeopleResponse> {
        self.admin(client).await?;
        let limit = page(ask.limit);
        let after = ask.after.as_deref().unwrap_or_default();
        let mut accounts = self.store.accounts(after, i64::from(limit) + 1).await?;
        let more = accounts.len() > limit as usize;
        accounts.truncate(limit as usize);
        Ok(pb::PeopleResponse {
            accounts: accounts.into_iter().map(account).collect(),
            more,
            ..Default::default()
        })
    }

    async fn new_link(&self, by: &Account, of: &Account) -> Answer<pb::NewLink> {
        let token = secret::token()?;
        let expires = self
            .store
            .make_link(Some(by.id), of.id, &token.hash)
            .await?;
        Ok(pb::NewLink {
            token: token.text,
            expires,
            ..Default::default()
        })
    }

    async fn make_account(
        &self,
        client: &Client,
        ask: pb::MakeAccountRequest,
    ) -> Answer<pb::MakeAccountResponse> {
        let admin = self.admin(client).await?;
        self.checked_name(&ask.name, true)?;
        let email = checked_email(&ask.email)?;
        let making = Making::Admin {
            by: Some(admin.id),
            admin: ask.admin,
        };
        let made = match self.store.make(&ask.name, Some(email), making).await? {
            Ok(made) => made,
            Err(NotMade::EmailTaken) => return Err(email_taken()),
            Err(_) => return Err(taken(&ask.name)),
        };
        Ok(pb::MakeAccountResponse {
            link: Some(self.new_link(&admin, &made).await?).into(),
            account: Some(account(made)).into(),
            ..Default::default()
        })
    }

    async fn make_link(
        &self,
        client: &Client,
        ask: &pb::MakeLinkRequest,
    ) -> Answer<pb::MakeLinkResponse> {
        let admin = self.admin(client).await?;
        let found = self.store.account(&ask.name).await?;
        let of = found.ok_or_else(|| no_account(&ask.name))?;
        if of.disabled.is_some() {
            return Err(refused(
                Reason::Disabled,
                format!("{} is disabled. Enable the account first.", of.name),
            ));
        }
        Ok(pb::MakeLinkResponse {
            link: Some(self.new_link(&admin, &of).await?).into(),
            ..Default::default()
        })
    }

    async fn set_admin(
        &self,
        client: &Client,
        ask: &pb::SetAdminRequest,
    ) -> Answer<pb::SetAdminResponse> {
        let admin = self.admin(client).await?;
        let done = self
            .store
            .set_admin(Some(admin.id), &ask.name, ask.admin)
            .await?;
        Ok(pb::SetAdminResponse {
            account: Some(changed(&ask.name, done)?).into(),
            ..Default::default()
        })
    }

    async fn set_disabled(
        &self,
        client: &Client,
        ask: &pb::SetDisabledRequest,
    ) -> Answer<pb::SetDisabledResponse> {
        let admin = self.admin(client).await?;
        let done = self
            .store
            .set_disabled(admin.id, &ask.name, ask.disabled)
            .await?;
        let account = changed(&ask.name, done)?;
        self.rights_changed(&ask.name).await?;
        Ok(pb::SetDisabledResponse {
            account: Some(account).into(),
            ..Default::default()
        })
    }

    async fn set_sign_up(
        &self,
        client: &Client,
        ask: &pb::SetSignUpRequest,
    ) -> Answer<pb::SetSignUpResponse> {
        let admin = self.admin(client).await?;
        if self.fixed.is_some() {
            return Err(refused(
                Reason::Fixed,
                "The configuration of this forge says who makes accounts.",
            ));
        }
        let who = match ask.sign_up.as_known() {
            Some(pb::SignUpPolicy::Anyone) => SignUp::Anyone,
            // Anything else closes: what isn't understood must not open the forge.
            _ => SignUp::Admins,
        };
        self.store.set_sign_up(admin.id, who).await?;
        Ok(pb::SetSignUpResponse::default())
    }
}

fn bad_link() -> Failure {
    refused(
        Reason::BadLink,
        "This link was used already, or is too old. Ask an admin for another.",
    )
}

/// The methods of the service, each as the method of [`Inner`] that does its work.
macro_rules! methods {
    ($trait:path as $messages:ident for $service:ident: $($name:ident($request:ident) -> $response:ident: |$this:ident, $client:ident, $ask:ident| $work:expr;)*) => {
        #[allow(refining_impl_trait, reason = "each answer is of the call's own message")]
        impl $trait for $service {
            $(fn $name(
                &self,
                context: RequestContext,
                request: ServiceRequest<'_, $messages::$request>,
            ) -> impl Future<Output = ServiceResult<$messages::$response>> + Send {
                let $client = Client::of(&context);
                let $ask = request.to_owned_message();
                let $this = Arc::clone(&self.0);
                async move {
                    let _ = (&$client, &$ask);
                    Response::ok($work.await.map_err(ConnectError::from)?)
                }
            })*
        }
    };
}

pub(crate) use methods;

methods! { pb::Accounts as pb for Accounts:
    instance(InstanceRequest) -> InstanceResponse: |this, client, ask| this.instance();
    sign_up(SignUpRequest) -> SignUpResponse: |this, client, ask| this.sign_up(&client, ask);
    sign_in(SignInRequest) -> SignInResponse: |this, client, ask| this.sign_in(&client, ask);
    sign_out(SignOutRequest) -> SignOutResponse: |this, client, ask| this.sign_out(&client);
    link(LinkRequest) -> LinkResponse: |this, client, ask| this.link(&ask);
    use_link(UseLinkRequest) -> UseLinkResponse: |this, client, ask| this.use_link(&client, ask);
    me(MeRequest) -> MeResponse: |this, client, ask| this.me(&client);
    change_password(ChangePasswordRequest) -> ChangePasswordResponse: |this, client, ask| this.change_password(&client, ask);
    change_email(ChangeEmailRequest) -> ChangeEmailResponse: |this, client, ask| this.change_email(&client, ask);
    sessions(SessionsRequest) -> SessionsResponse: |this, client, ask| this.sessions(&client);
    end_session(EndSessionRequest) -> EndSessionResponse: |this, client, ask| this.end_session(&client, &ask);
    overview(OverviewRequest) -> OverviewResponse: |this, client, ask| this.overview(&client);
    events(EventsRequest) -> EventsResponse: |this, client, ask| this.events(&client, &ask);
    people(PeopleRequest) -> PeopleResponse: |this, client, ask| this.people(&client, &ask);
    make_account(MakeAccountRequest) -> MakeAccountResponse: |this, client, ask| this.make_account(&client, ask);
    make_link(MakeLinkRequest) -> MakeLinkResponse: |this, client, ask| this.make_link(&client, &ask);
    set_admin(SetAdminRequest) -> SetAdminResponse: |this, client, ask| this.set_admin(&client, &ask);
    set_disabled(SetDisabledRequest) -> SetDisabledResponse: |this, client, ask| this.set_disabled(&client, &ask);
    set_sign_up(SetSignUpRequest) -> SetSignUpResponse: |this, client, ask| this.set_sign_up(&client, &ask);
}

#[cfg(test)]
mod tests {
    use super::place;

    #[test]
    fn a_place_is_an_address_or_an_ipv6_network() {
        assert_eq!(place("192.0.2.7"), "192.0.2.7");
        assert_eq!(place("::ffff:192.0.2.7"), "192.0.2.7");
        assert_eq!(place("2001:db8:1:2:3::4"), "2001:db8:1:2::/64");
        assert_eq!(place("2001:db8:1:2:ffff::"), place("2001:db8:1:2::1"));
        assert_eq!(place(""), "unknown");
    }
}
