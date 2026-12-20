import { LanguageDescription } from "@codemirror/language";
import { languages as cmLanguages } from "@codemirror/language-data";
import type { Extension } from "@codemirror/state";
import { extension } from "./format";

/**
 * Languages offered in the status-bar picker. `name` is what tabs and notes persist as
 * `syntaxName`, so the names the old app wrote ("C#", "MarkDown", "TSQL", "Json", …) are kept.
 * `cm` is the @codemirror/language-data name that provides the highlighting (loaded on demand).
 */
export interface LanguageDef {
  name: string;
  exts: string[];
  cm?: string;
}

export const PLAIN_TEXT = "Plain Text";
export const MARKDOWN = "MarkDown";

export const LANGUAGES: LanguageDef[] = [
  { name: PLAIN_TEXT, exts: [".txt"] },
  { name: "ASP/XHTML", exts: [".asp", ".aspx", ".asax", ".asmx", ".ascx", ".master"], cm: "HTML" },
  { name: "C#", exts: [".cs", ".csx"], cm: "C#" },
  { name: "C++", exts: [".cpp", ".cc", ".cxx", ".c", ".h", ".hpp", ".hh", ".hxx", ".ino"], cm: "C++" },
  { name: "CMake", exts: [".cmake"], cm: "CMake" },
  { name: "CSS", exts: [".css"], cm: "CSS" },
  { name: "Dart", exts: [".dart"], cm: "Dart" },
  { name: "Dockerfile", exts: [".dockerfile"], cm: "Dockerfile" },
  { name: "F#", exts: [".fs", ".fsx", ".fsi"], cm: "F#" },
  { name: "Go", exts: [".go"], cm: "Go" },
  { name: "Groovy", exts: [".groovy", ".gradle"], cm: "Groovy" },
  { name: "Haskell", exts: [".hs"], cm: "Haskell" },
  { name: "HTML", exts: [".html", ".htm", ".xhtml"], cm: "HTML" },
  { name: "INI", exts: [".ini", ".cfg", ".conf", ".properties", ".env", ".editorconfig", ".gitconfig"], cm: "Properties files" },
  { name: "Java", exts: [".java"], cm: "Java" },
  { name: "JavaScript", exts: [".js", ".mjs", ".cjs", ".jsx"], cm: "JSX" },
  { name: "Json", exts: [".json", ".jsonc", ".json5", ".webmanifest"], cm: "JSON" },
  { name: "Kotlin", exts: [".kt", ".kts"], cm: "Kotlin" },
  { name: "LaTeX", exts: [".tex", ".sty", ".cls"], cm: "LaTeX" },
  { name: "Less", exts: [".less"], cm: "LESS" },
  { name: "Lua", exts: [".lua"], cm: "Lua" },
  { name: MARKDOWN, exts: [".md", ".markdown", ".mdown", ".mkd"], cm: "Markdown" },
  { name: "Nginx", exts: [".nginx"], cm: "Nginx" },
  { name: "Patch", exts: [".diff", ".patch"], cm: "diff" },
  { name: "Perl", exts: [".pl", ".pm"], cm: "Perl" },
  { name: "PHP", exts: [".php", ".phtml"], cm: "PHP" },
  { name: "PowerShell", exts: [".ps1", ".psm1", ".psd1"], cm: "PowerShell" },
  { name: "ProtoBuf", exts: [".proto"], cm: "ProtoBuf" },
  { name: "Python", exts: [".py", ".pyw", ".pyi"], cm: "Python" },
  { name: "R", exts: [".r"], cm: "R" },
  { name: "Ruby", exts: [".rb", ".rake", ".gemspec"], cm: "Ruby" },
  { name: "Rust", exts: [".rs"], cm: "Rust" },
  { name: "Sass", exts: [".sass"], cm: "Sass" },
  { name: "Scala", exts: [".scala", ".sc"], cm: "Scala" },
  { name: "SCSS", exts: [".scss"], cm: "SCSS" },
  { name: "Shell", exts: [".sh", ".bash", ".zsh", ".ksh"], cm: "Shell" },
  { name: "SQL", exts: [".pgsql", ".mysql"], cm: "SQL" },
  { name: "Swift", exts: [".swift"], cm: "Swift" },
  { name: "TOML", exts: [".toml"], cm: "TOML" },
  { name: "TSQL", exts: [".sql"], cm: "MS SQL" },
  { name: "TypeScript", exts: [".ts", ".mts", ".cts", ".tsx"], cm: "TSX" },
  { name: "VB", exts: [".vb", ".vbs"], cm: "VB.NET" },
  { name: "Vue", exts: [".vue"], cm: "Vue" },
  { name: "XML", exts: [".xml", ".xaml", ".axaml", ".csproj", ".vbproj", ".fsproj", ".props", ".targets", ".config", ".resx", ".nuspec", ".plist", ".svg", ".xsd", ".xsl", ".xslt", ".manifest", ".appxmanifest"], cm: "XML" },
  { name: "YAML", exts: [".yaml", ".yml"], cm: "YAML" },
];

const byExt = new Map<string, string>();
for (const l of LANGUAGES) for (const e of l.exts) if (!byExt.has(e)) byExt.set(e, l.name);

const SPECIAL_NAMES: Record<string, string> = { dockerfile: "Dockerfile", containerfile: "Dockerfile", cmakelists: "CMake" };

/** The language for a file, from its extension (Plain Text when unknown or untitled). */
export function languageForPath(path: string | null | undefined): string {
  if (!path) return PLAIN_TEXT;
  const ext = extension(path);
  if (ext) return byExt.get(ext) ?? PLAIN_TEXT;
  const name = path.split(/[\\/]/).pop()?.toLowerCase().replace(/\.txt$/, "") ?? "";
  return SPECIAL_NAMES[name] ?? PLAIN_TEXT;
}

export const canPreview = (syntaxName: string) => syntaxName === MARKDOWN;

const cache = new Map<string, Promise<Extension | null>>();

/** The editor extension for a language name, or null for plain text / unknown names. */
export function loadLanguage(name: string): Promise<Extension | null> {
  const def = LANGUAGES.find((l) => l.name === name);
  if (!def?.cm) return Promise.resolve(null);
  let p = cache.get(def.cm);
  if (!p) {
    const desc = LanguageDescription.matchLanguageName(cmLanguages, def.cm, false);
    p = desc
      ? desc.load().then(
          (support) => support as Extension,
          () => null,
        )
      : Promise.resolve(null);
    cache.set(def.cm, p);
  }
  return p;
}
