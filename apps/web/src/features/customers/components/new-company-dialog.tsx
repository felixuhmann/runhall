import { createCompanyInput } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useNavigate } from "react-router";
import { toast } from "sonner";
import { CreateForm } from "@/components/common/create-form";
import { FormDialog } from "@/components/common/form-dialog";
import { TextField } from "@/components/common/text-field";
import { DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useCreateCompany } from "@/features/customers/api/mutations";
import { customerPath } from "@/features/customers/model/address";
import { newCompany, typedAddress, isCompanyAsSent } from "@/features/customers/model/company";
import { RelationshipPicker } from "@/features/customers/parts/relationship-picker";
import { labelsQuery } from "@/features/labels/api/queries";
import { LabelPicker } from "@/features/labels/parts/label-picker";
import { OwnerPicker } from "@/features/people/parts/person-picker";
import { useCreateForm } from "@/hooks/use-create";
import { useShell } from "@/hooks/use-shell";
import { explain } from "@/lib/api/explain";
import { knownIn } from "@/lib/api/refusal";

export const NewCompanyDialog = ({ onClose }: { onClose: () => void }) => (
  <FormDialog onClose={onClose} className="sm:max-w-xl">
    <DialogHeader>
      <DialogTitle>New company</DialogTitle>
      <DialogDescription>Everyone in the workspace can see and change it.</DialogDescription>
    </DialogHeader>
    <NewCompanyForm onClose={onClose} />
  </FormDialog>
);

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
  const [chosen, setChosen] = useState(() => newCompany({ name: "", ownerId: me.user.id }));
  const open = (company: { id: string }) => {
    onClose();
    void navigate(customerPath(workspace.id, { kind: "company", id: company.id }));
  };
  const create = useCreateForm({
    text,
    mutation: useCreateCompany(workspace.id),
    schema: createCompanyInput,
    what: "company",
    fieldOf: (key) => fields.find(({ field }) => field === key)?.field,
    nameOf: ({ name }) => name,
    isAsSent: isCompanyAsSent,
    onMade: (made) => {
      open(made);
      toast.success(`${made.name} created`);
    },
    onRefused: (error) => {
      const known = knownIn(error);
      if (!known) {
        return explain(error);
      }
      create.draft.set(false);
      open(known);
      toast.info(explain(error));
    },
  });
  const { problem } = create;
  return (
    <CreateForm
      create={create}
      onSubmit={() => {
        create.send({
          ...chosen,
          name: text.name,
          website: typedAddress(text.website),
          about: text.about.trim() || null,
        });
      }}
    >
      {fields.map(({ field, label, hint }) => (
        <TextField
          key={field}
          label={label}
          hint={hint}
          error={problem[field]}
          value={text[field]}
          readOnly={create.isPending}
          onText={(typed) => {
            setText({ ...text, [field]: typed });
          }}
        />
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
    </CreateForm>
  );
}
