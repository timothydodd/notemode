/** Parses an ISO-8601 time as .NET or this app wrote it (any number of fractional digits, `Z` optional). Floors to ms. */
export function parseIso(value: string | null | undefined): number | null {
  if (!value) return null;
  let s = value.trim().replace(/(\.\d{3})\d+/, "$1");
  if (!/(Z|[+-]\d\d:?\d\d)$/.test(s)) s += "Z";
  const ms = Date.parse(s);
  return Number.isNaN(ms) ? null : Math.floor(ms);
}

export const toIso = (ms: number | null): string | null => (ms === null ? null : new Date(ms).toISOString());

/** Human-readable byte size for the status bar, as before. */
export function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${trim1(bytes / 1024)} KB`;
  return `${trim1(bytes / (1024 * 1024))} MB`;
}

function trim1(n: number): string {
  return n.toFixed(1).replace(/\.0$/, "");
}

/** UTF-8 byte length without allocating an encoded copy. */
export function utf8Length(text: string): number {
  let n = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    if (c < 0x80) n += 1;
    else if (c < 0x800) n += 2;
    else if (c >= 0xd800 && c <= 0xdbff) {
      n += 4;
      i++;
    } else n += 3;
  }
  return n;
}

export function basename(path: string): string {
  const trimmed = path.replace(/[\\/]+$/, "");
  const i = Math.max(trimmed.lastIndexOf("/"), trimmed.lastIndexOf("\\"));
  return i >= 0 ? trimmed.slice(i + 1) : trimmed;
}

export function dirname(path: string): string {
  const i = Math.max(path.lastIndexOf("/"), path.lastIndexOf("\\"));
  if (i < 0) return "";
  if (i === 0) return path.slice(0, 1);
  // "C:\file" -> "C:\"
  if (i === 2 && path[1] === ":") return path.slice(0, 3);
  return path.slice(0, i);
}

export function extension(path: string | null | undefined): string {
  if (!path) return "";
  const name = basename(path);
  const i = name.lastIndexOf(".");
  return i > 0 ? name.slice(i).toLowerCase() : "";
}

/** Paths compare case-insensitively (Windows and default macOS volumes are case-insensitive). */
export const samePath = (a: string | null | undefined, b: string | null | undefined) => !!a && !!b && a.toLowerCase() === b.toLowerCase();

export function newId(): string {
  return crypto.randomUUID();
}
