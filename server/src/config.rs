//! The configuration of the backend: a TOML file.
//!
//! ```toml
//! listen = "127.0.0.1:7800"
//! database = "postgres://forge@localhost/forge"   # or database_file, which holds it
//! sign_up = "admins"                              # optional: then no admin can change it
//! reserved_names = ["cedric"]                     # optional: given by an admin only
//! ```
//!
//! A key the backend does not know is an error: a mistyped one must not leave the forge
//! running without what it says.

use std::net::SocketAddr;
use std::path::{Path, PathBuf};

use serde::Deserialize;

/// Who makes accounts.
#[derive(Clone, Copy, Debug, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum SignUp {
    /// Anyone, by themselves.
    Anyone,
    /// Admins only.
    Admins,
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
        read_file: impl FnOnce(&Path) -> Result<String, ConfigError>,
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
