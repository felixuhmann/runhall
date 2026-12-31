import { Command } from "lucide-react";
import {
  DropdownMenuCheckboxItem,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
} from "@/components/ui/dropdown-menu";
import { COMMANDS } from "@/features/editor/parts/commands";
import type { Controls } from "@/features/editor/parts/commands";
import { keyText } from "@/features/editor/parts/keys";

const panels = [COMMANDS.find, COMMANDS.outline, COMMANDS.shortcuts];
const settings = [COMMANDS.toolbar, COMMANDS.completion];

/** What the menu of a page offers for writing in it. */
export function EditorItems({ controls }: { controls: Controls }) {
  return (
    <>
      <DropdownMenuItem
        onClick={() => {
          controls.open("commands");
        }}
      >
        <Command />
        Editor commands…
        <DropdownMenuShortcut>{keyText("Mod-Shift-p")}</DropdownMenuShortcut>
      </DropdownMenuItem>
      {panels.map(({ id, label, icon: Icon, keys, run }) => (
        <DropdownMenuItem
          key={id}
          onClick={() => {
            run(controls);
          }}
        >
          <Icon />
          {label}
          {keys ? <DropdownMenuShortcut>{keyText(keys)}</DropdownMenuShortcut> : null}
        </DropdownMenuItem>
      ))}
      <DropdownMenuSeparator />
      {settings.map(({ id, label, icon: Icon, isActive, run }) => (
        <DropdownMenuCheckboxItem
          key={id}
          checked={isActive?.(controls) ?? false}
          onCheckedChange={() => {
            run(controls);
          }}
        >
          <Icon />
          {label}
        </DropdownMenuCheckboxItem>
      ))}
      <DropdownMenuSeparator />
    </>
  );
}
