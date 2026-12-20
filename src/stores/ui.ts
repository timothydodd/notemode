// Overlay state: promise-based dialogs (alert / prompt / choose), context menus and the pickers.

import { create } from "zustand";
import type { ReactNode } from "react";

export interface ChoiceOption<K extends string> {
  key: K;
  label: string;
  kind?: "primary" | "danger" | "ghost";
}

export interface ChooseRequest {
  id: number;
  title: string;
  message: ReactNode;
  options: ChoiceOption<string>[];
  /** Returned when the dialog is dismissed (Esc, X, click outside). Always the safe choice. */
  dismissKey: string;
  resolve: (key: string) => void;
}

export interface PromptRequest {
  id: number;
  title: string;
  label: ReactNode;
  initial: string;
  okText: string;
  resolve: (value: string | null) => void;
}

export interface MenuItemSpec {
  label: string;
  onSelect?: () => void;
  disabled?: boolean;
  danger?: boolean;
  title?: string;
  icon?: ReactNode;
  separator?: boolean;
  checked?: boolean;
  /** Windows-style ("Ctrl+S"); shown as ⌘ on macOS. */
  shortcut?: string;
}

export interface ContextMenuState {
  x: number;
  y: number;
  items: MenuItemSpec[];
}

type Picker = "language" | "encoding" | null;

interface UiState {
  chooses: ChooseRequest[];
  prompts: PromptRequest[];
  contextMenu: ContextMenuState | null;
  settingsOpen: boolean;
  picker: Picker;
  /** Bumped to focus the search panel's input. */
  searchFocusTick: number;
  resolveChoose: (id: number, key: string) => void;
  resolvePrompt: (id: number, value: string | null) => void;
  openContextMenu: (x: number, y: number, items: MenuItemSpec[]) => void;
  closeContextMenu: () => void;
  setSettingsOpen: (open: boolean) => void;
  setPicker: (p: Picker) => void;
  focusSearch: () => void;
}

let nextId = 1;

export const useUiStore = create<UiState>((set, get) => ({
  chooses: [],
  prompts: [],
  contextMenu: null,
  settingsOpen: false,
  picker: null,
  searchFocusTick: 0,
  resolveChoose: (id, key) => {
    const c = get().chooses.find((x) => x.id === id);
    set((s) => ({ chooses: s.chooses.filter((x) => x.id !== id) }));
    c?.resolve(key);
  },
  resolvePrompt: (id, value) => {
    const p = get().prompts.find((x) => x.id === id);
    set((s) => ({ prompts: s.prompts.filter((x) => x.id !== id) }));
    p?.resolve(value);
  },
  openContextMenu: (x, y, items) => set({ contextMenu: { x, y, items } }),
  closeContextMenu: () => set({ contextMenu: null }),
  setSettingsOpen: (settingsOpen) => set({ settingsOpen }),
  setPicker: (picker) => set({ picker }),
  focusSearch: () => set((s) => ({ searchFocusTick: s.searchFocusTick + 1 })),
}));

function choose<K extends string>(title: string, message: ReactNode, options: ChoiceOption<K>[], dismissKey: K): Promise<K> {
  return new Promise((resolve) => {
    const id = nextId++;
    useUiStore.setState((s) => ({
      chooses: [...s.chooses, { id, title, message, options, dismissKey, resolve: resolve as (k: string) => void }],
    }));
  });
}

export const ui = {
  choose,
  alert: (title: string, message: ReactNode) => choose(title, message, [{ key: "ok", label: "OK", kind: "primary" }], "ok").then(() => undefined),
  confirm: (title: string, message: ReactNode, okText = "OK", danger = false) =>
    choose(
      title,
      message,
      [
        { key: "cancel", label: "Cancel", kind: "ghost" },
        { key: "ok", label: okText, kind: danger ? "danger" : "primary" },
      ],
      "cancel",
    ).then((k) => k === "ok"),
  prompt: (title: string, label: ReactNode, initial = "", okText = "OK") =>
    new Promise<string | null>((resolve) => {
      const id = nextId++;
      useUiStore.setState((s) => ({ prompts: [...s.prompts, { id, title, label, initial, okText, resolve }] }));
    }),
};
