import type { Editor } from "@tiptap/core";
import {
  ArrowDown,
  ArrowUp,
  FilePlus,
  Keyboard,
  ListTree,
  PanelTop,
  Redo2,
  Save,
  Search,
  Sparkles,
  Undo2,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { withMovedBlock } from "@/features/editor/model/blocks";
import { rangeIn } from "@/features/editor/model/passage";
import type { EditorCommand, TextCommand, ViewCommand } from "./command.ts";
import { marksAndBlocks, panel, starts } from "./text-commands.ts";
import type { View } from "./use-view.ts";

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

/** Moves the block at the caret past its neighbour, if it has one there. */
function moveBlock({ state, view }: Editor, step: 1 | -1) {
  const moved = withMovedBlock(state, step);
  if (moved) {
    view.dispatch(moved.scrollIntoView());
  }
}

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
