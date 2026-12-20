import { useRef, useState } from "react";
import { AlertTriangle, NotebookPen, Pin, Plus, X } from "lucide-react";
import * as actions from "../lib/actions";
import { fileManagerName } from "../lib/platform";
import * as session from "../stores/session";
import { hasUnsavedChanges, useSession, type Tab } from "../stores/session";
import { useUiStore, type MenuItemSpec } from "../stores/ui";

function tabMenu(tab: Tab): MenuItemSpec[] {
  const sep: MenuItemSpec = { separator: true, label: "" };
  return [
    { label: "Close", shortcut: "Ctrl+W", onSelect: () => void actions.closeTab(tab.id) },
    { label: "Close Others", onSelect: () => void actions.closeOthers(tab.id) },
    { label: "Close to the Right", onSelect: () => void actions.closeToRight(tab.id) },
    { label: "Close to the Left", onSelect: () => void actions.closeToLeft(tab.id) },
    { label: "Close Unchanged", onSelect: () => session.closeUnchanged() },
    { label: "Close All", onSelect: () => void actions.closeAll() },
    sep,
    { label: "Save", shortcut: "Ctrl+S", onSelect: () => void actions.saveTab(tab.id) },
    { label: tab.isNote ? "Export..." : "Save As...", shortcut: "Ctrl+Shift+S", onSelect: () => void actions.saveTabAs(tab.id) },
    ...(tab.isNote ? [] : [{ label: "Save As Note", onSelect: () => void session.saveAsNote(tab.id) }]),
    sep,
    ...(tab.filePath
      ? [
          { label: "Copy Path", onSelect: () => void actions.copyPath(tab.id) },
          { label: `Reveal in ${fileManagerName}`, onSelect: () => void actions.reveal(tab.id) },
        ]
      : []),
    { label: "Rename...", onSelect: () => void actions.renameTab(tab.id) },
  ];
}

const DRAG_THRESHOLD = 5;

export default function TabStrip() {
  const tabs = useSession((s) => s.tabs);
  const activeId = useSession((s) => s.activeId);
  const ephemeral = useSession((s) => s.ephemeral);
  const openContextMenu = useUiStore((s) => s.openContextMenu);
  const stripRef = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<{ id: string; x: number; drop: number } | null>(null);

  /** Index the dragged tab would land at, from the pointer's x. */
  const dropIndexAt = (clientX: number) => {
    const els = [...(stripRef.current?.querySelectorAll<HTMLElement>("[data-tab]") ?? [])];
    for (let i = 0; i < els.length; i++) {
      const r = els[i].getBoundingClientRect();
      if (clientX < r.left + r.width / 2) return i;
    }
    return els.length;
  };

  const onPointerDown = (e: React.PointerEvent, tab: Tab) => {
    if (e.button === 1) {
      e.preventDefault();
      void actions.closeTab(tab.id);
      return;
    }
    if (e.button !== 0) return;
    session.setActive(tab.id);
    const startX = e.clientX;
    const target = e.currentTarget as HTMLElement;
    target.setPointerCapture(e.pointerId);
    let dragging = false;
    const move = (ev: PointerEvent) => {
      if (!dragging && Math.abs(ev.clientX - startX) < DRAG_THRESHOLD) return;
      dragging = true;
      setDrag({ id: tab.id, x: ev.clientX, drop: dropIndexAt(ev.clientX) });
    };
    const up = (ev: PointerEvent) => {
      target.removeEventListener("pointermove", move);
      target.removeEventListener("pointerup", up);
      target.removeEventListener("pointercancel", up);
      if (dragging) {
        const from = useSession.getState().tabs.findIndex((t) => t.id === tab.id);
        let to = dropIndexAt(ev.clientX);
        if (to > from) to -= 1;
        if (from >= 0 && to !== from) session.moveTab(from, to);
      }
      setDrag(null);
    };
    target.addEventListener("pointermove", move);
    target.addEventListener("pointerup", up);
    target.addEventListener("pointercancel", up);
  };

  return (
    <div className="flex h-9 shrink-0 items-stretch border-b border-border-light bg-page">
      <div
        ref={stripRef}
        className="flex min-w-0 flex-1 items-stretch overflow-x-auto [scrollbar-width:none]"
        onWheel={(e) => {
          if (stripRef.current && e.deltaY) stripRef.current.scrollLeft += e.deltaY;
        }}
        onDoubleClick={(e) => {
          if (e.target === stripRef.current) session.newTab();
        }}
      >
        {tabs.map((tab, i) => {
          const active = tab.id === activeId;
          const unsaved = hasUnsavedChanges(tab);
          return (
            <div
              key={tab.id}
              data-tab
              title={tab.filePath ?? (tab.isNote ? `Note: ${tab.title}` : tab.title)}
              onPointerDown={(e) => onPointerDown(e, tab)}
              onContextMenu={(e) => {
                e.preventDefault();
                openContextMenu(e.clientX, e.clientY, tabMenu(tab));
              }}
              className={`group relative flex max-w-56 min-w-0 shrink-0 cursor-default items-center gap-1.5 border-r border-border-light pr-1 pl-3 text-[12.5px] transition-colors ${
                active ? "bg-editor text-content" : "text-content-muted hover:bg-muted hover:text-content-secondary"
              } ${drag?.id === tab.id ? "opacity-50" : ""}`}
            >
              {active && <span className={`absolute inset-x-0 top-0 h-0.5 ${tab.isNote ? "bg-note" : "bg-accent"}`} />}
              {drag && drag.drop === i && drag.id !== tab.id && <span className="absolute inset-y-1 left-0 w-0.5 bg-accent" />}
              {tab.isNote && <NotebookPen size={12} className="shrink-0 text-note" />}
              {tab.externalChanged && <AlertTriangle size={12} className="shrink-0 text-warning" aria-label="Changed by another program" />}
              <span className="truncate">{tab.title}</span>
              {ephemeral && (
                <button
                  className="btn-icon h-5 w-5"
                  title="Keep in workspace"
                  aria-label="Keep in workspace"
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={() => session.pinEphemeral()}
                >
                  <Pin size={12} />
                </button>
              )}
              <span className="relative flex h-5 w-5 shrink-0 items-center justify-center">
                {unsaved && <span className="absolute h-2 w-2 rounded-full bg-content-secondary group-hover:hidden" aria-label="Unsaved changes" />}
                <button
                  className={`btn-icon h-5 w-5 ${unsaved ? "hidden group-hover:inline-flex" : active ? "" : "opacity-0 group-hover:opacity-100"}`}
                  title="Close (Ctrl+W)"
                  aria-label={`Close ${tab.title}`}
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={() => void actions.closeTab(tab.id)}
                >
                  <X size={13} />
                </button>
              </span>
            </div>
          );
        })}
        {drag && drag.drop === tabs.length && <span className="my-1 w-0.5 shrink-0 bg-accent" />}
      </div>
      <button className="btn-icon mx-1 self-center" title="New Tab (Ctrl+N)" aria-label="New tab" onClick={() => session.newTab()}>
        <Plus size={15} />
      </button>
    </div>
  );
}
