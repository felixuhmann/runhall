import { createDealInput } from "@company/shared";
import type { CreateDealInput, Deal } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useNavigate } from "react-router";
import { toast } from "sonner";
import { useCreateCompany } from "@/features/customers/api/mutations";
import { companiesQuery, contactsQuery } from "@/features/customers/api/queries";
import { newCompany } from "@/features/customers/model/company";
import { useCreateDeal } from "@/features/deals/api/mutations";
import { dealsQuery } from "@/features/deals/api/queries";
import { isDealAsSent, newDeal } from "@/features/deals/model/start";
import { labelsQuery } from "@/features/labels/api/queries";
import { useCreate } from "@/hooks/use-create";
import { useFormDraft } from "@/hooks/use-form-draft";
import { useShell } from "@/hooks/use-shell";
import { explain } from "@/lib/api/explain";
import { codeOf } from "@/lib/api/refusal";

/** What is known already, such as the stage whose column it is added in. */
type Start = Partial<Pick<CreateDealInput, "ownerId" | "source" | "labelIds">> & {
  stageId: string | null;
  companyId: string | null;
};
export interface NewDeal {
  start: Start;
  /** Where the new deal opens. */
  pathOf: (made: Deal) => string;
  onClose: () => void;
}

/** What is chosen, while the list with its name is not here. */
const unnamed = (id: string | null | undefined, list: string, error: Error | null) =>
  id ? { id, name: error ? `The ${list} did not load` : `Loading ${list}…` } : null;

/** The form of a new deal: what it holds, what it offers, and what sends it. */
export function useNewDeal({ start, pathOf, onClose }: NewDeal) {
  const { workspace } = useShell();
  const navigate = useNavigate();
  const { data: { stages } = { stages: [] } } = useQuery(dealsQuery(workspace.id));
  const { data: labels } = useQuery(labelsQuery(workspace.id));
  const { data: companies, error: noCompanies } = useQuery(companiesQuery(workspace.id));
  const { data: contacts, error: noContacts } = useQuery(contactsQuery(workspace.id));
  const [text, setText] = useState({ name: "", description: "" });
  const [chosen, setChosen] = useState(() => newDeal({ ...start, stageId: "", companyId: "" }));
  const [stageId, setStageId] = useState(start.stageId);
  const [companyId, setCompanyId] = useState(start.companyId);
  /** Undefined until someone chooses. Then it is whoever is the main contact of the customer. */
  const [contactId, setContactId] = useState<string | null>();
  const createCompany = useCreateCompany(workspace.id);
  const create = useCreate({
    mutation: useCreateDeal(workspace.id),
    schema: createDealInput,
    what: "deal",
    fieldOf: (key) => (key === "name" ? key : undefined),
    nameOf: ({ name }) => name,
    isAsSent: isDealAsSent,
    onMade: (made) => {
      draft.set(false);
      onClose();
      const path = pathOf(made);
      toast.success(`${made.name} created`, {
        action: { label: "Open", onClick: () => void navigate(path) },
      });
    },
    onRefused: (error) =>
      codeOf(error) === "invalid"
        ? "The customer, the stage, the owner, the contact or a label is no longer there. Look at them and try again."
        : explain(error),
  });
  const written = Object.values(text).join("\n\n");
  const draft = useFormDraft(written.trim() !== "", written, create.isPending);
  // Only the companies have to be here, because they say who the main contact is. The other lists
  // give names, and the server refuses whatever is gone.
  const company = companies?.find(({ id }) => id === companyId) ?? null;
  const stage = stages.find(({ id }) => id === stageId) ?? stages[0];
  const mainId = contactId === undefined ? company?.mainContact?.id : contactId;
  const contact = contacts
    ? contacts.find(({ id }) => id === mainId)
    : unnamed(mainId, "contacts", noContacts);
  const chooseCompany = (id: string | null) => {
    setCompanyId(id);
    setContactId(undefined);
  };
  return {
    create,
    draft,
    text,
    write: (next: Partial<typeof text>) => {
      setText((current) => ({ ...current, ...next }));
    },
    /** What can be left as it is, without what the form asks for by itself. */
    chosen,
    choose: (next: Partial<typeof chosen>) => {
      setChosen((current) => ({ ...current, ...next }));
    },
    stages,
    stage,
    setStageId,
    company: companies ? company : unnamed(companyId, "companies", noCompanies),
    companyId,
    chooseCompany,
    addCompany: (name: string) => {
      createCompany.mutate(
        { id: crypto.randomUUID(), ...newCompany({ name }) },
        {
          onSuccess: ({ id }) => {
            chooseCompany(id);
          },
        },
      );
    },
    companyError: createCompany.error,
    contact: contact ?? null,
    setContactId,
    labels: labels ?? [],
    isPending: create.isPending || createCompany.isPending,
    submit: () => {
      if (createCompany.isPending) {
        return;
      }
      if (!companies && noCompanies) {
        create.setProblem({
          form: "The companies did not load, and a deal needs its customer. Try again in a moment.",
        });
        return;
      }
      if (companyId !== null && (!companies || !stage)) {
        create.setProblem({
          form: "What you can choose from is still loading. Try again in a moment.",
        });
        return;
      }
      if (!company || !stage) {
        create.setProblem({
          ...(text.name.trim() ? null : { name: "Enter a name." }),
          form: "Choose the customer. A deal always has one.",
        });
        return;
      }
      create.send({
        ...chosen,
        ...text,
        stageId: stage.id,
        companyId: company.id,
        contactIds: contact ? [contact.id] : [],
        // Someone can delete a label while this is open.
        labelIds: labels
          ? chosen.labelIds.filter((id) => labels.some((label) => label.id === id))
          : chosen.labelIds,
      });
    },
  };
}
export type NewDealForm = ReturnType<typeof useNewDeal>;
