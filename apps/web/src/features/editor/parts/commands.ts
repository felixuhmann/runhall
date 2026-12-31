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
  FilePlus,
  Heading1,
  Heading2,
  Heading3,
  Highlighter,
  Image,
  Italic,
  Keyboard,
  Link2,
  List,
  ListOrdered,
  ListTodo,
  ListTree,
  Minus,
  PanelTop,
  Quote,
  Redo2,
  Save,
  Search,
  Sparkles,
  Strikethrough,
  Table,
  TableProperties,
  Trash2,
  Type,
  Undo2,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { rangeIn } from "@/features/editor/model/passage";
import { CALLOUTS } from "@/lib/callouts";
import type { CalloutKind } from "@/lib/callouts";
import type { View } from "./use-view.ts";

export type Panel =
  | "ai"
  | "commands"
  | "find"
  | "image"
  | "link"
  | "outline"
  | "shortcuts"
  | "table";

/** What the menu of the page can change about the editor. */
export interface Controls {
  view: View;
  changeView: (next: Partial<View>) => void;
  /** Null closes whatever is open. */
  open: (panel: Panel | null) => void;
}

/** What a command for the text itself acts on. */
export interface TextSession extends Pick<Controls, "open"> {
  editor: Editor;
}

/** What a command can act on while someone writes a page. */
export interface Session extends TextSession, Controls {
  save: () => void;
  /** Adds a page below this one, links to it at the caret and opens it. */
  addPage: () => void;
}

export interface EditorCommand<On = Session> {
  id: string;
  label: string;
  hint?: string;
  group: "Blocks" | "Insert" | "Format" | "Table" | "Edit" | "View";
  icon: LucideIcon;
  keywords?: string;
  keys?: string;
  /** Whether `keys` work outside the text too. */
  isGlobal?: boolean;
  isActive?: (session: On) => boolean;
  /** Absent when it always works. */
  isPossible?: (editor: Editor) => boolean;
  run: (session: On) => void;
}

/** Works on any text, and not only on that of a page. */
export type TextCommand = EditorCommand<TextSession>;

/** Works without the text, so the menu of the page can offer it. */
type ViewCommand = EditorCommand<Controls>;
type PanelCommand = EditorCommand<Pick<Controls, "open">>;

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

/** Moves the block at the caret past its neighbour. A list item moves within its list. */
function moveBlock({ state, view }: Editor, step: 1 | -1) {
  const { $from } = state.selection;
  let depth = Math.min(1, $from.depth);
  for (let inner = $from.depth; inner > 1; inner -= 1) {
    if ($from.node(inner).type.name.endsWith("Item")) {
      depth = inner;
      break;
    }
  }
  const parent = $from.node(Math.max(0, depth - 1));
  const index = $from.index(Math.max(0, depth - 1));
  const [node, neighbour] = [parent.maybeChild(index), parent.maybeChild(index + step)];
  if (!node || !neighbour) {
    return;
  }
  const start = depth === 0 ? $from.pos : $from.before(depth);
  const end = start + node.nodeSize;
  // The neighbour changes sides, so the caret stays where it is in its block.
  const tr =
    step === 1
      ? state.tr.delete(end, end + neighbour.nodeSize).insert(start, neighbour)
      : state.tr.insert(end, neighbour).delete(start - neighbour.nodeSize, start);
  view.dispatch(tr.scrollIntoView());
}

const panel = (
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

const toggle = (id: string, label: string, icon: LucideIcon, setting: keyof View): ViewCommand => ({
  id,
  label,
  icon,
  group: "View",
  isActive: ({ view }) => view[setting],
  run: ({ view, changeView }) => {
    changeView({ [setting]: !view[setting] });
  },
});

const starts = {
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

const marksAndBlocks = {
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

/** Everything the editor of a page can do. The menus, the toolbar and the shortcuts read from here. */
export const COMMANDS = {
  ...starts,
  page: {
    id: "page",
    label: "Page",
    hint: "A new page below this one",
    group: "Insert",
    icon: FilePlus,
    keywords: "subpage nested child new",
    run: ({ addPage }) => {
      addPage();
    },
  },
  ...marksAndBlocks,

  askAi: panel("ai", "Ask AI to edit the selection", Sparkles, "Edit", {
    keywords: "rewrite improve grammar shorter translate",
    keys: "Mod-.",
    isGlobal: true,
    isPossible: ({ state }) => rangeIn(state) !== null,
  }),
  undo: {
    id: "undo",
    label: "Undo",
    group: "Edit",
    icon: Undo2,
    keys: "Mod-z",
    isPossible: (editor) => editor.can().undo(),
    run: ({ editor }) => editor.chain().focus().undo().run(),
  },
  redo: {
    id: "redo",
    label: "Redo",
    group: "Edit",
    icon: Redo2,
    keys: "Mod-Shift-z",
    isPossible: (editor) => editor.can().redo(),
    run: ({ editor }) => editor.chain().focus().redo().run(),
  },
  moveUp: {
    id: "move-up",
    label: "Move block up",
    group: "Edit",
    icon: ArrowUp,
    keys: "Alt-Shift-ArrowUp",
    run: ({ editor }) => {
      moveBlock(editor, -1);
    },
  },
  moveDown: {
    id: "move-down",
    label: "Move block down",
    group: "Edit",
    icon: ArrowDown,
    keys: "Alt-Shift-ArrowDown",
    run: ({ editor }) => {
      moveBlock(editor, 1);
    },
  },
  find: panel("find", "Find and replace…", Search, "Edit", { keys: "Mod-f", isGlobal: true }),
  save: {
    id: "save",
    label: "Save now",
    group: "Edit",
    icon: Save,
    keys: "Mod-s",
    isGlobal: true,
    run: ({ save }) => {
      save();
    },
  },

  toolbar: toggle("toolbar", "Formatting toolbar", PanelTop, "isToolbarOpen"),
  completion: toggle("completion", "AI suggestions while writing", Sparkles, "isCompleting"),
  outline: panel("outline", "Outline", ListTree, "View"),
  shortcuts: panel("shortcuts", "Keyboard shortcuts", Keyboard, "View", { keys: "?" }),
} satisfies Record<string, EditorCommand>;

export const allCommands: ReadonlyArray<EditorCommand> = Object.values(COMMANDS);

/** Those for a text that is no page. */
export const textCommands: ReadonlyArray<TextCommand> = Object.values({
  ...starts,
  ...marksAndBlocks,
});

/** How well a command fits what someone typed, from 0 to 1. Its name counts before its keywords. */
export function fitOf(
  typed: string,
  { label, group, hint, keywords }: Omit<EditorCommand, "isActive" | "run">,
): number {
  const wanted = typed.trim().toLowerCase();
  const name = label.toLowerCase();
  if (name.includes(wanted)) {
    return name.startsWith(wanted) ? 1 : 0.6;
  }
  return [group, hint, keywords].join(" ").toLowerCase().includes(wanted) ? 0.3 : 0;
}

/** The blocks to offer for what someone typed after `/`, best first. */
export const blocksFor = <On>(typed: string, commands: ReadonlyArray<EditorCommand<On>>) =>
  commands
    .filter(({ group }) => group === "Blocks" || group === "Insert")
    .filter((command) => fitOf(typed, command) > 0)
    .toSorted((one, other) => fitOf(typed, other) - fitOf(typed, one));
