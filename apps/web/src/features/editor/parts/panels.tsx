import { zodResolver } from "@hookform/resolvers/zod";
import type { Editor } from "@tiptap/core";
import { useEditorState } from "@tiptap/react";
import { cn } from "cn";
import { ImagePlus, ListTree } from "lucide-react";
import { useState } from "react";
import type { KeyboardEvent } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { FormField } from "@/components/common/form-field";
import { Button } from "@/components/ui/button";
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
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import { FieldGroup } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { addressFrom } from "@/features/pages/model/pages";
import { allCommands, fitOf } from "./commands.ts";
import type { EditorCommand, Session, TextSession } from "./commands.ts";
import { Keys, keyText } from "./keys.tsx";
import { attributesOf } from "@/features/editor/model/schema";
import { elementAt } from "./view.ts";

interface PanelProps<On = TextSession> {
  session: On;
  onClose: () => void;
}

const order: Array<EditorCommand["group"]> = [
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

const MOST = 10;
const inGrid = (value: number) => Math.min(MOST, Math.max(1, value));
const steps = new Map<string, readonly [number, number]>([
  ["ArrowRight", [0, 1]],
  ["ArrowLeft", [0, -1]],
  ["ArrowDown", [1, 0]],
  ["ArrowUp", [-1, 0]],
]);

export function TableDialog({ session: { editor }, onClose }: PanelProps) {
  const [{ rows, cols }, setSize] = useState({ rows: 3, cols: 3 });
  const insert = () => {
    onClose();
    editor.chain().focus().insertTable({ rows, cols }).run();
  };
  const onKeyDown = (event: KeyboardEvent) => {
    const step = steps.get(event.key);
    if (step) {
      event.preventDefault();
      setSize({ rows: inGrid(rows + step[0]), cols: inGrid(cols + step[1]) });
    }
    if (event.key === "Enter") {
      event.preventDefault();
      insert();
    }
  };
  return (
    <Dialog open onOpenChange={onClose}>
      <DialogContent className="sm:max-w-xs">
        <DialogHeader>
          <DialogTitle>Insert a table</DialogTitle>
          <DialogDescription>
            Pick its size with the pointer or the arrow keys. The first row is the header.
          </DialogDescription>
        </DialogHeader>
        <button
          type="button"
          aria-label={`Insert ${rows} rows and ${cols} columns`}
          className="mx-auto grid w-fit grid-cols-10 gap-1 rounded-lg border p-2 outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
          onKeyDown={onKeyDown}
          onClick={insert}
        >
          {Array.from({ length: MOST * MOST }, (_, index) => {
            const [row, col] = [Math.floor(index / MOST) + 1, (index % MOST) + 1];
            return (
              <span
                key={index}
                className={cn(
                  "size-5 rounded-sm border",
                  row <= rows && col <= cols ? "border-primary bg-primary/80" : "bg-muted/40",
                )}
                onPointerEnter={() => {
                  setSize({ rows: row, cols: col });
                }}
              />
            );
          })}
        </button>
        <p role="status" className="text-center text-sm text-muted-foreground tabular-nums">
          {rows} × {cols}
        </p>
      </DialogContent>
    </Dialog>
  );
}

const imageInput = z.object({
  address: z
    .string()
    .refine((text) => /^https?:/iu.test(addressFrom(text) ?? ""), "Enter a web address."),
  words: z.string().trim(),
});

export function ImageDialog({ session: { editor }, onClose }: PanelProps) {
  const { register, handleSubmit, formState } = useForm({
    resolver: zodResolver(imageInput),
    defaultValues: { address: "", words: "" },
  });
  const insert = handleSubmit(({ address, words }) => {
    onClose();
    const attrs = { src: addressFrom(address), alt: words };
    editor.chain().focus().insertContent({ type: "image", attrs }).run();
  });
  return (
    <Dialog open onOpenChange={onClose}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Add an image</DialogTitle>
          <DialogDescription>
            It shows as a link, so its website does not learn who reads this.
          </DialogDescription>
        </DialogHeader>
        <form noValidate onSubmit={(event) => void insert(event)}>
          <FieldGroup>
            <FormField label="Address" error={formState.errors.address?.message}>
              {(control) => (
                <Input {...control} {...register("address")} autoComplete="off" inputMode="url" />
              )}
            </FormField>
            <FormField label="Description" hint="What the image shows.">
              {(control) => <Input {...control} {...register("words")} autoComplete="off" />}
            </FormField>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={onClose}>
                Cancel
              </Button>
              <Button type="submit">
                <ImagePlus aria-hidden data-icon="inline-start" />
                Add image
              </Button>
            </DialogFooter>
          </FieldGroup>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function headingsOf({ state }: Editor) {
  const headings: Array<{ level: number; words: string; pos: number }> = [];
  state.doc.descendants((node, pos) => {
    if (node.type.name === "heading" && node.textContent.trim()) {
      headings.push({ level: attributesOf(node).level ?? 1, words: node.textContent, pos });
    }
    return !node.isTextblock;
  });
  return headings;
}

/** The headings of the page, to jump to. */
export function OutlinePanel({ session: { editor }, onClose }: PanelProps) {
  const headings = useEditorState({ editor, selector: ({ editor: now }) => headingsOf(now) });
  return (
    <Sheet open onOpenChange={onClose}>
      <SheetContent>
        <SheetHeader>
          <SheetTitle>Outline</SheetTitle>
          <SheetDescription>The headings of this page.</SheetDescription>
        </SheetHeader>
        {headings.length === 0 ? (
          <Empty>
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <ListTree />
              </EmptyMedia>
              <EmptyTitle>No headings yet</EmptyTitle>
              <EmptyDescription>Type / and choose a heading. It shows up here.</EmptyDescription>
            </EmptyHeader>
          </Empty>
        ) : (
          <nav aria-label="Outline" className="grid gap-0.5 overflow-y-auto px-2 pb-4">
            {headings.map(({ level, words, pos }) => (
              <Button
                key={pos}
                variant="ghost"
                className={cn("justify-start", level > 1 && "font-normal")}
                style={{ paddingInlineStart: `${(level - 1) * 0.75 + 0.625}rem` }}
                onClick={() => {
                  onClose();
                  editor.commands.focus(pos + 1);
                  elementAt(editor.view.nodeDOM(pos))?.scrollIntoView({ block: "center" });
                }}
              >
                <span className="truncate">{words}</span>
              </Button>
            ))}
          </nav>
        )}
      </SheetContent>
    </Sheet>
  );
}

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
