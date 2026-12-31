import { NO_LABEL, createLabelInput } from "@company/shared";
import type { Label } from "@company/shared";
import { Pencil, Plus, Tag } from "lucide-react";
import { useState } from "react";
import { ErrorText } from "@/components/common/feedback";
import { pickerTrigger } from "@/components/common/picker";
import type { PickerProps } from "@/components/common/picker";
import { Button } from "@/components/ui/button";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
} from "@/components/ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useCreateLabel } from "@/features/labels/api/mutations";
import { useShell } from "@/hooks/use-shell";
import { explain } from "@/lib/api/explain";
import { LabelChips } from "./label-chips.tsx";
import { LabelsDialog } from "./labels-dialog.tsx";

/** Finds labels by their name. Each one switches on and off alone, and a new name makes a label. */
export function LabelOptions({
  labels,
  isOn,
  onToggle,
  placeholder,
}: {
  labels: Array<Label>;
  isOn: (labelId: string) => boolean;
  onToggle: (labelId: string, isOn: boolean) => void;
  placeholder: string;
}) {
  const [text, setText] = useState("");
  const [isEditing, setIsEditing] = useState(false);
  const { workspace } = useShell();
  const create = useCreateLabel(workspace.id);
  const name = text.trim();
  const fitting = labels.filter((label) => label.name.toLowerCase().includes(name.toLowerCase()));
  const isNew = name && !labels.some((label) => label.name.toLowerCase() === name.toLowerCase());
  const input = createLabelInput.shape.name.safeParse(name);
  return (
    <>
      <Command shouldFilter={false} label="Labels">
        <CommandInput value={text} onValueChange={setText} placeholder={placeholder} />
        <CommandList>
          {fitting.length === 0 && !isNew ? (
            <CommandEmpty>No labels yet. Type a name to create one.</CommandEmpty>
          ) : null}
          <CommandGroup>
            {fitting.map((label) => (
              <CommandItem
                key={label.id}
                value={label.id}
                aria-checked={isOn(label.id)}
                data-checked={isOn(label.id)}
                onSelect={() => {
                  onToggle(label.id, !isOn(label.id));
                }}
              >
                <Tag aria-hidden />
                <span className="truncate">{label.name}</span>
              </CommandItem>
            ))}
            {isNew ? (
              <CommandItem
                value="create"
                disabled={create.isPending || !input.success}
                onSelect={() => {
                  create.mutate(
                    { id: crypto.randomUUID(), name },
                    {
                      onSuccess: ({ id }) => {
                        setText("");
                        onToggle(id, true);
                      },
                    },
                  );
                }}
              >
                <Plus aria-hidden />
                <span className="truncate">Create label “{name}”</span>
              </CommandItem>
            ) : null}
          </CommandGroup>
          <CommandSeparator />
          <CommandGroup>
            <CommandItem
              value="edit"
              onSelect={() => {
                setIsEditing(true);
              }}
            >
              <Pencil aria-hidden />
              Edit labels
            </CommandItem>
          </CommandGroup>
        </CommandList>
        {name && input.error ? <ErrorText>{input.error.issues[0]?.message}</ErrorText> : null}
        {create.error ? <ErrorText>{explain(create.error)}</ErrorText> : null}
      </Command>
      {isEditing ? (
        <LabelsDialog
          labels={labels}
          onClose={() => {
            setIsEditing(false);
          }}
        />
      ) : null}
    </>
  );
}

const without = (ids: Array<string>, id: string) => ids.filter((each) => each !== id);

export function LabelPicker({
  value,
  onChange,
  isPlain = false,
  onOpen,
  labels,
}: PickerProps<Array<string>> & { labels: Array<Label> }) {
  const names = labels.filter(({ id }) => value.includes(id)).map(({ name }) => name);
  return (
    <Popover
      onOpenChange={(isOpen) => {
        if (isOpen) {
          onOpen?.();
        }
      }}
    >
      <PopoverTrigger
        render={<Button {...pickerTrigger("Labels", names.join(", ") || NO_LABEL, isPlain)} />}
      >
        {names.length > 0 ? (
          <span className="flex min-w-0 flex-wrap gap-1 py-1">
            <LabelChips names={names} most={names.length} />
          </span>
        ) : (
          <>
            <Tag aria-hidden />
            <span className="truncate">{NO_LABEL}</span>
          </>
        )}
      </PopoverTrigger>
      <PopoverContent align="start" aria-label="Labels">
        <LabelOptions
          labels={labels}
          placeholder="Find or create a label…"
          isOn={(id) => value.includes(id)}
          onToggle={(id, isOn) => {
            onChange(isOn ? [...value, id] : without(value, id), value);
          }}
        />
      </PopoverContent>
    </Popover>
  );
}
