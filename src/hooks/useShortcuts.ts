import { useEffect } from "react";
import * as actions from "../lib/actions";
import { openFind } from "../lib/editors";
import { isMac } from "../lib/platform";
import * as session from "../stores/session";
import { activeTab, useSession } from "../stores/session";
import { useUiStore } from "../stores/ui";
import { overlaysOpen } from "../components/ui";
import { openSearchPanel } from "./useAppMenus";

/**
 * Window-level shortcuts, in the capture phase so the editor can't swallow them (the old
 * OnPreviewKeyDown). Written Windows-style; on macOS Cmd replaces Ctrl, and Find and Replace is
 * Cmd+Option+F. Undo/redo and the editor's own keys (Ctrl+Z/Y, Ctrl+A, …) are left to CodeMirror.
 */
export function useShortcuts() {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (overlaysOpen() || e.defaultPrevented) return;
      const mod = isMac ? e.metaKey : e.ctrlKey;
      const handled = () => {
        e.preventDefault();
        e.stopPropagation();
      };
      const s = useSession.getState();
      const tab = activeTab(s);

      if (e.key === "Escape" && !mod) {
        // Esc closes the side panel that has focus.
        const panel = (document.activeElement as HTMLElement | null)?.closest<HTMLElement>("[data-panel]")?.dataset.panel;
        if (panel === "search") session.updateSettings({ searchPanelOpen: false });
        else if (panel === "explorer") session.updateSettings({ explorerPanelOpen: false });
        else if (panel === "notes") session.updateSettings({ notesPanelOpen: false });
        else return;
        handled();
        return;
      }

      // Ctrl+Tab cycles tabs on every platform (Cmd+Tab belongs to macOS).
      if (e.ctrlKey && e.key === "Tab") {
        handled();
        const i = s.tabs.findIndex((t) => t.id === s.activeId);
        const n = s.tabs.length;
        if (n) session.setActive(s.tabs[(i + (e.shiftKey ? -1 : 1) + n) % n].id);
        return;
      }

      if (!mod) return;
      const code = e.code;

      // Fallback for the app menu's Quit (which normally takes Cmd+Q itself).
      if (isMac && !e.altKey && !e.shiftKey && code === "KeyQ") {
        handled();
        void session.quitApp();
        return;
      }
      if (isMac && e.altKey && code === "KeyF") {
        handled();
        if (tab) openFind(true);
        return;
      }
      if (e.altKey) return;

      if (e.shiftKey) {
        switch (code) {
          case "KeyS":
            handled();
            void actions.saveTabAs();
            return;
          case "KeyA":
            handled();
            void session.saveAll();
            return;
          case "KeyW":
            handled();
            session.updateSettings({ showWhitespace: !s.settings.showWhitespace });
            return;
          case "KeyF":
            handled();
            openSearchPanel();
            return;
          case "KeyN":
            handled();
            session.updateSettings({ notesPanelOpen: !s.settings.notesPanelOpen });
            return;
          case "KeyV":
            if (tab?.syntaxName === "MarkDown") {
              handled();
              session.togglePreview();
            }
            return;
        }
        return;
      }

      switch (code) {
        case "KeyN":
          handled();
          session.newTab();
          return;
        case "KeyO":
          handled();
          void actions.openFiles();
          return;
        case "KeyS":
          handled();
          void actions.saveTab();
          return;
        case "KeyW":
          handled();
          void actions.closeTab();
          return;
        case "KeyE":
          handled();
          session.updateSettings({ explorerPanelOpen: !s.settings.explorerPanelOpen });
          return;
        case "KeyF":
          if (!tab || tab.isPreview) return;
          handled();
          openFind(false);
          return;
        case "KeyH":
          if (isMac || !tab || tab.isPreview) return;
          handled();
          openFind(true);
          return;
        case "Equal":
        case "NumpadAdd":
          handled();
          session.setFontSize(s.settings.fontSize + 1);
          return;
        case "Minus":
        case "NumpadSubtract":
          handled();
          session.setFontSize(s.settings.fontSize - 1);
          return;
        case "Digit0":
        case "Numpad0":
          handled();
          session.setFontSize(10);
          return;
        case "Comma":
          handled();
          useUiStore.getState().setSettingsOpen(true);
          return;
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, []);
}
