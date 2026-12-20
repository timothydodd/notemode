import { useEffect, useState } from "react";
import { Eye, ScrollText } from "lucide-react";
import { formatSize } from "../lib/format";
import { canPreview } from "../lib/languages";
import * as session from "../stores/session";
import { activeTab, canTail, hasUnsavedChanges, useSession, zoomPercent } from "../stores/session";
import { useUiStore } from "../stores/ui";

function ZoomBox() {
  const fontSize = useSession((s) => s.settings.fontSize);
  const [text, setText] = useState(String(zoomPercent(fontSize)));
  useEffect(() => setText(String(zoomPercent(fontSize))), [fontSize]);
  const commit = () => {
    const pct = Number.parseInt(text, 10);
    if (Number.isFinite(pct) && pct > 0) session.setFontSize((pct / 100) * 10);
    else setText(String(zoomPercent(fontSize)));
  };
  return (
    <label className="status-item" title="Zoom (Ctrl+Scroll)">
      <input
        className="field-compact h-[18px] w-11 px-1 py-0 text-right text-[11px]"
        value={text}
        onChange={(e) => setText(e.target.value.replace(/[^\d]/g, ""))}
        onBlur={commit}
        onKeyDown={(e) => e.key === "Enter" && (e.currentTarget as HTMLInputElement).blur()}
        aria-label="Zoom percentage"
      />
      %
    </label>
  );
}

/** Bottom bar: zoom, tail, caret position, encoding, size, line endings, language. */
export default function StatusBar() {
  const tab = useSession(activeTab);
  const cursor = useSession((s) => s.cursor);
  const openContextMenu = useUiStore((s) => s.openContextMenu);
  const setPicker = useUiStore((s) => s.setPicker);

  return (
    <footer className="flex h-6 shrink-0 items-center gap-0.5 border-t border-border-light bg-surface px-1.5">
      <ZoomBox />
      <div className="flex-1" />
      {tab && (
        <>
          {canTail(tab) && (
            <>
              <button
                className={`status-item ${tab.isTailing ? "!text-good" : ""}`}
                disabled={!tab.isTailing && hasUnsavedChanges(tab)}
                title="Follow the file as it grows (read-only while on)"
                onClick={() => void session.toggleTail(tab.id)}
              >
                <ScrollText size={12} /> {tab.isTailing ? "Tailing" : "Tail"}
              </button>
              <span className="status-sep" />
            </>
          )}
          {canPreview(tab.syntaxName) && (
            <>
              <button className={`status-item ${tab.isPreview ? "!text-accent" : ""}`} title="Markdown preview (Ctrl+Shift+V)" onClick={() => session.togglePreview(tab.id)}>
                <Eye size={12} /> Preview
              </button>
              <span className="status-sep" />
            </>
          )}
          <span className="status-item tabular-nums">
            Ln {cursor.line}, Col {cursor.column}
            {cursor.selected > 0 && ` (${cursor.selected} selected)`}
          </span>
          <span className="status-sep" />
          <button className="status-item" title="File encoding (kept when saving). Click to change." disabled={tab.isNote} onClick={() => setPicker("encoding")}>
            {tab.isNote ? "UTF-8" : tab.encoding}
          </button>
          <span className="status-sep" />
          <span className="status-item tabular-nums">{formatSize(tab.size)}</span>
          <span className="status-sep" />
          <button
            className="status-item"
            title="Line endings (kept when saving). Click to change."
            onClick={(e) =>
              openContextMenu(
                e.clientX,
                e.clientY - 4,
                (["CRLF", "LF", "CR"] as const).map((eol) => ({ label: eol, checked: tab.eol === eol, onSelect: () => session.setEol(tab.id, eol) })),
              )
            }
          >
            {tab.eol}
          </button>
          <span className="status-sep" />
          <button className="status-item" title="Select language mode" onClick={() => setPicker("language")}>
            {tab.syntaxName}
          </button>
        </>
      )}
    </footer>
  );
}
