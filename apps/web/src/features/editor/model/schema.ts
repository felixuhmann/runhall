import { Extension, InputRule, Node } from "@tiptap/core";
import type { AnyExtension, Extensions } from "@tiptap/core";
import { Code } from "@tiptap/extension-code";
import { CodeBlockLowlight } from "@tiptap/extension-code-block-lowlight";
import { Heading } from "@tiptap/extension-heading";
import { TaskItem, TaskList } from "@tiptap/extension-list";
import { Table, TableCell, TableHeader, TableRow } from "@tiptap/extension-table";
import { StarterKit } from "@tiptap/starter-kit";
import { common, createLowlight } from "lowlight";
import { addressOf, targetOf } from "@/features/editor/model/live-links";
import type { LiveTarget } from "@/features/editor/model/live-links";
import { isOutside } from "@/features/pages/model/address";
import { CALLOUT_KINDS, calloutAttributes } from "@/lib/callouts";
import type { CalloutKind } from "@/lib/callouts";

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
  companyId?: string;
  contactId?: string;
  dealId?: string;
  routineId?: string;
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

/** What the editor shows as written stands on a ground of its own. */
const asWritten = "rounded-sm bg-muted px-[0.4em] py-[0.1em] text-[0.9em]";
const asWrittenBlock =
  // Tiptap takes the line breaks out of what nobody can edit.
  "mt-(--typeset-flow) rounded-lg border border-dashed px-[1em] py-[0.75em] font-mono text-[0.85em] whitespace-pre-wrap! text-muted-foreground";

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
      {
        "data-image": src,
        "data-alt": alt,
        class: asWritten,
        ...(isOutside(src) && { href: src }),
      },
      `Image: ${alt || src}`,
    ];
  },
  renderText: ({ node }) => {
    const { src = "", alt = "" } = attributesOf(node);
    return alt || src;
  },
});

/** The attribute that names the target of each kind of link without words of its own. */
const named = {
  page: "pageId",
  issue: "issueNumber",
  company: "companyId",
  contact: "contactId",
  deal: "dealId",
  routine: "routineId",
} as const;
const liveKinds = ["page", "issue", "company", "contact", "deal", "routine"] as const;

/** Where a link without words of its own leads. Undefined for any other node. */
export function targetIn(node: { readonly attrs: Attributes }): LiveTarget | undefined {
  const attributes = attributesOf(node);
  const kind = liveKinds.find((each) => attributes[named[each]]);
  return kind && targetOf(`${kind}:${String(attributes[named[kind]])}`);
}
/** The node for such a link. */
export const liveNode = (target: LiveTarget) => ({
  type: `${target.kind}Link`,
  attrs: { [named[target.kind]]: target.kind === "issue" ? target.number : target.id },
});

const writtenAddress = (node: { readonly attrs: Attributes }) => {
  const target = targetIn(node);
  return target ? addressOf(target) : "";
};
/** A link that shows what its target is called now. In Markdown it has no words, as in `<page:ID>`. */
const liveLink = (kind: LiveTarget["kind"]) =>
  Node.create({
    name: `${kind}Link`,
    group: "inline",
    inline: true,
    atom: true,
    addAttributes: () => ({ [named[kind]]: { default: "" } }),
    parseHTML: () => [
      {
        tag: `a[data-${kind}]`,
        priority: 60,
        getAttrs: ({ dataset }) => {
          const target = targetOf(`${kind}:${dataset[kind] ?? ""}`);
          return target ? liveNode(target).attrs : false;
        },
      },
    ],
    renderHTML: ({ node }) => [
      "a",
      { [`data-${kind}`]: attributesOf(node)[named[kind]], href: writtenAddress(node) },
      writtenAddress(node),
    ],
    renderText: ({ node }) => writtenAddress(node),
  });
const liveLinks: Extensions = liveKinds.map(liveLink);
export const isLiveLink = (extension: AnyExtension) => liveLinks.includes(extension);

export const liveLinkWithSpace = (target: LiveTarget) => [
  liveNode(target),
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
    renderHTML: ({ node }) => [
      tag,
      { "data-written": "", class: tag === "span" ? asWritten : asWrittenBlock },
      attributesOf(node).text ?? "",
    ],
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

export const canLink = (address: string) => isOutside(address) || targetOf(address) !== undefined;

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
  ...liveLinks,
  written("writtenBlock", "div"),
  written("writtenInline", "span"),
];
