export const isWindows = navigator.userAgent.includes("Windows");
export const isMac = navigator.userAgent.includes("Mac");

/** "Explorer" / "Finder" / "file manager", for "Reveal in …". */
export const fileManagerName = isWindows ? "Explorer" : isMac ? "Finder" : "File Manager";

/**
 * Shortcuts are written Windows-style ("Ctrl+Shift+S"). On macOS they show as ⌘ glyphs, with the
 * same exceptions the old app made: Find and Replace is ⌘⌥F, Redo ⌘⇧Z, Exit ⌘Q.
 */
export function shortcutLabel(keys: string): string {
  if (!isMac) return keys;
  const exceptions: Record<string, string> = { "Ctrl+H": "⌥⌘F", "Ctrl+Y": "⇧⌘Z", "Alt+F4": "⌘Q" };
  if (exceptions[keys]) return exceptions[keys];
  const parts = keys.split("+");
  const key = parts.pop() ?? "";
  const mods = new Set(parts);
  return `${mods.has("Alt") ? "⌥" : ""}${mods.has("Shift") ? "⇧" : ""}${mods.has("Ctrl") ? "⌘" : ""}${key}`;
}
