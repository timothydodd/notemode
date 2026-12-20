import { getCurrentWindow } from "@tauri-apps/api/window";
import { FilePlus, FolderOpen, NotebookPen, Save, Search, Settings, X } from "lucide-react";
import * as actions from "../lib/actions";
import * as edit from "../lib/editCommands";
import { openFind } from "../lib/editors";
import { canPreview } from "../lib/languages";
import * as session from "../stores/session";
import { activeTab, useSession } from "../stores/session";
import { useUiStore, type MenuItemSpec } from "../stores/ui";

export type MenuName = "File" | "Edit" | "View" | "Tools";
export const MENU_NAMES: MenuName[] = ["File", "Edit", "View", "Tools"];

export const openSearchPanel = () => {
  session.updateSettings({ searchPanelOpen: true });
  useUiStore.getState().focusSearch();
};

/** The File / Edit / View / Tools menus, shared by the in-window menu bar (Windows/Linux) and the
 *  native macOS menu bar (which uses its own Edit menu). */
export function useAppMenus(): Record<MenuName, MenuItemSpec[]> {
  const tab = useSession(activeTab);
  const settings = useSession((s) => s.settings);
  const hasTabs = useSession((s) => s.tabs.length > 0);
  const setSettingsOpen = useUiStore((s) => s.setSettingsOpen);
  const sep: MenuItemSpec = { separator: true, label: "" };

  return {
    File: [
      { label: "New", icon: <FilePlus size={14} />, shortcut: "Ctrl+N", onSelect: () => session.newTab() },
      { label: "Open...", icon: <FolderOpen size={14} />, shortcut: "Ctrl+O", onSelect: () => void actions.openFiles() },
      sep,
      { label: "Save", icon: <Save size={14} />, shortcut: "Ctrl+S", disabled: !tab, onSelect: () => void actions.saveTab() },
      { label: "Save As...", shortcut: "Ctrl+Shift+S", disabled: !tab, onSelect: () => void actions.saveTabAs() },
      { label: "Save All", shortcut: "Ctrl+Shift+A", disabled: !hasTabs, onSelect: () => void session.saveAll() },
      { label: "Save As Note", icon: <NotebookPen size={14} />, disabled: !tab || tab.isNote, onSelect: () => void session.saveAsNote() },
      sep,
      { label: "Close Tab", icon: <X size={14} />, shortcut: "Ctrl+W", disabled: !tab, onSelect: () => void actions.closeTab() },
      { label: "Close All Tabs", disabled: !hasTabs, onSelect: () => void actions.closeAll() },
      sep,
      { label: "Exit", shortcut: "Alt+F4", onSelect: () => void getCurrentWindow().close() },
    ],
    Edit: [
      { label: "Undo", shortcut: "Ctrl+Z", disabled: !tab, onSelect: edit.undo },
      { label: "Redo", shortcut: "Ctrl+Y", disabled: !tab, onSelect: edit.redo },
      sep,
      { label: "Cut", shortcut: "Ctrl+X", disabled: !tab, onSelect: edit.cut },
      { label: "Copy", shortcut: "Ctrl+C", disabled: !tab, onSelect: edit.copy },
      { label: "Paste", shortcut: "Ctrl+V", disabled: !tab, onSelect: edit.paste },
      { label: "Select All", shortcut: "Ctrl+A", disabled: !tab, onSelect: edit.selectAll },
      sep,
      { label: "Find...", shortcut: "Ctrl+F", disabled: !tab, onSelect: () => openFind(false) },
      { label: "Replace...", shortcut: "Ctrl+H", disabled: !tab, onSelect: () => openFind(true) },
      { label: "Search in Tabs and Files...", icon: <Search size={14} />, shortcut: "Ctrl+Shift+F", onSelect: openSearchPanel },
    ],
    View: [
      { label: "Show Line Numbers", checked: settings.showLineNumbers, onSelect: () => session.updateSettings({ showLineNumbers: !settings.showLineNumbers }) },
      { label: "Show Whitespace", shortcut: "Ctrl+Shift+W", checked: settings.showWhitespace, onSelect: () => session.updateSettings({ showWhitespace: !settings.showWhitespace }) },
      {
        label: "Markdown Preview",
        shortcut: "Ctrl+Shift+V",
        checked: !!tab?.isPreview,
        disabled: !tab || !canPreview(tab.syntaxName),
        onSelect: () => session.togglePreview(),
      },
      sep,
      { label: "Explorer Panel", shortcut: "Ctrl+E", checked: settings.explorerPanelOpen, onSelect: () => session.updateSettings({ explorerPanelOpen: !settings.explorerPanelOpen }) },
      { label: "Notes Panel", shortcut: "Ctrl+Shift+N", checked: settings.notesPanelOpen, onSelect: () => session.updateSettings({ notesPanelOpen: !settings.notesPanelOpen }) },
      sep,
      { label: "Zoom In", shortcut: "Ctrl+=", onSelect: () => session.setFontSize(settings.fontSize + 1) },
      { label: "Zoom Out", shortcut: "Ctrl+-", onSelect: () => session.setFontSize(settings.fontSize - 1) },
      { label: "Reset Zoom", shortcut: "Ctrl+0", onSelect: () => session.setFontSize(10) },
      sep,
      { label: "Light Theme", checked: settings.useLightTheme, onSelect: () => session.updateSettings({ useLightTheme: !settings.useLightTheme }) },
    ],
    Tools: [{ label: "Settings...", icon: <Settings size={14} />, shortcut: "Ctrl+,", onSelect: () => setSettingsOpen(true) }],
  };
}
