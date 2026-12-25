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
  Crosshair,
  Eraser,
  Focus,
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
  RotateCcw,
  Save,
  Search,
  Sparkles,
  Strikethrough,
  Table,
  TableProperties,
  Trash2,
  Type,
  Undo2,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { CALLOUTS } from "@/lib/callouts";
import type { CalloutKind } from "@/lib/callouts";
import { rangeIn } from "./passage.ts";
import { zoomed } from "./view.ts";
import type { View } from "./view.ts";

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
  changeView: (next: (view: View) => Partial<View>) => void;
  /** Null closes whatever is open. */
  open: (panel: Panel | null) => void;
}

/** What a command can act on. */
export interface Session extends Controls {
  editor: Editor;
  save: () => void;
}

export interface EditorCommand {
  id: string;
  label: string;
  hint?: string;
  group: "Blocks" | "Insert" | "Format" | "Table" | "Edit" | "View";
  icon: LucideIcon;
  keywords?: string;
  keys?: string;
  /** Whether `keys` work outside the text too. */
  isGlobal?: boolean;
  isActive?: (session: Session) => boolean;
  /** Absent when it always works. */
  isPossible?: (editor: Editor) => boolean;
  run: (session: Session) => void;
}

/** Works without the text, so the menu of the page can offer it. */
interface ViewCommand extends Omit<EditorCommand, "isActive" | "run"> {
  isActive?: (controls: Controls) => boolean;
  run: (controls: Controls) => void;
}

const isInTable = (editor: Editor) => editor.isActive("table");
const isOutsideTable = (editor: Editor) => !isInTable(editor);

const heading = (level: 1 | 2 | 3, icon: LucideIcon, hint: string): EditorCommand => ({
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

const callout = (kind: CalloutKind): EditorCommand => ({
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
): EditorCommand => ({
  id,
  label,
  group: "Table",
  icon,
  isPossible: isInTable,
  run: ({ editor }) => {
    run(editor.chain().focus()).run();
  },
});

const align = (side: "left" | "center" | "right", icon: LucideIcon): EditorCommand => ({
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
  rest: Partial<Omit<EditorCommand, "isActive">> = {},
): ViewCommand => ({
  id,
  label,
  icon,
  group,
  ...rest,
  run: ({ open }) => {
    open(id);
  },
});

const toggle = (
  id: string,
  label: string,
  icon: LucideIcon,
  setting: "isToolbarOpen" | "isFocused" | "isTypewriter" | "isCompleting",
  keys?: string,
): ViewCommand => ({
  id,
  label,
  icon,
  group: "View",
  ...(keys ? { keys, isGlobal: true } : null),
  isActive: ({ view }) => view[setting],
  run: ({ changeView }) => {
    changeView((view) => ({ [setting]: !view[setting] }));
  },
});

const zoom = (
  id: string,
  label: string,
  icon: LucideIcon,
  next: (zoom: number) => number,
): ViewCommand => ({
  id,
  label,
  icon,
  group: "View",
  run: ({ changeView }) => {
    changeView((view) => ({ zoom: next(view.zoom) }));
  },
});

/** Everything the editor can do. The menus, the toolbar and the shortcuts all read from here. */
export const COMMANDS = {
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
  focusMode: toggle("focus-mode", "Focus mode", Focus, "isFocused", "Mod-Shift-f"),
  typewriter: toggle("typewriter", "Typewriter mode", Crosshair, "isTypewriter"),
  completion: toggle("completion", "AI suggestions while writing", Sparkles, "isCompleting"),
  zoomIn: zoom("zoom-in", "Larger text", ZoomIn, (now) => zoomed(now, 0.1)),
  zoomOut: zoom("zoom-out", "Smaller text", ZoomOut, (now) => zoomed(now, -0.1)),
  zoomReset: zoom("zoom-reset", "Usual text size", RotateCcw, () => 1),
  outline: panel("outline", "Outline", ListTree, "View"),
  shortcuts: panel("shortcuts", "Keyboard shortcuts", Keyboard, "View", { keys: "?" }),
} satisfies Record<string, EditorCommand>;

export const allCommands: ReadonlyArray<EditorCommand> = Object.values(COMMANDS);

/** How well a command fits what someone typed, from 0 to 1. Its name counts before its keywords. */
export function fitOf(typed: string, { label, group, hint, keywords }: EditorCommand): number {
  const wanted = typed.trim().toLowerCase();
  const name = label.toLowerCase();
  if (name.includes(wanted)) {
    return name.startsWith(wanted) ? 1 : 0.6;
  }
  return [group, hint, keywords].join(" ").toLowerCase().includes(wanted) ? 0.3 : 0;
}

export const blockCommands = allCommands.filter(
  ({ group, id }) => (group === "Blocks" || group === "Insert") && id !== "link",
);
