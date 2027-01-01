import type { Mark, Node as DocNode } from "@tiptap/pm/model";
import type { BlockContent, DefinitionContent, List, ListItem, PhrasingContent } from "mdast";
import { addressOf } from "@/features/editor/model/live-links";
import type { Source } from "./read-markdown.ts";
import { attributesOf, targetIn } from "./schema.ts";
import { asIs, stringify } from "./stringify.ts";

type Block = BlockContent | DefinitionContent;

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
  const { src = "", alt = "", title = null, text = "" } = attributesOf(node);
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
    default: {
      const target = targetIn(node);
      return asIs(target ? `<${addressOf(target)}>` : text);
    }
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
      const [, lang = null, meta = null] = /^(\S+)(?:\s+(\S.*)?)?$/u.exec(language ?? "") ?? [];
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
    return before !== undefined && here?.index === before.index + 1;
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
  const newline = text.endsWith("\n") ? "\n" : "";
  const end = last?.index === lastKnown ? text.slice(last.to) : newline;
  return parts.length > 0 ? parts.join("\n\n") + end : "";
}
