import type { LineMatch } from "./types";

// Same rules as "Search in files" (crates/notemode-core/src/search.rs): literal text, optional case
// sensitivity, whole words bounded by non-alphanumeric characters (so `_` is a boundary).

const PREVIEW_CHARS = 200;
const WORD_CHAR = /[\p{L}\p{N}]/u;

function escapeRegExp(s: string) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function charBefore(line: string, i: number): string {
  if (i <= 0) return "";
  const c = line.charCodeAt(i - 1);
  return c >= 0xdc00 && c <= 0xdfff && i >= 2 ? line.slice(i - 2, i) : line[i - 1];
}

function charAt(line: string, i: number): string {
  if (i >= line.length) return "";
  const cp = line.codePointAt(i)!;
  return String.fromCodePoint(cp);
}

export function findMatches(text: string, query: string, caseSensitive: boolean, wholeWord: boolean, limit = 10_000): LineMatch[] {
  if (!query) return [];
  const re = new RegExp(escapeRegExp(query), caseSensitive ? "g" : "gi");
  const out: LineMatch[] = [];
  const lines = text.split("\n");
  for (let n = 0; n < lines.length; n++) {
    const line = lines[n].endsWith("\r") ? lines[n].slice(0, -1) : lines[n];
    re.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = re.exec(line))) {
      const start = m.index;
      const end = start + m[0].length;
      if (m[0].length === 0) break;
      if (wholeWord && (WORD_CHAR.test(charBefore(line, start)) || WORD_CHAR.test(charAt(line, end)))) {
        re.lastIndex = start + 1;
        continue;
      }
      const previewEnd = Math.min(line.length, PREVIEW_CHARS);
      const ps = Math.min(start, previewEnd);
      const pe = Math.min(end, previewEnd);
      out.push({ line: n + 1, column: start, length: end - start, before: line.slice(0, ps), matched: line.slice(ps, pe), after: line.slice(pe, previewEnd) });
      if (out.length >= limit) return out;
    }
  }
  return out;
}
