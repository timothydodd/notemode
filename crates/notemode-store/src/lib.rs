//! Everything NoteMode reads or writes on disk.

pub mod fileio;
pub mod fs_list;
pub mod paths;
pub mod search;
pub mod store;

pub use paths::AppPaths;
pub use store::Store;

/// Current UTC time as ISO-8601 (`2026-11-08T14:03:12.123Z`), the format timestamps are kept in.
pub fn now_iso() -> String {
    chrono::Utc::now().format("%Y-%m-%dT%H:%M:%S%.3fZ").to_string()
}
