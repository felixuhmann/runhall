import type { Mark, Node as DocNode, Schema } from "@tiptap/pm/model";
import type {
  BlockContent,
  DefinitionContent,
  Link,
  List,
  ListItem,
  PhrasingContent,
  RootContent,
  Table,
} from "mdast";
import remarkGfm from "remark-gfm";
import remarkParse from "remark-parse";
import remarkStringify from "remark-stringify";
import { unified } from "unified";
import { calloutOf } from "@/lib/callouts";
import { linkedIssue } from "@/lib/issues";
import { linkedPageId } from "@/lib/pages";
import { isQuickToRender, limitDepth } from "@/lib/markdown-cost";
import { attributesOf, canLink } from "./schema.ts";
import type { Attributes } from "./schema.ts";

type Block = BlockContent | DefinitionContent;

const parser = unified().use(remarkParse).use(remarkGfm).use(limitDepth).freeze();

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

const stringify = (children: Array<RootContent>) =>
  writer.stringify({ type: "root", children }).trimEnd();

const asIs = (value: string) => ({ type: "html", value }) as const;

/** Whether a link has no words of its own. */
function isBare({ url, title, children }: Link) {
  const [words] = children;
  return !title && words?.type === "text" && words.value === url;
}

const EMPHASIS = { strong: "bold", emphasis: "italic", delete: "strike" } as const;

/** Where the top blocks of a text stand in it, so that saving keeps the untouched ones as they are. */
interface Source {
  text: string;
  doc: DocNode;
  /** The order, start and end of each block. Blocks keep their identity while others change. */
  blocks: Map<DocNode, { index: number; from: number; to: number }>;
}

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
          const pageId = isBare(node) && linkedPageId(node.url);
          if (pageId) {
            return single(active, "pageLink", { pageId });
          }
          const number = isBare(node) && linkedIssue(node.url);
          if (number) {
            return single(active, "issueLink", { issueNumber: String(number) });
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

const isEmphasis = (mark: Mark): boolean => ["bold", "italic", "strike"].includes(mark.type.name);

/** Moves spaces out of emphasis, which cannot begin or end with one in Markdown. */
function withoutLooseSpaces(content: ReadonlyArray<DocNode>): Array<DocNode> {
  const pieces = content.flatMap((node) =>
    node.isText && node.marks.some(isEmphasis)
      ? (node.text ?? "")
          .split(/(^\s+|\s+$)/u)
          .filter(Boolean)
          .map((text) => node.type.schema.text(text, node.marks))
      : [node],
  );
  return pieces.map((node, index) => {
    const neighbours = [pieces[index - 1], pieces[index + 1]];
    return node.isText && !node.text?.trim()
      ? node.mark(
          node.marks.filter(
            (mark) =>
              !isEmphasis(mark) || neighbours.every((other) => other && mark.isInSet(other.marks)),
          ),
        )
      : node;
  });
}

function leaf(node: DocNode): PhrasingContent {
  const { src = "", alt = "", title = null, text = "", pageId, issueNumber } = attributesOf(node);
  switch (node.type.name) {
    case "text":
      return {
        type: node.marks.some(({ type }) => type.name === "code") ? "inlineCode" : "text",
        value: node.text ?? "",
      };
    case "hardBreak":
      return { type: "break" };
    case "image":
      return { type: "image", url: src, alt, title };
    case "pageLink":
      return asIs(`<page:${pageId}>`);
    case "issueLink":
      return asIs(`<issue:${issueNumber}>`);
    default:
      return asIs(text);
  }
}

function markedWith(mark: Mark, children: Array<PhrasingContent>): PhrasingContent {
  switch (mark.type.name) {
    case "link": {
      const { href = "", title = null } = attributesOf(mark);
      return { type: "link", url: href, title, children };
    }
    case "bold":
      return { type: "strong", children };
    case "strike":
      return { type: "delete", children };
    default:
      return { type: "emphasis", children };
  }
}

/** Turns runs of marked text into a tree, with the mark that reaches furthest on the outside. */
function phrasing(content: Array<DocNode>, inside: Array<Mark> = []): Array<PhrasingContent> {
  const result: Array<PhrasingContent> = [];
  let index = 0;
  for (let node = content[0]; node; node = content[index]) {
    const from = index;
    const [open] = node.marks
      .filter((mark) => mark.type.name !== "code" && !mark.isInSet(inside))
      .map((mark) => {
        const end = content.findIndex((other, at) => at > from && !mark.isInSet(other.marks));
        return { mark, end: end === -1 ? content.length : end };
      })
      .toSorted((a, b) => b.end - a.end);
    if (open) {
      const { mark, end } = open;
      const children = phrasing(content.slice(from, end), [...inside, mark]);
      result.push(markedWith(mark, children));
      index = end;
    } else {
      result.push(leaf(node));
      index += 1;
    }
  }
  return result;
}

const hasWords = ({ type, text }: DocNode) => type.name !== "hardBreak" && text?.trim() !== "";

/** The words of a paragraph, without the breaks and spaces at its ends that Markdown drops. */
function words(node: DocNode): Array<PhrasingContent> {
  const pieces = withoutLooseSpaces(node.children);
  const from = pieces.findIndex(hasWords);
  const content = from === -1 ? [] : pieces.slice(from, pieces.findLastIndex(hasWords) + 1);
  const result = phrasing(content);
  const [first, end] = [result[0], result.at(-1)];
  if (first?.type === "text" && content[0]?.isText) {
    first.value = first.value.trimStart();
  }
  if (end?.type === "text" && content.at(-1)?.isText) {
    end.value = end.value.trimEnd();
  }
  return result;
}

const isEmpty = (node: DocNode) => node.type.name === "paragraph" && words(node).length === 0;

const blocksOf = (node: DocNode): Array<Block> =>
  node.children.filter((child) => !isEmpty(child)).map(toBlock);

/** Without an empty line above them, these would join the paragraph before. */
const NEEDS_SPACE = new Set(["paragraph", "table", "thematicBreak", "html", "definition"]);

function toList(node: DocNode): List {
  const isTasks = node.type.name === "taskList";
  const { start = null, spread: isSpread = false } = attributesOf(node);
  const children = node.children.map((item): ListItem => {
    const content = blocksOf(item);
    // Markdown knows no task without words.
    const isTask = isTasks && content[0]?.type === "paragraph";
    const { spread = false, checked = false } = attributesOf(item);
    return {
      type: "listItem",
      spread: spread || content.slice(1).some(({ type }) => NEEDS_SPACE.has(type)),
      checked: isTask ? checked : null,
      children: content,
    };
  });
  return {
    type: "list",
    ordered: node.type.name === "orderedList",
    start,
    spread: isSpread,
    children: isTasks ? children.filter((item) => item.children.length > 0) : children,
  };
}

function toBlock(node: DocNode): Block {
  const { kind = "note", language, level = 1, text = "" } = attributesOf(node);
  switch (node.type.name) {
    case "paragraph":
      return { type: "paragraph", children: words(node) };
    case "heading":
      return { type: "heading", depth: level, children: words(node) };
    case "horizontalRule":
      return { type: "thematicBreak" };
    case "blockquote":
      return { type: "blockquote", children: blocksOf(node) };
    case "callout": {
      const marker = asIs(`[!${kind.toUpperCase()}]`);
      const [first, ...rest] = blocksOf(node);
      return first?.type === "paragraph"
        ? {
            type: "blockquote",
            children: [
              {
                type: "paragraph",
                children: [marker, { type: "text", value: "\n" }, ...first.children],
              },
              ...rest,
            ],
          }
        : {
            type: "blockquote",
            children: [
              { type: "paragraph", children: [marker] },
              ...(first ? [first] : []),
              ...rest,
            ],
          };
    }
    case "codeBlock": {
      const [, lang = null, meta = null] = /^(\S+)(?:\s+(.*))?$/u.exec(language ?? "") ?? [];
      return { type: "code", lang, meta, value: node.textContent };
    }
    case "table":
      return {
        type: "table",
        align: node.firstChild?.children.map((cell) => attributesOf(cell).align ?? null) ?? [],
        children: node.children.map((row) => ({
          type: "tableRow",
          children: row.children.map((cell) => ({
            type: "tableCell",
            children: cell.children.flatMap(words),
          })),
        })),
      };
    case "writtenBlock":
      return asIs(text);
    default:
      return toList(node);
  }
}

const isList = (node?: DocNode) => node?.type.name.endsWith("List") === true;

/** Writes a document as if nobody had written it before. */
export const toMarkdown = (doc: DocNode) => stringify(blocksOf(doc));

/** Saves a document. Blocks nobody touched keep the exact text they were read from. */
export function writeMarkdown({ text, doc: read, blocks: known }: Source, doc: DocNode): string {
  if (doc.eq(read)) {
    return text;
  }
  const blocks = doc.children.filter((node) => !isEmpty(node));
  const places = blocks.map((node) => known.get(node));
  const lastKnown = Math.max(...[...known.values()].map(({ index }) => index));
  /** Whether a block still follows the one it followed before. */
  const follows = (index: number) => {
    const [before, here] = [places[index - 1], places[index]];
    return before !== undefined && here !== undefined && here.index === before.index + 1;
  };
  const rewrite = (index: number) => {
    const wasKept = places[index] !== undefined;
    places[index] = undefined;
    return wasKept;
  };
  // An open code block at the end would swallow what comes after it now.
  blocks.forEach((node, index) => {
    if (
      node.type.name === "codeBlock" &&
      places[index]?.index === lastKnown &&
      index < blocks.length - 1
    ) {
      rewrite(index);
    }
  });
  // Beside another block, some text would mean something else than it did where it was.
  const settle = (index: number) => {
    if (index === 0 || follows(index)) {
      return false;
    }
    const isIndented = /^[\t ]/u.test(text.slice(places[index]?.from ?? text.length));
    const isBetweenLists = isList(blocks[index]) && isList(blocks[index - 1]);
    const isChanged = (isIndented || isBetweenLists) && rewrite(index);
    return (isBetweenLists && rewrite(index - 1)) || isChanged;
  };
  while (blocks.map((_, index) => settle(index)).some(Boolean)) {
    // Every round rewrites at least one more block.
  }

  const parts: Array<string> = [];
  let index = 0;
  while (index < blocks.length) {
    const from = index;
    const isKept = places[from] !== undefined;
    index += 1;
    while (index < blocks.length && (isKept ? follows(index) : places[index] === undefined)) {
      index += 1;
    }
    parts.push(
      isKept
        ? text.slice(places[from]?.from, places[index - 1]?.to)
        : stringify(blocks.slice(from, index).map(toBlock)),
    );
  }
  const last = places.at(-1);
  const end = last?.index === lastKnown ? text.slice(last.to) : text.endsWith("\n") ? "\n" : "";
  return parts.length > 0 ? parts.join("\n\n") + end : "";
}
