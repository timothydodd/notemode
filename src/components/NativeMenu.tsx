import { useEffect, useMemo, useRef, useState } from "react";
import { Menu, type CheckMenuItemOptions, type MenuItemOptions, type PredefinedMenuItemOptions, type SubmenuOptions } from "@tauri-apps/api/menu";
import { MENU_NAMES, useAppMenus, type MenuName } from "../hooks/useAppMenus";
import type { MenuItemSpec } from "../stores/ui";
import { updatesEnabled } from "../lib/ipc";
import { quitApp } from "../stores/session";
import { useUiStore } from "../stores/ui";

type Item = MenuItemOptions | PredefinedMenuItemOptions | SubmenuOptions | CheckMenuItemOptions;

/** Items macOS puts elsewhere: Exit is the app menu's Quit, Settings lives in the app menu, and the
 *  clipboard/undo items come from the native Edit menu. */
const MOVED = new Set(["Exit", "Settings...", "Undo", "Redo", "Cut", "Copy", "Paste", "Select All"]);

/** Drops moved items and any separator left leading, trailing or doubled up. */
function macItems(items: MenuItemSpec[]): MenuItemSpec[] {
  const kept = items.filter((i) => !MOVED.has(i.label));
  return kept.filter((i, n) => !i.separator || (n > 0 && n < kept.length - 1 && !kept[n - 1].separator));
}

/**
 * Installs the native macOS menu bar: the app menu (About, Check for Updates in the Drydock build,
 * Settings, Quit), File, Edit (native undo/clipboard items plus Find), View and Window. Renders
 * nothing.
 *
 * Items carry no accelerators (except Quit): `useShortcuts` already handles the keys, and a native
 * accelerator would run the action a second time.
 */
export default function NativeMenu() {
  const menus = useAppMenus();
  const menusRef = useRef(menus);
  menusRef.current = menus;
  // Only the Drydock build can update itself; the updates plugin (Rust) handles the click by id.
  const [canUpdate, setCanUpdate] = useState(false);
  useEffect(() => {
    updatesEnabled().then(setCanUpdate, () => setCanUpdate(false));
  }, []);

  const signature = useMemo(() => JSON.stringify(MENU_NAMES.map((name) => macItems(menus[name]).map((i) => [i.label, i.separator, i.disabled, i.checked]))), [menus]);

  const chain = useRef<Promise<void>>(Promise.resolve());
  useEffect(() => {
    chain.current = chain.current.then(async () => {
      try {
        const toNative = (name: MenuName): Item[] =>
          macItems(menusRef.current[name]).map((spec, n): Item => {
            if (spec.separator) return { item: "Separator" };
            const id = `${name}:${n}`;
            const action = () => macItems(menusRef.current[name])[n]?.onSelect?.();
            if (spec.checked !== undefined) return { id, text: spec.label, enabled: !spec.disabled, checked: spec.checked, action };
            return { id, text: spec.label, enabled: !spec.disabled && !!spec.onSelect, action };
          });
        const openSettings = () => useUiStore.getState().setSettingsOpen(true);

        const menu = await Menu.new({
          items: [
            {
              text: "NoteMode",
              items: [
                { id: "about", text: "About NoteMode", action: openSettings },
                ...(canUpdate ? [{ id: "drydock-check-updates", text: "Check for Updates…" }] : []),
                { item: "Separator" },
                { id: "settings", text: "Settings...", action: openSettings },
                { item: "Separator" },
                { item: "Services" },
                { item: "Separator" },
                { item: "Hide" },
                { item: "HideOthers" },
                { item: "ShowAll" },
                { item: "Separator" },
                // Not the predefined Quit: that terminates without letting the UI cache the last
                // keystrokes. This one flushes first.
                { id: "quit", text: "Quit NoteMode", accelerator: "CmdOrCtrl+Q", action: () => void quitApp() },
              ],
            },
            { text: "File", items: toNative("File") },
            {
              text: "Edit",
              items: [
                { item: "Undo" },
                { item: "Redo" },
                { item: "Separator" },
                { item: "Cut" },
                { item: "Copy" },
                { item: "Paste" },
                { item: "SelectAll" },
                { item: "Separator" },
                ...toNative("Edit"),
              ],
            },
            { text: "View", items: toNative("View") },
            { text: "Window", items: [{ item: "Minimize" }, { item: "Maximize" }, { item: "Fullscreen" }, { item: "Separator" }, { item: "BringAllToFront" }] },
          ],
        });
        const previous = await menu.setAsAppMenu();
        await previous?.close();
      } catch (e) {
        console.error("Failed to build the macOS menu", e);
      }
    });
  }, [signature, canUpdate]);

  return null;
}
