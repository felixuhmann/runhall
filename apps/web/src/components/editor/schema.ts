import { Extension, InputRule, Node } from "@tiptap/core";
import type { Extensions } from "@tiptap/core";
import { Code } from "@tiptap/extension-code";
import { CodeBlockLowlight } from "@tiptap/extension-code-block-lowlight";
import { Heading } from "@tiptap/extension-heading";
import { TaskItem, TaskList } from "@tiptap/extension-list";
import { Table, TableCell, TableHeader, TableRow } from "@tiptap/extension-table";
import { StarterKit } from "@tiptap/starter-kit";
import { common, createLowlight } from "lowlight";
import { CALLOUT_KINDS, calloutAttributes } from "@/lib/callouts";
import type { CalloutKind } from "@/lib/callouts";
import { linkedIssue } from "@/lib/issues";
import { isOutside, linkedPageId } from "@/lib/pages";

const known = createLowlight(common);
const lowlight = {
  ...known,
  /** Guessing the language is slow and often wrong. */
  highlightAuto: (text: string) => known.highlight("plaintext", text),
};

/** What the blocks and marks of a page hold. ProseMirror leaves all of it untyped. */
export type Attributes = {
  align?: "left" | "center" | "right" | null;
  alt?: string;
  checked?: boolean;
  href?: string;
  issueNumber?: number;
  kind?: CalloutKind;
  language?: string | null;
  level?: 1 | 2 | 3 | 4 | 5 | 6;
  pageId?: string;
  spread?: boolean;
  src?: string;
  start?: number | null;
  text?: string;
  title?: string | null;
};

export const attributesOf = ({ attrs }: { readonly attrs: Attributes }) => attrs;

declare module "@tiptap/core" {
  interface Commands<ReturnType> {
    callout: { toggleCallout: (kind: CalloutKind) => ReturnType };
  }
}

const Callout = Node.create({
  name: "callout",
  group: "block",
  content: "block+",
  defining: true,
  addAttributes: () => ({
    kind: {
      default: "note",
      parseHTML: (element) => element.dataset.callout,
      renderHTML: (attrs) => calloutAttributes(attributesOf({ attrs }).kind ?? "note"),
    },
  }),
  parseHTML: () => CALLOUT_KINDS.map((kind) => ({ tag: `div[data-callout="${kind}"]` })),
  renderHTML: ({ HTMLAttributes }) => ["div", HTMLAttributes, 0],
  addCommands() {
    return {
      toggleCallout:
        (kind) =>
        ({ commands, editor }) =>
          editor.isActive(this.name) && !editor.isActive(this.name, { kind })
            ? commands.updateAttributes(this.name, { kind })
            : commands.toggleWrap(this.name, { kind }),
    };
  },
});

/** Shown as its words. Loading an image would tell its host who reads the page. */
const Image = Node.create({
  name: "image",
  group: "inline",
  inline: true,
  draggable: true,
  addAttributes: () => ({
    src: { default: "" },
    alt: { default: "" },
    title: { default: null },
  }),
  parseHTML: () => [
    {
      tag: "a[data-image]",
      priority: 60,
      getAttrs: ({ dataset }) => ({ src: dataset.image, alt: dataset.alt }),
    },
    {
      tag: "img[src]",
      getAttrs: (element) => (isOutside(element.getAttribute("src") ?? "") ? null : false),
    },
  ],
  renderHTML: ({ node }) => {
    const { src = "", alt = "" } = attributesOf(node);
    return [
      "a",
      { "data-image": src, "data-alt": alt, ...(isOutside(src) && { href: src }) },
      `Image: ${alt || src}`,
    ];
  },
  renderText: ({ node }) => {
    const { src = "", alt = "" } = attributesOf(node);
    return alt || src;
  },
});

/** The address of a link without words of its own, and null for any other node. */
export function addressOf(node: { readonly attrs: Attributes }): string | null {
  const { pageId, issueNumber } = attributesOf(node);
  return pageId ? `page:${pageId}` : issueNumber ? `issue:${issueNumber}` : null;
}

/** A link that shows what its target is called now. In Markdown it has no words, as in `<page:ID>`. */
const liveLink = (
  kind: "page" | "issue",
  attribute: "pageId" | "issueNumber",
  read: (value: string) => string | number,
) =>
  Node.create({
    name: `${kind}Link`,
    group: "inline",
    inline: true,
    atom: true,
    addAttributes: () => ({ [attribute]: { default: "" } }),
    parseHTML: () => [
      {
        tag: `a[data-${kind}]`,
        priority: 60,
        getAttrs: ({ dataset }) => ({ [attribute]: read(dataset[kind] ?? "") }),
      },
    ],
    renderHTML: ({ node }) => [
      "a",
      { [`data-${kind}`]: attributesOf(node)[attribute], href: addressOf(node) },
      addressOf(node) ?? "",
    ],
    renderText: ({ node }) => addressOf(node) ?? "",
  });
export const PageLink = liveLink("page", "pageId", String);
export const IssueLink = liveLink("issue", "issueNumber", Number);

export const pageLink = (pageId: string) => [
  { type: "pageLink", attrs: { pageId } },
  { type: "text", text: " " },
];

/** Markdown this editor has no block for. It shows as written and saves unchanged. */
const written = (name: string, tag: "div" | "span") =>
  Node.create({
    name,
    group: tag === "div" ? "block" : "inline",
    inline: tag === "span",
    atom: true,
    addAttributes: () => ({ text: { default: "" } }),
    parseHTML: () => [
      {
        tag: `${tag}[data-written]`,
        getAttrs: (element) => ({ text: element.textContent }),
      },
    ],
    renderHTML: ({ node }) => [tag, { "data-written": "" }, attributesOf(node).text ?? ""],
    renderText: ({ node }) => attributesOf(node).text ?? "",
  });

/** The title of the page is the first heading, so those in its text start one level below. */
const HeadingBelowTitle = Heading.extend({
  parseHTML: () =>
    [1, 2, 3, 4, 5, 6].map((level) => ({
      tag: `h${level}`,
      getAttrs: (element) => ({ level: Number(element.dataset.level) || level }),
    })),
  renderHTML: ({ node }) => {
    const { level = 1 } = attributesOf(node);
    return [`h${Math.min(level + 1, 6)}`, { "data-level": level }, 0];
  },
});

/** `- [ ] ` is a task as well, although its `- ` has already begun another list. */
const TaskItems = TaskItem.extend({
  addInputRules() {
    const inBullet = new InputRule({
      find: /^\[([ x]?)\] $/u,
      handler: ({ range, match, chain }) => {
        if (!this.editor.isActive("bulletList")) {
          return null;
        }
        chain()
          .deleteRange(range)
          .toggleTaskList()
          .updateAttributes("taskItem", { checked: match[1] === "x" })
          .run();
        return undefined;
      },
    });
    return [...(this.parent?.() ?? []), inBullet];
  },
});

/** Markdown keeps a list with empty lines between its items apart from one without. */
const Spread = Extension.create({
  name: "spread",
  addGlobalAttributes: () => [
    {
      types: ["bulletList", "orderedList", "taskList", "listItem", "taskItem"],
      attributes: { spread: { default: false, rendered: false } },
    },
  ],
});

const only = (value: number | null) => ({
  default: value,
  rendered: false,
  parseHTML: () => value,
});

/** As in Markdown, a cell holds one line of text and never spans others. */
const oneLine = <Options>(cell: Node<Options>) =>
  cell.extend({
    content: "paragraph",
    addAttributes() {
      return { ...this.parent?.(), colspan: only(1), rowspan: only(1), colwidth: only(null) };
    },
  });

export const canLink = (address: string) =>
  isOutside(address) || linkedPageId(address) !== undefined || linkedIssue(address) !== undefined;

export const schemaExtensions: Extensions = [
  StarterKit.configure({
    code: false,
    codeBlock: false,
    heading: false,
    underline: false,
    dropcursor: { color: "var(--ring)", width: 2 },
    link: {
      openOnClick: false,
      defaultProtocol: "https",
      isAllowedUri: canLink,
      HTMLAttributes: { rel: null, target: null },
    },
  }),
  Code.extend({ excludes: "" }),
  CodeBlockLowlight.configure({ lowlight, defaultLanguage: "plaintext" }),
  HeadingBelowTitle,
  TaskList,
  TaskItems.configure({ nested: true }),
  Spread,
  Table.configure({ renderWrapper: true }),
  TableRow,
  oneLine(TableHeader),
  oneLine(TableCell),
  Callout,
  Image,
  PageLink,
  IssueLink,
  written("writtenBlock", "div"),
  written("writtenInline", "span"),
];
