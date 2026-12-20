//! The data folder: `~/.notemode`, or `NOTEMODE_HOME` when set (tests, previews). The same folder
//! the .NET app used, so an upgrade keeps every tab, note and unsaved edit.

use std::path::{Path, PathBuf};

#[derive(Debug, Clone)]
pub struct AppPaths {
    pub root: PathBuf,
}

impl AppPaths {
    pub fn resolve() -> Self {
        if let Ok(p) = std::env::var("NOTEMODE_HOME") {
            if !p.trim().is_empty() {
                return Self { root: PathBuf::from(p) };
            }
        }
        let home = std::env::var_os("USERPROFILE")
            .or_else(|| std::env::var_os("HOME"))
            .map(PathBuf::from)
            .unwrap_or_else(|| PathBuf::from("."));
        Self { root: home.join(".notemode") }
    }

    pub fn at(root: impl Into<PathBuf>) -> Self {
        Self { root: root.into() }
    }

    pub fn state_file(&self) -> PathBuf {
        self.root.join("state.json")
    }
    pub fn notes_file(&self) -> PathBuf {
        self.root.join("notes.json")
    }
    pub fn cache_dir(&self) -> PathBuf {
        self.root.join("cache")
    }
    pub fn cache_file(&self, tab_id: &str) -> PathBuf {
        self.cache_dir().join(format!("{tab_id}.cache"))
    }
    pub fn error_log(&self) -> PathBuf {
        self.root.join("error.log")
    }

    pub fn ensure(&self) -> std::io::Result<()> {
        std::fs::create_dir_all(self.cache_dir())
    }
}

/// Writes through a uniquely named temporary sibling and a rename, so a crash mid-write leaves the
/// old file or the new one, never a truncated one. Unique per call: two writes can race (the cache
/// timer and an explicit save).
pub fn write_atomic(path: &Path, bytes: &[u8]) -> std::io::Result<()> {
    if let Some(dir) = path.parent() {
        std::fs::create_dir_all(dir)?;
    }
    let name = path.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
    let tmp = path.with_file_name(format!("{name}.{}.tmp", uuid::Uuid::new_v4().simple()));
    let result = (|| {
        use std::io::Write;
        let mut f = std::fs::File::create(&tmp)?;
        f.write_all(bytes)?;
        f.sync_all()?;
        drop(f);
        std::fs::rename(&tmp, path)
    })();
    if result.is_err() {
        let _ = std::fs::remove_file(&tmp);
    }
    result
}
