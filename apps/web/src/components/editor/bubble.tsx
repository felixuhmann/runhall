import type { Editor } from "@tiptap/core";
import { useEditorState } from "@tiptap/react";
import { BubbleMenu } from "@tiptap/react/menus";
import { ChevronDown, Columns3, Rows3, Sparkles } from "lucide-react";
import { useCallback } from "react";
import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Kbd } from "@/components/ui/kbd";
import { AskAi } from "./ask-ai.tsx";
import { COMMANDS } from "./commands.ts";
import type { EditorCommand, Session } from "./commands.ts";
import { keyText } from "./keys.tsx";
import { rangeIn } from "./passage.ts";
import { Bar, BarSeparator, CommandButton } from "./toolbar.tsx";
import { elementAt } from "./view.ts";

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
  session: Session;
  label: string;
  /** Groups of items, with a line between them. */
  commands: Array<Array<EditorCommand>>;
  children: ReactNode;
}) {
  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger
        render={
          <Button
            variant="ghost"
            size="sm"
            aria-label={label}
            title={label}
            className="h-7 gap-1 px-2 text-muted-foreground"
          />
        }
      >
        {children}
        <ChevronDown aria-hidden className="size-3 opacity-60" />
      </DropdownMenuTrigger>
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

const styles: Array<Array<EditorCommand>> = [
  [COMMANDS.text, COMMANDS.heading1, COMMANDS.heading2, COMMANDS.heading3],
  [COMMANDS.bulletList, COMMANDS.orderedList, COMMANDS.taskList],
  [COMMANDS.quote, COMMANDS.callout, COMMANDS.codeBlock],
];

function hasWords({ state, isEditable }: Editor) {
  const { selection, doc } = state;
  return (
    isEditable &&
    !("node" in selection) &&
    !selection.$from.parent.type.spec.code &&
    doc.textBetween(selection.from, selection.to, " ").trim() !== ""
  );
}

const SELECTION_MENU = "selection-menu";

export function SelectionMenu({
  session,
  pageId,
  isAsking,
  onClose,
}: {
  session: Session;
  pageId: string | undefined;
  /** Whether AI changes the selection instead of a command. */
  isAsking: boolean;
  onClose: () => void;
}) {
  const { editor } = session;
  const { style, isInTable, canAsk } = useEditorState({
    editor,
    selector: ({ editor: now }) => ({
      isInTable: now.isActive("table"),
      canAsk: rangeIn(now.state) !== null,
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
      options={isAsking ? below : above}
      className={look}
    >
      {isAsking ? (
        <AskAi session={session} pageId={pageId} menu={SELECTION_MENU} onClose={onClose} />
      ) : (
        <Bar label="Selection">
          {canAsk ? (
            <>
              <Button
                variant="ghost"
                size="sm"
                className="h-7 gap-1.5 px-2"
                title={COMMANDS.askAi.label}
                onClick={() => {
                  COMMANDS.askAi.run(session);
                }}
              >
                <Sparkles aria-hidden />
                Ask AI
                <Kbd aria-hidden className="max-sm:hidden">
                  {keyText("Mod-.")}
                </Kbd>
              </Button>
              <BarSeparator />
            </>
          ) : null}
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

const rows: Array<Array<EditorCommand>> = [
  [COMMANDS.rowAbove, COMMANDS.rowBelow],
  [COMMANDS.deleteRow],
];
const columns: Array<Array<EditorCommand>> = [
  [COMMANDS.columnLeft, COMMANDS.columnRight],
  [COMMANDS.sortUp, COMMANDS.sortDown],
  [COMMANDS.deleteColumn],
];

/** Stands above the table at the caret. */
export function TableMenu({ session }: { session: Session }) {
  const { editor } = session;
  const shouldShow = useCallback(() => editor.isEditable && editor.isActive("table"), [editor]);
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
