import { useEffect, useState } from "react";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { getCurrentWindow } from "@tauri-apps/api/window";
import ContextMenu from "./components/ContextMenu";
import { DialogHost, Toasts } from "./components/Dialogs";
import Editor from "./components/Editor";
import ErrorBoundary from "./components/ErrorBoundary";
import ExplorerPanel from "./components/ExplorerPanel";
import NotesPanel from "./components/NotesPanel";
import Pickers from "./components/Pickers";
import SearchPanel from "./components/SearchPanel";
import SettingsDialog from "./components/SettingsDialog";
import Splitter from "./components/Splitter";
import StatusBar from "./components/StatusBar";
import TabStrip from "./components/TabStrip";
import TitleBar from "./components/TitleBar";
import { useShortcuts } from "./hooks/useShortcuts";
import * as ipc from "./lib/ipc";
import { isMac } from "./lib/platform";
import * as session from "./stores/session";
import { activeTab, useSession } from "./stores/session";

const MIN_PANEL = 180;

export default function App() {
  const ready = useSession((s) => s.ready);
  const settings = useSession((s) => s.settings);
  const title = useSession((s) => activeTab(s)?.title);
  const [error, setError] = useState<string | null>(null);
  useShortcuts();

  useEffect(() => {
    session
      .init()
      .catch((e) => setError(String(e)))
      // Show the window once the session has rendered (no white flash). Not requestAnimationFrame:
      // macOS doesn't run frames for a hidden window, so that would wait for the 3 s fallback.
      .finally(() => setTimeout(() => void ipc.showWindow(), 0));
  }, []);

  // Files dropped on the window open in tabs.
  useEffect(() => {
    const unlisten = getCurrentWebview().onDragDropEvent(async (e) => {
      if (e.payload.type !== "drop") return;
      for (const p of e.payload.paths) await session.openFile(p);
    });
    return () => void unlisten.then((fn) => fn());
  }, []);

  // macOS shows the window title in its native title bar.
  useEffect(() => {
    if (isMac) void getCurrentWindow().setTitle(title ? `${title} — NoteMode` : "NoteMode").catch(() => undefined);
  }, [title]);

  if (error) return <div className="flex h-full items-center justify-center p-8 text-sm text-critical select-text">NoteMode couldn't start: {error}</div>;
  if (!ready) return <div className="h-full bg-editor" />;

  const leftOpen = settings.searchPanelOpen || settings.explorerPanelOpen;
  const leftKey = settings.searchPanelOpen ? "searchPanelWidth" : "explorerPanelWidth";
  const leftWidth = Math.max(MIN_PANEL, settings[leftKey]);
  const notesWidth = Math.max(MIN_PANEL, settings.notesPanelWidth);

  return (
    <div className="flex h-full flex-col">
      <TitleBar />
      <div className="flex min-h-0 flex-1">
        {leftOpen && (
          <>
            <aside className="flex shrink-0 flex-col border-r border-border-light" style={{ width: leftWidth }}>
              {settings.searchPanelOpen && (
                <div data-panel="search" className="min-h-0 flex-1">
                  <ErrorBoundary>
                    <SearchPanel onClose={() => session.updateSettings({ searchPanelOpen: false })} />
                  </ErrorBoundary>
                </div>
              )}
              {settings.explorerPanelOpen && (
                <div data-panel="explorer" className={`min-h-0 flex-1 ${settings.searchPanelOpen ? "border-t border-border" : ""}`}>
                  <ErrorBoundary>
                    <ExplorerPanel onClose={() => session.updateSettings({ explorerPanelOpen: false })} />
                  </ErrorBoundary>
                </div>
              )}
            </aside>
            <Splitter direction="vertical" onDelta={(dx) => session.updateSettings({ [leftKey]: Math.max(MIN_PANEL, useSession.getState().settings[leftKey] + dx) })} />
          </>
        )}
        <main className="flex min-w-0 flex-1 flex-col">
          <TabStrip />
          <ErrorBoundary resetKey={title}>
            <Editor />
          </ErrorBoundary>
        </main>
        {settings.notesPanelOpen && (
          <>
            <Splitter direction="vertical" onDelta={(dx) => session.updateSettings({ notesPanelWidth: Math.max(MIN_PANEL, useSession.getState().settings.notesPanelWidth - dx) })} />
            <aside data-panel="notes" className="shrink-0 border-l border-border-light" style={{ width: notesWidth }}>
              <ErrorBoundary>
                <NotesPanel onClose={() => session.updateSettings({ notesPanelOpen: false })} />
              </ErrorBoundary>
            </aside>
          </>
        )}
      </div>
      <StatusBar />
      <ContextMenu />
      <Pickers />
      <SettingsDialog />
      <DialogHost />
      <Toasts />
    </div>
  );
}
