import { Command } from "lucide-react";
import {
  DropdownMenuCheckboxItem,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
} from "@/components/ui/dropdown-menu";
import { COMMANDS } from "./commands.ts";
import type { Controls } from "./commands.ts";
import { keyText } from "./keys.tsx";

const panels = [COMMANDS.find, COMMANDS.outline, COMMANDS.shortcuts];
const settings = [COMMANDS.toolbar, COMMANDS.focusMode, COMMANDS.typewriter, COMMANDS.completion];
const sizes = [COMMANDS.zoomIn, COMMANDS.zoomOut, COMMANDS.zoomReset];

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
      {sizes.map(({ id, label, icon: Icon, run }) => (
        <DropdownMenuItem
          key={id}
          closeOnClick={false}
          onClick={() => {
            run(controls);
          }}
        >
          <Icon />
          {label}
        </DropdownMenuItem>
      ))}
      <DropdownMenuSeparator />
    </>
  );
}
