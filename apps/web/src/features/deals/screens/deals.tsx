import type { DealSummary, KeptView } from "@company/shared";
import { Plus } from "lucide-react";
import { useState } from "react";
import { Hint } from "@/components/common/hint";
import { Screen } from "@/components/common/screen";
import { Button } from "@/components/ui/button";
import { customerViewName, salesPath } from "@/features/customers/model/address";
import { DealList } from "@/features/deals/components/deal-list";
import { DealToolbar } from "@/features/deals/components/deal-toolbar";
import { NewDealDialog } from "@/features/deals/components/new-deal-dialog";
import { useDealEdits } from "@/features/deals/hooks/use-deal-edit";
import { dealsIn, useDealList } from "@/features/deals/hooks/use-deal-list";
import { dealListName, dealPath, dealsPath } from "@/features/deals/model/address";
import { dealStartIn } from "@/features/deals/model/start";
import { dealsTable } from "@/features/sales-import/model/sales-export";
import { ListMenu } from "@/features/sales-import/parts/list-menu";
import { ViewActions } from "@/features/views/parts/view-actions";
import { SaveViewDialog } from "@/features/views/parts/view-dialogs";
import { useFocused } from "@/hooks/use-focused";
import { useKeys } from "@/hooks/use-keys";
import { useShell } from "@/hooks/use-shell";
import { useShown } from "@/hooks/use-shown";

/** A pipeline has few stages, so every column draws its first cards at once. */
const noneFar: ReadonlySet<string> = new Set();

const trailTo = (workspaceId: string, title: string) => [
  { label: "Sales", to: salesPath(workspaceId) },
  ...(title === customerViewName.deal.all
    ? []
    : [{ label: customerViewName.deal.all, to: dealsPath(workspaceId) }]),
];

export function DealsScreen() {
  const { me, workspace } = useShell();
  const list = useDealList();
  const { query, fields, address, isThere, savedView, isBoard, change, groups, deals } = list;
  const edits = useDealEdits();
  const [adding, setAdding] = useState<{ stageId: string | null } | null>(null);
  const [isFilterOpen, setIsFilterOpen] = useState(false);
  const [saving, setSaving] = useState<KeptView | null>(null);
  const shown = useShown(JSON.stringify(address), isBoard ? 50 : 100, noneFar);
  const { main, move } = useFocused(groups, dealsIn, ({ key }, index) => {
    shown.reveal(key, index);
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
      trail={trailTo(workspace.id, title)}
      actions={
        <>
          <ListMenu
            kind="deal"
            title={title}
            count={deals.length}
            table={() => dealsTable(deals, fields)}
          />
          <Hint label="New deal" shortcut="c">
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
        <DealList
          list={list}
          edits={edits}
          shown={shown}
          pathOf={pathOf}
          onAdd={add}
          create={create}
        />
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
