//! Which names, passwords and display names an account may have.

/// The most characters of a name.
pub const MAX_NAME: usize = 39;
/// The fewest characters of a password.
pub const MIN_PASSWORD: usize = 12;
/// The most bytes of a password: only so that hashing one can't be made slow.
pub const MAX_PASSWORD: usize = 1024;
/// The most characters of a display name.
pub const MAX_DISPLAY_NAME: usize = 64;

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

/// `name` as a display name, without the spaces around it; `None` if it can't be one. A
/// character that changes the direction of text or doesn't show could pass one person for
/// another.
pub fn display_name(name: &str) -> Option<&str> {
    let name = name.trim();
    let hidden = |c: char| {
        c.is_control()
            || matches!(c, '\u{ad}' | '\u{61c}' | '\u{180e}' | '\u{200b}'..='\u{200f}'
                | '\u{2028}'..='\u{202e}' | '\u{2060}'..='\u{206f}' | '\u{feff}' | '\u{fff9}'..='\u{fffb}'
                | '\u{e0000}'..='\u{e007f}')
    };
    (name.chars().count() <= MAX_DISPLAY_NAME && !name.chars().any(hidden)).then_some(name)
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
