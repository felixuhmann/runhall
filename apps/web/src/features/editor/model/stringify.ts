import type { RootContent } from "mdast";
import remarkGfm from "remark-gfm";
import remarkStringify from "remark-stringify";
import { unified } from "unified";

const writer = unified()
  .use(remarkGfm, { tablePipeAlign: false })
  .use(remarkStringify, {
    bullet: "-",
    rule: "-",
    handlers: {
      // An underscore inside a word means nothing, and `snake\_case` is hard to find again.
      text: (node: { value: string }, _, state, info) =>
        state.safe(node.value, info).replaceAll(/(?<=[\p{L}\p{N}])\\_(?=[\p{L}\p{N}])/gu, "_"),
      html: (node: { value: string }, _, state) =>
        state.stack.includes("tableCell")
          ? node.value.replaceAll(/(?<!\\)\|/gu, String.raw`\|`)
          : node.value,
    },
  })
  .freeze();

export const stringify = (children: Array<RootContent>) =>
  writer.stringify({ type: "root", children }).trimEnd();

/** Markdown that is there already. */
export const asIs = (value: string) => ({ type: "html", value }) as const;
