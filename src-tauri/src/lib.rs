mod associations;
mod commands;
mod updates;

use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};

use notemode_store::{AppPaths, Store};
use tauri::{AppHandle, Emitter, Manager};

/// Files waiting for the UI to open them: from the command line, a second launch, or Finder.
#[derive(Default)]
pub struct PendingOpen {
    pub files: Vec<String>,
    /// Launched to open files (file association / "Edit with NoteMode"): the UI shows only those
    /// files until one is kept, as the old app did.
    pub ephemeral: bool,
}

pub struct AppState {
    pub store: Arc<Store>,
    pub pending: Mutex<PendingOpen>,
    /// Bumped by each folder search; a running search stops when it no longer matches.
    pub search_generation: AtomicU64,
    /// Set once the UI has taken its first batch of pending files.
    pub ui_ready: AtomicBool,
    /// The UI has written its caches and state; the app may exit now.
    pub flushed: AtomicBool,
}

/// Existing files among `args` (resolved against `cwd`), skipping flags.
fn files_from_args(args: impl IntoIterator<Item = String>, cwd: &Path) -> Vec<String> {
    args.into_iter()
        .filter(|a| !a.is_empty() && !a.starts_with('-'))
        .map(|a| {
            let p = PathBuf::from(&a);
            if p.is_absolute() {
                p
            } else {
                cwd.join(p)
            }
        })
        .filter(|p| p.is_file())
        .map(|p| p.to_string_lossy().into_owned())
        .collect()
}

/// Queues files for the UI and tells it to pick them up.
fn queue_files(app: &AppHandle, files: Vec<String>) {
    if files.is_empty() {
        return;
    }
    let state = app.state::<AppState>();
    {
        let mut pending = state.pending.lock().unwrap_or_else(|e| e.into_inner());
        if !state.ui_ready.load(Ordering::SeqCst) {
            pending.ephemeral = true;
        }
        pending.files.extend(files);
    }
    let _ = app.emit("files:pending", ());
}

fn show_main_window(app: &AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.unminimize();
        let _ = w.show();
        let _ = w.set_focus();
    }
}

/// Old installs kept the window size in state.json; use it the first time, before the window-state
/// plugin has saved anything of its own.
fn apply_legacy_window_bounds(app: &AppHandle, store: &Store) {
    let saved = app.path().app_config_dir().map(|d| d.join(".window-state.json")).map(|p| p.exists()).unwrap_or(true);
    if saved || !store.paths.state_file().exists() {
        return;
    }
    let s = store.load_state();
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.set_size(tauri::LogicalSize::new(s.window_width.max(400.0), s.window_height.max(300.0)));
        if let (Some(x), Some(y)) = (s.window_x, s.window_y) {
            let _ = w.set_position(tauri::LogicalPosition::new(x, y));
        }
        if s.is_maximized {
            let _ = w.maximize();
        }
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let store = Arc::new(Store::new(AppPaths::resolve()));

    // Last line of defence: log the panic to ~/.notemode/error.log. Edits are cached as they are
    // typed, so the session survives.
    {
        let store = Arc::clone(&store);
        let default_hook = std::panic::take_hook();
        std::panic::set_hook(Box::new(move |info| {
            store.append_error(&format!("panic: {info}\n{}", std::backtrace::Backtrace::force_capture()));
            default_hook(info);
        }));
    }

    let cwd = std::env::current_dir().unwrap_or_default();
    let startup_files = files_from_args(std::env::args().skip(1), &cwd);
    let state = AppState {
        store: Arc::clone(&store),
        pending: Mutex::new(PendingOpen { ephemeral: !startup_files.is_empty(), files: startup_files }),
        search_generation: AtomicU64::new(0),
        ui_ready: AtomicBool::new(false),
        flushed: AtomicBool::new(false),
    };

    tauri::Builder::default()
        // Must be registered first: a second launch hands its files to this instance and exits.
        .plugin(tauri_plugin_single_instance::init(|app, argv, cwd| {
            queue_files(app, files_from_args(argv.into_iter().skip(1), Path::new(&cwd)));
            show_main_window(app);
        }))
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        // Does nothing unless built with the drydock-updates feature.
        .plugin(updates::init())
        // Decorations come from the config (frameless on Windows only), never from saved state:
        // a stale `decorated: false` would leave the macOS window without its title bar.
        .plugin(
            tauri_plugin_window_state::Builder::default()
                .with_state_flags(tauri_plugin_window_state::StateFlags::all() & !tauri_plugin_window_state::StateFlags::DECORATIONS & !tauri_plugin_window_state::StateFlags::VISIBLE)
                .build(),
        )
        .manage(state)
        .setup(move |app| {
            apply_legacy_window_bounds(app.handle(), &store);
            // Shown by the UI once it has painted (`show_window`), so there is no white flash; this
            // is the fallback if the UI never gets that far.
            let handle = app.handle().clone();
            std::thread::spawn(move || {
                std::thread::sleep(std::time::Duration::from_secs(3));
                show_main_window(&handle);
            });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::get_session,
            commands::take_pending_files,
            commands::show_window,
            commands::save_state,
            commands::read_file,
            commands::save_file,
            commands::stat_files,
            commands::load_cache,
            commands::save_cache,
            commands::delete_cache,
            commands::notes_create,
            commands::notes_update,
            commands::notes_delete,
            commands::notes_move_note,
            commands::notes_create_folder,
            commands::notes_rename_folder,
            commands::notes_delete_folder,
            commands::notes_move_folder,
            commands::list_dir,
            commands::search_files,
            commands::cancel_search,
            commands::file_associations,
            commands::set_file_associations,
            commands::log_error,
            commands::exit_app,
            updates::updates_enabled,
        ])
        .build(tauri::generate_context!())
        .expect("error while building tauri application")
        .run(|app, event| match event {
            // macOS: Finder opens files (double-click, Open With, drop on the Dock icon) with an
            // Apple Event rather than arguments.
            #[cfg(any(target_os = "macos", target_os = "ios"))]
            tauri::RunEvent::Opened { urls } => {
                let files = urls.into_iter().filter_map(|u| u.to_file_path().ok()).map(|p| p.to_string_lossy().into_owned()).collect();
                queue_files(app, files);
                show_main_window(app);
            }
            // Quit from the macOS app menu (or any other exit while the window is open): let the UI
            // write pending edits to the cache first. It calls `exit_app` when done; a UI that
            // doesn't answer within two seconds doesn't hold the app open.
            tauri::RunEvent::ExitRequested { api, .. } => {
                let state = app.state::<AppState>();
                if state.flushed.load(Ordering::SeqCst) || app.get_webview_window("main").is_none() {
                    return;
                }
                api.prevent_exit();
                let _ = app.emit("app:exit-requested", ());
                let handle = app.clone();
                std::thread::spawn(move || {
                    std::thread::sleep(std::time::Duration::from_secs(2));
                    handle.state::<AppState>().flushed.store(true, Ordering::SeqCst);
                    handle.exit(0);
                });
            }
            _ => {}
        });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn files_from_args_keeps_existing_files_only() {
        let d = std::env::temp_dir().join(format!("notemode-args-{}", std::process::id()));
        std::fs::create_dir_all(&d).unwrap();
        std::fs::write(d.join("a.txt"), "").unwrap();
        let got = files_from_args(vec!["a.txt".into(), "--flag".into(), "missing.txt".into(), String::new()], &d);
        assert_eq!(got, vec![d.join("a.txt").to_string_lossy().into_owned()]);
        let _ = std::fs::remove_dir_all(&d);
    }
}
