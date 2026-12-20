//! Plain-text match finding for "Search in files", with the same rules as the tab search in the UI
//! (`src/lib/search.ts`): literal text, optional case sensitivity, whole words bounded by
//! non-alphanumeric characters. Columns and lengths are in UTF-16 code units, which is what the
//! editor uses for positions.

use regex::{Regex, RegexBuilder};
use serde::Serialize;

/// Longest preview kept per match line (characters), like the old search panel.
pub const PREVIEW_CHARS: usize = 200;

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct LineMatch {
    /// 1-based.
    pub line: usize,
    /// 0-based, UTF-16 units.
    pub column: usize,
    /// UTF-16 units.
    pub length: usize,
    pub before: String,
    pub matched: String,
    pub after: String,
}

pub struct Matcher {
    re: Regex,
    whole_word: bool,
}

impl Matcher {
    pub fn new(query: &str, case_sensitive: bool, whole_word: bool) -> Option<Self> {
        if query.is_empty() {
            return None;
        }
        let re = RegexBuilder::new(&regex::escape(query)).case_insensitive(!case_sensitive).build().ok()?;
        Some(Self { re, whole_word })
    }

    /// Every match in `text`, line by line, at most `limit`.
    pub fn find_all(&self, text: &str, limit: usize) -> Vec<LineMatch> {
        let mut out = Vec::new();
        for (index, raw) in text.split('\n').enumerate() {
            let line = raw.strip_suffix('\r').unwrap_or(raw);
            let mut start = 0;
            while start <= line.len() {
                let Some(m) = self.re.find_at(line, start) else { break };
                if m.start() == m.end() {
                    break;
                }
                if !self.whole_word || is_word_bounded(line, m.start(), m.end()) {
                    out.push(make_match(index + 1, line, m.start(), m.end()));
                    if out.len() >= limit {
                        return out;
                    }
                    start = m.end();
                } else {
                    // Retry one character further on, so "cat" in "concat cat" still finds the second.
                    start = m.start() + line[m.start()..].chars().next().map_or(1, char::len_utf8);
                }
            }
        }
        out
    }
}

fn is_word_bounded(line: &str, start: usize, end: usize) -> bool {
    let before_ok = line[..start].chars().next_back().is_none_or(|c| !c.is_alphanumeric());
    let after_ok = line[end..].chars().next().is_none_or(|c| !c.is_alphanumeric());
    before_ok && after_ok
}

fn utf16_len(s: &str) -> usize {
    s.chars().map(char::len_utf16).sum()
}

fn make_match(line_no: usize, line: &str, start: usize, end: usize) -> LineMatch {
    // The preview is the first PREVIEW_CHARS characters of the line, split around the match.
    let preview_end = line.char_indices().nth(PREVIEW_CHARS).map_or(line.len(), |(i, _)| i);
    let p_start = start.min(preview_end);
    let p_end = end.min(preview_end);
    LineMatch {
        line: line_no,
        column: utf16_len(&line[..start]),
        length: utf16_len(&line[start..end]),
        before: line[..p_start].to_string(),
        matched: line[p_start..p_end].to_string(),
        after: line[p_end..preview_end].to_string(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn finds_case_insensitive_by_default() {
        let m = Matcher::new("foo", false, false).unwrap();
        let r = m.find_all("Foo bar\r\nxx foo FOO", 100);
        assert_eq!(r.len(), 3);
        assert_eq!((r[0].line, r[0].column), (1, 0));
        assert_eq!((r[1].line, r[1].column), (2, 3));
        assert_eq!(r[2].matched, "FOO");
        assert_eq!(r[1].after, " FOO", "trailing CR is not part of the line");
    }

    #[test]
    fn case_sensitive_and_whole_word() {
        let m = Matcher::new("cat", true, true).unwrap();
        let r = m.find_all("concat cat Cat cat_x cat", 100);
        let cols: Vec<_> = r.iter().map(|x| x.column).collect();
        assert_eq!(cols, vec![7, 15, 21], "underscore is a boundary, as in the old app");
    }

    #[test]
    fn regex_characters_are_literal() {
        let m = Matcher::new("a.b(", false, false).unwrap();
        assert_eq!(m.find_all("axb( a.b(", 10).len(), 1);
    }

    #[test]
    fn columns_are_utf16_units() {
        let m = Matcher::new("x", false, false).unwrap();
        let r = m.find_all("😀é x", 10);
        assert_eq!(r[0].column, 4); // 😀 = 2 units, é = 1, space = 1
    }

    #[test]
    fn respects_limit_and_empty_query() {
        assert!(Matcher::new("", false, false).is_none());
        let m = Matcher::new("a", false, false).unwrap();
        assert_eq!(m.find_all("aaaa\naaaa", 5).len(), 5);
    }

    #[test]
    fn long_lines_are_trimmed_in_preview() {
        let line = format!("{}needle", "x".repeat(250));
        let m = Matcher::new("needle", false, false).unwrap();
        let r = m.find_all(&line, 10);
        assert_eq!(r[0].column, 250);
        assert_eq!(r[0].before.chars().count(), 200);
        assert_eq!(r[0].matched, "");
    }
}
