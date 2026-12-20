//! IPC commands: thin wrappers over `notemode-store`. Errors go to the UI as readable strings.

use std::path::PathBuf;
use std::sync::atomic::Ordering;

use notemode_core::encoding::TextEncoding;
use notemode_core::models::{AppState as SessionState, NotesIndex};
use notemode_core::search::Matcher;
use notemode_core::text::LineEnding;
use notemode_store::fileio::{self, FileContent, FileStat};
use notemode_store::fs_list::{self, DirEntry};
use notemode_store::search::{self, SearchOutcome};
use notemode_store::now_iso;
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager, State};

use crate::associations::{self, FileAssociation};
use crate::AppState;

type CmdResult<T> = Result<T, String>;

fn err(e: impl std::fmt::Display) -> String {
    e.to_string()
}

async fn blocking<T: Send + 'static>(f: impl FnOnce() -> T + Send + 'static) -> CmdResult<T> {
    tauri::async_runtime::spawn_blocking(f).await.map_err(err)
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Session {
    pub state: SessionState,
    pub notes: NotesIndex,
    /// Tabs (from `state.tabs`) that have cached content on disk.
    pub cached_tab_ids: Vec<String>,
    pub version: String,
    pub data_dir: String,
    /// "windows" | "macos" | "linux"
    pub platform: String,
    /// Running from the Microsoft Store package (MSIX): file associations come from its manifest.
    pub is_packaged: bool,
    /// Line ending for new files.
    pub default_eol: LineEnding,
}

#[tauri::command]
pub fn get_session(state: State<AppState>) -> Session {
    let session = state.store.load_state();
    let cached_tab_ids = session.tabs.iter().filter(|t| state.store.has_cache(&t.id)).map(|t| t.id.clone()).collect();
    Session {
        notes: state.store.load_notes(),
        state: session,
        cached_tab_ids,
        version: env!("CARGO_PKG_VERSION").to_string(),
        data_dir: state.store.paths.root.to_string_lossy().into_owned(),
        platform: std::env::consts::OS.to_string(),
        is_packaged: associations::is_packaged(),
        default_eol: LineEnding::platform_default(),
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PendingFiles {
    pub files: Vec<String>,
    pub ephemeral: bool,
}

/// Files queued for opening. The first call also marks the UI ready: files that arrive later are
/// added to the session instead of replacing the view.
#[tauri::command]
pub fn take_pending_files(state: State<AppState>) -> PendingFiles {
    let mut pending = state.pending.lock().unwrap_or_else(|e| e.into_inner());
    let first = !state.ui_ready.swap(true, Ordering::SeqCst);
    let out = PendingFiles { files: std::mem::take(&mut pending.files), ephemeral: first && pending.ephemeral };
    pending.ephemeral = false;
    out
}

#[tauri::command]
pub fn show_window(app: AppHandle) {
    crate::show_main_window(&app);
}

#[tauri::command]
pub fn save_state(state: State<AppState>, session: SessionState) -> CmdResult<()> {
    state.store.save_state(&session).map_err(err)
}

// --- user files ---

#[tauri::command]
pub async fn read_file(path: String) -> CmdResult<FileContent> {
    blocking(move || fileio::read_text_file(&PathBuf::from(path)).map_err(err)).await?
}

#[tauri::command]
pub async fn save_file(path: String, text: String, encoding: TextEncoding, eol: LineEnding) -> CmdResult<FileStat> {
    blocking(move || fileio::save_text_file(&PathBuf::from(path), &text, encoding, eol).map_err(err)).await?
}

/// Last-write time and length of each path (`null` when missing). Off the UI thread: network
/// shares can be slow.
#[tauri::command]
pub async fn stat_files(paths: Vec<String>) -> CmdResult<Vec<Option<FileStat>>> {
    blocking(move || paths.iter().map(|p| fileio::stat(&PathBuf::from(p))).collect()).await
}

// --- tab cache ---

#[tauri::command]
pub fn load_cache(state: State<AppState>, id: String) -> Option<String> {
    state.store.load_cache(&id)
}

#[tauri::command]
pub fn save_cache(state: State<AppState>, id: String, text: String) -> CmdResult<()> {
    state.store.save_cache(&id, &text).map_err(err)
}

#[tauri::command]
pub fn delete_cache(state: State<AppState>, id: String) {
    state.store.delete_cache(&id);
}

// --- notes ---

#[tauri::command]
pub fn notes_create(state: State<AppState>, id: String, title: String, syntax_name: Option<String>) -> CmdResult<NotesIndex> {
    let now = now_iso();
    state.store.update_notes(|n| n.create_note(&id, &title, syntax_name, &now)).map(|r| r.0).map_err(err)
}

#[tauri::command]
pub fn notes_update(state: State<AppState>, id: String, title: String, syntax_name: Option<String>) -> CmdResult<NotesIndex> {
    let now = now_iso();
    state.store.update_notes(|n| n.update_note(&id, &title, syntax_name, &now)).map(|r| r.0).map_err(err)
}

/// Deletes the note and its content.
#[tauri::command]
pub fn notes_delete(state: State<AppState>, id: String) -> CmdResult<NotesIndex> {
    let r = state.store.update_notes(|n| n.delete_note(&id)).map(|r| r.0).map_err(err)?;
    state.store.delete_cache(&id);
    Ok(r)
}

#[tauri::command]
pub fn notes_move_note(state: State<AppState>, id: String, folder_id: Option<String>) -> CmdResult<NotesIndex> {
    state.store.update_notes(|n| n.move_note(&id, folder_id)).map(|r| r.0).map_err(err)
}

#[tauri::command]
pub fn notes_create_folder(state: State<AppState>, id: String, name: String, parent_id: Option<String>) -> CmdResult<NotesIndex> {
    state.store.update_notes(|n| n.create_folder(&id, &name, parent_id)).map(|r| r.0).map_err(err)
}

#[tauri::command]
pub fn notes_rename_folder(state: State<AppState>, id: String, name: String) -> CmdResult<NotesIndex> {
    state.store.update_notes(|n| n.rename_folder(&id, &name)).map(|r| r.0).map_err(err)
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FolderDeleted {
    pub notes: NotesIndex,
    pub deleted_note_ids: Vec<String>,
}

/// Deletes the folder, its subfolders and their notes (with their content).
#[tauri::command]
pub fn notes_delete_folder(state: State<AppState>, id: String) -> CmdResult<FolderDeleted> {
    let (notes, deleted) = state.store.update_notes(|n| n.delete_folder(&id)).map_err(err)?;
    for note in &deleted {
        state.store.delete_cache(note);
    }
    Ok(FolderDeleted { notes, deleted_note_ids: deleted })
}

#[tauri::command]
pub fn notes_move_folder(state: State<AppState>, id: String, parent_id: Option<String>) -> CmdResult<NotesIndex> {
    state.store.update_notes(|n| n.move_folder(&id, parent_id)).map(|r| r.0).map_err(err)
}

// --- explorer / search ---

#[tauri::command]
pub async fn list_dir(path: String) -> CmdResult<Vec<DirEntry>> {
    blocking(move || fs_list::list_dir(&PathBuf::from(path)).map_err(err)).await?
}

#[tauri::command]
pub async fn search_files(app: AppHandle, folder: String, query: String, case_sensitive: bool, whole_word: bool) -> CmdResult<SearchOutcome> {
    let generation = app.state::<AppState>().search_generation.fetch_add(1, Ordering::SeqCst) + 1;
    let root = PathBuf::from(&folder);
    if !root.is_dir() {
        return Err("Folder not found".into());
    }
    let Some(matcher) = Matcher::new(&query, case_sensitive, whole_word) else {
        return Ok(SearchOutcome::default());
    };
    blocking(move || {
        let state = app.state::<AppState>();
        let cancelled = || state.search_generation.load(Ordering::SeqCst) != generation;
        search::search_folder(&root, &matcher, &cancelled)
    })
    .await
}

#[tauri::command]
pub fn cancel_search(state: State<AppState>) {
    state.search_generation.fetch_add(1, Ordering::SeqCst);
}

// --- Windows file associations (Settings) ---

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FileAssociations {
    /// False off Windows and in the Store package.
    pub available: bool,
    pub items: Vec<FileAssociation>,
}

#[tauri::command]
pub fn file_associations() -> FileAssociations {
    let available = associations::supported();
    FileAssociations { available, items: associations::list() }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AssociationChange {
    pub extension: String,
    pub associated: bool,
}

#[tauri::command]
pub fn set_file_associations(changes: Vec<AssociationChange>) -> CmdResult<FileAssociations> {
    if !associations::supported() {
        return Err("File associations are managed by the system here.".into());
    }
    for c in &changes {
        if c.associated {
            associations::set(&c.extension).map_err(err)?;
        } else {
            associations::remove(&c.extension).map_err(err)?;
        }
    }
    associations::notify_shell();
    Ok(file_associations())
}

// --- lifecycle ---

/// An error the UI caught (it has already cached every tab).
#[tauri::command]
pub fn log_error(state: State<AppState>, message: String) {
    state.store.append_error(&message);
}

/// Called by the UI once pending edits are cached, after `app:exit-requested`.
#[tauri::command]
pub fn exit_app(app: AppHandle) {
    app.state::<AppState>().flushed.store(true, Ordering::SeqCst);
    app.exit(0);
}
