import type { DealSummary, KeptView } from "@company/shared";
import { Bookmark, Handshake, Layers, ListFilter, Plus, X } from "lucide-react";
import { useState } from "react";
import { LinkButton } from "@/components/common/buttons";
import { EmptyState, Loaded } from "@/components/common/feedback";
import { Hint } from "@/components/common/hint";
import { Screen } from "@/components/common/screen";
import { ShowMore } from "@/components/common/show-more";
import { Button } from "@/components/ui/button";
import { customerViewName, salesPath } from "@/features/customers/model/address";
import { DealBoard } from "@/features/deals/components/deal-board";
import { DealTable } from "@/features/deals/components/deal-table";
import { DealToolbar } from "@/features/deals/components/deal-toolbar";
import { NewDealDialog } from "@/features/deals/components/new-deal-dialog";
import { useDealEdits } from "@/features/deals/hooks/use-deal-edit";
import { dealsIn, useDealList } from "@/features/deals/hooks/use-deal-list";
import type { DealGroup } from "@/features/deals/hooks/use-deal-list";
import {
  dealListName,
  dealPath,
  dealsPath,
  endedView,
  hasDealFilter,
  withoutDealFilters,
} from "@/features/deals/model/address";
import { dealStartIn } from "@/features/deals/model/start";
import { stateIcon } from "@/features/deals/parts/icons";
import { fieldsInTable } from "@/features/sales-fields/model/fields";
import { dealsTable } from "@/features/sales-import/model/sales-export";
import { ImportButton, ListMenu } from "@/features/sales-import/parts/list-menu";
import { ViewActions } from "@/features/views/parts/view-actions";
import { SaveViewDialog } from "@/features/views/parts/view-dialogs";
import { useDrag } from "@/hooks/use-drag";
import { useFocused } from "@/hooks/use-focused";
import { useKeys } from "@/hooks/use-keys";
import { useShell } from "@/hooks/use-shell";
import { useShown } from "@/hooks/use-shown";

/** A pipeline has few stages, so every column draws its first cards at once. */
const noneFar: ReadonlySet<string> = new Set();

export function DealsScreen() {
  const { me, workspace } = useShell();
  const list = useDealList();
  const {
    query,
    fieldsQuery,
    issuesQuery,
    followUps,
    fields,
    order,
    address,
    isThere,
    savedView,
    isBoard,
    change,
    groups,
    deals,
  } = list;
  const orderField = typeof order === "string" ? null : order;
  const { view } = address;
  const ended = endedView(address);
  const stages = query.data?.stages ?? [];
  const edits = useDealEdits();
  const [adding, setAdding] = useState<{ stageId: string | null } | null>(null);
  const [isFilterOpen, setIsFilterOpen] = useState(false);
  const [saving, setSaving] = useState<KeptView | null>(null);
  const shown = useShown(JSON.stringify(address), isBoard ? 50 : 100, noneFar);
  const { main, move } = useFocused(groups, dealsIn, ({ key }, index) => {
    shown.reveal(key, index);
  });
  const drag = useDrag<DealSummary, DealGroup>({
    placesIn: null,
    canDrop: ({ id }, from, to) => from !== to.key && !edits.running.has(id),
    onDrop: (deal, from, to) => void edits.edit(deal, { property: "stage", from, to: to.key }),
  });
  const pathOf = ({ id }: Pick<DealSummary, "id">) => dealPath(workspace.id, id, address);
  const add = (stageId: string | null = null) => {
    setAdding({ stageId });
  };
  useKeys({
    c: () => {
      add();
    },
    f: () => {
      setIsFilterOpen(true);
    },
    j: () => {
      move(1);
    },
    k: () => {
      move(-1);
    },
    v: () => {
      change({ layout: isBoard ? "table" : "board" });
    },
  });
  const create = (
    <Button
      size="sm"
      aria-keyshortcuts="c"
      onClick={() => {
        add();
      }}
    >
      <Plus aria-hidden data-icon="inline-start" />
      New deal
    </Button>
  );
  const title = dealListName(address, savedView);
  const start = dealStartIn(address, me.user.id);
  return (
    <Screen
      isFilled
      title={title}
      trail={[
        { label: "Sales", to: salesPath(workspace.id) },
        ...(title === customerViewName.deal.all
          ? []
          : [{ label: customerViewName.deal.all, to: dealsPath(workspace.id) }]),
      ]}
      actions={
        <>
          <ListMenu
            kind="deal"
            title={title}
            count={deals.length}
            table={() => dealsTable(deals, fields)}
          />
          <Hint label="New deal" shortcut="C">
            {create}
          </Hint>
        </>
      }
      tools={
        isThere ? (
          <DealToolbar list={list} isFilterOpen={isFilterOpen} onFilterOpen={setIsFilterOpen}>
            <ViewActions
              list={list}
              onSave={() => {
                setSaving(list.keep());
              }}
            />
          </DealToolbar>
        ) : null
      }
    >
      <div className="h-full" {...main}>
        <Loaded query={fieldsQuery}>
          {() => (
            <Loaded query={issuesQuery}>
              {() => (
                <Loaded query={query}>
                  {() =>
                    !isThere ? (
                      <EmptyState
                        icon={Bookmark}
                        title="This view is unavailable"
                        body="Someone may have deleted it. Its deals are still in the other lists."
                      >
                        <LinkButton icon={Handshake} to={dealsPath(workspace.id)}>
                          Open Deals
                        </LinkButton>
                      </EmptyState>
                    ) : deals.length > 0 ? (
                      isBoard ? (
                        <DealBoard
                          groups={groups}
                          stages={stages}
                          field={orderField}
                          followUps={followUps}
                          drag={drag}
                          shown={shown}
                          pathOf={pathOf}
                          onAdd={add}
                          {...edits}
                        />
                      ) : (
                        <div data-scroller className="h-full overflow-y-auto border-t px-4 pb-16">
                          <DealTable
                            deals={deals.slice(0, shown.countIn("table"))}
                            stages={stages}
                            followUps={followUps}
                            fields={fieldsInTable(fields, orderField)}
                            pathOf={pathOf}
                            {...edits}
                          />
                          {deals.length > shown.countIn("table") ? (
                            <ShowMore
                              key={shown.countIn("table")}
                              onMore={() => {
                                shown.more("table");
                              }}
                            />
                          ) : null}
                        </div>
                      )
                    ) : ended && !hasDealFilter({ ...address, state: [] }) ? (
                      <EmptyState
                        icon={stateIcon[ended]}
                        title={
                          view === "all" ? `No ${ended} deals yet` : `You own no ${ended} deal`
                        }
                        body={`Deals that someone marks as ${ended} show up here.`}
                      >
                        <LinkButton icon={Layers} variant="outline" to={dealsPath(workspace.id)}>
                          Open deals
                        </LinkButton>
                      </EmptyState>
                    ) : hasDealFilter(address) ? (
                      <EmptyState
                        icon={ListFilter}
                        title="No deals match these filters"
                        body="Other deals in this list are hidden by them."
                      >
                        <Button
                          variant="outline"
                          onClick={() => {
                            change(withoutDealFilters(address));
                          }}
                        >
                          <X aria-hidden data-icon="inline-start" />
                          Clear filters
                        </Button>
                      </EmptyState>
                    ) : view === "all" ? (
                      <EmptyState
                        icon={Handshake}
                        title="No deals yet"
                        body="A deal is something you may sell to a customer. It moves from stage to stage."
                      >
                        {create}
                        <ImportButton kind="deal" />
                      </EmptyState>
                    ) : (
                      <EmptyState
                        icon={Handshake}
                        title="You own no deal"
                        body="Deals with you as their owner show up here."
                      >
                        <LinkButton icon={Layers} variant="outline" to={dealsPath(workspace.id)}>
                          All deals
                        </LinkButton>
                      </EmptyState>
                    )
                  }
                </Loaded>
              )}
            </Loaded>
          )}
        </Loaded>
      </div>
      {adding && query.data ? (
        <NewDealDialog
          start={{ ...start, stageId: adding.stageId ?? start.stageId }}
          pathOf={pathOf}
          onClose={() => {
            setAdding(null);
          }}
        />
      ) : null}
      {saving ? (
        <SaveViewDialog
          kept={saving}
          onClose={() => {
            setSaving(null);
          }}
        />
      ) : null}
    </Screen>
  );
}
