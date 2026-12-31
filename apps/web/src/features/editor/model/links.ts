import type { Editor } from "@tiptap/core";
import { getMarkRange } from "@tiptap/core";
import { elementAt } from "./dom.ts";
import { targetOf } from "./live-links.ts";
import { attributesOf, liveLinkWithSpace } from "./schema.ts";

/** Links the selection, or the whole link at the caret. Without either it adds the words itself. */
export function setLink(editor: Editor, href: string) {
  const chain = editor.chain().focus().extendMarkRange("link");
  if (editor.state.selection.empty && !editor.isActive("link")) {
    const target = targetOf(href);
    const address = [
      { type: "text", text: href, marks: [{ type: "link", attrs: { href } }] },
      { type: "text", text: " " },
    ];
    chain.insertContent(target ? liveLinkWithSpace(target) : address).run();
  } else {
    chain.setLink({ href }).run();
  }
}

export interface Place {
  href: string;
  from: number;
  to: number;
  box: DOMRect;
}

export function linkAt({ state, schema, view }: Editor, position: number): Place | null {
  const $position = state.doc.resolve(position);
  const range = getMarkRange($position, schema.mark("link").type);
  const mark =
    range && state.doc.nodeAt(range.from)?.marks.find(({ type }) => type.name === "link");
  if (!mark) {
    return null;
  }
  const { node } = view.domAtPos(range.from + 1);
  const anchor = elementAt(node)?.closest("a");
  const { href = "" } = attributesOf(mark);
  return anchor ? { ...range, href, box: anchor.getBoundingClientRect() } : null;
}
