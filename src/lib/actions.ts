// User-facing flows that involve dialogs: open, save / save as, closing with a prompt.

import { open, save } from "@tauri-apps/plugin-dialog";
import { revealItemInDir } from "@tauri-apps/plugin-opener";
import * as session from "../stores/session";
import { useSession } from "../stores/session";
import { toast } from "../stores/toast";
import { ui } from "../stores/ui";
import { dirname } from "./format";

const ALL_FILES = [{ name: "All files", extensions: ["*"] }];

export async function openFiles() {
  const r = await open({ title: "Open", multiple: true, directory: false, filters: ALL_FILES });
  const files = Array.isArray(r) ? r : r ? [r] : [];
  for (const f of files) await session.openFile(f);
}

/** Save; untitled tabs ask where. Returns false when nothing was saved. */
export async function saveTab(id: string | null = useSession.getState().activeId): Promise<boolean> {
  const tab = id ? session.findTab(id) : null;
  if (!tab) return false;
  if (!tab.isNote && !tab.filePath) return saveTabAs(tab.id);
  return session.saveTab(tab.id);
}

/** Save As. For a note this exports a copy; the tab stays a note. */
export async function saveTabAs(id: string | null = useSession.getState().activeId): Promise<boolean> {
  const tab = id ? session.findTab(id) : null;
  if (!tab) return false;
  const suggested = tab.filePath ?? (/\.[^.\\/]+$/.test(tab.title) ? tab.title : `${tab.title}.txt`);
  const path = await save({ title: tab.isNote ? "Export Note" : "Save As", defaultPath: suggested, filters: ALL_FILES });
  if (!path) return false;
  return session.saveTab(tab.id, path);
}

/** Closes a tab, asking first when it has unsaved changes. False if the user cancelled or the save failed. */
export async function closeTab(id: string | null = useSession.getState().activeId): Promise<boolean> {
  if (!id || !session.findTab(id)) return true;
  // Load a restored tab's cached edits so `dirty` tells the truth before asking.
  await session.ensureLoaded(id);
  await session.flushTab(id);
  const tab = session.findTab(id);
  if (!tab) return true;
  if (tab.dirty) {
    session.setActive(id);
    const choice = await ui.choose(
      "Unsaved changes",
      `Do you want to save changes to ${tab.title}?`,
      [
        { key: "discard", label: "Don't Save", kind: "ghost" },
        { key: "cancel", label: "Cancel", kind: "ghost" },
        { key: "save", label: "Save", kind: "primary" },
      ],
      "cancel",
    );
    if (choice === "cancel") return false;
    // Keep the tab (and its edits) open if the save was cancelled or failed.
    if (choice === "save" && !(await saveTab(id))) return false;
  }
  session.removeTabs([id]);
  return true;
}

/** Closes tabs one by one, stopping at the first the user keeps. */
async function closeMany(ids: string[]) {
  for (const id of ids) if (!(await closeTab(id))) return;
}

const tabIds = () => useSession.getState().tabs.map((t) => t.id);

export const closeOthers = (id: string) => closeMany(tabIds().filter((t) => t !== id));
export const closeToRight = (id: string) => closeMany(tabIds().slice(tabIds().indexOf(id) + 1));
export const closeToLeft = (id: string) => closeMany(tabIds().slice(0, tabIds().indexOf(id)));
export const closeAll = () => closeMany(tabIds());

export async function renameTab(id: string) {
  const tab = session.findTab(id);
  if (!tab) return;
  const title = await ui.prompt("Rename", "Name", tab.title, "Rename");
  if (title && title !== tab.title) session.renameTab(id, title);
}

export async function copyPath(id: string) {
  const path = session.findTab(id)?.filePath;
  if (!path) return;
  await navigator.clipboard.writeText(path);
  toast.info("Path copied");
}

export async function reveal(id: string) {
  const path = session.findTab(id)?.filePath;
  if (!path) return;
  try {
    await revealItemInDir(path);
  } catch (e) {
    toast.error(`Couldn't show ${path}: ${e}`);
  }
}

export async function pickFolder(defaultPath?: string | null): Promise<string | null> {
  const r = await open({ title: "Choose a folder", directory: true, multiple: false, defaultPath: defaultPath ?? undefined });
  return typeof r === "string" ? r : null;
}

export const folderOf = (path: string | null | undefined) => (path ? dirname(path) : null);
