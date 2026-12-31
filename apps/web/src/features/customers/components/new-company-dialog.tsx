import { createCompanyInput, endpoints } from "@company/shared";
import type { Company, CreateCompanyInput } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import { Plus } from "lucide-react";
import { useState } from "react";
import { useNavigate } from "react-router";
import { toast } from "sonner";
import { PendingButton } from "@/components/common/buttons";
import { ErrorText } from "@/components/common/feedback";
import { CancelButton, FormDialog } from "@/components/common/form-dialog";
import { FormField } from "@/components/common/form-field";
import { LeaveGuard } from "@/components/common/leave-guard";
import { DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { customerPath, newCompany, typedAddress } from "@/features/customers/model/customers";
import { OwnerPicker, RelationshipPicker } from "@/features/customers/parts/pickers";
import { labelsQuery } from "@/features/labels/api/queries";
import { LabelPicker } from "@/features/labels/parts/labels";
import { useFormDraft } from "@/hooks/use-form-draft";
import { useShell } from "@/hooks/use-shell";
import { call } from "@/lib/api/call";
import { explain } from "@/lib/api/explain";
import { codeOf, knownIn } from "@/lib/api/refusal";
import { useChange } from "@/lib/api/use-change";

export const NewCompanyDialog = ({ onClose }: { onClose: () => void }) => (
  <FormDialog onClose={onClose} className="sm:max-w-xl">
    <DialogHeader>
      <DialogTitle>New company</DialogTitle>
      <DialogDescription>Everyone in the workspace can see and change it.</DialogDescription>
    </DialogHeader>
    <NewCompanyForm onClose={onClose} />
  </FormDialog>
);

/** Whether an earlier try, whose answer got lost, already made the company as it is asked for now. */
const isAsSent = (made: Company, sent: CreateCompanyInput) =>
  made.name === sent.name &&
  made.website === sent.website &&
  made.about === sent.about &&
  made.relationship === sent.relationship &&
  (made.owner?.userId ?? null) === sent.ownerId &&
  made.labels.length === sent.labelIds.length &&
  made.labels.every(({ id }) => sent.labelIds.includes(id));

const fields = [
  { field: "name", label: "Name", hint: undefined },
  {
    field: "website",
    label: "Website",
    hint: "Optional. Contacts with an address at its domain belong to this company.",
  },
  { field: "about", label: "Description", hint: "Optional. One line about what it does." },
] as const;

function NewCompanyForm({ onClose }: { onClose: () => void }) {
  const { me, workspace } = useShell();
  const navigate = useNavigate();
  const { data: labels = [] } = useQuery(labelsQuery(workspace.id));
  const [text, setText] = useState({ name: "", website: "", about: "" });
  // The same ID for every try, so that sending again after a lost answer makes one.
  const [chosen, setChosen] = useState(() => newCompany({ name: "", ownerId: me.user.id }));
  const [problem, setProblem] = useState<Partial<Record<keyof typeof text | "form", string>>>({});
  const create = useChange(workspace.id, (input: CreateCompanyInput) =>
    call(endpoints.createCompany, { workspaceId: workspace.id }, input),
  );
  const written = Object.values(text).join("\n\n");
  const draft = useFormDraft(written.trim() !== "", written, create.isPending);
  const startAgain = () => {
    setChosen({ ...chosen, id: crypto.randomUUID() });
  };
  const open = (company: { id: string }) => {
    draft.set(false);
    onClose();
    void navigate(customerPath(workspace.id, { kind: "company", id: company.id }));
  };
  const submit = () => {
    const { data, error } = createCompanyInput.safeParse({
      ...chosen,
      name: text.name,
      website: typedAddress(text.website),
      about: text.about.trim() || null,
    });
    if (error) {
      const [issue] = error.issues;
      const field = fields.find((each) => each.field === issue?.path[0])?.field ?? "form";
      setProblem({ [field]: issue?.message });
      return;
    }
    setProblem({});
    create.mutate(data, {
      onSuccess: (made) => {
        if (!isAsSent(made, data)) {
          startAgain();
          setProblem({
            form: `An earlier try already created ${made.name}, before you changed this. Create company adds this one too.`,
          });
          return;
        }
        open(made);
        toast.success(`${made.name} created`);
      },
      onError: (failure) => {
        const known = knownIn(failure);
        if (known) {
          open(known);
          toast.info(explain(failure));
        } else if (codeOf(failure) === "already_created") {
          startAgain();
          setProblem({
            form: "An earlier try already created this company, and it is in Trash now. Create company adds it again.",
          });
        } else {
          setProblem({ form: explain(failure) });
        }
      },
    });
  };
  return (
    <form
      noValidate
      className="grid grid-cols-1 gap-6"
      onSubmit={(event) => {
        event.preventDefault();
        if (!create.isPending) {
          submit();
        }
      }}
    >
      <LeaveGuard draft={draft} />
      {fields.map(({ field, label, hint }) => (
        <FormField key={field} label={label} hint={hint} error={problem[field]}>
          {(control) => (
            <Input
              {...control}
              value={text[field]}
              readOnly={create.isPending}
              autoComplete="off"
              onChange={({ target }) => {
                setText({ ...text, [field]: target.value });
              }}
            />
          )}
        </FormField>
      ))}
      <fieldset disabled={create.isPending} className="flex min-w-0 flex-wrap gap-2">
        <RelationshipPicker
          value={chosen.relationship}
          onChange={(relationship) => {
            setChosen({ ...chosen, relationship });
          }}
        />
        <OwnerPicker
          value={chosen.ownerId}
          onChange={(ownerId) => {
            setChosen({ ...chosen, ownerId });
          }}
        />
        <LabelPicker
          labels={labels}
          value={chosen.labelIds}
          onChange={(labelIds) => {
            setChosen({ ...chosen, labelIds });
          }}
        />
      </fieldset>
      {problem.form ? <ErrorText>{problem.form}</ErrorText> : null}
      <DialogFooter>
        <CancelButton isSaving={create.isPending} />
        <PendingButton icon={Plus} type="submit" pending={create.isPending}>
          Create company
        </PendingButton>
      </DialogFooter>
    </form>
  );
}
