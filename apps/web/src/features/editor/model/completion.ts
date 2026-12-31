import { Extension } from "@tiptap/core";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import { z } from "zod";

const suggestion = z.object({ text: z.string(), at: z.number() });
type Suggestion = z.output<typeof suggestion>;

export const key = new PluginKey<Suggestion | null>("completion");

function draw({ text }: Suggestion) {
  const ghost = document.createElement("span");
  ghost.className = "pointer-events-none select-none";
  ghost.dataset.suggestion = "";
  ghost.ariaHidden = "true";
  const words = document.createElement("span");
  words.className = "whitespace-pre-wrap text-muted-foreground opacity-75";
  words.textContent = text;
  const hint = document.createElement("span");
  hint.className =
    "ms-2 inline-flex items-center gap-1 rounded-[0.375rem] border bg-muted px-[0.35rem] text-[0.65rem] leading-5 font-medium text-muted-foreground";
  const tab = document.createElement("kbd");
  tab.className = "text-foreground [font:inherit]";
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
