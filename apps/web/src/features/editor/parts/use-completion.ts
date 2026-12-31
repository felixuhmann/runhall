import { NEARBY_LENGTH } from "@company/shared";
import type { Editor, EditorEvents } from "@tiptap/core";
import type { EditorState } from "@tiptap/pm/state";
import { useEffect } from "react";
import { completeText } from "@/features/editor/api/queries";
import { key } from "@/features/editor/model/completion";

/** How long someone pauses before a suggestion is worth asking for. */
const PAUSE_MS = 420;

/** Makes one line of a suggestion that continues what stands before it. */
export function continuing(before: string, text: string): string {
  const line = text.replaceAll(/\s+/gu, " ").trimEnd();
  return /\S$/u.test(before) ? line : line.trimStart();
}

/** What a suggestion is made from, or null where none helps. */
function nearby({ doc, selection }: EditorState) {
  const { empty, from, $from } = selection;
  const before = doc.textBetween(0, from, "\n", "\n").slice(-NEARBY_LENGTH.before);
  const after = doc.textBetween(from, doc.content.size, "\n", "\n").slice(0, NEARBY_LENGTH.after);
  const isTooShort = before.trim().length < 2 && after.trim().length < 2;
  const isCommand = /(?:^|\s)\/\S*$/u.test($from.parent.textBetween(0, $from.parentOffset));
  return !empty || isTooShort || isCommand || $from.parent.type.spec.code
    ? null
    : { before, after };
}

/** Suggests how the text goes on whenever its writer pauses. Failures stay silent. */
export function useCompletion(
  editor: Editor,
  { isOn, workspaceId, pageId }: { isOn: boolean; workspaceId: string; pageId: string },
) {
  useEffect(() => {
    if (!isOn || editor.isDestroyed) {
      return;
    }
    let timer = 0;
    let request = new AbortController();
    const suggest = async (signal: AbortSignal) => {
      const { state, view } = editor;
      const input = nearby(state);
      // In a table, Tab goes to the next cell.
      if (!input || !view.hasFocus() || view.composing || editor.isActive("table")) {
        return;
      }
      const target = { workspaceId, pageId };
      const answer = await completeText(target, input, signal).catch(() => null);
      const text = continuing(input.before, answer?.text ?? "");
      if (text && !signal.aborted) {
        editor.view.dispatch(
          editor.state.tr.setMeta(key, { text, at: editor.state.selection.from }),
        );
      }
    };
    const stop = () => {
      clearTimeout(timer);
      request.abort();
    };
    const wait = ({ transaction }: EditorEvents["transaction"]) => {
      if (!transaction.docChanged && !transaction.selectionSet) {
        return;
      }
      stop();
      if (transaction.docChanged) {
        request = new AbortController();
        const { signal } = request;
        timer = window.setTimeout(() => void suggest(signal), PAUSE_MS);
      }
    };
    editor.on("transaction", wait);
    return () => {
      editor.off("transaction", wait);
      stop();
      if (!editor.isDestroyed) {
        editor.view.dispatch(editor.state.tr.setMeta(key, "drop"));
      }
    };
  }, [editor, isOn, workspaceId, pageId]);
}
