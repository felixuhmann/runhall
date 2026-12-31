import { createContactInput } from "@company/shared";
import type { Contact, CreateContactInput, CustomerName } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useNavigate } from "react-router";
import { toast } from "sonner";
import { CreateForm } from "@/components/common/create-form";
import { FormDialog } from "@/components/common/form-dialog";
import { TextField } from "@/components/common/text-field";
import { DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useCreateContact } from "@/features/customers/api/mutations";
import { companiesQuery } from "@/features/customers/api/queries";
import { customerPath } from "@/features/customers/model/address";
import { companyOfEmail } from "@/features/customers/model/company";
import { OwnerPicker } from "@/features/people/parts/person-picker";
import { useCreate } from "@/hooks/use-create";
import { useFormDraft } from "@/hooks/use-form-draft";
import { useShell } from "@/hooks/use-shell";
import { explain } from "@/lib/api/explain";
import { knownIn } from "@/lib/api/refusal";
import { CompanyPicker } from "./company-picker.tsx";

interface New {
  /** Where it is added. Then nobody is led to the new contact. */
  company?: CustomerName;
  onCreated?: (contactId: string) => void;
  onClose: () => void;
}

export const NewContactDialog = ({ onClose, ...known }: New) => (
  <FormDialog onClose={onClose} className="sm:max-w-xl">
    <DialogHeader>
      <DialogTitle>New contact</DialogTitle>
      <DialogDescription>
        Someone at a company, or someone on their own. Everyone in the workspace can see them.
      </DialogDescription>
    </DialogHeader>
    <NewContactForm {...known} onClose={onClose} />
  </FormDialog>
);

const isAsSent = (made: Contact, sent: CreateContactInput) =>
  made.name === sent.name &&
  made.role === sent.role &&
  made.phone === sent.phone &&
  made.emails.join() === sent.emails.join() &&
  (made.owner?.userId ?? null) === sent.ownerId &&
  (made.company === null) === (sent.company.kind === "none");

const fields = [
  { field: "name", label: "Name", hint: undefined },
  { field: "email", label: "Email address", hint: "Optional. It finds the company by itself." },
  { field: "role", label: "Role", hint: "Optional. Such as Head of Product." },
  { field: "phone", label: "Phone", hint: "Optional." },
] as const;

function NewContactForm({ company, onCreated, onClose }: New) {
  const { me, workspace } = useShell();
  const navigate = useNavigate();
  const { data: companies = [] } = useQuery(companiesQuery(workspace.id));
  const [newCompanyId] = useState(() => crypto.randomUUID());
  const [text, setText] = useState({ name: "", email: "", role: "", phone: "" });
  const [ownerId, setOwnerId] = useState<string | null>(me.user.id);
  /** What someone chose, which counts more than the address. */
  const [chosen, setChosen] = useState<CreateContactInput["company"] | null>(
    company ? { kind: "known", id: company.id } : null,
  );
  const open = (contact: { id: string }) => {
    draft.set(false);
    onClose();
    void navigate(customerPath(workspace.id, { kind: "contact", id: contact.id }));
  };
  const create = useCreate({
    mutation: useCreateContact(workspace.id),
    schema: createContactInput,
    what: "contact",
    fieldOf: (key) =>
      fields.find(({ field }) => field === (key === "emails" ? "email" : key))?.field,
    nameOf: ({ name }) => name,
    isAsSent,
    onMade: (made) => {
      if (company) {
        draft.set(false);
        onClose();
        onCreated?.(made.id);
      } else {
        open(made);
      }
      toast.success(`${made.name} created${made.company ? ` at ${made.company.name}` : ""}`);
    },
    onRefused: (error) => {
      const known = knownIn(error);
      if (known?.kind !== "contact") {
        return known
          ? `${explain(error)} Restore it in Trash first, or choose another company or none.`
          : explain(error);
      }
      open(known);
      toast.info(explain(error));
    },
  });
  const { problem } = create;
  const written = Object.values(text).join("\n\n");
  const draft = useFormDraft(written.trim() !== "", written, create.isPending);
  const found = companyOfEmail(text.email, companies);
  const place: CreateContactInput["company"] =
    chosen ??
    (found === null
      ? { kind: "none" }
      : "known" in found
        ? { kind: "known", id: found.known.id }
        : { kind: "new", id: newCompanyId, name: found.name });
  const current =
    place.kind === "new"
      ? { id: place.id, name: `New company: ${place.name}` }
      : place.kind === "known"
        ? ([...companies, ...(company ? [company] : [])].find((it) => it.id === place.id) ?? null)
        : null;
  return (
    <CreateForm
      create={create}
      draft={draft}
      onSubmit={() => {
        create.send({
          name: text.name,
          emails: text.email.trim() ? [text.email] : [],
          role: text.role.trim() || null,
          phone: text.phone.trim() || null,
          link: null,
          company: place,
          ownerId,
          doNotContact: false,
        });
      }}
    >
      {fields.map(({ field, label, hint }) => (
        <TextField
          key={field}
          label={label}
          hint={field === "email" && chosen ? "Optional." : hint}
          error={problem[field]}
          type={field === "email" ? "email" : field === "phone" ? "tel" : "text"}
          value={text[field]}
          readOnly={create.isPending}
          onText={(typed) => {
            setText({ ...text, [field]: typed });
          }}
        />
      ))}
      <fieldset disabled={create.isPending} className="flex min-w-0 flex-wrap gap-2">
        <CompanyPicker
          current={current}
          onChoose={(companyId) => {
            setChosen(companyId === null ? { kind: "none" } : { kind: "known", id: companyId });
          }}
          onCreate={(name) => {
            setChosen({ kind: "new", id: newCompanyId, name });
          }}
        />
        <OwnerPicker value={ownerId} onChange={setOwnerId} />
      </fieldset>
    </CreateForm>
  );
}
