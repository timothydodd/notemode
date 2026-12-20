//! Folder listing for the Explorer panel.

use std::path::Path;

use serde::Serialize;

/// Folders the Explorer and folder search skip (build output, VCS metadata, dependencies).
pub const SKIPPED_DIRS: &[&str] = &["node_modules", "bin", "obj", ".git", ".vs", ".svn", ".hg", "target"];

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct DirEntry {
    pub name: String,
    pub path: String,
    pub is_dir: bool,
}

/// Subfolders first, then files, each sorted case-insensitively. Hidden (dot) folders and
/// [`SKIPPED_DIRS`] are left out; dot files are shown.
pub fn list_dir(path: &Path) -> std::io::Result<Vec<DirEntry>> {
    let mut dirs = Vec::new();
    let mut files = Vec::new();
    for entry in std::fs::read_dir(path)?.flatten() {
        let name = entry.file_name().to_string_lossy().into_owned();
        // Follows symlinks, so a linked folder shows as a folder.
        let is_dir = entry.path().is_dir();
        let item = DirEntry { path: entry.path().to_string_lossy().into_owned(), name, is_dir };
        if is_dir {
            if !item.name.starts_with('.') && !SKIPPED_DIRS.contains(&item.name.as_str()) {
                dirs.push(item);
            }
        } else {
            files.push(item);
        }
    }
    let key = |e: &DirEntry| e.name.to_lowercase();
    dirs.sort_by_key(key);
    files.sort_by_key(key);
    dirs.extend(files);
    Ok(dirs)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn lists_folders_first_and_skips_noise() {
        let d = tempfile::tempdir().unwrap();
        for f in ["b.txt", "A.txt", ".env"] {
            std::fs::write(d.path().join(f), "").unwrap();
        }
        for f in ["zeta", "Alpha", ".git", "node_modules"] {
            std::fs::create_dir(d.path().join(f)).unwrap();
        }
        let names: Vec<_> = list_dir(d.path()).unwrap().into_iter().map(|e| e.name).collect();
        assert_eq!(names, vec!["Alpha", "zeta", ".env", "A.txt", "b.txt"]);
    }
}
