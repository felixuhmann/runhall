import { createLabelInput, renameLabelInput } from "@company/shared";
import type { Label } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import { Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { PendingButton } from "@/components/common/buttons";
import { Confirm } from "@/components/common/confirm";
import { FormField } from "@/components/common/form-field";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { companiesQuery } from "@/features/customers/api/queries";
import { countCustomers } from "@/features/customers/model/names";
import { dealsQuery } from "@/features/deals/api/queries";
import { issuesQuery } from "@/features/issues/api/queries";
import { useCreateLabel, useDeleteLabel, useRenameLabel } from "@/features/labels/api/mutations";
import { useShell } from "@/hooks/use-shell";
import { explain } from "@/lib/api/explain";

export function LabelsDialog({ labels, onClose }: { labels: Array<Label>; onClose: () => void }) {
  const [name, setName] = useState("");
  const { workspace } = useShell();
  const create = useCreateLabel(workspace.id);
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
  const rename = useRenameLabel(workspace.id, id);
  const remove = useDeleteLabel(workspace.id, id);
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
