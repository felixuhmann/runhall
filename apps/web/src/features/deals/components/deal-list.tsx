import type { DealSummary } from "@company/shared";
import type { ReactNode } from "react";
import { Loaded } from "@/components/common/feedback";
import { ListBody } from "@/components/common/list-body";
import { ShowMore } from "@/components/common/show-more";
import type { DealEdits } from "@/features/deals/hooks/use-deal-edit";
import type { DealGroup, ShownDeals } from "@/features/deals/hooks/use-deal-list";
import { fieldsInTable } from "@/features/sales-fields/model/fields";
import { useDrag } from "@/hooks/use-drag";
import type { Shown } from "@/hooks/use-shown";
import { DealBoard } from "./deal-board.tsx";
import { DealTable } from "./deal-table.tsx";
import { NoDeals, NoView } from "./no-deals.tsx";

/** The deals of a list as a table or a board, or why there are none. */
export function DealList({
  list,
  edits,
  shown,
  pathOf,
  onAdd,
  create,
}: {
  list: ShownDeals;
  edits: DealEdits;
  shown: Shown;
  pathOf: (deal: Pick<DealSummary, "id">) => string;
  onAdd: (stageId: string) => void;
  /** The button that adds a deal. */
  create: ReactNode;
}) {
  const { query, fieldsQuery, issuesQuery, followUps, fields, order, isThere, isBoard } = list;
  const { deals, groups } = list;
  const orderField = typeof order === "string" ? null : order;
  const stages = query.data?.stages ?? [];
  const drag = useDrag<DealSummary, DealGroup>({
    placesIn: null,
    canDrop: ({ id }, from, to) => from !== to.key && !edits.running.has(id),
    onDrop: (deal, from, to) => void edits.edit(deal, { property: "stage", from, to: to.key }),
  });
  const drawn = () => {
    if (!isThere) {
      return <NoView />;
    }
    if (deals.length === 0) {
      return <NoDeals list={list} create={create} />;
    }
    if (isBoard) {
      return (
        <DealBoard
          groups={groups}
          stages={stages}
          field={orderField}
          followUps={followUps}
          drag={drag}
          shown={shown}
          pathOf={pathOf}
          onAdd={onAdd}
          {...edits}
        />
      );
    }
    const count = shown.countIn("table");
    return (
      <ListBody>
        <DealTable
          deals={deals.slice(0, count)}
          stages={stages}
          followUps={followUps}
          fields={fieldsInTable(fields, orderField)}
          pathOf={pathOf}
          {...edits}
        />
        {deals.length > count ? (
          <ShowMore
            key={count}
            onMore={() => {
              shown.more("table");
            }}
          />
        ) : null}
      </ListBody>
    );
  };
  return (
    <Loaded query={fieldsQuery}>
      {() => <Loaded query={issuesQuery}>{() => <Loaded query={query}>{drawn}</Loaded>}</Loaded>}
    </Loaded>
  );
}
