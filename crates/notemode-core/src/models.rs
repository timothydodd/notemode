//! The on-disk shapes of `state.json` and `notes.json`, exactly as the .NET NoteMode wrote them
//! (camelCase keys, GUID strings, ISO-8601 timestamps). Unknown keys are ignored and missing ones
//! get the old defaults, so files from either app load in the other.
//!
//! Timestamps stay strings: .NET writes seven fractional digits (and sometimes no `Z`), which the
//! UI parses itself (`parseIso` in `src/lib/format.ts`).

use serde::{Deserialize, Serialize};

fn d_window_width() -> f64 {
    1200.0
}
fn d_window_height() -> f64 {
    800.0
}
fn d_font_size() -> f64 {
    10.0
}
fn d_true() -> bool {
    true
}
fn d_search_width() -> f64 {
    350.0
}
fn d_panel_width() -> f64 {
    300.0
}
fn d_untitled() -> String {
    "Untitled".into()
}
fn d_new_folder() -> String {
    "New Folder".into()
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct AppState {
    #[serde(default)]
    pub tabs: Vec<TabState>,
    #[serde(default)]
    pub active_tab_id: Option<String>,
    #[serde(default = "d_window_width")]
    pub window_width: f64,
    #[serde(default = "d_window_height")]
    pub window_height: f64,
    #[serde(default)]
    pub window_x: Option<f64>,
    #[serde(default)]
    pub window_y: Option<f64>,
    #[serde(default)]
    pub is_maximized: bool,
    #[serde(default = "d_font_size")]
    pub font_size: f64,
    #[serde(default)]
    pub show_whitespace: bool,
    #[serde(default = "d_true")]
    pub show_line_numbers: bool,
    #[serde(default)]
    pub use_light_theme: bool,
    #[serde(default)]
    pub search_panel_open: bool,
    #[serde(default = "d_search_width")]
    pub search_panel_width: f64,
    #[serde(default)]
    pub notes_panel_open: bool,
    #[serde(default = "d_panel_width")]
    pub notes_panel_width: f64,
    #[serde(default)]
    pub explorer_panel_open: bool,
    #[serde(default = "d_panel_width")]
    pub explorer_panel_width: f64,
}

impl Default for AppState {
    fn default() -> Self {
        serde_json::from_str("{}").expect("defaults")
    }
}

/// A positive, finite size (rejects zero, negatives and NaN).
fn usable(v: f64) -> bool {
    v.is_finite() && v > 0.0
}

impl AppState {
    /// Replaces nonsense values (zero or negative sizes) with the defaults, as the old app did.
    pub fn sanitized(mut self) -> Self {
        let d = AppState::default();
        if !usable(self.font_size) {
            self.font_size = d.font_size;
        }
        if !usable(self.window_width) {
            self.window_width = d.window_width;
        }
        if !usable(self.window_height) {
            self.window_height = d.window_height;
        }
        if !usable(self.search_panel_width) {
            self.search_panel_width = d.search_panel_width;
        }
        if !usable(self.notes_panel_width) {
            self.notes_panel_width = d.notes_panel_width;
        }
        if !usable(self.explorer_panel_width) {
            self.explorer_panel_width = d.explorer_panel_width;
        }
        self.tabs.sort_by_key(|t| t.order);
        self
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct TabState {
    pub id: String,
    #[serde(default = "d_untitled")]
    pub title: String,
    #[serde(default)]
    pub file_path: Option<String>,
    #[serde(default)]
    pub order: i32,
    #[serde(default)]
    pub last_modified: Option<String>,
    #[serde(default)]
    pub syntax_name: Option<String>,
    #[serde(default)]
    pub is_note: bool,
    #[serde(default)]
    pub is_tailing: bool,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct NotesIndex {
    #[serde(default)]
    pub notes: Vec<NoteState>,
    #[serde(default)]
    pub folders: Vec<NoteFolderState>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct NoteState {
    pub id: String,
    #[serde(default = "d_untitled")]
    pub title: String,
    #[serde(default)]
    pub folder_id: Option<String>,
    #[serde(default)]
    pub created_at: Option<String>,
    #[serde(default)]
    pub last_modified: Option<String>,
    #[serde(default)]
    pub syntax_name: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct NoteFolderState {
    pub id: String,
    #[serde(default = "d_new_folder")]
    pub name: String,
    #[serde(default)]
    pub parent_id: Option<String>,
    #[serde(default)]
    pub order: i32,
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A state.json as the .NET app wrote it.
    const DOTNET_STATE: &str = r#"{
  "tabs": [
    { "id": "b1", "title": "b.txt", "filePath": "C:\\b.txt", "order": 1,
      "lastModified": "2026-10-30T12:01:02.1234567Z", "syntaxName": "Plain Text", "isNote": false, "isTailing": false },
    { "id": "a1", "title": "note1", "filePath": null, "order": 0, "lastModified": null, "syntaxName": null, "isNote": true }
  ],
  "activeTabId": "a1",
  "windowWidth": 0,
  "windowHeight": 800,
  "windowX": 10.5,
  "windowY": null,
  "isMaximized": true,
  "fontSize": 12,
  "showWhitespace": true,
  "showLineNumbers": false,
  "useLightTheme": true,
  "searchPanelOpen": true,
  "searchPanelWidth": 410,
  "notesPanelOpen": false,
  "notesPanelWidth": 300,
  "explorerPanelOpen": true,
  "explorerPanelWidth": 300
}"#;

    #[test]
    fn reads_dotnet_state_and_sorts_tabs() {
        let s: AppState = serde_json::from_str(DOTNET_STATE).unwrap();
        let s = s.sanitized();
        assert_eq!(s.tabs[0].id, "a1");
        assert_eq!(s.tabs[1].last_modified.as_deref(), Some("2026-10-30T12:01:02.1234567Z"));
        assert_eq!(s.window_width, 1200.0, "zero width falls back to the default");
        assert_eq!(s.font_size, 12.0);
        assert!(s.use_light_theme && !s.show_line_numbers && s.show_whitespace);
        assert!(!s.tabs[1].is_tailing);
    }

    #[test]
    fn empty_object_gets_old_defaults() {
        let s: AppState = serde_json::from_str("{}").unwrap();
        assert_eq!(s.font_size, 10.0);
        assert!(s.show_line_numbers);
        assert_eq!(s.search_panel_width, 350.0);
        assert_eq!(s.notes_panel_width, 300.0);
    }

    #[test]
    fn writes_camel_case_keys() {
        let json = serde_json::to_string(&AppState::default()).unwrap();
        for key in ["\"activeTabId\"", "\"showLineNumbers\"", "\"useLightTheme\"", "\"explorerPanelWidth\""] {
            assert!(json.contains(key), "{key} missing from {json}");
        }
    }

    #[test]
    fn reads_notes_index() {
        let n: NotesIndex = serde_json::from_str(
            r#"{"notes":[{"id":"n","title":"T","folderId":"f","createdAt":"2026-01-01T00:00:00Z","lastModified":"2026-01-02T00:00:00Z","syntaxName":"MarkDown"}],
                "folders":[{"id":"f","name":"Work","parentId":null,"order":0}]}"#,
        )
        .unwrap();
        assert_eq!(n.notes[0].folder_id.as_deref(), Some("f"));
        assert_eq!(n.folders[0].name, "Work");
    }
}
