import { useEffect, useRef, useState } from "react";
import { ChevronDown, ChevronRight, FileText, Folder, Loader2, Search, X } from "lucide-react";
import { folderOf, pickFolder } from "../lib/actions";
import * as editors from "../lib/editors";
import { basename } from "../lib/format";
import * as ipc from "../lib/ipc";
import { findMatches } from "../lib/search";
import type { LineMatch } from "../lib/types";
import * as session from "../stores/session";
import { activeTab, useSession } from "../stores/session";
import { useUiStore } from "../stores/ui";

interface Group {
  key: string;
  name: string;
  tabId?: string;
  path?: string;
  matches: LineMatch[];
}

const MIN_CHARS = 2;
const plural = (n: number, word: string, many = `${word}s`) => `${n} ${n === 1 ? word : many}`;

/** Search across open tabs or every file under a folder (the old Search panel). */
export default function SearchPanel({ onClose }: { onClose: () => void }) {
  const [query, setQuery] = useState("");
  const [caseSensitive, setCaseSensitive] = useState(false);
  const [wholeWord, setWholeWord] = useState(false);
  const [mode, setMode] = useState<"tabs" | "files">("tabs");
  const [folder, setFolder] = useState<string | null>(null);
  const [groups, setGroups] = useState<Group[]>([]);
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [status, setStatus] = useState("");
  const [searching, setSearching] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const runId = useRef(0);
  const focusTick = useUiStore((s) => s.searchFocusTick);
  const activePath = useSession((s) => activeTab(s)?.filePath ?? null);

  useEffect(() => {
    inputRef.current?.focus();
    inputRef.current?.select();
  }, [focusTick]);

  // Files mode starts in the active file's folder.
  useEffect(() => {
    if (mode === "files" && !folder && activePath) setFolder(folderOf(activePath));
  }, [mode, folder, activePath]);

  useEffect(() => {
    const id = ++runId.current;
    const t = setTimeout(() => void run(id), 200);
    return () => clearTimeout(t);
  }, [query, caseSensitive, wholeWord, mode, folder]);

  useEffect(() => () => void ipc.cancelSearch().catch(() => undefined), []);

  async function run(id: number) {
    const stale = () => id !== runId.current;
    if (query.length < MIN_CHARS) {
      setGroups([]);
      setStatus("");
      void ipc.cancelSearch().catch(() => undefined);
      return;
    }
    if (mode === "tabs") {
      void ipc.cancelSearch().catch(() => undefined);
      // Searching every tab loads restored ones (as the old panel did).
      const tabs = useSession.getState().tabs;
      await Promise.all(tabs.map((t) => session.ensureLoaded(t.id)));
      if (stale()) return;
      const out: Group[] = [];
      for (const t of useSession.getState().tabs) {
        const matches = findMatches(editors.getText(t.id) ?? "", query, caseSensitive, wholeWord, 2000);
        if (matches.length) out.push({ key: t.id, name: t.title, tabId: t.id, matches });
      }
      const total = out.reduce((n, g) => n + g.matches.length, 0);
      setGroups(out);
      setStatus(total ? `${plural(total, "match", "matches")} in ${plural(out.length, "tab")}` : "No matches found");
      return;
    }
    if (!folder) {
      setGroups([]);
      setStatus("Select a folder to search");
      return;
    }
    setSearching(true);
    setStatus("Searching…");
    try {
      const r = await ipc.searchFiles(folder, query, caseSensitive, wholeWord);
      if (stale() || r.cancelled) return;
      setGroups(r.files.map((f) => ({ key: f.path, name: f.name, path: f.path, matches: f.matches })));
      const base = r.totalMatches ? `${plural(r.totalMatches, "match", "matches")} in ${plural(r.files.length, "file")}` : "No matches found";
      setStatus(r.truncated ? `${base} (stopped early: too many files or matches)` : base);
    } catch (e) {
      if (!stale()) {
        setGroups([]);
        setStatus(String(e));
      }
    } finally {
      if (!stale()) setSearching(false);
    }
  }

  const go = async (g: Group, m: LineMatch) => {
    let tabId = g.tabId;
    if (!tabId && g.path) tabId = (await session.openFile(g.path))?.id;
    if (!tabId) return;
    session.setActive(tabId);
    await session.ensureLoaded(tabId);
    editors.reveal(tabId, m.line, m.column, m.length);
  };

  const toggleGroup = (key: string) =>
    setCollapsed((c) => {
      const n = new Set(c);
      if (n.has(key)) n.delete(key);
      else n.add(key);
      return n;
    });

  return (
    <div className="panel">
      <div className="panel-header">
        <Search size={13} className="shrink-0 text-content-muted" />
        <span className="panel-title">Search</span>
        <button className="btn-icon" title="Close (Esc)" aria-label="Close search" onClick={onClose}>
          <X size={14} />
        </button>
      </div>
      <div className="space-y-1.5 border-b border-border-light p-2">
        <div className="flex items-center gap-1">
          <input
            ref={inputRef}
            className="field-compact min-w-0 flex-1"
            placeholder="Search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                e.stopPropagation();
                onClose();
              }
            }}
          />
          <button className={`btn-toggle ${caseSensitive ? "on" : ""}`} title="Match case" aria-pressed={caseSensitive} onClick={() => setCaseSensitive(!caseSensitive)}>
            Aa
          </button>
          <button className={`btn-toggle ${wholeWord ? "on" : ""}`} title="Whole word" aria-pressed={wholeWord} onClick={() => setWholeWord(!wholeWord)}>
            <span className="underline decoration-1 underline-offset-2">ab</span>
          </button>
        </div>
        <div className="flex items-center gap-1">
          <button className={`btn-toggle ${mode === "tabs" ? "on" : ""}`} onClick={() => setMode("tabs")}>
            Open tabs
          </button>
          <button className={`btn-toggle ${mode === "files" ? "on" : ""}`} onClick={() => setMode("files")}>
            Folder
          </button>
          {searching && <Loader2 size={13} className="ml-auto animate-spin text-content-muted" />}
        </div>
        {mode === "files" && (
          <button className="tree-row w-full !pl-1.5" title={folder ?? "Choose a folder"} onClick={() => void pickFolder(folder).then((f) => f && setFolder(f))}>
            <Folder size={13} className="shrink-0 text-content-muted" />
            <span className="truncate">{folder ? basename(folder) || folder : "Choose a folder…"}</span>
          </button>
        )}
      </div>
      {status && <div className="px-2.5 py-1.5 text-[11px] text-content-muted">{status}</div>}
      <div className="min-h-0 flex-1 overflow-auto px-1 pb-2">
        {groups.map((g) => {
          const open = !collapsed.has(g.key);
          return (
            <div key={g.key}>
              <button className="tree-row w-full !pl-1" title={g.path ?? g.name} onClick={() => toggleGroup(g.key)}>
                {open ? <ChevronDown size={13} className="shrink-0" /> : <ChevronRight size={13} className="shrink-0" />}
                <FileText size={13} className="shrink-0 text-content-muted" />
                <span className="truncate font-medium">{g.name}</span>
                <span className="ml-auto shrink-0 rounded bg-muted px-1.5 text-[10.5px] text-content-muted">{g.matches.length}</span>
              </button>
              {open &&
                g.matches.map((m, i) => (
                  <button key={i} className="tree-row w-full !h-auto !items-start py-0.5 !pl-7 font-mono !text-[11.5px]" onClick={() => void go(g, m)}>
                    <span className="w-8 shrink-0 text-right text-content-muted">{m.line}</span>
                    <span className="min-w-0 truncate">
                      {m.before.trimStart()}
                      <mark className="rounded-sm bg-[var(--search-match)] text-content">{m.matched}</mark>
                      {m.after}
                    </span>
                  </button>
                ))}
            </div>
          );
        })}
      </div>
    </div>
  );
}
