import {
  Command,
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandShortcut,
} from "@/components/ui/command";
import { allCommands, fitOf } from "./commands.ts";
import type { EditorCommand, Session } from "./commands.ts";
import { keyText } from "./keys.tsx";
import type { PanelProps } from "./panel-props.ts";

export const order: Array<EditorCommand["group"]> = [
  "Table",
  "Blocks",
  "Insert",
  "Format",
  "Edit",
  "View",
];

/** Every command of the editor by name. */
export function CommandPalette({ session, onClose }: PanelProps<Session>) {
  const possible = allCommands.filter(({ isPossible }) => isPossible?.(session.editor) ?? true);
  return (
    <CommandDialog
      open
      onOpenChange={onClose}
      title="Editor commands"
      description="Find something to do in this page."
    >
      <Command
        label="Editor commands"
        filter={(value, typed) => {
          const command = allCommands.find(({ id }) => id === value);
          return command ? fitOf(typed, command) : 0;
        }}
      >
        <CommandInput placeholder="What do you want to do?" />
        <CommandList>
          <CommandEmpty>No command has this name.</CommandEmpty>
          {order.map((group) => {
            const commands = possible.filter((command) => command.group === group);
            return commands.length > 0 ? (
              <CommandGroup key={group} heading={group}>
                {commands.map((command) => (
                  <CommandItem
                    key={command.id}
                    value={command.id}
                    data-checked={command.isActive?.(session) ?? false}
                    onSelect={() => {
                      onClose();
                      command.run(session);
                    }}
                  >
                    <command.icon aria-hidden />
                    {command.label}
                    {command.keys ? (
                      <CommandShortcut>{keyText(command.keys)}</CommandShortcut>
                    ) : null}
                  </CommandItem>
                ))}
              </CommandGroup>
            ) : null;
          })}
        </CommandList>
      </Command>
    </CommandDialog>
  );
}
