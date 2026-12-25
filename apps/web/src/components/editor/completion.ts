import { endpoints, NEARBY_LENGTH } from "@company/shared";
import { Extension } from "@tiptap/core";
import type { Editor, EditorEvents } from "@tiptap/core";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import type { EditorState } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import { useEffect } from "react";
import { z } from "zod";
import { call } from "@/lib/api";

const suggestion = z.object({ text: z.string(), at: z.number() });
type Suggestion = z.output<typeof suggestion>;

const key = new PluginKey<Suggestion | null>("completion");

/** How long someone pauses before a suggestion is worth asking for. */
const PAUSE_MS = 420;

function draw({ text }: Suggestion) {
  const ghost = document.createElement("span");
  ghost.className = "ghost";
  ghost.ariaHidden = "true";
  const words = document.createElement("span");
  words.className = "ghost-words";
  words.textContent = text;
  const hint = document.createElement("span");
  hint.className = "ghost-hint";
  const tab = document.createElement("kbd");
  tab.textContent = "Tab";
  hint.append(tab, " to accept");
  ghost.append(words, hint);
  return ghost;
}

/** Shows a suggestion behind the caret. Tab takes it, Escape or anything else drops it. */
export const Completion = Extension.create({
  name: "completion",
  // Ahead of lists and tables, which use Tab too.
  priority: 1000,

  addKeyboardShortcuts() {
    return {
      Tab: ({ editor: { state, view } }) => {
        const shown = key.getState(state);
        if (shown) {
          view.dispatch(state.tr.insertText(shown.text, shown.at).scrollIntoView());
        }
        return Boolean(shown);
      },
      Escape: ({ editor: { state, view } }) => {
        const isShown = Boolean(key.getState(state));
        if (isShown) {
          view.dispatch(state.tr.setMeta(key, "drop"));
        }
        return isShown;
      },
    };
  },

  addProseMirrorPlugins: () => [
    new Plugin<Suggestion | null>({
      key,
      state: {
        init: () => null,
        apply: (tr, shown) => {
          const change: unknown = tr.getMeta(key);
          if (change) {
            return suggestion.safeParse(change).data ?? null;
          }
          return tr.docChanged || tr.selectionSet ? null : shown;
        },
      },
      props: {
        decorations: (state) => {
          const shown = key.getState(state);
          return shown
            ? DecorationSet.create(state.doc, [
                Decoration.widget(shown.at, () => draw(shown), { side: 1, key: shown.text }),
              ])
            : null;
        },
      },
    }),
  ],
});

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
  { isOn, workspaceId, pageId }: { isOn: boolean; workspaceId: string; pageId: string | undefined },
) {
  useEffect(() => {
    if (!isOn || !pageId || editor.isDestroyed) {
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
      const params = { workspaceId, pageId };
      const answer = await call(endpoints.completeText, params, input, signal).catch(() => null);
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
