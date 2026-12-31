import type { Editor } from "@tiptap/core";
import { useEditorState } from "@tiptap/react";
import { BubbleMenu } from "@tiptap/react/menus";
import { ChevronDown, Columns3, Rows3 } from "lucide-react";
import { useCallback } from "react";
import type { ReactNode } from "react";
import { Hint } from "@/components/common/hint";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { elementAt } from "@/features/editor/model/dom";
import { COMMANDS } from "./commands.ts";
import type { TextCommand, TextSession } from "./commands.ts";
import { Bar, BarSeparator, CommandButton } from "./toolbar.tsx";

const look =
  "z-40 rounded-lg bg-popover p-1 text-popover-foreground shadow-md ring-1 ring-foreground/10";
const above = { placement: "top-start", offset: 8, shift: { padding: 8 } } as const;
const below = { ...above, placement: "bottom-start" } as const;

/** Focus goes back to the text once the menu is gone, because every command works on it. */
function CommandMenu({
  session,
  label,
  commands,
  children,
}: {
  session: TextSession;
  label: string;
  /** Groups of items, with a line between them. */
  commands: Array<Array<TextCommand>>;
  children: ReactNode;
}) {
  return (
    <DropdownMenu modal={false}>
      <Hint label={label}>
        <DropdownMenuTrigger
          render={
            <Button
              variant="ghost"
              size="sm"
              aria-label={label}
              className="h-7 gap-1 px-2 text-muted-foreground"
            />
          }
        >
          {children}
          <ChevronDown aria-hidden className="size-3 opacity-60" />
        </DropdownMenuTrigger>
      </Hint>
      <DropdownMenuContent
        className="w-52"
        finalFocus={() => {
          session.editor.view.focus();
          return false;
        }}
      >
        {commands.map((group, index) => (
          <div key={group[0]?.id}>
            {index > 0 ? <DropdownMenuSeparator /> : null}
            {group.map((command) => (
              <DropdownMenuItem
                key={command.id}
                onClick={() => {
                  command.run(session);
                }}
              >
                <command.icon aria-hidden />
                {command.label}
              </DropdownMenuItem>
            ))}
          </div>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

const styles: Array<Array<TextCommand>> = [
  [COMMANDS.text, COMMANDS.heading1, COMMANDS.heading2, COMMANDS.heading3],
  [COMMANDS.bulletList, COMMANDS.orderedList, COMMANDS.taskList],
  [COMMANDS.quote, COMMANDS.callout, COMMANDS.codeBlock],
];

function hasWords({ state }: Editor) {
  const { selection, doc } = state;
  return (
    !("node" in selection) &&
    !selection.$from.parent.type.spec.code &&
    doc.textBetween(selection.from, selection.to, " ").trim() !== ""
  );
}

export const SELECTION_MENU = "selection-menu";

export function SelectionMenu({
  session,
  before,
  instead,
}: {
  session: TextSession;
  before?: ReactNode;
  /** Takes the place of the commands. */
  instead?: ReactNode;
}) {
  const { editor } = session;
  const { style, isInTable } = useEditorState({
    editor,
    selector: ({ editor: now }) => ({
      isInTable: now.isActive("table"),
      style:
        styles.flat().find(({ isActive }) => isActive?.({ ...session, editor: now }))?.label ??
        "Style",
    }),
  });
  const shouldShow = useCallback(() => hasWords(editor), [editor]);
  return (
    <BubbleMenu
      editor={editor}
      pluginKey={SELECTION_MENU}
      updateDelay={150}
      shouldShow={shouldShow}
      options={instead ? below : above}
      className={look}
    >
      {instead ?? (
        <Bar label="Selection">
          {before}
          {isInTable ? null : (
            <>
              <CommandMenu session={session} label="Change block type" commands={styles}>
                {style}
              </CommandMenu>
              <BarSeparator />
            </>
          )}
          {[COMMANDS.bold, COMMANDS.italic, COMMANDS.strike, COMMANDS.code].map((command) => (
            <CommandButton key={command.id} session={session} command={command} />
          ))}
          <BarSeparator />
          <CommandButton session={session} command={COMMANDS.link} />
        </Bar>
      )}
    </BubbleMenu>
  );
}

const rows: Array<Array<TextCommand>> = [
  [COMMANDS.rowAbove, COMMANDS.rowBelow],
  [COMMANDS.deleteRow],
];
const columns: Array<Array<TextCommand>> = [
  [COMMANDS.columnLeft, COMMANDS.columnRight],
  [COMMANDS.sortUp, COMMANDS.sortDown],
  [COMMANDS.deleteColumn],
];

/** Stands above the table at the caret. */
export function TableMenu({ session }: { session: TextSession }) {
  const { editor } = session;
  const shouldShow = useCallback(() => editor.isActive("table"), [editor]);
  const table = useCallback(() => {
    const { node } = editor.view.domAtPos(editor.state.selection.from);
    return elementAt(node)?.closest(".tableWrapper") ?? null;
  }, [editor]);
  return (
    <BubbleMenu
      editor={editor}
      pluginKey="table-menu"
      updateDelay={0}
      shouldShow={shouldShow}
      getReferencedVirtualElement={table}
      options={above}
      className={look}
    >
      <Bar label="Table">
        <CommandMenu session={session} label="Rows" commands={rows}>
          <Rows3 aria-hidden />
          <span className="max-sm:sr-only">Rows</span>
        </CommandMenu>
        <CommandMenu session={session} label="Columns" commands={columns}>
          <Columns3 aria-hidden />
          <span className="max-sm:sr-only">Columns</span>
        </CommandMenu>
        <BarSeparator />
        {[COMMANDS.alignLeft, COMMANDS.alignCenter, COMMANDS.alignRight].map((command) => (
          <CommandButton key={command.id} session={session} command={command} />
        ))}
        <BarSeparator />
        <CommandButton session={session} command={COMMANDS.clearCells} />
        <CommandButton session={session} command={COMMANDS.deleteTable} />
      </Bar>
    </BubbleMenu>
  );
}
