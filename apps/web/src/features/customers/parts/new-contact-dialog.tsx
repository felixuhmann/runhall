import { createContactInput, endpoints } from "@company/shared";
import type { Contact, CreateContactInput, CustomerName } from "@company/shared";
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
import { companiesQuery } from "@/features/customers/api/queries";
import { companyOfEmail, customerPath } from "@/features/customers/model/customers";
import { CompanyPicker, OwnerPicker } from "@/features/customers/parts/pickers";
import { useFormDraft } from "@/hooks/use-form-draft";
import { useShell } from "@/hooks/use-shell";
import { call } from "@/lib/api/call";
import { explain } from "@/lib/api/explain";
import { codeOf, knownIn } from "@/lib/api/refusal";
import { useChange } from "@/lib/api/use-change";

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

/** Whether an earlier try, whose answer got lost, already made the contact as it is asked for now. */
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
  // The same for every try, so that sending again after a lost answer makes one.
  const [id, setId] = useState(() => crypto.randomUUID());
  const [newCompanyId] = useState(() => crypto.randomUUID());
  const [text, setText] = useState({ name: "", email: "", role: "", phone: "" });
  const [ownerId, setOwnerId] = useState<string | null>(me.user.id);
  /** What someone chose, which counts more than the address. */
  const [chosen, setChosen] = useState<CreateContactInput["company"] | null>(
    company ? { kind: "known", id: company.id } : null,
  );
  const [problem, setProblem] = useState<Partial<Record<keyof typeof text | "form", string>>>({});
  const create = useChange(workspace.id, (input: CreateContactInput) =>
    call(endpoints.createContact, { workspaceId: workspace.id }, input),
  );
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
  const open = (contact: { id: string }) => {
    draft.set(false);
    onClose();
    void navigate(customerPath(workspace.id, { kind: "contact", id: contact.id }));
  };
  const submit = () => {
    const { data, error } = createContactInput.safeParse({
      id,
      name: text.name,
      emails: text.email.trim() ? [text.email] : [],
      role: text.role.trim() || null,
      phone: text.phone.trim() || null,
      link: null,
      company: place,
      ownerId,
      doNotContact: false,
    });
    if (error) {
      const [issue] = error.issues;
      const at = issue?.path[0] === "emails" ? "email" : issue?.path[0];
      const field = fields.find((each) => each.field === at)?.field ?? "form";
      setProblem({ [field]: issue?.message });
      return;
    }
    setProblem({});
    create.mutate(data, {
      onSuccess: (made) => {
        if (!isAsSent(made, data)) {
          setId(crypto.randomUUID());
          setProblem({
            form: `An earlier try already created ${made.name}, before you changed this. Create contact adds this one too.`,
          });
          return;
        }
        if (company) {
          draft.set(false);
          onClose();
          onCreated?.(made.id);
        } else {
          open(made);
        }
        toast.success(`${made.name} created${made.company ? ` at ${made.company.name}` : ""}`);
      },
      onError: (failure) => {
        const known = knownIn(failure);
        if (known?.kind === "contact") {
          open(known);
          toast.info(explain(failure));
        } else if (known) {
          setProblem({
            form: `${explain(failure)} Restore it in Trash first, or choose another company or none.`,
          });
        } else if (codeOf(failure) === "already_created") {
          setId(crypto.randomUUID());
          setProblem({
            form: "An earlier try already created this contact, and it is in Trash now. Create contact adds it again.",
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
        <FormField
          key={field}
          label={label}
          hint={field === "email" && chosen ? "Optional." : hint}
          error={problem[field]}
        >
          {(control) => (
            <Input
              {...control}
              type={field === "email" ? "email" : field === "phone" ? "tel" : "text"}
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
      {problem.form ? <ErrorText>{problem.form}</ErrorText> : null}
      <DialogFooter>
        <CancelButton isSaving={create.isPending} />
        <PendingButton icon={Plus} type="submit" pending={create.isPending}>
          Create contact
        </PendingButton>
      </DialogFooter>
    </form>
  );
}
