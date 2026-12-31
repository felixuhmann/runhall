import type { Editor } from "@tiptap/core";
import { attributesOf } from "./schema.ts";

export function headingsOf({ state }: Editor) {
  const headings: Array<{ level: number; words: string; pos: number }> = [];
  state.doc.descendants((node, pos) => {
    if (node.type.name === "heading" && node.textContent.trim()) {
      headings.push({ level: attributesOf(node).level ?? 1, words: node.textContent, pos });
    }
    return !node.isTextblock;
  });
  return headings;
}
