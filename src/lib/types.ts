// DTOs mirrored by hand from the Rust side (camelCase serde). Keep in sync with
// crates/notemode-core/src/models.rs, crates/notemode-store and src-tauri/src/commands.rs.

export type TextEncoding = "UTF-8" | "UTF-8 BOM" | "UTF-16 LE" | "UTF-16 BE" | "UTF-32" | "Windows-1252";
export const ENCODINGS: TextEncoding[] = ["UTF-8", "UTF-8 BOM", "UTF-16 LE", "UTF-16 BE", "UTF-32", "Windows-1252"];

export type LineEnding = "CRLF" | "LF" | "CR";

export interface FileStat {
  /** Last-write time, ms since the epoch. */
  modifiedMs: number;
  length: number;
}

export interface FileContent {
  /** Line endings normalized to `\n`. */
  text: string;
  encoding: TextEncoding;
  eol: LineEnding | null;
  stat: FileStat;
}

/** One tab in state.json. */
export interface TabState {
  id: string;
  title: string;
  filePath: string | null;
  order: number;
  /** ISO-8601; .NET wrote seven fractional digits. */
  lastModified: string | null;
  syntaxName: string | null;
  isNote: boolean;
  isTailing: boolean;
}

/** state.json */
export interface SessionState {
  tabs: TabState[];
  activeTabId: string | null;
  windowWidth: number;
  windowHeight: number;
  windowX: number | null;
  windowY: number | null;
  isMaximized: boolean;
  fontSize: number;
  showWhitespace: boolean;
  showLineNumbers: boolean;
  useLightTheme: boolean;
  searchPanelOpen: boolean;
  searchPanelWidth: number;
  notesPanelOpen: boolean;
  notesPanelWidth: number;
  explorerPanelOpen: boolean;
  explorerPanelWidth: number;
}

export interface NoteState {
  id: string;
  title: string;
  folderId: string | null;
  createdAt: string | null;
  lastModified: string | null;
  syntaxName: string | null;
}

export interface NoteFolderState {
  id: string;
  name: string;
  parentId: string | null;
  order: number;
}

/** notes.json */
export interface NotesIndex {
  notes: NoteState[];
  folders: NoteFolderState[];
}

export interface Session {
  state: SessionState;
  notes: NotesIndex;
  cachedTabIds: string[];
  version: string;
  dataDir: string;
  platform: "windows" | "macos" | "linux" | string;
  isPackaged: boolean;
  defaultEol: LineEnding;
}

export interface PendingFiles {
  files: string[];
  ephemeral: boolean;
}

export interface DirEntry {
  name: string;
  path: string;
  isDir: boolean;
}

export interface LineMatch {
  /** 1-based */
  line: number;
  /** 0-based, UTF-16 units */
  column: number;
  length: number;
  before: string;
  matched: string;
  after: string;
}

export interface FileMatches {
  path: string;
  name: string;
  matches: LineMatch[];
}

export interface SearchOutcome {
  files: FileMatches[];
  totalMatches: number;
  filesScanned: number;
  truncated: boolean;
  cancelled: boolean;
}

export interface FileAssociation {
  extension: string;
  category: string;
  associated: boolean;
}

export interface FileAssociations {
  available: boolean;
  items: FileAssociation[];
}
