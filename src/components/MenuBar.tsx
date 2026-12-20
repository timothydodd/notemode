import { useEffect, useRef, useState } from "react";
import { MENU_NAMES, useAppMenus, type MenuName } from "../hooks/useAppMenus";
import { MenuItems } from "./ContextMenu";

/** File / Edit / View / Tools menus in the title bar (Windows and Linux). */
export default function MenuBar() {
  const [open, setOpen] = useState<MenuName | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  const menus = useAppMenus();

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(null);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        setOpen(null);
      }
    };
    window.addEventListener("mousedown", onDown, true);
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("blur", () => setOpen(null), { once: true });
    return () => {
      window.removeEventListener("mousedown", onDown, true);
      window.removeEventListener("keydown", onKey, true);
    };
  }, [open]);

  return (
    <div ref={ref} className="relative flex items-stretch">
      {MENU_NAMES.map((name) => (
        <button
          key={name}
          className={`px-2.5 text-xs transition-colors ${open === name ? "bg-muted text-content" : "text-content-secondary hover:bg-muted hover:text-content"}`}
          onClick={() => setOpen(open === name ? null : name)}
          onMouseEnter={() => open && setOpen(name)}
        >
          {name}
        </button>
      ))}
      {open && (
        <div role="menu" className="menu !absolute top-full left-0 z-50 mt-0.5 min-w-60">
          <MenuItems items={menus[open]} onClose={() => setOpen(null)} />
        </div>
      )}
    </div>
  );
}
