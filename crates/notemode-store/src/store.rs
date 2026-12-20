//! `state.json`, `notes.json`, the per-tab content cache and the crash log.
//!
//! The cache (`cache/<tabId>.cache`) holds a note's text and any unsaved edits of a file tab. It is
//! what lets the session survive a restart, so reads never fail loudly and writes are atomic.

use std::sync::Mutex;

use notemode_core::models::{AppState, NotesIndex};
use notemode_core::text::normalize;

use crate::paths::{write_atomic, AppPaths};

pub struct Store {
    pub paths: AppPaths,
    /// Serializes read-modify-write of notes.json.
    notes: Mutex<()>,
}

impl Store {
    pub fn new(paths: AppPaths) -> Self {
        let _ = paths.ensure();
        Self { paths, notes: Mutex::new(()) }
    }

    // --- state.json ---

    /// The saved session, or defaults when the file is missing or unreadable (as before).
    pub fn load_state(&self) -> AppState {
        std::fs::read_to_string(self.paths.state_file())
            .ok()
            .and_then(|s| serde_json::from_str::<AppState>(strip_bom(&s)).ok())
            .unwrap_or_default()
            .sanitized()
    }

    pub fn save_state(&self, state: &AppState) -> std::io::Result<()> {
        let json = serde_json::to_string_pretty(state).map_err(std::io::Error::other)?;
        write_atomic(&self.paths.state_file(), json.as_bytes())
    }

    // --- notes.json ---

    pub fn load_notes(&self) -> NotesIndex {
        std::fs::read_to_string(self.paths.notes_file())
            .ok()
            .and_then(|s| serde_json::from_str::<NotesIndex>(strip_bom(&s)).ok())
            .unwrap_or_default()
    }

    /// Loads the index, applies `change`, saves it, and returns the new index with the change's result.
    pub fn update_notes<R>(&self, change: impl FnOnce(&mut NotesIndex) -> R) -> std::io::Result<(NotesIndex, R)> {
        let _guard = self.notes.lock().unwrap_or_else(|e| e.into_inner());
        let mut index = self.load_notes();
        let result = change(&mut index);
        let json = serde_json::to_string_pretty(&index).map_err(std::io::Error::other)?;
        write_atomic(&self.paths.notes_file(), json.as_bytes())?;
        Ok((index, result))
    }

    // --- cache ---

    pub fn has_cache(&self, tab_id: &str) -> bool {
        valid_id(tab_id) && self.paths.cache_file(tab_id).is_file()
    }

    /// The cached text, with line endings normalized (old caches may hold CRLF).
    pub fn load_cache(&self, tab_id: &str) -> Option<String> {
        if !valid_id(tab_id) {
            return None;
        }
        let bytes = std::fs::read(self.paths.cache_file(tab_id)).ok()?;
        let text = String::from_utf8_lossy(&bytes);
        Some(normalize(strip_bom(&text)))
    }

    pub fn save_cache(&self, tab_id: &str, text: &str) -> std::io::Result<()> {
        if !valid_id(tab_id) {
            return Err(std::io::Error::other("invalid tab id"));
        }
        write_atomic(&self.paths.cache_file(tab_id), text.as_bytes())
    }

    pub fn delete_cache(&self, tab_id: &str) {
        if valid_id(tab_id) {
            let _ = std::fs::remove_file(self.paths.cache_file(tab_id));
        }
    }

    // --- crash log ---

    pub fn append_error(&self, message: &str) {
        use std::io::Write;
        let line = format!(
            "[{}] NoteMode {}\n{}\n\n",
            chrono::Local::now().format("%Y-%m-%d %H:%M:%S"),
            env!("CARGO_PKG_VERSION"),
            message
        );
        if let Ok(mut f) = std::fs::OpenOptions::new().create(true).append(true).open(self.paths.error_log()) {
            let _ = f.write_all(line.as_bytes());
        }
    }
}

/// Tab ids come from the UI and become file names: GUID-ish characters only.
fn valid_id(id: &str) -> bool {
    !id.is_empty() && id.len() <= 64 && id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-')
}

fn strip_bom(s: &str) -> &str {
    s.strip_prefix('\u{FEFF}').unwrap_or(s)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn store() -> (tempfile::TempDir, Store) {
        let dir = tempfile::tempdir().unwrap();
        let s = Store::new(AppPaths::at(dir.path()));
        (dir, s)
    }

    #[test]
    fn state_round_trips_and_survives_garbage() {
        let (_d, s) = store();
        assert_eq!(s.load_state(), AppState::default());
        let mut st = AppState::default();
        st.font_size = 14.0;
        s.save_state(&st).unwrap();
        assert_eq!(s.load_state().font_size, 14.0);
        std::fs::write(s.paths.state_file(), "{ not json").unwrap();
        assert_eq!(s.load_state(), AppState::default());
    }

    #[test]
    fn cache_round_trip_normalizes_and_rejects_bad_ids() {
        let (_d, s) = store();
        let id = "3f2a6b1e-0000-4000-8000-000000000001";
        assert!(!s.has_cache(id));
        std::fs::write(s.paths.cache_file(id), "a\r\nb").unwrap();
        assert_eq!(s.load_cache(id).as_deref(), Some("a\nb"));
        s.save_cache(id, "new").unwrap();
        assert!(s.has_cache(id));
        s.delete_cache(id);
        assert!(!s.has_cache(id));
        assert!(s.save_cache("../evil", "x").is_err());
        assert!(s.load_cache("..\\evil").is_none());
    }

    #[test]
    fn update_notes_persists() {
        let (_d, s) = store();
        let (idx, _) = s.update_notes(|n| n.create_note("a", "A", None, "t")).unwrap();
        assert_eq!(idx.notes.len(), 1);
        assert_eq!(s.load_notes().notes[0].title, "A");
    }

    #[test]
    fn atomic_write_leaves_no_temp_files() {
        let (d, s) = store();
        s.save_state(&AppState::default()).unwrap();
        s.save_state(&AppState::default()).unwrap();
        let leftovers: Vec<_> = std::fs::read_dir(d.path())
            .unwrap()
            .filter_map(|e| e.ok())
            .filter(|e| e.file_name().to_string_lossy().ends_with(".tmp"))
            .collect();
        assert!(leftovers.is_empty());
    }
}
