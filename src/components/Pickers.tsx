import { useMemo, useState } from "react";
import { Check } from "lucide-react";
import { LANGUAGES } from "../lib/languages";
import { ENCODINGS } from "../lib/types";
import * as session from "../stores/session";
import { activeTab, useSession } from "../stores/session";
import { useUiStore } from "../stores/ui";
import { Modal } from "./ui";

/** A filterable list in a modal; Enter picks the first match. */
function PickList({ title, items, current, onPick }: { title: string; items: { label: string; detail?: string }[]; current: string; onPick: (label: string) => void }) {
  const close = () => useUiStore.getState().setPicker(null);
  const [filter, setFilter] = useState("");
  const shown = useMemo(() => {
    const f = filter.trim().toLowerCase();
    return f ? items.filter((i) => i.label.toLowerCase().includes(f) || i.detail?.toLowerCase().includes(f)) : items;
  }, [filter, items]);
  const pick = (label: string) => {
    close();
    onPick(label);
  };
  return (
    <Modal title={title} onClose={close} width="w-[420px]">
      <input
        autoFocus
        className="field mb-2 w-full"
        placeholder="Filter…"
        value={filter}
        onChange={(e) => setFilter(e.target.value)}
        onKeyDown={(e) => e.key === "Enter" && shown[0] && pick(shown[0].label)}
      />
      <div className="max-h-[50vh] overflow-auto">
        {shown.map((i) => (
          <button key={i.label} className="menu-item rounded" onClick={() => pick(i.label)}>
            <span className="flex w-4 justify-center">{i.label === current && <Check size={14} />}</span>
            <span className="flex-1">{i.label}</span>
            {i.detail && <span className="truncate text-[11px] text-content-muted">{i.detail}</span>}
          </button>
        ))}
        {shown.length === 0 && <div className="panel-empty">No match</div>}
      </div>
    </Modal>
  );
}

export default function Pickers() {
  const picker = useUiStore((s) => s.picker);
  const tab = useSession(activeTab);
  const languages = useMemo(() => LANGUAGES.map((l) => ({ label: l.name, detail: l.exts.slice(0, 6).join(" ") })), []);
  if (!picker || !tab) return null;
  if (picker === "language") {
    return <PickList title="Select Language Mode" items={languages} current={tab.syntaxName} onPick={(name) => void session.setSyntax(tab.id, name)} />;
  }
  return (
    <PickList
      title="Save with Encoding"
      items={ENCODINGS.map((e) => ({ label: e }))}
      current={tab.encoding}
      onPick={(enc) => session.setEncoding(tab.id, enc as (typeof ENCODINGS)[number])}
    />
  );
}
