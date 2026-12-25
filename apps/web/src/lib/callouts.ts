import type { Blockquote, Nodes, PhrasingContent } from "mdast";

/** The kinds GitHub knows, so the same text reads the same there. */
export const CALLOUTS = {
  note: "Note",
  tip: "Tip",
  important: "Important",
  warning: "Warning",
  caution: "Caution",
} as const;

export type CalloutKind = keyof typeof CALLOUTS;

export const CALLOUT_KINDS = ["note", "tip", "important", "warning", "caution"] as const;

export const calloutAttributes = (kind: CalloutKind) => ({
  "data-callout": kind,
  role: "note",
  "aria-label": CALLOUTS[kind],
});

const marker = /^\[!(note|tip|important|warning|caution)\][\t ]*(\r?\n|$)/iu;

/** Reads a quote whose first line is only a kind, such as `[!NOTE]`. */
export function calloutOf(quote: Blockquote) {
  const [first, ...rest] = quote.children;
  const [words, ...others] = first?.type === "paragraph" ? first.children : [];
  if (first?.type !== "paragraph" || words?.type !== "text") {
    return null;
  }
  const [line = "", name = "", end] = marker.exec(words.value) ?? [];
  const kind = CALLOUT_KINDS.find((known) => known === name.toLowerCase());
  const [next] = others;
  if (!kind || (!end && next && next.type !== "break")) {
    return null;
  }
  const value = words.value.slice(line.length);
  const inline: Array<PhrasingContent> = value
    ? [{ type: "text", value }, ...others]
    : others.slice(next?.type === "break" ? 1 : 0);
  return {
    kind,
    children: inline.length > 0 ? [{ ...first, children: inline }, ...rest] : rest,
  };
}

/** Shows callouts while reading. The editor has its own block for them. */
export function remarkCallouts() {
  const visit = (node: Nodes) => {
    const callout = node.type === "blockquote" ? calloutOf(node) : null;
    if (node.type === "blockquote" && callout) {
      node.children = callout.children;
      node.data = { hName: "div", hProperties: calloutAttributes(callout.kind) };
    }
    if ("children" in node) {
      node.children.forEach(visit);
    }
  };
  return visit;
}
