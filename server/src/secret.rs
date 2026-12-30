//! Passwords, and the tokens of sessions and links.

use argon2::Argon2;
use argon2::password_hash::phc::PasswordHash;
use argon2::password_hash::{PasswordHasher, PasswordVerifier};
use base64::Engine as _;
use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use sha2::{Digest as _, Sha256};
use tokio::sync::Semaphore;

/// Why a secret can't be made or checked: the machine gives no randomness, or a kept hash
/// isn't one.
#[derive(Debug, thiserror::Error)]
#[error("{0}")]
pub struct SecretError(String);

/// A token just made: what its holder is given, and what is kept.
pub struct Token {
    /// What its holder is given, once.
    pub text: String,
    /// What is kept.
    pub hash: Vec<u8>,
}

/// Makes a token of 256 random bits.
///
/// # Errors
///
/// If the machine gives no randomness.
pub fn token() -> Result<Token, SecretError> {
    let mut bytes = [0; 32];
    getrandom::fill(&mut bytes).map_err(|why| SecretError(why.to_string()))?;
    let text = URL_SAFE_NO_PAD.encode(bytes);
    let hash = hash_of(&text);
    Ok(Token { text, hash })
}

/// What is kept of the token `text`. A plain hash is enough: no one guesses 256 bits.
pub fn hash_of(text: &str) -> Vec<u8> {
    Sha256::digest(text.as_bytes()).to_vec()
}

/// Hashes and checks passwords with argon2id, a few at a time: each takes about 19 MiB and
/// tens of milliseconds, by design.
pub struct Passwords {
    at_once: Semaphore,
    /// The hash of a password no one has, checked for an account that isn't there, so that
    /// the time of an answer doesn't tell which names exist.
    decoy: String,
}

fn hash(password: &str) -> Result<String, SecretError> {
    Argon2::default()
        .hash_password(password.as_bytes())
        .map(|hash| hash.to_string())
        .map_err(|why| SecretError(why.to_string()))
}

impl Passwords {
    /// Passwords, `at_once` of them at most.
    ///
    /// # Errors
    ///
    /// If the machine gives no randomness.
    pub fn new(at_once: usize) -> Result<Self, SecretError> {
        Ok(Self {
            at_once: Semaphore::new(at_once),
            decoy: hash(&token()?.text)?,
        })
    }

    async fn run<T: Send + 'static>(
        &self,
        work: impl FnOnce() -> Result<T, SecretError> + Send + 'static,
    ) -> Result<T, SecretError> {
        let _turn = self
            .at_once
            .acquire()
            .await
            .map_err(|why| SecretError(why.to_string()))?;
        tokio::task::spawn_blocking(work)
            .await
            .map_err(|why| SecretError(why.to_string()))?
    }

    /// What is kept of `password`.
    ///
    /// # Errors
    ///
    /// If the machine gives no randomness.
    pub async fn hash(&self, password: &str) -> Result<String, SecretError> {
        let password = password.to_owned();
        self.run(move || hash(&password)).await
    }

    /// Whether `password` is the one `kept` was made from. As slow, and false, when nothing
    /// is kept.
    ///
    /// # Errors
    ///
    /// If `kept` isn't a hash of a password.
    pub async fn check(&self, password: &str, kept: Option<&str>) -> Result<bool, SecretError> {
        let password = password.to_owned();
        let there = kept.is_some();
        let kept = kept.unwrap_or(&self.decoy).to_owned();
        self.run(move || {
            let kept = PasswordHash::new(&kept).map_err(|why| SecretError(why.to_string()))?;
            let same = Argon2::default()
                .verify_password(password.as_bytes(), &kept)
                .is_ok();
            Ok(same && there)
        })
        .await
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn a_password_is_checked_against_what_is_kept() {
        let passwords = Passwords::new(2).unwrap();
        let kept = passwords.hash("correct horse").await.unwrap();
        assert!(
            kept.starts_with("$argon2id$v=19$m=19456,t=2,p=1$"),
            "{kept}"
        );
        assert!(passwords.check("correct horse", Some(&kept)).await.unwrap());
        assert!(!passwords.check("correct horsf", Some(&kept)).await.unwrap());
        assert!(!passwords.check("correct horse", None).await.unwrap());
        assert!(
            passwords
                .check("correct horse", Some("nonsense"))
                .await
                .is_err()
        );
        assert_ne!(kept, passwords.hash("correct horse").await.unwrap());
    }

    #[test]
    fn tokens_differ_and_are_found_by_their_hash() {
        let (a, b) = (token().unwrap(), token().unwrap());
        assert_ne!(a.text, b.text);
        assert_eq!(a.text.len(), 43);
        assert_eq!(hash_of(&a.text), a.hash);
    }
}
