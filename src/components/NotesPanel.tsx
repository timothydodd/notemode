import { useMemo, useState } from "react";
import { ChevronDown, ChevronRight, Folder, FolderOpen, FolderPlus, NotebookPen, StickyNote, X } from "lucide-react";
import type { NoteFolderState, NoteState } from "../lib/types";
import * as session from "../stores/session";
import { useSession } from "../stores/session";
import { ui, useUiStore, type MenuItemSpec } from "../stores/ui";

type Item = { kind: "folder"; folder: NoteFolderState } | { kind: "note"; note: NoteState };
type DragState = { item: Item; x: number; y: number; target: string | null | undefined };

const ROOT = "__root__";
const byName = (a: string, b: string) => a.localeCompare(b, undefined, { sensitivity: "base" });

/** Notes: text that doesn't need a file, organised in folders (the old Notes panel). */
export default function NotesPanel({ onClose }: { onClose: () => void }) {
  const notes = useSession((s) => s.notes);
  const activeId = useSession((s) => s.activeId);
  const openContextMenu = useUiStore((s) => s.openContextMenu);
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [drag, setDrag] = useState<DragState | null>(null);

  const tree = useMemo(() => {
    const folderIds = new Set(notes.folders.map((f) => f.id));
    const childFolders = new Map<string, NoteFolderState[]>();
    const childNotes = new Map<string, NoteState[]>();
    for (const f of notes.folders) {
      const key = f.parentId && folderIds.has(f.parentId) ? f.parentId : ROOT;
      childFolders.set(key, [...(childFolders.get(key) ?? []), f]);
    }
    for (const n of notes.notes) {
      const key = n.folderId && folderIds.has(n.folderId) ? n.folderId : ROOT;
      childNotes.set(key, [...(childNotes.get(key) ?? []), n]);
    }
    childFolders.forEach((l) => l.sort((a, b) => byName(a.name, b.name)));
    childNotes.forEach((l) => l.sort((a, b) => byName(a.title, b.title)));
    return { childFolders, childNotes };
  }, [notes]);

  const newFolder = async (parentId: string | null) => {
    const name = await ui.prompt("New Folder", "Folder name", "New Folder", "Create");
    if (name) {
      await session.createFolder(parentId, name);
      if (parentId) setCollapsed((c) => new Set([...c].filter((x) => x !== parentId)));
    }
  };

  const folderMenu = (f: NoteFolderState): MenuItemSpec[] => [
    { label: "New Subfolder...", onSelect: () => void newFolder(f.id) },
    {
      label: "Rename...",
      onSelect: async () => {
        const name = await ui.prompt("Rename Folder", "Folder name", f.name, "Rename");
        if (name && name !== f.name) await session.renameFolder(f.id, name);
      },
    },
    { separator: true, label: "" },
    {
      label: "Delete",
      danger: true,
      onSelect: async () => {
        if (await ui.confirm("Delete folder", `Delete "${f.name}" with its subfolders and every note in them? This can't be undone.`, "Delete", true)) {
          await session.deleteFolder(f.id);
        }
      },
    },
  ];

  const noteMenu = (n: NoteState): MenuItemSpec[] => [
    { label: "Open", onSelect: () => session.openNote(n) },
    {
      label: "Rename...",
      onSelect: async () => {
        const title = await ui.prompt("Rename Note", "Note name", n.title, "Rename");
        if (title && title !== n.title) await session.renameNote(n.id, title);
      },
    },
    { separator: true, label: "" },
    {
      label: "Delete",
      danger: true,
      onSelect: async () => {
        if (await ui.confirm("Delete note", `Delete "${n.title}"? Its text is deleted too. This can't be undone.`, "Delete", true)) {
          await session.deleteNote(n.id);
        }
      },
    },
  ];

  /** The folder id (or null for the root) under the pointer, or undefined when not over the tree. */
  const dropTargetAt = (x: number, y: number): string | null | undefined => {
    const el = document.elementFromPoint(x, y)?.closest<HTMLElement>("[data-drop]");
    if (!el) return undefined;
    return el.dataset.drop === ROOT ? null : el.dataset.drop;
  };

  const startDrag = (e: React.PointerEvent, item: Item) => {
    if (e.button !== 0) return;
    const startX = e.clientX;
    const startY = e.clientY;
    const target = e.currentTarget as HTMLElement;
    target.setPointerCapture(e.pointerId);
    let dragging = false;
    const move = (ev: PointerEvent) => {
      if (!dragging && Math.hypot(ev.clientX - startX, ev.clientY - startY) < 5) return;
      dragging = true;
      setDrag({ item, x: ev.clientX, y: ev.clientY, target: dropTargetAt(ev.clientX, ev.clientY) });
    };
    const up = (ev: PointerEvent) => {
      target.removeEventListener("pointermove", move);
      target.removeEventListener("pointerup", up);
      target.removeEventListener("pointercancel", up);
      setDrag(null);
      if (!dragging) {
        if (item.kind === "note") session.openNote(item.note);
        else toggle(item.folder.id);
        return;
      }
      const dest = dropTargetAt(ev.clientX, ev.clientY);
      if (dest === undefined) return;
      if (item.kind === "note" && dest !== item.note.folderId) void session.moveNote(item.note.id, dest);
      if (item.kind === "folder" && dest !== item.folder.id && dest !== item.folder.parentId) void session.moveFolder(item.folder.id, dest);
    };
    target.addEventListener("pointermove", move);
    target.addEventListener("pointerup", up);
    target.addEventListener("pointercancel", up);
  };

  const toggle = (id: string) =>
    setCollapsed((c) => {
      const n = new Set(c);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });

  const renderLevel = (key: string, depth: number): React.ReactNode => (
    <>
      {(tree.childFolders.get(key) ?? []).map((f) => {
        const open = !collapsed.has(f.id);
        return (
          <div key={f.id}>
            <div
              data-drop={f.id}
              className={`tree-row ${drag && drag.target === f.id ? "drop-target" : ""}`}
              style={{ paddingLeft: 6 + depth * 14 }}
              onPointerDown={(e) => startDrag(e, { kind: "folder", folder: f })}
              onContextMenu={(e) => {
                e.preventDefault();
                e.stopPropagation();
                openContextMenu(e.clientX, e.clientY, folderMenu(f));
              }}
            >
              {open ? <ChevronDown size={13} className="shrink-0" /> : <ChevronRight size={13} className="shrink-0" />}
              {open ? <FolderOpen size={13} className="shrink-0 text-content-muted" /> : <Folder size={13} className="shrink-0 text-content-muted" />}
              <span className="truncate">{f.name}</span>
            </div>
            {open && renderLevel(f.id, depth + 1)}
          </div>
        );
      })}
      {(tree.childNotes.get(key) ?? []).map((n) => (
        <div
          key={n.id}
          data-drop={key}
          className={`tree-row ${n.id === activeId ? "selected" : ""}`}
          style={{ paddingLeft: 6 + depth * 14 + 13 + 6 }}
          title={n.lastModified ? `${n.title}\nModified ${new Date(n.lastModified).toLocaleString()}` : n.title}
          onPointerDown={(e) => startDrag(e, { kind: "note", note: n })}
          onContextMenu={(e) => {
            e.preventDefault();
            e.stopPropagation();
            openContextMenu(e.clientX, e.clientY, noteMenu(n));
          }}
        >
          <StickyNote size={13} className="shrink-0 text-note" />
          <span className="truncate">{n.title}</span>
        </div>
      ))}
    </>
  );

  const empty = !notes.notes.length && !notes.folders.length;
  return (
    <div className="panel">
      <div className="panel-header">
        <NotebookPen size={13} className="shrink-0 text-content-muted" />
        <span className="panel-title">Notes</span>
        <button className="btn-icon" title="New folder" aria-label="New folder" onClick={() => void newFolder(null)}>
          <FolderPlus size={14} />
        </button>
        <button className="btn-icon" title="Close" aria-label="Close notes" onClick={onClose}>
          <X size={14} />
        </button>
      </div>
      <div
        data-drop={ROOT}
        className={`min-h-0 flex-1 overflow-auto p-1 ${drag && drag.target === null ? "bg-muted" : ""}`}
        onContextMenu={(e) => {
          e.preventDefault();
          openContextMenu(e.clientX, e.clientY, [{ label: "New Folder...", onSelect: () => void newFolder(null) }]);
        }}
      >
        {empty ? (
          <div className="panel-empty">
            No notes yet. Use <b>File › Save As Note</b> on a tab to keep its text here, without a file.
          </div>
        ) : (
          renderLevel(ROOT, 0)
        )}
      </div>
      {drag && (
        <div className="pointer-events-none fixed z-50 rounded border border-accent bg-surface px-2 py-0.5 text-xs text-content shadow-[var(--shadow-md)]" style={{ left: drag.x + 12, top: drag.y + 8 }}>
          {drag.item.kind === "note" ? drag.item.note.title : drag.item.folder.name}
        </div>
      )}
    </div>
  );
}
