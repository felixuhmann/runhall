import { endpoints } from "@company/shared";
import type { CloseDealInput, Deal, DealSummary } from "@company/shared";
import { useState } from "react";
import { useNavigate } from "react-router";
import { toast } from "sonner";
import { useDealEdits } from "@/features/deals/hooks/use-deal-edit";
import { dealPath, describeClosingRefusal } from "@/features/deals/model/deals";
import { useShell } from "@/hooks/use-shell";
import { call } from "@/lib/api/call";
import { explain } from "@/lib/api/explain";
import { codeOf } from "@/lib/api/refusal";
import { useChange } from "@/lib/api/use-change";

/**
 * Wins, loses or reopens a deal. `problem` says why that did not work. `onChanged` gets the deal as it
 * is when somebody else changed it meanwhile.
 */
export function useCloseDeal({ id }: Pick<DealSummary, "id">, onChanged?: (now: Deal) => void) {
  const { workspace } = useShell();
  const target = { workspaceId: workspace.id, dealId: id };
  const [problem, setProblem] = useState<string | null>(null);
  const { mutateAsync, isPending } = useChange(workspace.id, (input: CloseDealInput) =>
    call(endpoints.closeDeal, target, input),
  );
  return {
    /** Null when it was refused. */
    close: async (input: CloseDealInput): Promise<Deal | null> => {
      setProblem(null);
      try {
        return await mutateAsync(input);
      } catch (error) {
        const now =
          codeOf(error) === "changed_elsewhere"
            ? await call(endpoints.deal, target, null).catch(() => null)
            : null;
        setProblem(describeClosingRefusal(error, input, now, workspace.currency));
        if (now) {
          onChanged?.(now);
        }
        return null;
      }
    },
    isPending,
    problem,
    setProblem,
  };
}

export function useReopen() {
  const { workspace } = useShell();
  const reopen = useChange(workspace.id, (deal: Pick<DealSummary, "id" | "name">) =>
    call(
      endpoints.closeDeal,
      { workspaceId: workspace.id, dealId: deal.id },
      { to: "open", id: crypto.randomUUID() },
    ),
  );
  return {
    isPending: reopen.isPending,
    reopen: (deal: Pick<DealSummary, "id" | "name">) => {
      reopen.mutate(deal, {
        onSuccess: ({ name, stage }) => {
          toast.success(`${name} is open again, in ${stage.name}.`);
        },
        onError: (error) => {
          toast.error(`${deal.name}: ${explain(error)}`);
        },
      });
    },
  };
}

export function useRenewal() {
  const { workspace } = useShell();
  const navigate = useNavigate();
  const { edit } = useDealEdits();
  const start = useChange(workspace.id, (deal: DealSummary) =>
    call(
      endpoints.startRenewal,
      { workspaceId: workspace.id, dealId: deal.id },
      { id: crypto.randomUUID() },
    ),
  );
  const setWillRenew = (deal: DealSummary, to: boolean) =>
    edit(deal, { property: "willRenew", from: !to, to });
  return {
    /** The deal whose renewal is on its way. */
    starting: start.isPending ? start.variables.id : null,
    start: (deal: DealSummary) => {
      start.mutate(deal, {
        onSuccess: ({ id, name }) => {
          toast.success(`${name} is a new deal in Deals.`, {
            action: { label: "Open", onClick: () => void navigate(dealPath(workspace.id, id)) },
          });
        },
        onError: (error) => {
          toast.error(
            `${deal.name}: ${
              codeOf(error) === "invalid"
                ? "Only a won deal with an end can be renewed."
                : explain(error)
            }`,
          );
        },
      });
    },
    setWillRenew,
  };
}
