import { useEffect, useRef } from "react";
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { FilePlus, FolderOpen } from "lucide-react";
import * as actions from "../lib/actions";
import * as editors from "../lib/editors";
import { shortcutLabel } from "../lib/platform";
import * as session from "../stores/session";
import { activeTab, editorConfigFor, useSession } from "../stores/session";
import MarkdownPreview from "./MarkdownPreview";
import { Kbd } from "./ui";

/** The editor area: one CodeMirror view showing the active tab, or its Markdown preview. */
export default function Editor() {
  const host = useRef<HTMLDivElement>(null);
  const tab = useSession(activeTab);
  const fontSize = useSession((s) => s.settings.fontSize);

  useEffect(() => {
    const view = new EditorView({ parent: host.current!, state: EditorState.create() });
    editors.attachView(view);
    return () => {
      editors.attachView(null);
      view.destroy();
    };
  }, []);

  // Show the active tab once it's loaded (restored tabs load on first show).
  const id = tab?.id ?? null;
  const loaded = !!tab?.loaded;
  useEffect(() => {
    if (!id || !loaded) {
      editors.activate(null, { languageExt: null, showLineNumbers: true, showWhitespace: false, readOnly: false });
      return;
    }
    let cancelled = false;
    const current = session.findTab(id);
    if (!current) return;
    void editorConfigFor(current).then((config) => {
      if (cancelled) return;
      editors.activate(id, config);
      if (current.isTailing) editors.scrollToEnd(id);
      else if (!current.isPreview) editors.focus();
    });
    return () => {
      cancelled = true;
    };
  }, [id, loaded]);

  // Ctrl+scroll zooms (6–72 pt).
  useEffect(() => {
    const el = host.current!;
    const onWheel = (e: WheelEvent) => {
      if (!(e.ctrlKey || e.metaKey)) return;
      e.preventDefault();
      const size = useSession.getState().settings.fontSize;
      session.setFontSize(size + (e.deltaY < 0 ? 1 : -1));
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, []);

  const showEditor = !!tab && loaded && !tab.isPreview;
  return (
    <div className="relative min-h-0 flex-1 bg-editor">
      {/* Font size is in points, as in the old app: 10 pt = 100%. */}
      <div ref={host} className={`absolute inset-0 ${showEditor ? "" : "invisible"}`} style={{ fontSize: `${fontSize}pt` }} />
      {tab && loaded && tab.isPreview && <MarkdownPreview id={tab.id} fontSize={fontSize} />}
      {tab && !loaded && <div className="absolute inset-0 flex items-center justify-center text-sm text-content-muted">Loading…</div>}
      {!tab && <EmptyEditor />}
    </div>
  );
}

function EmptyEditor() {
  const ephemeral = useSession((s) => s.ephemeral);
  return (
    <div className="absolute inset-0 flex flex-col items-center justify-center gap-4 text-sm text-content-muted">
      <img src="/icon.png" alt="" className="h-14 w-14 opacity-60" />
      <div className="flex gap-2">
        <button className="btn-ghost" onClick={() => session.newTab()}>
          <FilePlus size={14} /> New tab <Kbd>{shortcutLabel("Ctrl+N")}</Kbd>
        </button>
        <button className="btn-ghost" onClick={() => void actions.openFiles()}>
          <FolderOpen size={14} /> Open file <Kbd>{shortcutLabel("Ctrl+O")}</Kbd>
        </button>
      </div>
      {ephemeral && (
        <button className="text-xs text-accent hover:underline" onClick={() => session.pinEphemeral()}>
          Show my saved tabs
        </button>
      )}
    </div>
  );
}
