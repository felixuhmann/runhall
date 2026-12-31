import { createDealInput } from "@company/shared";
import type { CreateDealInput, Deal } from "@company/shared";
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
import { DayPicker } from "@/components/common/picker";
import { DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useCreateCompany } from "@/features/customers/api/mutations";
import { companiesQuery, contactsQuery } from "@/features/customers/api/queries";
import { newCompany } from "@/features/customers/model/company";
import { CompanyPicker } from "@/features/customers/parts/company-picker";
import { ContactPicker } from "@/features/customers/parts/contact-picker";
import { useCreateDeal } from "@/features/deals/api/mutations";
import { dealsQuery } from "@/features/deals/api/queries";
import { newDeal } from "@/features/deals/model/start";
import { StagePicker } from "@/features/deals/parts/stage-picker";
import { labelsQuery } from "@/features/labels/api/queries";
import { LabelPicker } from "@/features/labels/parts/label-picker";
import { OwnerPicker } from "@/features/people/parts/person-picker";
import { useFormDraft } from "@/hooks/use-form-draft";
import { useShell } from "@/hooks/use-shell";
import { explain } from "@/lib/api/explain";
import { codeOf } from "@/lib/api/refusal";
import { AmountPicker } from "./amount-picker.tsx";
import { SourcePicker } from "./source-picker.tsx";

/** What is known already, such as the stage whose column it is added in. */
type Start = Partial<Pick<CreateDealInput, "ownerId" | "source" | "labelIds">> & {
  stageId: string | null;
  companyId: string | null;
};
interface Props {
  start: Start;
  /** Where the new deal opens. */
  pathOf: (made: Deal) => string;
  onClose: () => void;
}

export const NewDealDialog = (props: Props) => (
  <FormDialog onClose={props.onClose} className="sm:max-w-2xl">
    <DialogHeader>
      <DialogTitle>New deal</DialogTitle>
      <DialogDescription>
        Something you may sell to a customer. Everyone in the workspace can see and change it.
      </DialogDescription>
    </DialogHeader>
    <NewDealForm {...props} />
  </FormDialog>
);

/** Whether an earlier try, whose answer got lost, already made the deal as it is asked for now. */
const isAsSent = (made: Deal, sent: CreateDealInput) =>
  made.name === sent.name &&
  made.description === sent.description &&
  made.company.id === sent.companyId &&
  made.stage.id === sent.stageId &&
  (made.owner?.userId ?? null) === sent.ownerId &&
  made.once === sent.once &&
  made.monthly === sent.monthly &&
  made.closesOn === sent.closesOn &&
  made.source === sent.source &&
  (made.mainContact?.id ?? null) === (sent.contactIds[0] ?? null) &&
  made.labels.length === sent.labelIds.length &&
  made.labels.every(({ id }) => sent.labelIds.includes(id));

function NewDealForm({ start, pathOf, onClose }: Props) {
  const { workspace } = useShell();
  const navigate = useNavigate();
  const { data: { stages } = { stages: [] } } = useQuery(dealsQuery(workspace.id));
  const { data: labels = [] } = useQuery(labelsQuery(workspace.id));
  const { data: companies = [] } = useQuery(companiesQuery(workspace.id));
  const { data: contacts = [] } = useQuery(contactsQuery(workspace.id));
  const [text, setText] = useState({ name: "", description: "" });
  // The same ID for every try, so that sending again after a lost answer makes one.
  const [chosen, setChosen] = useState(() => newDeal({ ...start, stageId: "", companyId: "" }));
  const [stageId, setStageId] = useState(start.stageId);
  const [companyId, setCompanyId] = useState(start.companyId);
  /** Undefined until someone chooses. Then it is whoever is the main contact of the customer. */
  const [contactId, setContactId] = useState<string | null>();
  const [problem, setProblem] = useState<{ name?: string; form?: string }>({});
  const createCompany = useCreateCompany(workspace.id);
  const create = useCreateDeal(workspace.id);
  const isPending = create.isPending || createCompany.isPending;
  const written = Object.values(text).join("\n\n");
  const draft = useFormDraft(written.trim() !== "", written, create.isPending);
  const company = companies.find(({ id }) => id === companyId) ?? null;
  const stage = stages.find(({ id }) => id === stageId) ?? stages[0];
  const mainId = contactId === undefined ? company?.mainContact?.id : contactId;
  const contact = contacts.find(({ id }) => id === mainId) ?? null;
  const startAgain = () => {
    setChosen({ ...chosen, id: crypto.randomUUID() });
  };
  const submit = () => {
    if (!company || !stage) {
      setProblem({
        ...(text.name.trim() ? null : { name: "Enter a name." }),
        form: "Choose the customer. A deal always has one.",
      });
      return;
    }
    const { data, error } = createDealInput.safeParse({
      ...chosen,
      ...text,
      stageId: stage.id,
      companyId: company.id,
      contactIds: contact ? [contact.id] : [],
      // Someone can delete a label while this is open.
      labelIds: chosen.labelIds.filter((id) => labels.some((label) => label.id === id)),
    });
    if (error) {
      const [issue] = error.issues;
      setProblem({ [issue?.path[0] === "name" ? "name" : "form"]: issue?.message });
      return;
    }
    setProblem({});
    create.mutate(data, {
      onSuccess: (made) => {
        if (!isAsSent(made, data)) {
          startAgain();
          setProblem({
            form: `An earlier try already created ${made.name}, before you changed this. Create deal adds this one too.`,
          });
          return;
        }
        draft.set(false);
        onClose();
        const path = pathOf(made);
        toast.success(`${made.name} created`, {
          action: { label: "Open", onClick: () => void navigate(path) },
        });
      },
      onError: (failure) => {
        const code = codeOf(failure);
        if (code === "already_created") {
          startAgain();
        }
        setProblem({
          form:
            code === "already_created"
              ? "An earlier try already created this deal, and it is in Trash now. Create deal adds it again."
              : code === "invalid"
                ? "The customer, the stage, the owner, the contact or a label is no longer there. Look at them and try again."
                : explain(failure),
        });
      },
    });
  };
  return (
    <form
      noValidate
      className="grid grid-cols-1 gap-6"
      onSubmit={(event) => {
        event.preventDefault();
        if (!isPending) {
          submit();
        }
      }}
    >
      <LeaveGuard draft={draft} />
      <FormField label="Name" hint="What you sell, such as Customer portal." error={problem.name}>
        {(control) => (
          <Input
            {...control}
            value={text.name}
            readOnly={create.isPending}
            autoComplete="off"
            onChange={({ target }) => {
              setText({ ...text, name: target.value });
            }}
          />
        )}
      </FormField>
      <FormField label="Description" hint="Optional. You can format it with Markdown.">
        {(control) => (
          <Textarea
            {...control}
            value={text.description}
            readOnly={create.isPending}
            className="max-h-96 min-h-24"
            onChange={({ target }) => {
              setText({ ...text, description: target.value });
            }}
          />
        )}
      </FormField>
      <fieldset disabled={isPending} className="flex min-w-0 flex-wrap gap-2">
        <CompanyPicker
          label="Customer"
          isRequired
          current={company}
          onChoose={(id) => {
            setCompanyId(id);
            setContactId(undefined);
          }}
          onCreate={(name) => {
            createCompany.mutate(newCompany({ name }), {
              onSuccess: ({ id }) => {
                setCompanyId(id);
                setContactId(undefined);
              },
            });
          }}
        />
        {stage ? <StagePicker stages={stages} value={stage.id} onChange={setStageId} /> : null}
        <AmountPicker
          label="Once"
          value={chosen.once}
          onChange={(once) => {
            setChosen({ ...chosen, once });
          }}
        />
        <AmountPicker
          label="Monthly"
          value={chosen.monthly}
          onChange={(monthly) => {
            setChosen({ ...chosen, monthly });
          }}
        />
        <DayPicker
          label="Closing"
          value={chosen.closesOn}
          onChange={(closesOn) => {
            setChosen({ ...chosen, closesOn });
          }}
        />
        <OwnerPicker
          value={chosen.ownerId}
          onChange={(ownerId) => {
            setChosen({ ...chosen, ownerId });
          }}
        />
        <ContactPicker
          label="Main contact"
          none="No main contact"
          current={contact}
          companyId={companyId}
          onChange={setContactId}
        />
        <SourcePicker
          value={chosen.source}
          onChange={(source) => {
            setChosen({ ...chosen, source });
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
      {createCompany.error ? <ErrorText>{explain(createCompany.error)}</ErrorText> : null}
      {problem.form ? <ErrorText>{problem.form}</ErrorText> : null}
      <DialogFooter>
        <CancelButton isSaving={create.isPending} />
        <PendingButton icon={Plus} type="submit" pending={create.isPending}>
          Create deal
        </PendingButton>
      </DialogFooter>
    </form>
  );
}
