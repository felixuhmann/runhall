import { dealOrder, dealsByStage, dealsInOrder } from "@company/shared";
import type { DealStage, DealSummary } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { dealsQuery } from "@/features/deals/api/queries";
import { useFollowUps } from "@/features/deals/hooks/use-follow-ups";
import { dealFiltersOf, isBoardOf } from "@/features/deals/model/address";
import { lookerAt } from "@/features/people/model/looker";
import { useFields } from "@/features/sales-fields/parts/use-fields";
import { workspaceQuery } from "@/features/workspace/api/queries";
import { useShell } from "@/hooks/use-shell";
import { useDealAddress } from "./use-deal-address.ts";

/** A column of the board, or the whole table. */
export interface DealGroup {
  key: string;
  /** Null in the table. */
  stage: DealStage | null;
  deals: Array<DealSummary>;
}
export const dealsIn = ({ deals }: DealGroup) => deals;

/** All deals. Their currency stands with the workspace, so both are asked for again and again. */
export function useDeals() {
  const { workspace } = useShell();
  useQuery({ ...workspaceQuery(workspace.id), refetchInterval: 5000 });
  return useQuery(dealsQuery(workspace.id));
}

/** The deals that the address names, for their own screen and for a deal that was opened from it. */
export function useDealList() {
  const { me, workspace } = useShell();
  const query = useDeals();
  const opened = useDealAddress(query.data?.views);
  const { address, isThere } = opened;
  const isBoard = isBoardOf(address);
  const { query: fieldsQuery, fields } = useFields("deal");
  const { query: issuesQuery, followUps } = useFollowUps();
  // A field can be deleted while an address still names it.
  const order =
    fields.find(({ id }) => id === address.order) ??
    dealOrder.safeParse(address.order).data ??
    "closes";
  const { data, dataUpdatedAt } = query;
  const { me: userId, today } = lookerAt(me, workspace, dataUpdatedAt);
  const groups = useMemo((): Array<DealGroup> => {
    if (!data || !isThere) {
      return [];
    }
    const filters = dealFiltersOf(address);
    const deals = dealsInOrder(data.deals, filters, order, { me: userId, today, followUps });
    return isBoard
      ? dealsByStage(deals, data.stages, filters).map((column) => ({
          key: column.stage.id,
          ...column,
        }))
      : [{ key: "table", stage: null, deals }];
  }, [data, isThere, address, isBoard, order, userId, today, followUps]);
  return {
    ...opened,
    query,
    fieldsQuery,
    issuesQuery,
    followUps,
    fields,
    order,
    isBoard,
    change: (next: Partial<typeof address>) => {
      opened.change(
        next.layout === "board" ? { ...next, state: [], closed: [], lostReason: [] } : next,
      );
    },
    groups,
    /** As they are seen, column by column. */
    deals: useMemo(() => groups.flatMap(dealsIn), [groups]),
  };
}
export type ShownDeals = ReturnType<typeof useDealList>;
