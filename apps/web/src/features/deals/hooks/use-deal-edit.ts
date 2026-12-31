import { endpoints } from "@company/shared";
import type { ChangeDealInput, Deal, DealSummary } from "@company/shared";
import { useState } from "react";
import { toast } from "sonner";
import { dealQuery } from "@/features/deals/api/queries";
import { describeDealRefusal } from "@/features/deals/model/deals";
import { useEdit } from "@/hooks/use-edit";
import { useShell } from "@/hooks/use-shell";
import { call } from "@/lib/api/call";
import { codeOf } from "@/lib/api/refusal";
import { useChange } from "@/lib/api/use-change";

/** Changes the deal on the screen. */
export function useDealEdit(deal: Deal) {
  const { workspace } = useShell();
  return useEdit<Deal, ChangeDealInput>({
    shown: deal,
    query: dealQuery(workspace.id, deal.id),
    save: (input) =>
      call(endpoints.changeDeal, { workspaceId: workspace.id, dealId: deal.id }, input),
    describe: (error, input, now) => describeDealRefusal(error, input, now, workspace.currency),
  });
}

/** Changes deals in a list, one after another. A notice says what was refused, and why. */
export function useDealEdits() {
  const { workspace } = useShell();
  const [running, setRunning] = useState<Array<string>>([]);
  const target = ({ id }: DealSummary) => ({ workspaceId: workspace.id, dealId: id });
  const change = useChange(
    workspace.id,
    ({ deal, input }: { deal: DealSummary; input: ChangeDealInput }) =>
      call(endpoints.changeDeal, target(deal), input),
    `edits of deals in ${workspace.id}`,
  );
  const explain = async (error: unknown, deal: DealSummary, input: ChangeDealInput) => {
    const now =
      codeOf(error) === "changed_elsewhere"
        ? await call(endpoints.deal, target(deal), null).catch(() => null)
        : null;
    return describeDealRefusal(error, input, now ?? { activity: [] }, workspace.currency);
  };
  return {
    /** On their way to the server. */
    running: new Set(running),
    /** Says what went wrong, and gives whether it was saved. */
    edit: async (deal: DealSummary, input: ChangeDealInput) => {
      setRunning((ids) => [...ids, deal.id]);
      try {
        await change.mutateAsync({ deal, input });
        return true;
      } catch (error) {
        toast.error(`${deal.name}: ${await explain(error, deal, input)}`, {
          duration: Infinity,
          closeButton: true,
        });
        return false;
      } finally {
        setRunning((ids) => ids.toSpliced(ids.indexOf(deal.id), 1));
      }
    },
  };
}
export type DealEdits = ReturnType<typeof useDealEdits>;
