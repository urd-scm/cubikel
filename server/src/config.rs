//! The configuration of the backend: a TOML file.
//!
//! ```toml
//! listen = "127.0.0.1:7800"
//! database = "postgres://forge@localhost/forge"   # or database_file, which holds it
//! sign_up = "admins"                              # optional: then no admin can change it
//! reserved_names = ["cedric"]                     # optional: given by an admin only
//!
//! [urd]                                           # optional: without it, no reviews
//! server = "https://urd.example"
//! token_file = "urd.token"                        # or token; none for a server that asks none
//! mint_token_file = "mint.token"                  # or mint_token; without it, no one lands
//! create_token_file = "create.token"              # or create_token; without it, none is made
//! repositories = ["urd"]                          # those made elsewhere that the web part shows
//! ```
//!
//! A repository may have another name on the forge than on the server:
//! `{ name = "team/app", server_name = "app" }`, as the configuration of the web part says too.
//!
//! The token needs to read these repositories, and nothing more. The mint token makes the forge
//! able to act for a person who approves or lands: `urdd token mint --user forge --op mint --ttl 90d`,
//! with a `--repo` for each repository. It gives no more than each person may do by themselves,
//! as `urdd user grant` says.
//!
//! The create token lets people make repositories on the forge. It makes them, and does in them
//! what the forge does for their owners, and nothing in any other:
//! `urdd token mint --user forge --op create --op read --op users --op mint --op manage
//! --repo +created --ttl 90d`.
//!
//! A key the backend does not know is an error: a mistyped one must not leave the forge
//! running without what it says.

use std::net::SocketAddr;
use std::path::{Path, PathBuf};

use serde::Deserialize;

use crate::rules;

/// Who makes accounts.
#[derive(Clone, Copy, Debug, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum SignUp {
    /// Anyone, by themselves.
    Anyone,
    /// Admins only.
    Admins,
}

/// A repository the forge shows.
#[derive(Clone, Debug, Deserialize, PartialEq, Eq)]
#[serde(from = "RepositoryKeys")]
pub struct Repository {
    /// Its name on the forge.
    pub name: String,
    /// Its name on the server, most often the same.
    pub server_name: String,
}

/// How the file says a repository: its name, or both its names.
#[derive(Deserialize)]
#[serde(untagged)]
enum RepositoryKeys {
    Name(String),
    Names(RepositoryNames),
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct RepositoryNames {
    name: String,
    server_name: String,
}

impl From<RepositoryKeys> for Repository {
    fn from(keys: RepositoryKeys) -> Self {
        match keys {
            RepositoryKeys::Name(name) => Self {
                server_name: name.clone(),
                name,
            },
            RepositoryKeys::Names(RepositoryNames { name, server_name }) => {
                Self { name, server_name }
            }
        }
    }
}

/// The Urd server the forge is of.
#[derive(Clone)]
pub struct UrdConfig {
    /// Its URL, without a slash at the end.
    pub server: String,
    /// The token it is read with.
    pub token: Option<String>,
    /// The token that asks for tokens of people; without it, the forge can't act for them.
    pub mint_token: Option<String>,
    /// The token repositories are made with, and looked after; without it, none is made here.
    pub create_token: Option<String>,
    /// The repositories made elsewhere that the forge shows.
    pub repositories: Vec<Repository>,
}

impl std::fmt::Debug for UrdConfig {
    // Without the tokens, which must not reach a log.
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("UrdConfig")
            .field("server", &self.server)
            .field("repositories", &self.repositories)
            .finish_non_exhaustive()
    }
}

/// The configuration.
#[derive(Clone, Debug)]
pub struct Config {
    /// The address the services are served on.
    pub listen: SocketAddr,
    /// The URL of the database.
    pub database: String,
    /// Who makes accounts, if the configuration says it.
    pub sign_up: Option<SignUp>,
    /// Names no one takes by signing up.
    pub reserved_names: Vec<String>,
    /// The Urd server; none for a forge without reviews.
    pub urd: Option<UrdConfig>,
}

/// Why a configuration can't be used.
#[derive(Debug, thiserror::Error)]
pub enum ConfigError {
    /// A file can't be read.
    #[error("cannot read {}: {why}", path.display())]
    Read {
        /// The file.
        path: PathBuf,
        /// Why.
        why: std::io::Error,
    },
    /// The file isn't a configuration.
    #[error("{0}")]
    Invalid(String),
}

/// What the file holds, by its keys.
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Keys {
    listen: SocketAddr,
    #[serde(default)]
    listen_beyond_this_machine: bool,
    database: Option<String>,
    database_file: Option<PathBuf>,
    sign_up: Option<SignUp>,
    #[serde(default)]
    reserved_names: Vec<String>,
    urd: Option<UrdKeys>,
}

/// What its table `urd` holds.
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct UrdKeys {
    server: String,
    token: Option<String>,
    token_file: Option<PathBuf>,
    mint_token: Option<String>,
    mint_token_file: Option<PathBuf>,
    create_token: Option<String>,
    create_token_file: Option<PathBuf>,
    repositories: Vec<Repository>,
}

impl UrdKeys {
    fn read(
        self,
        read_file: impl Fn(&Path) -> Result<String, ConfigError>,
    ) -> Result<UrdConfig, ConfigError> {
        let invalid = |why: &str| ConfigError::Invalid(why.to_owned());
        let one = |name: &str, token: Option<String>, file: Option<PathBuf>| {
            let token = match (token, file) {
                (Some(_), Some(_)) => {
                    return Err(invalid(&format!(
                        "give `urd.{name}` or `urd.{name}_file`, not both"
                    )));
                }
                (None, Some(path)) => Some(read_file(&path)?.trim().to_owned()),
                (token, None) => token,
            };
            if token.as_deref() == Some("") {
                return Err(invalid(&format!("`urd.{name}` is empty")));
            }
            Ok(token)
        };
        let token = one("token", self.token, self.token_file)?;
        let mint_token = one("mint_token", self.mint_token, self.mint_token_file)?;
        let create_token = one("create_token", self.create_token, self.create_token_file)?;
        if !self.server.starts_with("http://") && !self.server.starts_with("https://") {
            return Err(invalid("`urd.server` must be an http or https URL"));
        }
        let wrong = self
            .repositories
            .iter()
            .flat_map(|r| [&r.name, &r.server_name])
            .find(|name| !rules::is_repository(name));
        if let Some(name) = wrong {
            return Err(invalid(&format!(
                "{name:?} can't be the name of a repository"
            )));
        }
        Ok(UrdConfig {
            server: self.server.trim_end_matches('/').to_owned(),
            token,
            mint_token,
            create_token,
            repositories: self.repositories,
        })
    }
}

fn read(path: &Path) -> Result<String, ConfigError> {
    std::fs::read_to_string(path).map_err(|why| ConfigError::Read {
        path: path.to_path_buf(),
        why,
    })
}

impl Config {
    /// Reads the file at `path`. A path in it is taken from the folder of the file.
    ///
    /// # Errors
    ///
    /// If a file can't be read, or isn't a configuration.
    pub fn load(path: &Path) -> Result<Self, ConfigError> {
        let folder = path.parent().unwrap_or(Path::new(""));
        Self::parse(&read(path)?, |file| read(&folder.join(file)))
    }

    /// Reads a configuration from its text. `read_file` gives the text of a file it names.
    ///
    /// # Errors
    ///
    /// If it isn't a configuration, or if `read_file` fails.
    pub fn parse(
        text: &str,
        read_file: impl Fn(&Path) -> Result<String, ConfigError>,
    ) -> Result<Self, ConfigError> {
        let invalid = |why: &str| ConfigError::Invalid(why.to_owned());
        let file: Keys =
            toml::from_str(text).map_err(|why| ConfigError::Invalid(why.to_string()))?;
        if !file.listen.ip().is_loopback() && !file.listen_beyond_this_machine {
            return Err(invalid(
                "`listen` is not an address of this machine only. The web part alone should \
                 reach the backend: if the network makes sure of it, set \
                 `listen_beyond_this_machine = true`",
            ));
        }
        let database = match (file.database, file.database_file) {
            (Some(url), None) => url,
            (None, Some(path)) => read_file(&path)?.trim().to_owned(),
            _ => return Err(invalid("give `database` or `database_file`, one of them")),
        };
        Ok(Self {
            listen: file.listen,
            database,
            sign_up: file.sign_up,
            reserved_names: file.reserved_names,
            urd: file.urd.map(|urd| urd.read(&read_file)).transpose()?,
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn parse(text: &str) -> Result<Config, ConfigError> {
        Config::parse(text, |_| Ok("postgres://from-a-file\n".into()))
    }

    #[test]
    fn a_configuration_is_read() {
        let config = parse(
            "listen = '127.0.0.1:1'\ndatabase = 'postgres://x'\nsign_up = 'admins'\nreserved_names = ['a']",
        )
        .unwrap();
        assert_eq!(config.sign_up, Some(SignUp::Admins));
        assert_eq!(config.database, "postgres://x");
        assert_eq!(config.reserved_names, ["a"]);
        let config = parse("listen = '[::1]:1'\ndatabase_file = 'x'").unwrap();
        assert_eq!(config.database, "postgres://from-a-file");
        assert_eq!(config.sign_up, None);
        assert!(config.urd.is_none());
        let config = parse(
            "listen = '[::1]:1'\ndatabase = 'x'\n[urd]\nserver = 'https://u/'\ntoken_file = 't'\nmint_token_file = 'm'\ncreate_token_file = 'c'\nrepositories = ['a', { name = 'team/app', server_name = 'app' }]",
        )
        .unwrap();
        // Before the token is taken out, as a log would show it.
        assert!(!format!("{config:?}").contains("from-a-file"));
        let urd = config.urd.unwrap();
        assert_eq!(urd.server, "https://u");
        assert_eq!(urd.token.as_deref(), Some("postgres://from-a-file"));
        assert_eq!(urd.mint_token.as_deref(), Some("postgres://from-a-file"));
        assert_eq!(urd.create_token.as_deref(), Some("postgres://from-a-file"));
        let names = urd.repositories.iter().map(|r| (&*r.name, &*r.server_name));
        assert_eq!(names.collect::<Vec<_>>(), [("a", "a"), ("team/app", "app")]);
    }

    #[test]
    fn a_wrong_urd_server_is_refused() {
        for urd in [
            "server = 'https://u'",
            "server = 'u'\nrepositories = []",
            "server = 'https://u'\nrepositories = ['../a']",
            "server = 'https://u'\nrepositories = [{ name = 'a', server_name = '../a' }]",
            "server = 'https://u'\nrepositories = [{ name = 'a', server = 'b' }]",
            "server = 'https://u'\nrepositories = []\ntoken = ''",
            "server = 'https://u'\nrepositories = []\ntoken = 'a'\ntoken_file = 'b'",
            "server = 'https://u'\nrepositories = []\nmint_token = ''",
            "server = 'https://u'\nrepositories = []\nmint_token = 'a'\nmint_token_file = 'b'",
            "server = 'https://u'\nrepositories = []\nop = 'write'",
        ] {
            let text = format!("listen = '127.0.0.1:1'\ndatabase = 'x'\n[urd]\n{urd}");
            assert!(parse(&text).is_err(), "{urd}");
        }
    }

    #[test]
    fn a_wrong_configuration_is_refused() {
        for text in [
            "listen = '127.0.0.1:1'",
            "listen = '127.0.0.1:1'\ndatabase = 'x'\ndatabase_file = 'y'",
            "listen = '127.0.0.1:1'\ndatabase = 'x'\nsignup = 'admins'",
            "listen = '127.0.0.1:1'\ndatabase = 'x'\nsign_up = 'nobody'",
            "listen = '0.0.0.0:1'\ndatabase = 'x'",
        ] {
            assert!(parse(text).is_err(), "{text}");
        }
        assert!(
            parse("listen = '0.0.0.0:1'\nlisten_beyond_this_machine = true\ndatabase = 'x'")
                .is_ok()
        );
    }
}
