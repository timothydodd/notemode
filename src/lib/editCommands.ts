// Edit menu commands for the in-window menu (macOS uses the native Edit menu instead).

import { redo as cmRedo, selectAll as cmSelectAll, undo as cmUndo } from "@codemirror/commands";
import { getView } from "./editors";

function withView(fn: (v: NonNullable<ReturnType<typeof getView>>) => void) {
  const v = getView();
  if (!v) return;
  v.focus();
  fn(v);
}

export const undo = () => withView((v) => cmUndo(v));
export const redo = () => withView((v) => cmRedo(v));
export const selectAll = () => withView((v) => cmSelectAll(v));

export const copy = () =>
  withView((v) => {
    const sel = v.state.selection.main;
    if (!sel.empty) void navigator.clipboard.writeText(v.state.sliceDoc(sel.from, sel.to));
  });

export const cut = () =>
  withView((v) => {
    const sel = v.state.selection.main;
    if (sel.empty || v.state.readOnly) return;
    void navigator.clipboard.writeText(v.state.sliceDoc(sel.from, sel.to));
    v.dispatch(v.state.replaceSelection(""), { userEvent: "delete.cut" });
  });

export const paste = () =>
  withView((v) => {
    if (v.state.readOnly) return;
    void navigator.clipboard.readText().then((text) => {
      if (text) v.dispatch(v.state.replaceSelection(text.replace(/\r\n?/g, "\n")), { userEvent: "input.paste", scrollIntoView: true });
    });
  });
