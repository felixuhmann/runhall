import type { Editor } from "@tiptap/core";
import type { LucideIcon } from "lucide-react";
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
export type ViewCommand = EditorCommand<Controls>;
export type PanelCommand = EditorCommand<Pick<Controls, "open">>;
