//! Which names, passwords and display names an account may have.

/// The most characters of a name.
pub const MAX_NAME: usize = 39;
/// The fewest characters of a password.
pub const MIN_PASSWORD: usize = 12;
/// The most bytes of a password: only so that hashing one can't be made slow.
pub const MAX_PASSWORD: usize = 1024;
/// The most characters of a display name.
pub const MAX_DISPLAY_NAME: usize = 64;

/// The most characters of the line about someone.
pub const MAX_ABOUT: usize = 160;
/// The most characters of the title of a review.
pub const MAX_TITLE: usize = 200;
/// The most bytes of the message of a review.
pub const MAX_MESSAGE: usize = 65_536;
/// The most comments a review holds: its page shows them all.
pub const MAX_COMMENTS: i32 = 1000;
/// The most bytes of a repository's name, as on the Urd server.
const MAX_REPOSITORY: usize = 255;

/// The most bytes of the part of a repository's name after its owner's.
pub const MAX_REPOSITORY_NAME: usize = 64;

/// Names no account ever has: Urd's server and the forge act under them.
const NEVER: [&str; 4] = ["forge", "root", "urd", "urdd"];

/// Whether `name` can be the name of an account: 1 to 39 lowercase letters, digits, `.`, `_`
/// and `-`, starting and ending with a letter or a digit. It is a user of Urd's tokens, and
/// part of addresses and files.
pub fn is_name(name: &str) -> bool {
    let edge = |c: Option<&u8>| c.is_some_and(|c| c.is_ascii_lowercase() || c.is_ascii_digit());
    let bytes = name.as_bytes();
    bytes.len() <= MAX_NAME
        && edge(bytes.first())
        && edge(bytes.last())
        && bytes
            .iter()
            .all(|c| edge(Some(c)) || matches!(c, b'.' | b'_' | b'-'))
}

/// Whether `name` is one no account ever has.
pub fn is_never_given(name: &str) -> bool {
    NEVER.contains(&name)
}

/// Whether `password` can be one. Its length is the only rule: others make passwords worse.
pub fn is_password(password: &str) -> bool {
    password.len() <= MAX_PASSWORD && password.chars().count() >= MIN_PASSWORD
}

/// The most bytes of an email address, as mail itself has it.
const MAX_EMAIL: usize = 254;

/// `email` as an address, without the spaces around it; `None` if it can't be one. Only its
/// form: whether a mailbox is there is for a message to say.
pub fn email(email: &str) -> Option<&str> {
    let email = email.trim();
    let (mailbox, domain) = email.rsplit_once('@')?;
    let is_mailbox = (1..=64).contains(&mailbox.len())
        && !mailbox.starts_with('.')
        && !mailbox.ends_with('.')
        && !mailbox.contains("..")
        && mailbox
            .bytes()
            .all(|c| c.is_ascii_alphanumeric() || b".!#$%&'*+/=?^_`{|}~-".contains(&c));
    let is_domain = domain.split('.').all(|label| {
        (1..=63).contains(&label.len())
            && !label.starts_with('-')
            && !label.ends_with('-')
            && label
                .bytes()
                .all(|c| c.is_ascii_alphanumeric() || c == b'-')
    });
    (email.len() <= MAX_EMAIL && is_mailbox && is_domain).then_some(email)
}

/// `name` as a display name, without the spaces around it; `None` if it can't be one. A
/// character that changes the direction of text or doesn't show could pass one person for
/// another.
pub fn display_name(name: &str) -> Option<&str> {
    line(name, MAX_DISPLAY_NAME)
}

/// `about` as the line about someone, by the same rule; `None` if it can't be one.
pub fn about(about: &str) -> Option<&str> {
    line(about, MAX_ABOUT)
}

/// `title` as the title of a review, by the same rule; `None` if it can't be one, or is empty.
pub fn title(title: &str) -> Option<&str> {
    line(title, MAX_TITLE).filter(|title| !title.is_empty())
}

/// Whether `name` can be the name of a repository. The Urd server says more; this keeps out
/// what could be no name at all.
pub fn is_repository(name: &str) -> bool {
    name.len() <= MAX_REPOSITORY
        && name.split('/').all(|part| {
            part.starts_with(|c: char| c.is_ascii_lowercase() || c.is_ascii_digit())
                && part.bytes().all(|c| {
                    c.is_ascii_lowercase() || c.is_ascii_digit() || matches!(c, b'.' | b'_' | b'-')
                })
        })
}

/// Whether `name` can be the part after its owner's of the name of a repository made here: as
/// that of an account, and a little longer.
pub fn is_repository_name(name: &str) -> bool {
    let ends = name.ends_with(|c: char| c.is_ascii_lowercase() || c.is_ascii_digit());
    name.len() <= MAX_REPOSITORY_NAME && !name.contains('/') && ends && is_repository(name)
}

fn line(name: &str, most: usize) -> Option<&str> {
    let name = name.trim();
    let hidden = |c: char| {
        c.is_control()
            || matches!(c, '\u{ad}' | '\u{61c}' | '\u{180e}' | '\u{200b}'..='\u{200f}'
                | '\u{2028}'..='\u{202e}' | '\u{2060}'..='\u{206f}' | '\u{feff}' | '\u{fff9}'..='\u{fffb}'
                | '\u{e0000}'..='\u{e007f}')
    };
    (name.chars().count() <= most && !name.chars().any(hidden)).then_some(name)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn names() {
        for name in ["a", "7", "alice", "a.b_c-d", &"a".repeat(MAX_NAME)] {
            assert!(is_name(name), "{name}");
        }
        for name in [
            "",
            "Alice",
            "-a",
            "a-",
            ".a",
            "a.",
            "_",
            "a b",
            "a/b",
            "é",
            "a\n",
            &"a".repeat(MAX_NAME + 1),
        ] {
            assert!(!is_name(name), "{name}");
        }
        assert!(NEVER.iter().all(|name| is_name(name)));
    }

    #[test]
    fn passwords() {
        assert!(is_password("twelve chars"));
        assert!(is_password("éééééééééééé"));
        assert!(!is_password("eleven char"));
        assert!(!is_password(&"a".repeat(MAX_PASSWORD + 1)));
    }

    #[test]
    fn repositories() {
        for name in ["urd", "team/app", "a/b/c", "7.x"] {
            assert!(is_repository(name), "{name}");
        }
        for name in ["", "/a", "a/", "a//b", "../a", "A", "a b", &"a".repeat(256)] {
            assert!(!is_repository(name), "{name}");
        }
    }

    #[test]
    fn repository_names() {
        for name in ["a", "site.js", "a_b-c", &"a".repeat(64)] {
            assert!(is_repository_name(name), "{name}");
        }
        for name in ["", "a/b", "a.", ".a", "A", "a-", &"a".repeat(65)] {
            assert!(!is_repository_name(name), "{name}");
        }
    }

    #[test]
    fn emails() {
        assert_eq!(
            email(" Ada.L+forge@example.com "),
            Some("Ada.L+forge@example.com")
        );
        // On a network of one's own.
        assert_eq!(email("ada@localhost"), Some("ada@localhost"));
        for wrong in [
            "",
            "ada",
            "@example.com",
            "ada@",
            "a b@example.com",
            "a\nBcc: x@example.com",
            "a@b@example.com",
            "Ada <ada@example.com>",
            "ada@example..com",
            "ada@-example.com",
            ".ada@example.com",
            &format!("{}@example.com", "a".repeat(65)),
        ] {
            assert_eq!(email(wrong), None, "{wrong:?}");
        }
    }

    #[test]
    fn display_names() {
        assert_eq!(display_name("  Zoé Ünal "), Some("Zoé Ünal"));
        assert_eq!(display_name(""), Some(""));
        assert_eq!(
            display_name(&"é".repeat(MAX_DISPLAY_NAME)).map(str::len),
            Some(128)
        );
        for name in [
            "a\u{202e}b",
            "a\u{200b}",
            "a\nb",
            &"a".repeat(MAX_DISPLAY_NAME + 1),
        ] {
            assert_eq!(display_name(name), None, "{name:?}");
        }
    }
}
