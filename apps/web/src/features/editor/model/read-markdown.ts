import { isQuickToRender, limitDepth } from "@company/shared";
import type { Mark, Node as DocNode, Schema } from "@tiptap/pm/model";
import type { Link, List, PhrasingContent, RootContent, Table } from "mdast";
import remarkGfm from "remark-gfm";
import remarkParse from "remark-parse";
import { unified } from "unified";
import { targetOf } from "@/features/editor/model/live-links";
import { calloutOf } from "@/lib/callouts";
import { canLink, liveNode } from "./schema.ts";
import type { Attributes } from "./schema.ts";
import { stringify } from "./stringify.ts";

const parser = unified().use(remarkParse).use(remarkGfm).use(limitDepth).freeze();

/** Whether a link has no words of its own. */
function isBare({ url, title, children }: Link) {
  const [words] = children;
  return !title && words?.type === "text" && words.value === url;
}

const EMPHASIS = { strong: "bold", emphasis: "italic", delete: "strike" } as const;

/** Where the top blocks of a text stand in it, so that saving keeps the untouched ones as they are. */
export interface Source {
  text: string;
  doc: DocNode;
  /** The order, start and end of each block. Blocks keep their identity while others change. */
  blocks: Map<DocNode, { index: number; from: number; to: number }>;
}

// oxlint-disable-next-line max-lines-per-function -- the cases call each other and all need the schema and the text.
function reader(schema: Schema, text: string) {
  const make = (name: string, attrs: Attributes | null = null, content?: Array<DocNode>) =>
    schema.node(name, attrs, content);

  const written = (node: RootContent) => {
    if (node.type === "html") {
      return node.value;
    }
    const slice = text.slice(node.position?.start.offset, node.position?.end.offset);
    // Later lines of a slice also hold the markers of the quotes and lists around it.
    return slice.includes("\n") ? stringify([node]) : slice;
  };

  const line = (value: string, marks: ReadonlyArray<Mark>) => {
    const words = value.replaceAll(/[\t ]*\r?\n[\t ]*/gu, " ");
    return words ? [schema.text(words, marks)] : [];
  };

  const single = (marks: ReadonlyArray<Mark>, name: string, attrs: Attributes | null = null) => [
    schema.node(name, attrs, undefined, marks),
  ];

  const inline = (
    children: Array<PhrasingContent>,
    active: ReadonlyArray<Mark> = [],
  ): Array<DocNode> =>
    children.flatMap((node): Array<DocNode> => {
      const marked = (mark: Mark) =>
        "children" in node ? inline(node.children, mark.addToSet(active)) : [];
      switch (node.type) {
        case "text":
          return line(node.value, active);
        case "inlineCode":
          return line(node.value, schema.mark("code").addToSet(active));
        case "strong":
        case "emphasis":
        case "delete":
          return marked(schema.mark(EMPHASIS[node.type]));
        case "link": {
          const target = isBare(node) && targetOf(node.url);
          if (target) {
            const { type, attrs } = liveNode(target);
            return single(active, type, attrs);
          }
          return canLink(node.url)
            ? marked(schema.mark("link", { href: node.url, title: node.title ?? null }))
            : single(active, "writtenInline", { text: written(node) });
        }
        case "break":
          return single(active, "hardBreak");
        case "image":
          return single(active, "image", {
            src: node.url,
            alt: node.alt ?? "",
            title: node.title ?? null,
          });
        default:
          return single(active, "writtenInline", { text: written(node) });
      }
    });

  const paragraph = (children: Array<PhrasingContent> = []) =>
    make("paragraph", null, inline(children));

  const list = ({ children, ordered, start, spread }: List) => {
    const isTasks = !ordered && children.every(({ checked }) => typeof checked === "boolean");
    const items = children.map(({ checked, children: content, spread: isSpread }) => {
      const [first, ...rest] = content;
      const words = first?.type === "paragraph" ? inline(first.children) : [];
      if (!isTasks && typeof checked === "boolean") {
        words.unshift(make("writtenInline", { text: checked ? "[x]" : "[ ]" }), schema.text(" "));
      }
      const others = first?.type === "paragraph" ? rest : content;
      const blocks = [make("paragraph", null, words), ...others.map(block)];
      const attrs = { spread: isSpread ?? false };
      return isTasks
        ? make("taskItem", { ...attrs, checked: checked === true }, blocks)
        : make("listItem", attrs, blocks);
    });
    const attrs = { spread: spread ?? false };
    return ordered
      ? make("orderedList", { ...attrs, start: start ?? 1 }, items)
      : make(isTasks ? "taskList" : "bulletList", attrs, items);
  };

  const table = ({ align, children }: Table) => {
    const width = Math.max(...children.map((row) => row.children.length));
    return make(
      "table",
      null,
      children.map((row, index) =>
        make(
          "tableRow",
          null,
          Array.from({ length: width }, (_, column) =>
            make(index === 0 ? "tableHeader" : "tableCell", { align: align?.[column] ?? null }, [
              paragraph(row.children[column]?.children),
            ]),
          ),
        ),
      ),
    );
  };

  function block(node: RootContent): DocNode {
    switch (node.type) {
      case "paragraph":
        return paragraph(node.children);
      case "heading":
        return make("heading", { level: node.depth }, inline(node.children));
      case "thematicBreak":
        return make("horizontalRule", null);
      case "blockquote": {
        const callout = calloutOf(node);
        const blocks = (callout ?? node).children.map(block);
        const content = blocks.length > 0 ? blocks : [paragraph()];
        return callout
          ? make("callout", { kind: callout.kind }, content)
          : make("blockquote", null, content);
      }
      case "list":
        return list(node);
      case "code": {
        const language = [node.lang, node.meta].filter(Boolean).join(" ") || null;
        return make("codeBlock", { language }, node.value ? [schema.text(node.value)] : []);
      }
      case "table":
        return table(node);
      default:
        return make("writtenBlock", { text: written(node) });
    }
  }

  return block;
}

/** Null for text that would freeze or crash the browser as Markdown. */
export function readMarkdown(schema: Schema, text: string): Source | null {
  if (!isQuickToRender(text)) {
    return null;
  }
  const root = parser.parse(text);
  try {
    parser.runSync(root);
  } catch {
    return null;
  }
  const read = reader(schema, text);
  const blocks: Source["blocks"] = new Map();
  const content = root.children.map((node, index) => {
    const block = read(node);
    const { offset = 0, column = 1 } = node.position?.start ?? {};
    // The indentation of a line belongs to the block that begins on it.
    const from = offset - column + 1;
    blocks.set(block, { index, from, to: node.position?.end.offset ?? text.length });
    return block;
  });
  // The editor keeps an empty paragraph at the end to write in. Saving leaves it out.
  if (content.at(-1)?.type !== schema.nodes.paragraph) {
    content.push(schema.node("paragraph"));
  }
  const doc = schema.topNodeType.create(null, content);
  return { text, doc, blocks };
}
