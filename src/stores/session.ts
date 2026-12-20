// The session: tabs, their file/note state, settings, panels and the notes index. Ports the old
// MainWindowViewModel + TabViewModel. Tab text lives in lib/editors (one EditorState per loaded tab).
//
// Data-safety rules (users rely on the session never losing text):
// - Guards that decide whether a tab can be closed or reloaded use `hasUnsavedChanges(tab)`, or load
//   the tab first: a restored tab that hasn't been shown has cached edits (`hasCache`) but
//   `dirty === false` until loaded.
// - `saveTab` returns false (after telling the user) when nothing was written; never close a tab or
//   delete its cache after that.
// - Edits are cached 500 ms after typing (`scheduleSync`), and `flushAll` writes them on exit.

import { create } from "zustand";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import * as editors from "../lib/editors";
import { basename, extension, newId, parseIso, samePath, toIso, utf8Length } from "../lib/format";
import * as ipc from "../lib/ipc";
import { canPreview, languageForPath, loadLanguage, PLAIN_TEXT } from "../lib/languages";
import type { LineEnding, NoteState, NotesIndex, SessionState, TabState, TextEncoding } from "../lib/types";
import { toast } from "./toast";
import { ui } from "./ui";

export interface Tab {
  id: string;
  title: string;
  filePath: string | null;
  isNote: boolean;
  syntaxName: string;
  isTailing: boolean;
  isPreview: boolean;
  encoding: TextEncoding;
  eol: LineEnding;
  /** Text is in an EditorState (lib/editors). Restored tabs load when first shown. */
  loaded: boolean;
  /** The text as last loaded or saved (line endings normalized). */
  original: string;
  dirty: boolean;
  /** Not loaded yet, but has cached edits on disk (the old HasCachedChanges). */
  hasCache: boolean;
  lastKnownModifiedMs: number | null;
  /** Another program changed the file; a reload or prompt is pending. */
  externalChanged: boolean;
  /** The user chose to keep their version; stop watching until the next save or reload. */
  acknowledged: boolean;
  /** Length read last time, for tailing. */
  tailLength: number;
  /** UTF-8 size of the text, for the status bar. */
  size: number;
}

export interface Settings {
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

export interface AppInfo {
  version: string;
  dataDir: string;
  platform: string;
  isPackaged: boolean;
  defaultEol: LineEnding;
}

interface SessionStore {
  ready: boolean;
  info: AppInfo;
  tabs: Tab[];
  activeId: string | null;
  settings: Settings;
  /** Opened via a file association: only those files show until one is kept. */
  ephemeral: boolean;
  notes: NotesIndex;
  cursor: { line: number; column: number; selected: number };
}

const DEFAULT_SETTINGS: Settings = {
  fontSize: 10,
  showWhitespace: false,
  showLineNumbers: true,
  useLightTheme: false,
  searchPanelOpen: false,
  searchPanelWidth: 350,
  notesPanelOpen: false,
  notesPanelWidth: 300,
  explorerPanelOpen: false,
  explorerPanelWidth: 300,
};

export const useSession = create<SessionStore>(() => ({
  ready: false,
  info: { version: "", dataDir: "", platform: "", isPackaged: false, defaultEol: "LF" },
  tabs: [],
  activeId: null,
  settings: DEFAULT_SETTINGS,
  ephemeral: false,
  notes: { notes: [], folders: [] },
  cursor: { line: 1, column: 1, selected: 0 },
}));

const get = () => useSession.getState();
const set = useSession.setState;

// Workspace held back while ephemeral (the old _pendingWorkspace), and window fields from
// state.json that the window-state plugin now handles but are kept for compatibility.
let held: Tab[] = [];
let heldActiveId: string | null = null;
let windowFields: Pick<SessionState, "windowWidth" | "windowHeight" | "windowX" | "windowY" | "isMaximized"> = {
  windowWidth: 1200,
  windowHeight: 800,
  windowX: null,
  windowY: null,
  isMaximized: false,
};

// ---------------------------------------------------------------------------------------------
// Selectors and small helpers
// ---------------------------------------------------------------------------------------------

export const activeTab = (s: SessionStore = get()) => s.tabs.find((t) => t.id === s.activeId) ?? null;
export const findTab = (id: string) => get().tabs.find((t) => t.id === id) ?? held.find((t) => t.id === id) ?? null;
export const hasUnsavedChanges = (t: Tab) => t.dirty || t.hasCache;
export const canTail = (t: Tab) => !t.isNote && extension(t.filePath) === ".log";

function patchTab(id: string, patch: Partial<Tab>) {
  if (held.some((t) => t.id === id)) held = held.map((t) => (t.id === id ? { ...t, ...patch } : t));
  set((s) => ({ tabs: s.tabs.map((t) => (t.id === id ? { ...t, ...patch } : t)) }));
}

function nextNoteName(): string {
  const used = new Set<number>();
  for (const t of get().tabs) {
    const suffix = t.title.slice(4);
    if (t.title.toLowerCase().startsWith("note") && /^\d+$/.test(suffix)) used.add(Number(suffix));
  }
  let n = 1;
  while (used.has(n)) n++;
  return `note${n}`;
}

function blankTab(partial: Partial<Tab> & Pick<Tab, "id" | "title">): Tab {
  return {
    filePath: null,
    isNote: false,
    syntaxName: PLAIN_TEXT,
    isTailing: false,
    isPreview: false,
    encoding: "UTF-8",
    eol: get().info.defaultEol,
    loaded: false,
    original: "",
    dirty: false,
    hasCache: false,
    lastKnownModifiedMs: null,
    externalChanged: false,
    acknowledged: false,
    tailLength: -1,
    size: 0,
    ...partial,
  };
}

/** The editor configuration for a tab, with its language loaded. */
export async function editorConfigFor(tab: Tab): Promise<editors.EditorConfig> {
  const s = get().settings;
  return {
    languageExt: await loadLanguage(tab.syntaxName),
    showLineNumbers: s.showLineNumbers,
    showWhitespace: s.showWhitespace,
    readOnly: tab.isTailing,
  };
}

export function applyTheme(light: boolean) {
  document.documentElement.setAttribute("data-theme", light ? "light" : "dracula");
}

// ---------------------------------------------------------------------------------------------
// Persistence: state.json (debounced) and the per-tab cache
// ---------------------------------------------------------------------------------------------

function toTabState(t: Tab, order: number): TabState {
  return {
    id: t.id,
    title: t.title,
    filePath: t.filePath,
    order,
    lastModified: toIso(t.lastKnownModifiedMs),
    syntaxName: t.syntaxName,
    isNote: t.isNote,
    isTailing: t.isTailing,
  };
}

function buildSessionState(): SessionState {
  const s = get();
  let tabs = s.tabs;
  let activeTabId = s.activeId;
  if (s.ephemeral) {
    // Persist the held-back workspace, not the ephemeral view, plus any ephemeral tab with unsaved
    // edits so closing the window never loses them.
    const unsaved = s.tabs.filter(hasUnsavedChanges);
    tabs = [...held.filter((t) => !unsaved.some((u) => samePath(u.filePath, t.filePath))), ...unsaved];
    activeTabId = unsaved[0]?.id ?? heldActiveId;
  }
  return { ...windowFields, ...s.settings, tabs: tabs.map(toTabState), activeTabId };
}

let stateTimer: ReturnType<typeof setTimeout> | null = null;

export function saveStateSoon() {
  if (!get().ready) return;
  if (stateTimer) clearTimeout(stateTimer);
  stateTimer = setTimeout(() => void saveStateNow(), 300);
}

export async function saveStateNow() {
  if (stateTimer) clearTimeout(stateTimer);
  stateTimer = null;
  if (!get().ready) return;
  try {
    await ipc.saveState(buildSessionState());
  } catch (e) {
    console.error("Saving the session failed", e);
  }
}

const syncTimers = new Map<string, ReturnType<typeof setTimeout>>();
/** Tabs that were closed: a late timer must not recreate their deleted cache. */
const closed = new Set<string>();
let cacheErrorShown = false;

/** An edit happened: show the dirty dot now, cache the text in 500 ms. */
function scheduleSync(id: string) {
  const tab = findTab(id);
  if (tab && !tab.dirty) patchTab(id, { dirty: true });
  const old = syncTimers.get(id);
  if (old) clearTimeout(old);
  syncTimers.set(
    id,
    setTimeout(() => void syncTab(id), 500),
  );
}

/** Works out whether the tab differs from its file, and caches its text (or drops the cache). */
async function syncTab(id: string) {
  syncTimers.delete(id);
  const tab = findTab(id);
  const text = editors.getText(id);
  if (!tab || !tab.loaded || text === null || closed.has(id)) return;
  const dirty = text !== tab.original;
  patchTab(id, { dirty, size: utf8Length(text) });
  try {
    if (tab.isNote || dirty) await ipc.saveCache(id, text);
    else await ipc.deleteCache(id); // Edited back to the file's content.
  } catch (e) {
    if (!cacheErrorShown) {
      cacheErrorShown = true;
      toast.error(`Couldn't write the session cache: ${e}`);
    }
  }
}

/** Writes a tab's pending edits to the cache now. */
export async function flushTab(id: string) {
  const timer = syncTimers.get(id);
  if (timer) {
    clearTimeout(timer);
    await syncTab(id);
  }
}

/** Writes every tab's pending edits to the cache (on exit, so the last keystrokes survive). */
export async function flushAll() {
  await Promise.all([...syncTimers.keys()].map(flushTab));
}

function cancelSync(id: string) {
  const timer = syncTimers.get(id);
  if (timer) clearTimeout(timer);
  syncTimers.delete(id);
}

editors.setHandlers({
  onChange: (id) => scheduleSync(id),
  onCursor: (line, column, selected) => set({ cursor: { line, column, selected } }),
});

// ---------------------------------------------------------------------------------------------
// Loading
// ---------------------------------------------------------------------------------------------

const loading = new Map<string, Promise<void>>();

/** Loads a restored tab's text: the note's cache, or the file plus any cached edits. */
export function ensureLoaded(id: string): Promise<void> {
  const tab = findTab(id);
  if (!tab || tab.loaded) return Promise.resolve();
  let p = loading.get(id);
  if (!p) {
    p = loadTab(tab).finally(() => loading.delete(id));
    loading.set(id, p);
  }
  return p;
}

async function loadTab(tab: Tab) {
  const patch: Partial<Tab> = { loaded: true, hasCache: false };
  let original = "";
  let text: string;
  if (tab.isNote) {
    // For notes the cache is the content.
    original = (await ipc.loadCache(tab.id).catch(() => null)) ?? "";
    text = original;
  } else {
    if (tab.filePath) {
      try {
        const c = await ipc.readFile(tab.filePath);
        original = c.text;
        patch.encoding = c.encoding;
        patch.eol = c.eol ?? get().info.defaultEol;
        patch.lastKnownModifiedMs = c.stat.modifiedMs;
        patch.tailLength = c.stat.length;
      } catch {
        // Missing or unreadable: the tab keeps its path and any cached edits.
      }
    }
    const cached = await ipc.loadCache(tab.id).catch(() => null);
    text = cached ?? original;
    if (cached !== null && cached === original) void ipc.deleteCache(tab.id); // Stale: the file has these edits.
  }
  patch.original = original;
  patch.dirty = text !== original;
  patch.size = utf8Length(text);
  const loadedTab = { ...tab, ...patch };
  editors.resetState(tab.id, text, await editorConfigFor(loadedTab));
  patchTab(tab.id, patch);
}

function tabFromState(t: TabState, cached: Set<string>): Tab {
  const tab = blankTab({
    id: t.id,
    title: t.title || "Untitled",
    filePath: t.filePath,
    isNote: t.isNote,
    syntaxName: t.syntaxName || languageForPath(t.filePath),
    hasCache: !t.isNote && cached.has(t.id),
    lastKnownModifiedMs: parseIso(t.lastModified),
  });
  tab.isTailing = t.isTailing && canTail(tab);
  return tab;
}

// ---------------------------------------------------------------------------------------------
// Startup
// ---------------------------------------------------------------------------------------------

let initPromise: Promise<void> | null = null;

/** Loads the session once (React may call this twice in development). */
export function init(): Promise<void> {
  initPromise ??= doInit();
  return initPromise;
}

async function doInit() {
  const s = await ipc.getSession();
  const { tabs: savedTabs, activeTabId, windowWidth, windowHeight, windowX, windowY, isMaximized, ...rest } = s.state;
  windowFields = { windowWidth, windowHeight, windowX, windowY, isMaximized };
  const settings: Settings = { ...DEFAULT_SETTINGS, ...pickSettings(rest) };
  applyTheme(settings.useLightTheme);
  set({ info: { version: s.version, dataDir: s.dataDir, platform: s.platform, isPackaged: s.isPackaged, defaultEol: s.defaultEol }, settings, notes: s.notes });

  const cached = new Set(s.cachedTabIds);
  const tabs = savedTabs.map((t) => tabFromState(t, cached));
  set({ tabs, activeId: tabs.find((t) => t.id === activeTabId)?.id ?? tabs[0]?.id ?? null });

  const pending = await ipc.takePendingFiles();
  set({ ready: true });
  if (pending.files.length) {
    if (pending.ephemeral) enterEphemeral();
    for (const f of pending.files) await openFile(f);
  } else if (tabs.length === 0) {
    newTab();
  }
  const active = get().activeId;
  if (active) await ensureLoaded(active);

  await listen("files:pending", async () => {
    const p = await ipc.takePendingFiles();
    for (const f of p.files) await openFile(f);
  });
  await listen("app:exit-requested", async () => {
    await prepareExit();
    await ipc.exitApp();
  });
  await getCurrentWindow().onCloseRequested(async () => {
    await prepareExit();
  });
  // Write pending edits whenever the window loses focus: quitting from the Dock or logging out
  // ends the app without a chance to flush.
  window.addEventListener("blur", () => void flushAll().then(saveStateNow));
  window.addEventListener("error", (e) => void preserve(e.error ?? e.message));
  window.addEventListener("unhandledrejection", (e) => void preserve(e.reason));
  startWatcher();
}

function pickSettings(s: Partial<Settings>): Partial<Settings> {
  const out: Partial<Settings> = {};
  for (const k of Object.keys(DEFAULT_SETTINGS) as (keyof Settings)[]) {
    if (s[k] !== undefined && s[k] !== null) (out as Record<string, unknown>)[k] = s[k];
  }
  if (!(out.fontSize! > 0)) out.fontSize = DEFAULT_SETTINGS.fontSize;
  return out;
}

export async function prepareExit() {
  await flushAll();
  await saveStateNow();
}

/** Quit from the app menu / Cmd+Q: write pending edits and the session first. */
export async function quitApp() {
  try {
    await prepareExit();
  } finally {
    await ipc.exitApp();
  }
}

/** An unexpected UI error: log it, and make sure every tab's edits are on disk. */
async function preserve(error: unknown) {
  const message = error instanceof Error ? `${error.message}\n${error.stack ?? ""}` : String(error);
  try {
    await flushAll();
    await saveStateNow();
  } finally {
    void ipc.logError(`UI error: ${message}`).catch(() => undefined);
  }
}

// ---------------------------------------------------------------------------------------------
// Tabs
// ---------------------------------------------------------------------------------------------

export function setActive(id: string | null) {
  if (get().activeId === id) return;
  set({ activeId: id, cursor: { line: 1, column: 1, selected: 0 } });
  if (id) void ensureLoaded(id);
  saveStateSoon();
}

export function newTab() {
  const tab = blankTab({ id: newId(), title: nextNoteName(), loaded: true });
  editors.resetState(tab.id, "");
  set((s) => ({ tabs: [...s.tabs, tab] }));
  setActive(tab.id);
  saveStateSoon();
}

/** Opens a file in a new tab, or selects the tab it is already open in. Null if it can't be read. */
export async function openFile(path: string): Promise<Tab | null> {
  const existing = get().tabs.find((t) => samePath(t.filePath, path));
  if (existing) {
    setActive(existing.id);
    return existing;
  }
  let content;
  try {
    content = await ipc.readFile(path);
  } catch (e) {
    // No tab for a file we couldn't read: an empty tab bound to it would overwrite it on save.
    await ui.alert("Can't open file", `${basename(path)} could not be opened.\n\n${e}`);
    return null;
  }
  const tab = blankTab({
    id: newId(),
    title: basename(path),
    filePath: path,
    syntaxName: languageForPath(path),
    loaded: true,
    original: content.text,
    encoding: content.encoding,
    eol: content.eol ?? get().info.defaultEol,
    lastKnownModifiedMs: content.stat.modifiedMs,
    tailLength: content.stat.length,
    size: utf8Length(content.text),
  });
  editors.resetState(tab.id, content.text, await editorConfigFor(tab));
  set((s) => ({ tabs: [...s.tabs, tab] }));
  setActive(tab.id);
  saveStateSoon();
  return tab;
}

/**
 * Saves a tab: a note to its cache, a file to its path, or (with `saveAsPath`) to a new path.
 * Save As on a note exports a copy and the tab stays a note. Returns false, after telling the user
 * why, when nothing was written; the tab then keeps its unsaved changes.
 */
export async function saveTab(id: string, saveAsPath?: string): Promise<boolean> {
  await ensureLoaded(id);
  cancelSync(id);
  const tab = findTab(id);
  const text = editors.getText(id);
  if (!tab || text === null) return false;

  if (tab.isNote) {
    if (saveAsPath) return (await writeFile(saveAsPath, text, "UTF-8", get().info.defaultEol)) !== null;
    try {
      await ipc.saveCache(id, text);
    } catch (e) {
      await ui.alert("Can't save note", `${tab.title} could not be saved. Your changes are still in NoteMode.\n\n${e}`);
      return false;
    }
    patchTab(id, { original: text, dirty: false, hasCache: false, size: utf8Length(text) });
    set({ notes: await ipc.notesUpdate(id, tab.title, tab.syntaxName) });
    saveStateSoon();
    return true;
  }

  const target = saveAsPath ?? tab.filePath;
  if (!target) return false;
  const stat = await writeFile(target, text, tab.encoding, tab.eol);
  if (!stat) {
    scheduleSync(id); // keep the edits cached
    return false;
  }
  const patch: Partial<Tab> = {
    original: text,
    dirty: false,
    hasCache: false,
    lastKnownModifiedMs: stat.modifiedMs,
    tailLength: stat.length,
    acknowledged: false,
    externalChanged: false,
    size: utf8Length(text),
  };
  if (saveAsPath) {
    patch.filePath = saveAsPath;
    patch.title = basename(saveAsPath);
    patch.syntaxName = languageForPath(saveAsPath);
    patch.isPreview = tab.isPreview && canPreview(patch.syntaxName);
    if (extension(saveAsPath) !== ".log") patch.isTailing = false;
  }
  patchTab(id, patch);
  // A pending cache write would bring the edits back as "unsaved" on the next launch.
  await ipc.deleteCache(id).catch(() => undefined);
  if (saveAsPath) await refreshEditorConfig(id);
  saveStateSoon();
  return true;
}

async function writeFile(path: string, text: string, encoding: TextEncoding, eol: LineEnding) {
  try {
    return await ipc.saveFile(path, text, encoding, eol);
  } catch (e) {
    await ui.alert("Can't save file", `${basename(path)} could not be saved. Your changes are still in NoteMode.\n\n${e}`);
    return null;
  }
}

/** Removes tabs without asking (callers have already asked). File tabs lose their cache. */
export function removeTabs(ids: string[]) {
  if (!ids.length) return;
  const s = get();
  const index = s.tabs.findIndex((t) => t.id === s.activeId);
  const remaining = s.tabs.filter((t) => !ids.includes(t.id));
  for (const id of ids) {
    const tab = s.tabs.find((t) => t.id === id);
    closed.add(id);
    cancelSync(id);
    editors.disposeState(id);
    // Notes persist; their cache is their content.
    if (tab && !tab.isNote) void ipc.deleteCache(id);
  }
  let activeId = s.activeId;
  if (activeId && ids.includes(activeId)) {
    // Next tab to the right, or the previous one when it was the rightmost.
    activeId = remaining.length ? remaining[Math.min(Math.max(index, 0), remaining.length - 1)].id : null;
  }
  set({ tabs: remaining });
  setActive(activeId);
  saveStateSoon();
}

/** Closes tabs with no unsaved changes. */
export function closeUnchanged() {
  removeTabs(get().tabs.filter((t) => !hasUnsavedChanges(t)).map((t) => t.id));
}

export function renameTab(id: string, title: string) {
  const tab = findTab(id);
  if (!tab) return;
  patchTab(id, { title });
  if (tab.isNote) void ipc.notesUpdate(id, title, tab.syntaxName).then((notes) => set({ notes }));
  saveStateSoon();
}

export function moveTab(from: number, to: number) {
  set((s) => {
    const tabs = [...s.tabs];
    const [t] = tabs.splice(from, 1);
    tabs.splice(Math.max(0, Math.min(to, tabs.length)), 0, t);
    return { tabs };
  });
  saveStateSoon();
}

/** Saves every tab with unsaved changes that has somewhere to go (untitled tabs are skipped). */
export async function saveAll() {
  for (const t of [...get().tabs]) {
    if (!hasUnsavedChanges(t) || (!t.isNote && !t.filePath)) continue;
    await ensureLoaded(t.id);
    await flushTab(t.id);
    if (findTab(t.id)?.dirty) await saveTab(t.id);
  }
  saveStateSoon();
}

export async function setSyntax(id: string, syntaxName: string) {
  const tab = findTab(id);
  if (!tab) return;
  patchTab(id, { syntaxName, isPreview: tab.isPreview && canPreview(syntaxName) });
  if (tab.isNote) set({ notes: await ipc.notesUpdate(id, tab.title, syntaxName) });
  await refreshEditorConfig(id);
  saveStateSoon();
}

export function setEncoding(id: string, encoding: TextEncoding) {
  patchTab(id, { encoding });
  toast.info(`Saved as ${encoding} from now on. Save the file to convert it.`);
}

export function setEol(id: string, eol: LineEnding) {
  patchTab(id, { eol });
  toast.info(`Line endings will be ${eol} when the file is saved.`);
}

export function togglePreview(id: string | null = get().activeId) {
  const tab = id ? findTab(id) : null;
  if (!tab || !canPreview(tab.syntaxName)) return;
  patchTab(tab.id, { isPreview: !tab.isPreview });
}

async function refreshEditorConfig(id: string) {
  const tab = findTab(id);
  if (tab && id === get().activeId) editors.reconfigure(await editorConfigFor(tab));
}

// ---------------------------------------------------------------------------------------------
// Reload, tailing and external changes
// ---------------------------------------------------------------------------------------------

/** Replaces the tab's text with the file on disk (clearing undo, like the old editor). */
export async function reloadFromDisk(id: string) {
  const tab = findTab(id);
  if (!tab || tab.isNote || !tab.filePath) return;
  try {
    const c = await ipc.readFile(tab.filePath);
    cancelSync(id);
    const next: Tab = {
      ...tab,
      loaded: true,
      original: c.text,
      encoding: c.encoding,
      eol: c.eol ?? tab.eol,
      lastKnownModifiedMs: c.stat.modifiedMs,
      tailLength: c.stat.length,
      externalChanged: false,
      acknowledged: false,
      dirty: false,
      hasCache: false,
      size: utf8Length(c.text),
    };
    editors.resetState(id, c.text, await editorConfigFor(next));
    patchTab(id, next);
    await ipc.deleteCache(id).catch(() => undefined);
    if (next.isTailing) editors.scrollToEnd(id);
  } catch {
    // Mid-write or locked: the next check tries again.
    patchTab(id, { externalChanged: false });
  }
}

/**
 * Tailing (.log files): the tab is read-only, checked every second, reloaded when the file changes
 * and scrolled to the end. Turning it on reloads the file, so it is refused with unsaved changes.
 */
export async function toggleTail(id: string | null = get().activeId) {
  const tab = id ? findTab(id) : null;
  if (!tab || !canTail(tab)) return;
  if (tab.isTailing) {
    patchTab(tab.id, { isTailing: false });
    await refreshEditorConfig(tab.id);
    saveStateSoon();
    return;
  }
  await ensureLoaded(tab.id);
  await flushTab(tab.id);
  const current = findTab(tab.id);
  if (!current || hasUnsavedChanges(current)) {
    toast.info("Save or undo your changes before following the file.");
    return;
  }
  patchTab(tab.id, { isTailing: true, acknowledged: false });
  await reloadFromDisk(tab.id);
  saveStateSoon();
}

/** A watched file changed on disk: reload a clean tab silently, ask when there are edits. */
async function handleExternalChange(id: string) {
  await ensureLoaded(id);
  await flushTab(id);
  const tab = findTab(id);
  if (!tab) return;
  if (!tab.dirty) {
    await reloadFromDisk(id);
    return;
  }
  const choice = await ui.choose(
    `${tab.title} changed`,
    "The file has been modified outside of NoteMode.\nYou have unsaved changes in NoteMode.",
    [
      { key: "reload", label: "Reload and Discard My Changes", kind: "ghost" },
      { key: "keep", label: "Keep My Changes", kind: "primary" },
    ],
    "keep",
  );
  if (choice === "reload") await reloadFromDisk(id);
  else patchTab(id, { acknowledged: true, externalChanged: false });
}

/** True while the file on disk should be polled for changes by another program. */
const isWatching = (t: Tab) => !t.isNote && !!t.filePath && t.lastKnownModifiedMs !== null && !t.acknowledged && !t.externalChanged;

let watcherStarted = false;

/** Every second for tailed tabs, every third second for the rest (the old FileChangeService). */
function startWatcher() {
  if (watcherStarted) return;
  watcherStarted = true;
  let tick = 0;
  let checking = false;
  setInterval(async () => {
    if (checking) return;
    const checkAll = tick++ % 3 === 0;
    const watched = get().tabs.filter((t) => isWatching(t) && (checkAll || t.isTailing));
    if (!watched.length) return;
    checking = true;
    try {
      const stats = await ipc.statFiles(watched.map((t) => t.filePath!));
      watched.forEach((w, i) => {
        const st = stats[i];
        const tab = findTab(w.id);
        if (!st || !tab || !isWatching(tab)) return;
        const timeChanged = st.modifiedMs !== tab.lastKnownModifiedMs;
        // Windows can leave the write time stale while a writer holds the log open.
        const lengthChanged = tab.isTailing && st.length !== tab.tailLength;
        if (timeChanged || lengthChanged) {
          patchTab(tab.id, { externalChanged: true });
          void handleExternalChange(tab.id);
        }
      });
    } catch {
      // Try again next tick.
    } finally {
      checking = false;
    }
  }, 1000);
}

// ---------------------------------------------------------------------------------------------
// Ephemeral mode (launched to open specific files)
// ---------------------------------------------------------------------------------------------

function enterEphemeral() {
  held = get().tabs;
  heldActiveId = get().activeId;
  set({ tabs: [], activeId: null, ephemeral: true });
}

/** "Keep in workspace": brings the saved workspace back, with the opened files after it. */
export function pinEphemeral() {
  if (!get().ephemeral) return;
  const visible = get().tabs;
  const restored = held.filter((t) => !visible.some((v) => v.id === t.id || samePath(v.filePath, t.filePath)));
  held = [];
  set({ tabs: [...restored, ...visible], ephemeral: false, activeId: visible[0]?.id ?? restored[0]?.id ?? null });
  const active = get().activeId;
  if (active) void ensureLoaded(active);
  saveStateSoon();
}

// ---------------------------------------------------------------------------------------------
// Notes
// ---------------------------------------------------------------------------------------------

/** Turns a file tab into a note: the text now lives only in the cache. Syntax is kept. */
export async function saveAsNote(id: string | null = get().activeId) {
  const tab = id ? findTab(id) : null;
  if (!tab || tab.isNote) return;
  await ensureLoaded(tab.id);
  cancelSync(tab.id);
  const text = editors.getText(tab.id) ?? "";
  try {
    await ipc.saveCache(tab.id, text);
  } catch (e) {
    await ui.alert("Can't save note", String(e));
    return;
  }
  patchTab(tab.id, {
    isNote: true,
    isTailing: false,
    filePath: null,
    lastKnownModifiedMs: null,
    externalChanged: false,
    acknowledged: false,
    original: text,
    dirty: false,
    hasCache: false,
  });
  set({ notes: await ipc.notesCreate(tab.id, tab.title, tab.syntaxName) });
  await refreshEditorConfig(tab.id);
  saveStateSoon();
  toast.success(`Saved "${tab.title}" as a note`);
}

export function openNote(note: NoteState) {
  if (get().tabs.some((t) => t.id === note.id)) {
    setActive(note.id);
    return;
  }
  closed.delete(note.id);
  const tab = blankTab({ id: note.id, title: note.title, isNote: true, syntaxName: note.syntaxName || PLAIN_TEXT });
  set((s) => ({ tabs: [...s.tabs, tab] }));
  setActive(note.id);
  saveStateSoon();
}

/** Deletes a note and its content, closing its tab. */
export async function deleteNote(id: string) {
  if (get().tabs.some((t) => t.id === id)) removeTabs([id]);
  held = held.filter((t) => t.id !== id);
  set({ notes: await ipc.notesDelete(id) });
  saveStateSoon();
}

export async function renameNote(id: string, title: string) {
  const note = get().notes.notes.find((n) => n.id === id);
  if (!note) return;
  if (findTab(id)) patchTab(id, { title });
  set({ notes: await ipc.notesUpdate(id, title, findTab(id)?.syntaxName ?? note.syntaxName) });
  saveStateSoon();
}

export async function createFolder(parentId: string | null, name = "New Folder") {
  set({ notes: await ipc.notesCreateFolder(newId(), name, parentId) });
}

export async function renameFolder(id: string, name: string) {
  set({ notes: await ipc.notesRenameFolder(id, name) });
}

/** Deletes a folder, its subfolders and every note in them. */
export async function deleteFolder(id: string) {
  const r = await ipc.notesDeleteFolder(id);
  const open = get().tabs.filter((t) => r.deletedNoteIds.includes(t.id)).map((t) => t.id);
  for (const nid of open) closed.add(nid);
  removeTabs(open);
  held = held.filter((t) => !r.deletedNoteIds.includes(t.id));
  set({ notes: r.notes });
  saveStateSoon();
}

export async function moveNote(id: string, folderId: string | null) {
  set({ notes: await ipc.notesMoveNote(id, folderId) });
}

export async function moveFolder(id: string, parentId: string | null) {
  set({ notes: await ipc.notesMoveFolder(id, parentId) });
}

// ---------------------------------------------------------------------------------------------
// Settings and panels
// ---------------------------------------------------------------------------------------------

export function updateSettings(patch: Partial<Settings>) {
  const prev = get().settings;
  const settings = { ...prev, ...patch };
  set({ settings });
  if (patch.useLightTheme !== undefined && patch.useLightTheme !== prev.useLightTheme) applyTheme(settings.useLightTheme);
  if (patch.showLineNumbers !== undefined || patch.showWhitespace !== undefined) {
    const a = activeTab();
    if (a) void refreshEditorConfig(a.id);
  }
  saveStateSoon();
}

export const setFontSize = (size: number) => updateSettings({ fontSize: Math.min(72, Math.max(6, Math.round(size * 10) / 10)) });
export const zoomPercent = (fontSize: number) => Math.round((fontSize / 10) * 100);
