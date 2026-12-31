import { useEditorState } from "@tiptap/react";
import { cn } from "cn";
import { Fragment, useRef } from "react";
import type { KeyboardEvent, ReactNode } from "react";
import { Hint } from "@/components/common/hint";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import { Toggle } from "@/components/ui/toggle";
import { COMMANDS } from "./commands.ts";
import type { EditorCommand, Session, TextSession } from "./commands.ts";
import { keyText } from "./keys.tsx";

export function CommandButton<On extends TextSession>({
  session,
  command,
}: {
  session: On;
  command: EditorCommand<On>;
}) {
  const { isActive, isPossible } = useEditorState({
    editor: session.editor,
    selector: ({ editor }) => ({
      isActive: command.isActive?.({ ...session, editor }) ?? false,
      isPossible: command.isPossible?.(editor) ?? true,
    }),
  });
  const { label, icon: Icon, keys, run } = command;
  const shared = {
    size: "sm" as const,
    disabled: !isPossible,
    "aria-label": label,
    className: "size-7 shrink-0 p-0 text-muted-foreground aria-pressed:text-foreground",
    onClick: () => {
      run(session);
    },
  };
  return (
    <Hint label={label} shortcut={keys && keyText(keys)}>
      {command.isActive ? (
        <Toggle {...shared} pressed={isActive}>
          <Icon aria-hidden />
        </Toggle>
      ) : (
        <Button {...shared} variant="ghost">
          <Icon aria-hidden />
        </Button>
      )}
    </Hint>
  );
}

export const BarSeparator = () => (
  <Separator orientation="vertical" className="mx-1 data-vertical:h-5 data-vertical:self-center" />
);

const groups: Array<Array<EditorCommand>> = [
  [COMMANDS.undo, COMMANDS.redo],
  [COMMANDS.text, COMMANDS.heading1, COMMANDS.heading2, COMMANDS.heading3],
  [COMMANDS.bold, COMMANDS.italic, COMMANDS.strike, COMMANDS.code],
  [COMMANDS.bulletList, COMMANDS.orderedList, COMMANDS.taskList, COMMANDS.quote],
  [
    COMMANDS.link,
    COMMANDS.codeBlock,
    COMMANDS.callout,
    COMMANDS.table,
    COMMANDS.image,
    COMMANDS.divider,
  ],
];

/** One stop for the Tab key. The arrow keys move inside. */
export function Bar({
  label,
  className,
  children,
}: {
  label: string;
  className?: string;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const move = (event: KeyboardEvent) => {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
    const buttons = [...(ref.current?.querySelectorAll<HTMLElement>("button:enabled") ?? [])];
    const from = buttons.findIndex((button) => button.matches(":focus"));
    if (step && from !== -1) {
      event.preventDefault();
      buttons.at((from + step) % buttons.length)?.focus();
    }
  };
  return (
    <div
      ref={ref}
      role="toolbar"
      aria-label={label}
      tabIndex={-1}
      className={cn("flex items-center gap-0.5 outline-none", className)}
      onKeyDown={move}
    >
      {children}
    </div>
  );
}

export function Toolbar({ session, children }: { session: Session; children?: ReactNode }) {
  return (
    <Bar label="Formatting" className="border-y px-4 py-1">
      <div className="no-scrollbar flex min-w-0 flex-1 items-center gap-0.5 overflow-x-auto">
        {groups.map((commands, index) => (
          <Fragment key={commands[0]?.id}>
            {index > 0 ? <BarSeparator /> : null}
            {commands.map((command) => (
              <CommandButton key={command.id} session={session} command={command} />
            ))}
          </Fragment>
        ))}
      </div>
      {children}
    </Bar>
  );
}
