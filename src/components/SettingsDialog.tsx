import { useEffect, useMemo, useState } from "react";
import { openPath, openUrl } from "@tauri-apps/plugin-opener";
import { ExternalLink, FolderOpen } from "lucide-react";
import * as ipc from "../lib/ipc";
import type { FileAssociation } from "../lib/types";
import * as session from "../stores/session";
import { useSession } from "../stores/session";
import { toast } from "../stores/toast";
import { useUiStore } from "../stores/ui";
import { Checkbox, Modal } from "./ui";

const REPO_URL = "https://github.com/timothydodd/notemode";

/** Settings: appearance, file associations (Windows, outside the Store package) and About. */
export default function SettingsDialog() {
  const open = useUiStore((s) => s.settingsOpen);
  const setOpen = useUiStore((s) => s.setSettingsOpen);
  if (!open) return null;
  return <Settings onClose={() => setOpen(false)} />;
}

function Settings({ onClose }: { onClose: () => void }) {
  const info = useSession((s) => s.info);
  const settings = useSession((s) => s.settings);
  const [available, setAvailable] = useState(false);
  const [items, setItems] = useState<FileAssociation[]>([]);
  const [checked, setChecked] = useState<Record<string, boolean>>({});
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void ipc
      .fileAssociations()
      .then((r) => {
        setAvailable(r.available);
        setItems(r.items);
        setChecked(Object.fromEntries(r.items.map((i) => [i.extension, i.associated])));
      })
      .catch(() => setAvailable(false));
  }, []);

  const categories = useMemo(() => {
    const m = new Map<string, FileAssociation[]>();
    for (const i of items) m.set(i.category, [...(m.get(i.category) ?? []), i]);
    return [...m.entries()];
  }, [items]);

  const changes = items.filter((i) => checked[i.extension] !== i.associated).map((i) => ({ extension: i.extension, associated: !!checked[i.extension] }));

  const apply = async () => {
    setBusy(true);
    try {
      const r = await ipc.setFileAssociations(changes);
      setItems(r.items);
      setChecked(Object.fromEntries(r.items.map((i) => [i.extension, i.associated])));
      toast.success("File associations updated");
    } catch (e) {
      toast.error(String(e));
    } finally {
      setBusy(false);
    }
  };

  const setAll = (value: boolean) => setChecked(Object.fromEntries(items.map((i) => [i.extension, value])));

  return (
    <Modal
      title="Settings"
      onClose={onClose}
      width="w-[620px]"
      footer={
        <button className="btn-primary" onClick={onClose}>
          Close
        </button>
      }
    >
      <section className="space-y-2">
        <h3 className="text-xs font-semibold tracking-wide text-content-muted uppercase">Appearance</h3>
        <Checkbox checked={settings.useLightTheme} onChange={(v) => session.updateSettings({ useLightTheme: v })} label="Light theme" />
        <Checkbox checked={settings.showLineNumbers} onChange={(v) => session.updateSettings({ showLineNumbers: v })} label="Show line numbers" />
        <Checkbox checked={settings.showWhitespace} onChange={(v) => session.updateSettings({ showWhitespace: v })} label="Show whitespace" />
      </section>

      {available && (
        <section className="mt-5 space-y-2">
          <div className="flex items-center gap-2">
            <h3 className="flex-1 text-xs font-semibold tracking-wide text-content-muted uppercase">File associations</h3>
            <button className="btn-ghost !px-2 !py-0.5 !text-xs" onClick={() => setAll(true)}>
              Select all
            </button>
            <button className="btn-ghost !px-2 !py-0.5 !text-xs" onClick={() => setAll(false)}>
              Clear all
            </button>
          </div>
          <p className="text-xs text-content-muted">Open these file types with NoteMode when you double-click them. Applies to your Windows account only.</p>
          <div className="grid grid-cols-2 gap-x-6 gap-y-3">
            {categories.map(([category, exts]) => (
              <div key={category}>
                <div className="mb-1 text-xs font-medium text-content-secondary">{category}</div>
                <div className="flex flex-wrap gap-x-3 gap-y-1">
                  {exts.map((i) => (
                    <label key={i.extension} className="flex items-center gap-1 font-mono text-xs text-content-secondary">
                      <input type="checkbox" className="accent-[var(--accent)]" checked={!!checked[i.extension]} onChange={(e) => setChecked((c) => ({ ...c, [i.extension]: e.target.checked }))} />
                      {i.extension}
                    </label>
                  ))}
                </div>
              </div>
            ))}
          </div>
          <div className="flex justify-end">
            <button className="btn-primary" disabled={busy || changes.length === 0} onClick={() => void apply()}>
              Apply
            </button>
          </div>
        </section>
      )}

      <section className="mt-5 space-y-2">
        <h3 className="text-xs font-semibold tracking-wide text-content-muted uppercase">About</h3>
        <div className="flex items-center gap-3">
          <img src="/icon.png" alt="" className="h-10 w-10" />
          <div>
            <div className="text-sm font-semibold text-content">NoteMode {info.version}</div>
            <div className="text-xs text-content-muted">A lightweight text editor that remembers your session. MIT licensed.</div>
          </div>
        </div>
        <div className="flex flex-wrap gap-2 pt-1">
          <button className="btn-ghost !text-xs" onClick={() => void openUrl(REPO_URL)}>
            <ExternalLink size={13} /> GitHub repository
          </button>
          <button className="btn-ghost !text-xs" title={info.dataDir} onClick={() => void openPath(info.dataDir)}>
            <FolderOpen size={13} /> Open data folder
          </button>
        </div>
        <p className="text-xs text-content-muted select-text">
          Your session, notes and unsaved edits are kept in <span className="font-mono">{info.dataDir}</span>. NoteMode makes no network connections.
        </p>
      </section>
    </Modal>
  );
}
