import { createDealInput } from "@company/shared";
import type { CreateDealInput, Deal } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useNavigate } from "react-router";
import { toast } from "sonner";
import { useCreateDeal } from "@/features/deals/api/mutations";
import { dealsQuery } from "@/features/deals/api/queries";
import { useDealCustomer } from "@/features/deals/hooks/use-deal-customer";
import { isDealAsSent, newDeal } from "@/features/deals/model/start";
import { labelsQuery } from "@/features/labels/api/queries";
import { useCreateForm } from "@/hooks/use-create";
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
  const [text, setText] = useState({ name: "", description: "" });
  const [chosen, setChosen] = useState(() => newDeal({ ...start, stageId: "", companyId: "" }));
  const [stageId, setStageId] = useState(start.stageId);
  const customer = useDealCustomer(start.companyId);
  const create = useCreateForm({
    text,
    mutation: useCreateDeal(workspace.id),
    schema: createDealInput,
    what: "deal",
    fieldOf: (key) => (key === "name" ? key : undefined),
    nameOf: ({ name }) => name,
    isAsSent: isDealAsSent,
    onMade: (made) => {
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
  // Of these lists only the companies have to be here. The others give names, and the server refuses
  // whatever is gone.
  const stage = stages.find(({ id }) => id === stageId) ?? stages[0];
  return {
    create,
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
    customer,
    labels: labels ?? [],
    isPending: create.isPending || customer.isAdding,
    submit: () => {
      if (customer.isAdding) {
        return;
      }
      if (customer.isFailed) {
        create.setProblem({
          form: "The companies did not load, and a deal needs its customer. Try again in a moment.",
        });
        return;
      }
      if (customer.companyId !== null && (customer.isLoading || !stage)) {
        create.setProblem({
          form: "What you can choose from is still loading. Try again in a moment.",
        });
        return;
      }
      if (!customer.known || !stage) {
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
        companyId: customer.known.id,
        contactIds: customer.contact ? [customer.contact.id] : [],
        // Someone can delete a label while this is open.
        labelIds: labels
          ? chosen.labelIds.filter((id) => labels.some((label) => label.id === id))
          : chosen.labelIds,
      });
    },
  };
}
export type NewDealForm = ReturnType<typeof useNewDeal>;
