import { Fragment, Slice } from "@tiptap/pm/model";
import type { Node as DocNode, ResolvedPos, Schema } from "@tiptap/pm/model";
import type { EditorState, Transaction } from "@tiptap/pm/state";
import { readMarkdown, writeMarkdown } from "./markdown.ts";
import { oneLine } from "./paste.ts";
import { tableAround } from "./tables.ts";

export interface Passage {
  from: number;
  to: number;
  /** The selected words in Markdown, so that a new version can keep their formatting. */
  text: string;
}

const emptyIn = (schema: Schema) => schema.node("doc", null, schema.node("paragraph"));

const isInOneBlock = ($from: ResolvedPos, $to: ResolvedPos) =>
  $from.parent.isTextblock && $from.sameParent($to);

/** Where the selected words stand, or null when they cannot be replaced as one passage. */
export function rangeIn({ doc, selection }: EditorState): Pick<Passage, "from" | "to"> | null {
  if ("node" in selection || "$anchorCell" in selection) {
    return null;
  }
  const words = doc.textBetween(selection.from, selection.to, "\n", "\uFFFC");
  if (!words.trim()) {
    return null;
  }
  const inLine = ({ parent }: ResolvedPos, spaces: RegExp) =>
    parent.isTextblock ? (spaces.exec(words)?.[0].length ?? 0) : 0;
  const from = selection.from + inLine(selection.$from, /^[\t ]*/u);
  const to = selection.to - inLine(selection.$to, /[\t ]*$/u);
  const [$from, $to] = [doc.resolve(from), doc.resolve(to)];
  const isCode = $from.parent.type.spec.code || $to.parent.type.spec.code;
  const isAcrossCells =
    !isInOneBlock($from, $to) && (tableAround({ $from }) || tableAround({ $from: $to }));
  return isCode || isAcrossCells ? null : { from, to };
}

export function passageIn(state: EditorState): Passage | null {
  const range = rangeIn(state);
  if (!range) {
    return null;
  }
  const { doc, schema } = state;
  const { from, to } = range;
  const part = isInOneBlock(doc.resolve(from), doc.resolve(to))
    ? schema.node("doc", null, schema.node("paragraph", null, doc.slice(from, to).content))
    : doc.cut(from, to);
  const text = writeMarkdown({ text: "", doc: emptyIn(schema), blocks: new Map() }, part);
  return { from, to, text };
}

/** The blocks of the page a passage covers, when it covers them from end to end. */
function wholeBlocks($from: ResolvedPos, $to: ResolvedPos) {
  const start = $from.depth > 0 ? $from.before(1) : $from.pos;
  const end = $to.depth > 0 ? $to.after(1) : $to.pos;
  return $from.pos - $from.depth === start && $to.pos + $to.depth === end ? { start, end } : null;
}

/** Continues the block at the edge of the passage when the new text has the same kind there. */
const opens = ($edge: ResolvedPos, block: DocNode | undefined, isInOne: boolean) =>
  block?.type === (isInOne ? $edge.parent : $edge.node(1)).type;

/** Puts Markdown in the place of a passage. Returns null for text the editor cannot show. */
export function replacePassage(
  { tr, schema }: EditorState,
  { from, to }: Pick<Passage, "from" | "to">,
  text: string,
): Transaction | null {
  const read = readMarkdown(schema, text.trim());
  if (!read) {
    return null;
  }
  const blocks = [...read.blocks.keys()];
  const [$from, $to] = [tr.doc.resolve(from), tr.doc.resolve(to)];
  const isInOne = isInOneBlock($from, $to);
  const whole = new Slice(Fragment.from(blocks), 0, 0);
  if (isInOne && tableAround({ $from })) {
    return tr.replaceWith(from, to, oneLine(whole, schema));
  }
  if (isInOne && blocks.length === 1 && blocks[0]?.type.name === "paragraph") {
    return tr.replaceWith(from, to, blocks[0].content);
  }
  const covered = wholeBlocks($from, $to);
  if (covered) {
    return tr.replaceWith(covered.start, covered.end, blocks);
  }
  const open = Slice.maxOpen(whole.content);
  return tr.replaceRange(
    from,
    to,
    new Slice(
      whole.content,
      opens($from, blocks[0], isInOne) ? open.openStart : 0,
      opens($to, blocks.at(-1), isInOne) ? open.openEnd : 0,
    ),
  );
}

interface DiffLine {
  kind: "same" | "added" | "removed";
  text: string;
}

/** Above this many pairs of lines, everything counts as changed instead of holding up the window. */
const PAIRS = 1_000_000;

/** What changed between two texts, line by line. */
export function diffLines(before: string, after: string): Array<DiffLine> {
  const [old, now] = [before.split("\n"), after.split("\n")];
  const removed = old.map((text): DiffLine => ({ kind: "removed", text }));
  const added = now.map((text): DiffLine => ({ kind: "added", text }));
  if (old.length * now.length > PAIRS) {
    return [...removed, ...added];
  }
  // How many lines the rest of both texts has in common, from each pair of lines on.
  const common = Array.from({ length: old.length + 1 }, () =>
    Array.from({ length: now.length + 1 }, () => 0),
  );
  const at = (i: number, j: number) => common[i]?.[j] ?? 0;
  for (let i = old.length - 1; i >= 0; i -= 1) {
    for (let j = now.length - 1; j >= 0; j -= 1) {
      const isSame = old[i] === now[j];
      common[i]?.fill(
        isSame ? at(i + 1, j + 1) + 1 : Math.max(at(i + 1, j), at(i, j + 1)),
        j,
        j + 1,
      );
    }
  }
  const lines: Array<DiffLine> = [];
  let [i, j] = [0, 0];
  while (i < old.length && j < now.length) {
    const text = old[i] ?? "";
    if (text === now[j]) {
      lines.push({ kind: "same", text });
      i += 1;
      j += 1;
    } else if (at(i + 1, j) >= at(i, j + 1)) {
      lines.push({ kind: "removed", text });
      i += 1;
    } else {
      lines.push({ kind: "added", text: now[j] ?? "" });
      j += 1;
    }
  }
  return [...lines, ...removed.slice(i), ...added.slice(j)];
}
