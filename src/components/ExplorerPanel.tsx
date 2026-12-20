import { useCallback, useEffect, useState } from "react";
import { ArrowUp, ChevronDown, ChevronRight, FileText, Folder, FolderOpen, FolderTree, RefreshCw, X } from "lucide-react";
import { folderOf, pickFolder } from "../lib/actions";
import { basename, dirname, samePath } from "../lib/format";
import * as ipc from "../lib/ipc";
import type { DirEntry } from "../lib/types";
import * as session from "../stores/session";
import { activeTab, useSession } from "../stores/session";

/** The folder of the file you are in, one click to open a neighbour (the old Explorer panel). */
export default function ExplorerPanel({ onClose }: { onClose: () => void }) {
  const activePath = useSession((s) => activeTab(s)?.filePath ?? null);
  const [root, setRoot] = useState<string | null>(null);
  const [children, setChildren] = useState<Record<string, DirEntry[] | "error">>({});
  const [expanded, setExpanded] = useState<Set<string>>(new Set());

  // Follow the active file's folder; keep the last one while a note or untitled tab is active.
  useEffect(() => {
    const dir = folderOf(activePath);
    if (dir) setRoot((r) => (samePath(r, dir) ? r : dir));
  }, [activePath]);

  const load = useCallback(async (dir: string) => {
    try {
      const entries = await ipc.listDir(dir);
      setChildren((c) => ({ ...c, [dir]: entries }));
    } catch {
      setChildren((c) => ({ ...c, [dir]: "error" }));
    }
  }, []);

  const refresh = useCallback(() => {
    if (!root) return;
    void load(root);
    expanded.forEach((d) => void load(d));
  }, [root, expanded, load]);

  useEffect(() => {
    setExpanded(new Set());
    setChildren({});
    if (root) void load(root);
  }, [root, load]);

  // Pick up files made or deleted elsewhere when the window comes back.
  useEffect(() => {
    window.addEventListener("focus", refresh);
    return () => window.removeEventListener("focus", refresh);
  }, [refresh]);

  const toggle = (dir: string) => {
    const next = new Set(expanded);
    if (next.has(dir)) next.delete(dir);
    else {
      next.add(dir);
      void load(dir);
    }
    setExpanded(next);
  };

  const renderDir = (dir: string, depth: number): React.ReactNode => {
    const entries = children[dir];
    if (entries === undefined) return null;
    if (entries === "error") return <div className="panel-empty !py-2 !text-left" style={{ paddingLeft: 12 + depth * 14 }}>Can't read this folder</div>;
    if (!entries.length && depth === 0) return <div className="panel-empty">Empty folder</div>;
    return entries.map((e) => {
      const isOpen = expanded.has(e.path);
      const selected = samePath(e.path, activePath);
      return (
        <div key={e.path}>
          <button
            className={`tree-row w-full ${selected ? "selected" : ""}`}
            style={{ paddingLeft: 6 + depth * 14 }}
            title={e.path}
            onClick={() => (e.isDir ? toggle(e.path) : void session.openFile(e.path))}
          >
            {e.isDir ? (
              <>
                {isOpen ? <ChevronDown size={13} className="shrink-0" /> : <ChevronRight size={13} className="shrink-0" />}
                {isOpen ? <FolderOpen size={13} className="shrink-0 text-accent" /> : <Folder size={13} className="shrink-0 text-accent" />}
              </>
            ) : (
              <>
                <span className="w-[13px] shrink-0" />
                <FileText size={13} className="shrink-0 text-content-muted" />
              </>
            )}
            <span className="truncate">{e.name}</span>
          </button>
          {e.isDir && isOpen && renderDir(e.path, depth + 1)}
        </div>
      );
    });
  };

  const parent = root ? dirname(root) : "";
  return (
    <div className="panel">
      <div className="panel-header">
        <FolderTree size={13} className="shrink-0 text-content-muted" />
        <span className="panel-title" title={root ?? undefined}>
          {root ? basename(root) || root : "Explorer"}
        </span>
        <button className="btn-icon" title="Up one folder" aria-label="Up one folder" disabled={!parent || samePath(parent, root)} onClick={() => setRoot(parent)}>
          <ArrowUp size={13} />
        </button>
        <button className="btn-icon" title="Choose folder" aria-label="Choose folder" onClick={() => void pickFolder(root).then((f) => f && setRoot(f))}>
          <FolderOpen size={13} />
        </button>
        <button className="btn-icon" title="Refresh" aria-label="Refresh" disabled={!root} onClick={refresh}>
          <RefreshCw size={13} />
        </button>
        <button className="btn-icon" title="Close" aria-label="Close explorer" onClick={onClose}>
          <X size={14} />
        </button>
      </div>
      <div className="min-h-0 flex-1 overflow-auto p-1">
        {root ? renderDir(root, 0) : <div className="panel-empty">Open a file to browse its folder, or choose a folder.</div>}
      </div>
    </div>
  );
}
