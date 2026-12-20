//! "Search in files": every text file under a folder, with the old panel's limits.

use std::path::Path;

use notemode_core::encoding::TextEncoding;
use notemode_core::search::{LineMatch, Matcher};
use serde::Serialize;

use crate::fs_list::SKIPPED_DIRS;

pub const MAX_FILES: usize = 5000;
pub const MAX_FILE_BYTES: u64 = 1024 * 1024;
pub const MAX_MATCHES_PER_FILE: usize = 1000;
pub const MAX_MATCHES: usize = 10_000;

const BINARY_EXTENSIONS: &[&str] = &[
    "exe", "dll", "pdb", "obj", "bin", "zip", "tar", "gz", "7z", "png", "jpg", "jpeg", "gif", "bmp", "ico", "svg", "mp3", "mp4",
    "avi", "mov", "wav", "pdf", "doc", "docx", "xls", "xlsx", "nupkg", "snk", "pfx", "woff", "woff2", "ttf", "eot", "so",
    "dylib", "class", "jar", "webp", "rlib", "lib", "a",
];

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FileMatches {
    pub path: String,
    /// Path relative to the searched folder, for display.
    pub name: String,
    pub matches: Vec<LineMatch>,
}

#[derive(Debug, Clone, Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct SearchOutcome {
    pub files: Vec<FileMatches>,
    pub total_matches: usize,
    pub files_scanned: usize,
    /// A limit was hit (files scanned or matches), so the results are partial.
    pub truncated: bool,
    pub cancelled: bool,
}

/// Searches `root`. `cancelled` is polled between files; a newer search makes it return true.
pub fn search_folder(root: &Path, matcher: &Matcher, cancelled: &dyn Fn() -> bool) -> SearchOutcome {
    let mut out = SearchOutcome::default();
    let mut stack = vec![root.to_path_buf()];
    while let Some(dir) = stack.pop() {
        let Ok(entries) = std::fs::read_dir(&dir) else { continue };
        let mut entries: Vec<_> = entries.flatten().collect();
        entries.sort_by_key(|e| e.file_name());
        let mut subdirs = Vec::new();
        for entry in entries {
            if cancelled() {
                out.cancelled = true;
                return out;
            }
            let Ok(ft) = entry.file_type() else { continue };
            let name = entry.file_name().to_string_lossy().into_owned();
            if ft.is_dir() {
                if !SKIPPED_DIRS.contains(&name.as_str()) {
                    subdirs.push(entry.path());
                }
                continue;
            }
            if !ft.is_file() {
                continue; // symlinks are not followed: no loops
            }
            if out.files_scanned >= MAX_FILES {
                out.truncated = true;
                return out;
            }
            out.files_scanned += 1;
            let path = entry.path();
            let ext = path.extension().map(|e| e.to_string_lossy().to_lowercase()).unwrap_or_default();
            if BINARY_EXTENSIONS.contains(&ext.as_str()) {
                continue;
            }
            if entry.metadata().map(|m| m.len() > MAX_FILE_BYTES).unwrap_or(true) {
                continue;
            }
            let Ok(bytes) = std::fs::read(&path) else { continue };
            let (enc, _) = TextEncoding::detect(&bytes);
            let utf16 = matches!(enc, TextEncoding::Utf16Le | TextEncoding::Utf16Be | TextEncoding::Utf32Le);
            if !utf16 && bytes.iter().take(8000).any(|&b| b == 0) {
                continue; // binary
            }
            let (text, _) = TextEncoding::decode(&bytes);
            let room = (MAX_MATCHES - out.total_matches).min(MAX_MATCHES_PER_FILE);
            let matches = matcher.find_all(&text, room);
            if matches.is_empty() {
                continue;
            }
            out.total_matches += matches.len();
            let display = path.strip_prefix(root).unwrap_or(&path).to_string_lossy().into_owned();
            out.files.push(FileMatches { path: path.to_string_lossy().into_owned(), name: display, matches });
            if out.total_matches >= MAX_MATCHES {
                out.truncated = true;
                return out;
            }
        }
        // Depth-first, in name order.
        subdirs.reverse();
        stack.extend(subdirs);
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn searches_text_files_and_skips_binaries_and_build_dirs() {
        let d = tempfile::tempdir().unwrap();
        std::fs::write(d.path().join("a.txt"), "hello needle\nneedle again").unwrap();
        std::fs::write(d.path().join("img.png"), "needle").unwrap();
        std::fs::write(d.path().join("blob.dat"), b"needle\0\0").unwrap();
        std::fs::write(d.path().join("wide.txt"), TextEncoding::Utf16Le.encode("a needle").unwrap()).unwrap();
        std::fs::create_dir_all(d.path().join("node_modules")).unwrap();
        std::fs::write(d.path().join("node_modules/x.js"), "needle").unwrap();
        std::fs::create_dir_all(d.path().join("sub")).unwrap();
        std::fs::write(d.path().join("sub/b.md"), "Needle").unwrap();

        let m = Matcher::new("needle", false, false).unwrap();
        let r = search_folder(d.path(), &m, &|| false);
        let mut names: Vec<_> = r.files.iter().map(|f| f.name.replace('\\', "/")).collect();
        names.sort();
        assert_eq!(names, vec!["a.txt", "sub/b.md", "wide.txt"]);
        assert_eq!(r.total_matches, 4);
        assert!(!r.cancelled && !r.truncated);
    }

    #[test]
    fn stops_when_cancelled() {
        let d = tempfile::tempdir().unwrap();
        std::fs::write(d.path().join("a.txt"), "x").unwrap();
        let m = Matcher::new("x", false, false).unwrap();
        assert!(search_folder(d.path(), &m, &|| true).cancelled);
    }
}
