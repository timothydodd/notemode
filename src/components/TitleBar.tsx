import { isMac, isWindows } from "../lib/platform";
import { activeTab, useSession } from "../stores/session";
import MenuBar from "./MenuBar";
import NativeMenu from "./NativeMenu";
import WindowControls from "./WindowControls";

/** Custom title bar for the frameless Windows build: icon, menus, title, window controls. On macOS
 *  the native frame and menu bar take over; on Linux the native decorations stay and only the menu
 *  strip renders. */
export default function TitleBar() {
  const tab = useSession(activeTab);
  if (isMac) return <NativeMenu />;
  const title = tab ? `${tab.title} - NoteMode` : "NoteMode";
  return (
    <div data-tauri-drag-region className="flex h-8 shrink-0 items-stretch border-b border-border-light bg-surface">
      <div className="flex items-center pl-2.5 pr-1">
        <img src="/icon.png" alt="" className="pointer-events-none h-4 w-4" />
      </div>
      <MenuBar />
      <div data-tauri-drag-region className="flex min-w-0 flex-1 items-center justify-center px-2">
        <span className="pointer-events-none truncate text-xs text-content-muted">{title}</span>
      </div>
      {isWindows && <WindowControls />}
    </div>
  );
}
