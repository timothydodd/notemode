import { useState } from "react";
import { AlertOctagon, CheckCircle2, Info, X } from "lucide-react";
import { useToastStore } from "../stores/toast";
import { useUiStore, type ChooseRequest, type PromptRequest } from "../stores/ui";
import { Modal } from "./ui";

const BUTTON = { primary: "btn-primary", danger: "btn-danger", ghost: "btn-ghost" } as const;

/** A message with a row of choices. Esc / X / click outside returns the safe `dismissKey`. */
function Choose({ req }: { req: ChooseRequest }) {
  const resolve = useUiStore((s) => s.resolveChoose);
  return (
    <Modal title={req.title} onClose={() => resolve(req.id, req.dismissKey)}>
      <div className="text-sm whitespace-pre-wrap text-content-secondary select-text">{req.message}</div>
      <div className="mt-4 flex flex-wrap justify-end gap-2">
        {req.options.map((o) => (
          <button key={o.key} autoFocus={o.kind === "primary"} className={BUTTON[o.kind ?? "ghost"]} onClick={() => resolve(req.id, o.key)}>
            {o.label}
          </button>
        ))}
      </div>
    </Modal>
  );
}

function Prompt({ req }: { req: PromptRequest }) {
  const resolve = useUiStore((s) => s.resolvePrompt);
  const [value, setValue] = useState(req.initial);
  return (
    <Modal title={req.title} onClose={() => resolve(req.id, null)}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (value.trim()) resolve(req.id, value.trim());
        }}
      >
        <label className="field-label">{req.label}</label>
        <input autoFocus className="field w-full" value={value} onChange={(e) => setValue(e.target.value)} onFocus={(e) => e.target.select()} />
        <div className="mt-4 flex justify-end gap-2">
          <button type="button" className="btn-ghost" onClick={() => resolve(req.id, null)}>
            Cancel
          </button>
          <button type="submit" className="btn-primary" disabled={!value.trim()}>
            {req.okText}
          </button>
        </div>
      </form>
    </Modal>
  );
}

export function DialogHost() {
  const chooses = useUiStore((s) => s.chooses);
  const prompts = useUiStore((s) => s.prompts);
  return (
    <>
      {chooses.map((c) => (
        <Choose key={c.id} req={c} />
      ))}
      {prompts.map((p) => (
        <Prompt key={p.id} req={p} />
      ))}
    </>
  );
}

export function Toasts() {
  const { toasts, dismiss } = useToastStore();
  return (
    <div className="pointer-events-none fixed right-4 bottom-9 z-[60] flex w-80 flex-col gap-2">
      {toasts.map((t) => {
        const Icon = t.kind === "success" ? CheckCircle2 : t.kind === "error" ? AlertOctagon : Info;
        const color = t.kind === "success" ? "text-good" : t.kind === "error" ? "text-critical" : "text-info";
        return (
          <div key={t.id} className="card pointer-events-auto flex items-start gap-2 px-3 py-2.5 text-sm shadow-[var(--shadow-md)]">
            <Icon size={16} className={`mt-0.5 shrink-0 ${color}`} />
            <span className="min-w-0 flex-1 break-words text-content">{t.message}</span>
            <button className="text-content-muted hover:text-content" title="Dismiss" aria-label="Dismiss" onClick={() => dismiss(t.id)}>
              <X size={14} />
            </button>
          </div>
        );
      })}
    </div>
  );
}
