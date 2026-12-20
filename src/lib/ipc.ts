import { invoke } from "@tauri-apps/api/core";
import type {
  DirEntry,
  FileAssociations,
  FileContent,
  FileStat,
  LineEnding,
  NotesIndex,
  PendingFiles,
  SearchOutcome,
  Session,
  SessionState,
  TextEncoding,
} from "./types";

// --- session ---
export const getSession = () => invoke<Session>("get_session");
export const takePendingFiles = () => invoke<PendingFiles>("take_pending_files");
export const showWindow = () => invoke<void>("show_window");
export const saveState = (session: SessionState) => invoke<void>("save_state", { session });

// --- user files ---
export const readFile = (path: string) => invoke<FileContent>("read_file", { path });
export const saveFile = (path: string, text: string, encoding: TextEncoding, eol: LineEnding) =>
  invoke<FileStat>("save_file", { path, text, encoding, eol });
export const statFiles = (paths: string[]) => invoke<(FileStat | null)[]>("stat_files", { paths });

// --- tab cache ---
export const loadCache = (id: string) => invoke<string | null>("load_cache", { id });
export const saveCache = (id: string, text: string) => invoke<void>("save_cache", { id, text });
export const deleteCache = (id: string) => invoke<void>("delete_cache", { id });

// --- notes ---
export const notesCreate = (id: string, title: string, syntaxName: string | null) => invoke<NotesIndex>("notes_create", { id, title, syntaxName });
export const notesUpdate = (id: string, title: string, syntaxName: string | null) => invoke<NotesIndex>("notes_update", { id, title, syntaxName });
export const notesDelete = (id: string) => invoke<NotesIndex>("notes_delete", { id });
export const notesMoveNote = (id: string, folderId: string | null) => invoke<NotesIndex>("notes_move_note", { id, folderId });
export const notesCreateFolder = (id: string, name: string, parentId: string | null) => invoke<NotesIndex>("notes_create_folder", { id, name, parentId });
export const notesRenameFolder = (id: string, name: string) => invoke<NotesIndex>("notes_rename_folder", { id, name });
export const notesDeleteFolder = (id: string) => invoke<{ notes: NotesIndex; deletedNoteIds: string[] }>("notes_delete_folder", { id });
export const notesMoveFolder = (id: string, parentId: string | null) => invoke<NotesIndex>("notes_move_folder", { id, parentId });

// --- explorer / search ---
export const listDir = (path: string) => invoke<DirEntry[]>("list_dir", { path });
export const searchFiles = (folder: string, query: string, caseSensitive: boolean, wholeWord: boolean) =>
  invoke<SearchOutcome>("search_files", { folder, query, caseSensitive, wholeWord });
export const cancelSearch = () => invoke<void>("cancel_search");

// --- settings ---
export const fileAssociations = () => invoke<FileAssociations>("file_associations");
export const setFileAssociations = (changes: { extension: string; associated: boolean }[]) =>
  invoke<FileAssociations>("set_file_associations", { changes });

// --- lifecycle ---
export const logError = (message: string) => invoke<void>("log_error", { message });
export const exitApp = () => invoke<void>("exit_app");
/** True only in the Drydock build, which can update itself. */
export const updatesEnabled = () => invoke<boolean>("updates_enabled");
