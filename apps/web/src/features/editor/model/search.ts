import { Extension } from "@tiptap/core";
import type { Node as DocNode } from "@tiptap/pm/model";
import { Plugin, PluginKey, TextSelection } from "@tiptap/pm/state";
import type { EditorState } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import { z } from "zod";

const query = z.object({ words: z.string(), isExact: z.boolean() });
type Query = z.output<typeof query>;

interface Found extends Query {
  matches: Array<{ from: number; to: number }>;
  /** The match someone is at, or -1. */
  current: number;
}

declare module "@tiptap/core" {
  interface Commands<ReturnType> {
    search: {
      find: (query: Query) => ReturnType;
      /** Goes this many matches on, around the end. */
      goToMatch: (step: 1 | -1) => ReturnType;
      replaceMatch: (words: string) => ReturnType;
      replaceMatches: (words: string) => ReturnType;
    };
  }
}

const key = new PluginKey<Found>("search");
const nothing: Found = { words: "", isExact: false, matches: [], current: -1 };

// The kept selection colours the same element. In dark mode the match shows, so it says so again.
const FOUND = "rounded-[0.15rem] bg-found dark:bg-found";
const CURRENT = "rounded-[0.15rem] bg-found-current dark:bg-found-current";

export const foundIn = (state: EditorState) => key.getState(state) ?? nothing;

function findIn(doc: DocNode, { words, isExact }: Query) {
  const matches: Found["matches"] = [];
  if (words) {
    const literal = words.replaceAll(/[$()*+./?[\\\]^{|}]/gu, String.raw`\$&`);
    const pattern = new RegExp(literal, isExact ? "gu" : "giu");
    doc.descendants((node, pos) => {
      if (node.isTextblock) {
        const text = node.textBetween(0, node.content.size, null, "\uFFFC");
        for (const { index, 0: match } of text.matchAll(pattern)) {
          matches.push({ from: pos + 1 + index, to: pos + 1 + index + match.length });
        }
      }
      return !node.isTextblock;
    });
  }
  return matches;
}

/** The first match from here on, or the first of all. */
const nearest = (matches: Found["matches"], position: number) =>
  matches.length > 0
    ? Math.max(
        0,
        matches.findIndex(({ from }) => from >= position),
      )
    : -1;

export const Search = Extension.create({
  name: "search",

  addCommands: () => ({
    find:
      (wanted) =>
      ({ tr, dispatch }) => {
        dispatch?.(tr.setMeta(key, wanted));
        return true;
      },
    goToMatch:
      (step) =>
      ({ state, tr, dispatch }) => {
        const { matches, current } = foundIn(state);
        const next = (current + step + matches.length) % matches.length;
        const match = matches[next];
        if (match && dispatch) {
          tr.setMeta(key, next).setSelection(TextSelection.create(tr.doc, match.from, match.to));
        }
        return match !== undefined;
      },
    replaceMatch:
      (words) =>
      ({ state, tr, dispatch }) => {
        const { matches, current } = foundIn(state);
        const match = matches[current];
        if (match && dispatch) {
          tr.insertText(words, match.from, match.to);
        }
        return match !== undefined;
      },
    replaceMatches:
      (words) =>
      ({ state, tr, dispatch }) => {
        const { matches } = foundIn(state);
        if (dispatch) {
          for (const { from, to } of matches.toReversed()) {
            tr.insertText(words, from, to);
          }
        }
        return matches.length > 0;
      },
  }),

  addProseMirrorPlugins: () => [
    new Plugin<Found>({
      key,
      state: {
        init: () => nothing,
        apply: (tr, found, _, state) => {
          const change: unknown = tr.getMeta(key);
          if (typeof change === "number") {
            return { ...found, current: change };
          }
          if (!change && !(tr.docChanged && found.words)) {
            return found;
          }
          const { words, isExact } = change ? query.parse(change) : found;
          const matches = findIn(state.doc, { words, isExact });
          const last = found.matches[found.current];
          const position = change || !last ? state.selection.from : tr.mapping.map(last.from, 1);
          return { words, isExact, matches, current: nearest(matches, position) };
        },
      },
      props: {
        decorations: (state) => {
          const { matches, current } = foundIn(state);
          return DecorationSet.create(
            state.doc,
            matches.map(({ from, to }, index) =>
              Decoration.inline(from, to, {
                class: index === current ? CURRENT : FOUND,
                ...(index === current && { "data-current": "" }),
              }),
            ),
          );
        },
      },
    }),
  ],
});
