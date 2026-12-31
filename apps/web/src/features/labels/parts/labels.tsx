import { NO_LABEL, createLabelInput, endpoints, renameLabelInput } from "@company/shared";
import type { CreateLabelInput, Label } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import { Pencil, Plus, Tag, Trash2 } from "lucide-react";
import { useState } from "react";
import { PendingButton } from "@/components/common/buttons";
import { Confirm } from "@/components/common/confirm";
import { ErrorText } from "@/components/common/feedback";
import { FormField } from "@/components/common/form-field";
import { pickerTrigger } from "@/components/common/picker";
import type { PickerProps } from "@/components/common/picker";
import { Badge } from "@/components/ui/badge";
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
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { companiesQuery } from "@/features/customers/api/queries";
import { countCustomers } from "@/features/customers/model/customers";
import { dealsQuery } from "@/features/deals/api/queries";
import { issuesQuery } from "@/features/issues/api/queries";
import { useListChange } from "@/features/labels/api/mutations";
import { useShell } from "@/hooks/use-shell";
import { call } from "@/lib/api/call";
import { explain } from "@/lib/api/explain";

/** The first ones by name, and how many more there are. */
export function LabelChips({ names, most }: { names: Array<string>; most: number }) {
  const rest = names.slice(most);
  return (
    <>
      {names.slice(0, most).map((name) => (
        <Badge key={name} variant="outline" className="max-w-32 min-w-0 shrink" title={name}>
          <span className="truncate">{name}</span>
        </Badge>
      ))}
      {rest.length > 0 ? (
        <Badge variant="outline" title={rest.join(", ")}>
          +{rest.length}
          <span className="sr-only"> more labels: {rest.join(", ")}</span>
        </Badge>
      ) : null}
    </>
  );
}

/** For a place without room for the names. */
export const LabelCount = ({ names }: { names: Array<string> }) => (
  <Badge variant="outline" title={names.join(", ")}>
    <Tag aria-hidden />
    <span aria-hidden>{names.length}</span>
    <span className="sr-only">Labels: {names.join(", ")}</span>
  </Badge>
);

function useCreateLabel() {
  const { workspace } = useShell();
  return useListChange(workspace.id, (input: CreateLabelInput) =>
    call(endpoints.createLabel, { workspaceId: workspace.id }, input),
  );
}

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
  const create = useCreateLabel();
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

function LabelsDialog({ labels, onClose }: { labels: Array<Label>; onClose: () => void }) {
  const [name, setName] = useState("");
  const create = useCreateLabel();
  const input = createLabelInput.shape.name.safeParse(name);
  return (
    <Dialog open onOpenChange={onClose}>
      <DialogContent className="max-h-svh overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Labels</DialogTitle>
          <DialogDescription>Everyone in this workspace uses the same ones.</DialogDescription>
        </DialogHeader>
        <form
          noValidate
          className="flex items-end gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            // The form of a new issue can stand around this dialog.
            event.stopPropagation();
            if (input.success && !create.isPending) {
              create.mutate(
                { id: crypto.randomUUID(), name: input.data },
                {
                  onSuccess: () => {
                    setName("");
                  },
                },
              );
            }
          }}
        >
          <FormField
            label="New label"
            error={
              create.error
                ? explain(create.error)
                : name.trim()
                  ? input.error?.issues[0]?.message
                  : undefined
            }
          >
            {(control) => (
              <Input
                {...control}
                value={name}
                autoComplete="off"
                onChange={({ target }) => {
                  setName(target.value);
                }}
              />
            )}
          </FormField>
          <PendingButton
            icon={Plus}
            type="submit"
            pending={create.isPending}
            disabled={!input.success}
          >
            Add
          </PendingButton>
        </form>
        {labels.length > 0 ? (
          <ul className="grid gap-2">
            {labels.map((label) => (
              // A new name from someone else replaces what stands in the box.
              <EditedLabel key={`${label.id} ${label.name}`} label={label} />
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted-foreground">No labels yet. Type a name to create one.</p>
        )}
      </DialogContent>
    </Dialog>
  );
}

function EditedLabel({ label: { id, name } }: { label: Label }) {
  const { workspace } = useShell();
  const target = { workspaceId: workspace.id, labelId: id };
  const [text, setText] = useState(name);
  const [isDeleting, setIsDeleting] = useState(false);
  const { data } = useQuery(issuesQuery(workspace.id));
  const { data: companies } = useQuery(companiesQuery(workspace.id));
  const count = data?.issues.filter(({ labelIds }) => labelIds.includes(id)).length ?? 0;
  const { data: sold } = useQuery(dealsQuery(workspace.id));
  const has = ({ labels }: { labels: Array<Label> }) => labels.some((label) => label.id === id);
  const [companyCount, dealCount] = [
    companies?.filter(has).length ?? 0,
    sold?.deals.filter(has).length ?? 0,
  ];
  const customerCount = companyCount + dealCount;
  const losing = [
    ...(count > 0 || customerCount === 0 ? [count === 1 ? "1 issue" : `${count} issues`] : []),
    ...(customerCount > 0 ? [countCustomers({ company: companyCount, deal: dealCount })] : []),
  ].join(" and ");
  const rename = useListChange(workspace.id, (input: { name: string }) =>
    call(endpoints.renameLabel, target, input),
  );
  const remove = useListChange<null, void>(workspace.id, () =>
    call(endpoints.deleteLabel, target, null),
  );
  const input = renameLabelInput.safeParse({ name: text });
  const save = () => {
    if (input.success && input.data.name !== name && !rename.isPending) {
      rename.mutate(input.data);
    }
  };
  const problem = input.error?.issues[0]?.message ?? (rename.error && explain(rename.error));
  return (
    <li className="grid gap-1">
      <div className="flex items-center gap-2">
        <Input
          aria-label={`Name of ${name}`}
          aria-invalid={Boolean(problem)}
          value={text}
          autoComplete="off"
          onChange={({ target: box }) => {
            setText(box.value);
          }}
          onBlur={save}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              save();
            }
          }}
        />
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={`Delete ${name}`}
          title={`Delete ${name}`}
          onClick={() => {
            setIsDeleting(true);
          }}
        >
          <Trash2 aria-hidden />
        </Button>
      </div>
      {problem ? (
        <p role="alert" className="text-sm text-destructive">
          {problem}
        </p>
      ) : null}
      <Confirm
        isOpen={isDeleting}
        onOpenChange={setIsDeleting}
        icon={Trash2}
        title={`Delete the label ${name}?`}
        body={`${losing} ${count + customerCount === 1 ? "loses" : "lose"} it. This cannot be undone.`}
        action="Delete label"
        mutation={remove}
        onDone={() => {
          setIsDeleting(false);
        }}
      />
    </li>
  );
}
