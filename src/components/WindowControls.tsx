import { useEffect, useState } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { Copy, Minus, Square, X } from "lucide-react";
import { isWindows } from "../lib/platform";

/** Min/max/close buttons for the frameless window (Windows only). */
export default function WindowControls() {
  const [maximized, setMaximized] = useState(false);

  useEffect(() => {
    if (!isWindows) return;
    const win = getCurrentWindow();
    void win.isMaximized().then(setMaximized).catch(() => undefined);
    const unlisten = win.onResized(() => {
      void win.isMaximized().then(setMaximized).catch(() => undefined);
    });
    return () => {
      void unlisten.then((fn) => fn()).catch(() => undefined);
    };
  }, []);

  if (!isWindows) return null;
  const win = getCurrentWindow();
  const button = "flex w-11 items-center justify-center text-content-muted hover:bg-muted hover:text-content";

  return (
    <div className="flex shrink-0 self-stretch">
      <button onClick={() => void win.minimize()} title="Minimize" aria-label="Minimize" className={button}>
        <Minus size={14} />
      </button>
      <button onClick={() => void win.toggleMaximize()} title={maximized ? "Restore" : "Maximize"} aria-label={maximized ? "Restore" : "Maximize"} className={button}>
        {maximized ? <Copy size={12} className="-scale-x-100" /> : <Square size={12} />}
      </button>
      <button onClick={() => void win.close()} title="Close" aria-label="Close" className="flex w-11 items-center justify-center text-content-muted hover:bg-critical hover:text-white">
        <X size={15} />
      </button>
    </div>
  );
}
