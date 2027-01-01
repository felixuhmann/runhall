import type { Editor } from "@tiptap/core";
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  ArrowDown,
  ArrowDownAZ,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  ArrowUpAZ,
  Bold,
  Code,
  Code2,
  Eraser,
  Heading1,
  Heading2,
  Heading3,
  Highlighter,
  Image,
  Italic,
  Link2,
  List,
  ListOrdered,
  ListTodo,
  Minus,
  Quote,
  Strikethrough,
  Table,
  TableProperties,
  Trash2,
  Type,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { CALLOUTS } from "@/lib/callouts";
import type { CalloutKind } from "@/lib/callouts";
import type { EditorCommand, Panel, PanelCommand, TextCommand } from "./command.ts";

const isInTable = (editor: Editor) => editor.isActive("table");
const isOutsideTable = (editor: Editor) => !isInTable(editor);

const heading = (level: 1 | 2 | 3, icon: LucideIcon, hint: string): TextCommand => ({
  id: `heading-${level}`,
  label: `Heading ${level}`,
  hint,
  group: "Blocks",
  icon,
  keywords: `h${level} title section`,
  keys: `Mod-Alt-${level}`,
  isActive: ({ editor }) => editor.isActive("heading", { level }),
  isPossible: isOutsideTable,
  run: ({ editor }) => editor.chain().focus().toggleHeading({ level }).run(),
});

const callout = (kind: CalloutKind): TextCommand => ({
  id: `callout-${kind}`,
  label: kind === "note" ? "Callout" : `Callout: ${CALLOUTS[kind]}`,
  hint: kind === "note" ? "A note that stands out" : "A callout of its own kind",
  group: "Blocks",
  icon: Highlighter,
  keywords: "callout note aside info",
  isActive: ({ editor }) => editor.isActive("callout", { kind }),
  isPossible: isOutsideTable,
  run: ({ editor }) => editor.chain().focus().toggleCallout(kind).run(),
});

const inTable = (
  id: string,
  label: string,
  icon: LucideIcon,
  run: (chain: ReturnType<Editor["chain"]>) => ReturnType<Editor["chain"]>,
): TextCommand => ({
  id,
  label,
  group: "Table",
  icon,
  isPossible: isInTable,
  run: ({ editor }) => {
    run(editor.chain().focus()).run();
  },
});

const align = (side: "left" | "center" | "right", icon: LucideIcon): TextCommand => ({
  ...inTable(`align-${side}`, `Align column ${side}`, icon, (chain) => chain.alignColumn(side)),
  isActive: ({ editor }) =>
    editor.isActive("tableCell", { align: side }) ||
    editor.isActive("tableHeader", { align: side }),
});

/** Opens a panel. */
export const panel = (
  id: Panel,
  label: string,
  icon: LucideIcon,
  group: EditorCommand["group"],
  rest: Partial<Omit<PanelCommand, "isActive">> = {},
): PanelCommand => ({
  id,
  label,
  icon,
  group,
  ...rest,
  run: ({ open }) => {
    open(id);
  },
});

/** What a block can be, first in every menu. */
export const starts = {
  heading1: heading(1, Heading1, "Biggest heading"),
  heading2: heading(2, Heading2, "Section heading"),
  heading3: heading(3, Heading3, "Subsection"),
  text: {
    id: "text",
    label: "Paragraph",
    hint: "Plain text",
    group: "Blocks",
    icon: Type,
    keywords: "body",
    keys: "Mod-Alt-0",
    isActive: ({ editor }) =>
      editor.isActive("paragraph") &&
      !["bulletList", "orderedList", "taskList", "blockquote", "callout"].some((name) =>
        editor.isActive(name),
      ),
    run: ({ editor }) => editor.chain().focus().clearNodes().run(),
  },
} satisfies Record<string, TextCommand>;

/** The other blocks, what goes between them, and the look of words. */
export const marksAndBlocks = {
  bulletList: {
    id: "bullet-list",
    label: "Bulleted list",
    hint: "Unordered list",
    group: "Blocks",
    icon: List,
    keywords: "ul bullets dots",
    keys: "Mod-Shift-8",
    isActive: ({ editor }) => editor.isActive("bulletList"),
    isPossible: isOutsideTable,
    run: ({ editor }) => editor.chain().focus().toggleBulletList().run(),
  },
  orderedList: {
    id: "ordered-list",
    label: "Numbered list",
    hint: "Ordered list",
    group: "Blocks",
    icon: ListOrdered,
    keywords: "ol numbers",
    keys: "Mod-Shift-7",
    isActive: ({ editor }) => editor.isActive("orderedList"),
    isPossible: isOutsideTable,
    run: ({ editor }) => editor.chain().focus().toggleOrderedList().run(),
  },
  taskList: {
    id: "task-list",
    label: "Task list",
    hint: "Items to check off",
    group: "Blocks",
    icon: ListTodo,
    keywords: "todo checkbox",
    keys: "Mod-Shift-9",
    isActive: ({ editor }) => editor.isActive("taskList"),
    isPossible: isOutsideTable,
    run: ({ editor }) => editor.chain().focus().toggleTaskList().run(),
  },
  quote: {
    id: "quote",
    label: "Quote",
    hint: "Someone else's words",
    group: "Blocks",
    icon: Quote,
    keywords: "blockquote",
    keys: "Mod-Shift-b",
    isActive: ({ editor }) => editor.isActive("blockquote"),
    isPossible: isOutsideTable,
    run: ({ editor }) => editor.chain().focus().toggleBlockquote().run(),
  },
  codeBlock: {
    id: "code-block",
    label: "Code block",
    hint: "Monospaced, with colors",
    group: "Blocks",
    icon: Code2,
    keywords: "snippet pre",
    keys: "Mod-Alt-c",
    isActive: ({ editor }) => editor.isActive("codeBlock"),
    isPossible: isOutsideTable,
    run: ({ editor }) => editor.chain().focus().toggleCodeBlock().run(),
  },
  callout: callout("note"),
  tip: callout("tip"),
  important: callout("important"),
  warning: callout("warning"),
  caution: callout("caution"),

  table: panel("table", "Table…", TableProperties, "Insert", {
    hint: "Pick rows and columns",
    keywords: "grid spreadsheet",
    isPossible: isOutsideTable,
  }),
  quickTable: {
    id: "quick-table",
    label: "Quick table",
    hint: "3 × 3 with a header",
    group: "Insert",
    icon: Table,
    keywords: "grid 3x3",
    isPossible: isOutsideTable,
    run: ({ editor }) => editor.chain().focus().insertTable({ rows: 3, cols: 3 }).run(),
  },
  image: panel("image", "Image…", Image, "Insert", {
    hint: "By its web address",
    keywords: "picture photo",
  }),
  link: {
    ...panel("link", "Link…", Link2, "Insert", {
      hint: "To a page or a web address",
      keywords: "url page",
      keys: "Mod-Shift-k",
      isGlobal: true,
    }),
    isActive: ({ editor }) => editor.isActive("link"),
  },
  divider: {
    id: "divider",
    label: "Divider",
    hint: "A line between parts",
    group: "Insert",
    icon: Minus,
    keywords: "hr rule separator",
    isPossible: isOutsideTable,
    run: ({ editor }) => editor.chain().focus().setHorizontalRule().run(),
  },

  bold: {
    id: "bold",
    label: "Bold",
    group: "Format",
    icon: Bold,
    keys: "Mod-b",
    isActive: ({ editor }) => editor.isActive("bold"),
    run: ({ editor }) => editor.chain().focus().toggleBold().run(),
  },
  italic: {
    id: "italic",
    label: "Italic",
    group: "Format",
    icon: Italic,
    keys: "Mod-i",
    isActive: ({ editor }) => editor.isActive("italic"),
    run: ({ editor }) => editor.chain().focus().toggleItalic().run(),
  },
  strike: {
    id: "strike",
    label: "Strikethrough",
    group: "Format",
    icon: Strikethrough,
    keys: "Mod-Shift-s",
    isActive: ({ editor }) => editor.isActive("strike"),
    run: ({ editor }) => editor.chain().focus().toggleStrike().run(),
  },
  code: {
    id: "code",
    label: "Inline code",
    group: "Format",
    icon: Code,
    keys: "Mod-e",
    isActive: ({ editor }) => editor.isActive("code"),
    run: ({ editor }) => editor.chain().focus().toggleCode().run(),
  },

  rowAbove: inTable("row-above", "Insert row above", ArrowUp, (chain) => chain.addRowBefore()),
  rowBelow: inTable("row-below", "Insert row below", ArrowDown, (chain) => chain.addRowAfter()),
  deleteRow: inTable("delete-row", "Delete row", Trash2, (chain) => chain.deleteRow()),
  columnLeft: inTable("column-left", "Insert column left", ArrowLeft, (chain) =>
    chain.addColumnBefore(),
  ),
  columnRight: inTable("column-right", "Insert column right", ArrowRight, (chain) =>
    chain.addColumnAfter(),
  ),
  deleteColumn: inTable("delete-column", "Delete column", Trash2, (chain) => chain.deleteColumn()),
  sortUp: inTable("sort-up", "Sort by column (A → Z)", ArrowDownAZ, (chain) =>
    chain.sortRows("asc"),
  ),
  sortDown: inTable("sort-down", "Sort by column (Z → A)", ArrowUpAZ, (chain) =>
    chain.sortRows("desc"),
  ),
  alignLeft: align("left", AlignLeft),
  alignCenter: align("center", AlignCenter),
  alignRight: align("right", AlignRight),
  clearCells: inTable("clear-cells", "Clear cells", Eraser, (chain) => chain.clearCells()),
  deleteTable: inTable("delete-table", "Delete table", Trash2, (chain) => chain.deleteTable()),
} satisfies Record<string, TextCommand>;
