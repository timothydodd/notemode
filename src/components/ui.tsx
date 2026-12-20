import { useEffect, useRef, type ReactNode } from "react";
import { X } from "lucide-react";
import { isWindows } from "../lib/platform";

// Open overlays in the order they opened. Esc goes to the last one only.
const escStack: { current: (() => void) | null }[] = [];
let escListening = false;

export function useEscape(onClose: () => void, enabled = true) {
  const handler = useRef<(() => void) | null>(null);
  handler.current = enabled ? onClose : null;
  useEffect(() => {
    if (!escListening) {
      escListening = true;
      window.addEventListener(
        "keydown",
        (e) => {
          if (e.key === "Escape" && escStack.length) {
            escStack[escStack.length - 1]?.current?.();
            e.stopPropagation();
            e.preventDefault();
          }
        },
        true,
      );
    }
    escStack.push(handler);
    return () => void escStack.splice(escStack.indexOf(handler), 1);
  }, []);
}

/** True while a modal overlay is open (global shortcuts stay out of the way). */
export const overlaysOpen = () => escStack.length > 0;

export function Modal({
  title,
  onClose,
  children,
  footer,
  width = "w-[440px]",
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  width?: string;
}) {
  useEscape(onClose);
  return (
    <div className={`fixed inset-x-0 bottom-0 z-50 flex items-center justify-center bg-black/40 ${isWindows ? "top-8" : "top-0"}`} onMouseDown={onClose}>
      <div className={`card flex max-h-[90vh] max-w-[94vw] flex-col overflow-hidden shadow-[var(--shadow-md)] ${width}`} onMouseDown={(e) => e.stopPropagation()}>
        <header className="flex items-center justify-between border-b border-border-light px-4 py-2.5">
          <h2 className="text-sm font-semibold text-content">{title}</h2>
          <button className="btn-icon" onClick={onClose} title="Close" aria-label="Close">
            <X size={14} />
          </button>
        </header>
        <div className="min-h-0 flex-1 overflow-auto px-4 py-3">{children}</div>
        {footer && <footer className="flex items-center justify-end gap-2 border-t border-border-light bg-raised px-4 py-2.5">{footer}</footer>}
      </div>
    </div>
  );
}

export function Kbd({ children }: { children: ReactNode }) {
  return <kbd className="rounded border border-border bg-raised px-1.5 py-0.5 font-mono text-[11px] text-content-secondary">{children}</kbd>;
}

export function Checkbox({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: ReactNode }) {
  return (
    <label className="flex items-center gap-2 text-sm text-content-secondary">
      <input type="checkbox" className="accent-[var(--accent)]" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      {label}
    </label>
  );
}
