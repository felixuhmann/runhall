import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { order } from "./command-palette.tsx";
import { allCommands } from "./commands.ts";
import { Keys } from "./keys.tsx";
import type { PanelProps } from "./panel-props.ts";

const more: Array<{ title: string; rows: Array<{ label: string; keys: string }> }> = [
  {
    title: "Start here",
    rows: [
      { label: "Editor commands", keys: "Mod-Shift-p" },
      { label: "Insert a block", keys: "/" },
      { label: "Take a suggestion", keys: "Tab" },
      { label: "Go to the toolbar", keys: "Alt-F10" },
      { label: "Open the link at the caret", keys: "Alt-Enter" },
    ],
  },
  {
    title: "Tables",
    rows: [
      { label: "Next cell, or a new row", keys: "Tab" },
      { label: "Previous cell", keys: "Shift-Tab" },
      { label: "Row below", keys: "Enter" },
      { label: "Leave the table", keys: "Mod-Enter" },
    ],
  },
];

export function ShortcutsPanel({ onClose }: PanelProps) {
  const sections = [
    ...more,
    ...order.map((title) => ({
      title,
      rows: allCommands.flatMap(({ group, label, keys }) =>
        group === title && keys ? [{ label, keys }] : [],
      ),
    })),
  ].filter(({ rows }) => rows.length > 0);
  return (
    <Sheet open onOpenChange={onClose}>
      <SheetContent className="overflow-y-auto">
        <SheetHeader>
          <SheetTitle>Keyboard shortcuts</SheetTitle>
          <SheetDescription>They work while you write in a page.</SheetDescription>
        </SheetHeader>
        <div className="grid gap-6 px-4 pb-6">
          {sections.map(({ title, rows }) => (
            <section key={title}>
              <h3 className="text-sm font-medium">{title}</h3>
              <dl className="divide-y">
                {rows.map(({ label, keys }) => (
                  <div key={label} className="flex items-center justify-between gap-3 py-2 text-sm">
                    <dt className="text-muted-foreground">{label}</dt>
                    <dd>
                      <Keys keys={keys} />
                    </dd>
                  </div>
                ))}
              </dl>
            </section>
          ))}
        </div>
      </SheetContent>
    </Sheet>
  );
}
