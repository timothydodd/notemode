import { useMemo } from "react";
import DOMPurify from "dompurify";
import { marked } from "marked";
import { openUrl } from "@tauri-apps/plugin-opener";
import { getText } from "../lib/editors";

/** Rendered Markdown for a tab (GitHub-flavored, task lists included). Links open in the browser. */
export default function MarkdownPreview({ id, fontSize }: { id: string; fontSize: number }) {
  const html = useMemo(() => {
    const source = getText(id) ?? "";
    const raw = marked.parse(source, { gfm: true, async: false });
    return DOMPurify.sanitize(raw);
  }, [id]);

  return (
    <div
      className="absolute inset-0 overflow-auto px-8 py-6"
      style={{ fontSize: `${fontSize}pt` }}
      onClick={(e) => {
        const a = (e.target as HTMLElement).closest("a");
        if (!a) return;
        e.preventDefault();
        const href = a.getAttribute("href") ?? "";
        if (/^(https?:|mailto:)/i.test(href)) void openUrl(href);
        else if (href.startsWith("#")) document.getElementById(decodeURIComponent(href.slice(1)))?.scrollIntoView();
      }}
    >
      <article className="markdown-body" dangerouslySetInnerHTML={{ __html: html }} />
    </div>
  );
}
