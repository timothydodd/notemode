// One CodeMirror view, one EditorState per loaded tab. The states hold the tabs' text (and their
// undo history and selection), so switching tabs keeps both. The session store owns everything
// else about a tab and is told about edits through the handlers below.

import { defaultKeymap, history, historyKeymap, indentMore, insertTab } from "@codemirror/commands";
import { bracketMatching, HighlightStyle, indentUnit, syntaxHighlighting } from "@codemirror/language";
import { highlightSelectionMatches, openSearchPanel, search, searchKeymap } from "@codemirror/search";
import { Compartment, EditorSelection, EditorState, type Extension, type StateEffect } from "@codemirror/state";
import {
  crosshairCursor,
  drawSelection,
  dropCursor,
  EditorView,
  highlightActiveLine,
  highlightActiveLineGutter,
  highlightSpecialChars,
  highlightWhitespace,
  keymap,
  lineNumbers,
  rectangularSelection,
} from "@codemirror/view";
import { tags as t } from "@lezer/highlight";

export const language = new Compartment();
export const gutter = new Compartment();
export const whitespace = new Compartment();
export const readOnly = new Compartment();

export interface EditorConfig {
  languageExt: Extension | null;
  showLineNumbers: boolean;
  showWhitespace: boolean;
  readOnly: boolean;
}

export interface Handlers {
  /** The user changed the tab's text. */
  onChange: (id: string) => void;
  /** Caret moved in the active tab. */
  onCursor: (line: number, column: number, selected: number) => void;
}

let handlers: Handlers = { onChange: () => undefined, onCursor: () => undefined };
export const setHandlers = (h: Handlers) => (handlers = h);

const states = new Map<string, EditorState>();
let view: EditorView | null = null;
let activeId: string | null = null;

// Token classes are colored in index.css from theme tokens, so a theme switch needs no rebuild.
const highlight = HighlightStyle.define([
  { tag: [t.keyword, t.controlKeyword, t.moduleKeyword, t.operatorKeyword, t.definitionKeyword, t.modifier, t.self, t.null, t.bool, t.atom], class: "tok-keyword" },
  { tag: [t.string, t.special(t.string), t.regexp, t.character, t.docString, t.inserted], class: "tok-string" },
  { tag: [t.comment, t.lineComment, t.blockComment, t.docComment, t.quote], class: "tok-comment" },
  { tag: [t.number, t.integer, t.float, t.unit, t.color], class: "tok-number" },
  { tag: [t.function(t.variableName), t.function(t.propertyName), t.macroName], class: "tok-function" },
  { tag: [t.typeName, t.className, t.namespace, t.standard(t.name), t.special(t.variableName), t.labelName], class: "tok-type" },
  { tag: [t.propertyName, t.definition(t.propertyName)], class: "tok-property" },
  { tag: [t.variableName, t.definition(t.variableName)], class: "tok-variable" },
  { tag: [t.operator, t.compareOperator, t.arithmeticOperator, t.logicOperator, t.bitwiseOperator, t.updateOperator], class: "tok-operator" },
  { tag: [t.tagName, t.angleBracket], class: "tok-tag" },
  { tag: [t.attributeName], class: "tok-attribute" },
  { tag: [t.attributeValue], class: "tok-string" },
  { tag: [t.heading, t.heading1, t.heading2, t.heading3, t.heading4, t.heading5, t.heading6], class: "tok-heading" },
  { tag: [t.link, t.url], class: "tok-link" },
  { tag: [t.meta, t.processingInstruction, t.annotation, t.documentMeta], class: "tok-meta" },
  { tag: [t.invalid, t.deleted], class: "tok-invalid" },
  { tag: t.emphasis, class: "tok-emphasis" },
  { tag: t.strong, class: "tok-strong" },
  { tag: t.strikethrough, class: "tok-strike" },
]);

/** Tab inserts a tab character (or indents the selected lines), like the old editor. */
function tabKey(v: EditorView): boolean {
  const sel = v.state.selection.main;
  if (!sel.empty && v.state.doc.lineAt(sel.from).number !== v.state.doc.lineAt(sel.to).number) return indentMore(v);
  return insertTab(v);
}

function configExtensions(c: EditorConfig): Extension[] {
  return [
    language.of(c.languageExt ?? []),
    gutter.of(c.showLineNumbers ? [lineNumbers(), highlightActiveLineGutter()] : []),
    whitespace.of(c.showWhitespace ? highlightWhitespace() : []),
    readOnly.of([EditorState.readOnly.of(c.readOnly)]),
  ];
}

export function configEffects(c: EditorConfig): StateEffect<unknown>[] {
  return [
    language.reconfigure(c.languageExt ?? []),
    gutter.reconfigure(c.showLineNumbers ? [lineNumbers(), highlightActiveLineGutter()] : []),
    whitespace.reconfigure(c.showWhitespace ? highlightWhitespace() : []),
    readOnly.reconfigure([EditorState.readOnly.of(c.readOnly)]),
  ];
}

function baseExtensions(id: string): Extension[] {
  return [
    history(),
    drawSelection(),
    dropCursor(),
    highlightSpecialChars(),
    highlightActiveLine(),
    highlightSelectionMatches(),
    bracketMatching(),
    rectangularSelection(),
    crosshairCursor(),
    EditorState.allowMultipleSelections.of(true),
    EditorState.tabSize.of(4),
    indentUnit.of("\t"),
    syntaxHighlighting(highlight),
    search({ top: true }),
    keymap.of([{ key: "Tab", run: tabKey }, ...searchKeymap, ...historyKeymap, ...defaultKeymap]),
    EditorView.updateListener.of((u) => {
      states.set(id, u.state);
      // Programmatic loads go through resetState (a new state), so every doc change here is an edit.
      if (u.docChanged) handlers.onChange(id);
      if (id === activeId && (u.selectionSet || u.docChanged)) reportCursor(u.state);
    }),
  ];
}

function reportCursor(state: EditorState) {
  const sel = state.selection.main;
  const line = state.doc.lineAt(sel.head);
  handlers.onCursor(line.number, sel.head - line.from + 1, Math.abs(sel.to - sel.from));
}

let currentConfig: EditorConfig = { languageExt: null, showLineNumbers: true, showWhitespace: false, readOnly: false };

/** Creates (or replaces, clearing undo) a tab's state. Used on first load and on reload from disk. */
export function resetState(id: string, text: string, config: EditorConfig = currentConfig) {
  const keepSelection = states.get(id)?.selection.main.head;
  const state = EditorState.create({
    doc: text,
    selection: keepSelection !== undefined ? EditorSelection.cursor(Math.min(keepSelection, text.length)) : undefined,
    extensions: [...baseExtensions(id), ...configExtensions(config)],
  });
  states.set(id, state);
  if (view && id === activeId) {
    view.setState(state);
    reportCursor(state);
  }
}

export const hasState = (id: string) => states.has(id);

/** The tab's current text, or null when it hasn't been loaded. */
export function getText(id: string): string | null {
  return states.get(id)?.doc.toString() ?? null;
}

export function disposeState(id: string) {
  states.delete(id);
}

export function attachView(v: EditorView | null) {
  view = v;
}

export const getView = () => view;

/** Shows `id` in the view, applying `config`. */
export function activate(id: string | null, config: EditorConfig) {
  currentConfig = config;
  activeId = id;
  if (!view || !id) return;
  const state = states.get(id);
  if (!state) return;
  if (view.state !== state) view.setState(state);
  view.dispatch({ effects: configEffects(config) });
  reportCursor(view.state);
  if (pendingReveal?.id === id) {
    const r = pendingReveal;
    pendingReveal = null;
    applyReveal(r);
  }
}

interface Reveal {
  id: string;
  line: number;
  column: number;
  length: number;
}
let pendingReveal: Reveal | null = null;

function applyReveal(r: Reveal) {
  const from = offsetOf(r.line, r.column);
  if (from !== null) select(from, from + r.length);
}

/** Selects a line/column range in a tab now, or as soon as it is shown. */
export function reveal(id: string, line: number, column: number, length: number) {
  const r = { id, line, column, length };
  if (view && activeId === id && states.get(id) === view.state) applyReveal(r);
  else pendingReveal = r;
}

/** Applies `config` to the active tab (settings or language changed). */
export function reconfigure(config: EditorConfig) {
  currentConfig = config;
  if (view && activeId && states.has(activeId)) view.dispatch({ effects: configEffects(config) });
}

export function focus() {
  view?.focus();
}

/** Selects a range in the active tab and scrolls it into view. */
export function select(from: number, to: number) {
  if (!view) return;
  const len = view.state.doc.length;
  view.dispatch({ selection: EditorSelection.range(Math.min(from, len), Math.min(to, len)), scrollIntoView: true });
  view.focus();
}

/** Line (1-based) and column (0-based, UTF-16) to a document offset in the active tab. */
export function offsetOf(line: number, column: number): number | null {
  if (!view) return null;
  const doc = view.state.doc;
  if (line < 1 || line > doc.lines) return null;
  const l = doc.line(line);
  return Math.min(l.from + column, l.to);
}

export function scrollToEnd(id: string) {
  if (!view || id !== activeId) return;
  const end = view.state.doc.length;
  view.dispatch({ selection: EditorSelection.cursor(end), effects: EditorView.scrollIntoView(end, { y: "end" }) });
}

/** Opens the find bar; with `replace`, focuses the replace field. */
export function openFind(replace: boolean) {
  if (!view) return;
  openSearchPanel(view);
  if (replace) {
    requestAnimationFrame(() => {
      const field = view?.dom.querySelector<HTMLInputElement>(".cm-search input[name=replace]");
      field?.focus();
      field?.select();
    });
  }
}
