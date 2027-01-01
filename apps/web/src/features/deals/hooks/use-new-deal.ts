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

/** The form of a new deal: what it holds, what it offers, and what sends it. */
export function useNewDeal({ start, pathOf, onClose }: NewDeal) {
  const { workspace } = useShell();
  const navigate = useNavigate();
  const { data: { stages } = { stages: [] } } = useQuery(dealsQuery(workspace.id));
  const { data: labels } = useQuery(labelsQuery(workspace.id));
  const { data: companies } = useQuery(companiesQuery(workspace.id));
  const { data: contacts } = useQuery(contactsQuery(workspace.id));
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
  const company = companies?.find(({ id }) => id === companyId) ?? null;
  const stage = stages.find(({ id }) => id === stageId) ?? stages[0];
  const mainId = contactId === undefined ? company?.mainContact?.id : contactId;
  const contact = contacts?.find(({ id }) => id === mainId) ?? null;
  const isCompanyLoading = companyId !== null && !companies;
  const isContactLoading = typeof mainId === "string" && !contacts;
  const areLabelsLoading = chosen.labelIds.length > 0 && !labels;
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
    company: isCompanyLoading ? { id: companyId, name: "Loading companies…" } : company,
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
    contact: isContactLoading ? { id: mainId, name: "Loading contacts…" } : contact,
    setContactId,
    labels: labels ?? [],
    isPending: create.isPending || createCompany.isPending,
    submit: () => {
      if (createCompany.isPending) {
        return;
      }
      if (!stage || isCompanyLoading || isContactLoading || areLabelsLoading) {
        create.setProblem({
          form: "What you can choose from is still loading. Try again in a moment.",
        });
        return;
      }
      if (!company) {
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
        labelIds: chosen.labelIds.filter((id) => labels?.some((label) => label.id === id)),
      });
    },
  };
}
export type NewDealForm = ReturnType<typeof useNewDeal>;
