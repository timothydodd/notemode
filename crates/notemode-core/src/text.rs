//! Line endings. The editor (CodeMirror) works with `\n` only, so text is normalized on the way in
//! and the file's own line ending is put back on save. Without this a CRLF file would be saved as LF.

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum LineEnding {
    #[serde(rename = "CRLF")]
    CrLf,
    #[serde(rename = "LF")]
    Lf,
    #[serde(rename = "CR")]
    Cr,
}

impl LineEnding {
    pub fn as_str(self) -> &'static str {
        match self {
            LineEnding::CrLf => "\r\n",
            LineEnding::Lf => "\n",
            LineEnding::Cr => "\r",
        }
    }

    /// The platform's convention, used for new files (the old editor did the same).
    pub fn platform_default() -> Self {
        if cfg!(windows) {
            LineEnding::CrLf
        } else {
            LineEnding::Lf
        }
    }

    /// The most common line ending in `text`; `None` when there are no line breaks.
    pub fn detect(text: &str) -> Option<Self> {
        let (mut crlf, mut lf, mut cr) = (0usize, 0usize, 0usize);
        let bytes = text.as_bytes();
        let mut i = 0;
        while i < bytes.len() {
            match bytes[i] {
                b'\r' if bytes.get(i + 1) == Some(&b'\n') => {
                    crlf += 1;
                    i += 1;
                }
                b'\r' => cr += 1,
                b'\n' => lf += 1,
                _ => {}
            }
            i += 1;
        }
        if crlf + lf + cr == 0 {
            None
        } else if crlf >= lf && crlf >= cr {
            Some(LineEnding::CrLf)
        } else if lf >= cr {
            Some(LineEnding::Lf)
        } else {
            Some(LineEnding::Cr)
        }
    }
}

/// `\r\n` and lone `\r` become `\n`.
pub fn normalize(text: &str) -> String {
    if !text.contains('\r') {
        return text.to_string();
    }
    text.replace("\r\n", "\n").replace('\r', "\n")
}

/// `\n` becomes `eol`. The input is expected to be normalized.
pub fn apply_line_ending(text: &str, eol: LineEnding) -> String {
    match eol {
        LineEnding::Lf => text.to_string(),
        other => text.replace('\n', other.as_str()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn detects_dominant_ending() {
        assert_eq!(LineEnding::detect("a\r\nb\r\nc\n"), Some(LineEnding::CrLf));
        assert_eq!(LineEnding::detect("a\nb\nc\r\n"), Some(LineEnding::Lf));
        assert_eq!(LineEnding::detect("a\rb"), Some(LineEnding::Cr));
        assert_eq!(LineEnding::detect("abc"), None);
    }

    #[test]
    fn normalize_and_restore_round_trip() {
        let original = "one\r\ntwo\r\n\r\nthree";
        let n = normalize(original);
        assert_eq!(n, "one\ntwo\n\nthree");
        assert_eq!(apply_line_ending(&n, LineEnding::CrLf), original);
        assert_eq!(normalize("a\rb\r\nc"), "a\nb\nc");
    }
}
