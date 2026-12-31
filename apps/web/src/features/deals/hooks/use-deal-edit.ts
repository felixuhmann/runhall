import type { ChangeDealInput, Deal, DealSummary } from "@company/shared";
import { useState } from "react";
import { toast } from "sonner";
import { changeDeal, useChangeDeal } from "@/features/deals/api/mutations";
import { dealQuery, newerDeal } from "@/features/deals/api/queries";
import { describeDealRefusal } from "@/features/deals/model/wording";
import { useEdit } from "@/hooks/use-edit";
import { useShell } from "@/hooks/use-shell";

/** Changes the deal on the screen. */
export function useDealEdit(deal: Deal) {
  const { workspace } = useShell();
  return useEdit<Deal, ChangeDealInput>({
    shown: deal,
    query: dealQuery(workspace.id, deal.id),
    save: (input) => changeDeal(workspace.id, deal.id, input),
    describe: (error, input, now) => describeDealRefusal(error, input, now, workspace.currency),
  });
}

/** Changes deals in a list, one after another. A notice says what was refused, and why. */
export function useDealEdits() {
  const { workspace } = useShell();
  const [running, setRunning] = useState<Array<string>>([]);
  const change = useChangeDeal(workspace.id);
  const explain = async (error: unknown, deal: DealSummary, input: ChangeDealInput) => {
    const now = await newerDeal(error, workspace.id, deal.id);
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
