import { endpoints } from "@company/shared";
import type { Deal } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import { MoreHorizontal, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { useNavigate, useParams } from "react-router";
import { CopyLink } from "@/components/copy-link";
import { IssueLayout } from "@/components/editor/issue-layout";
import { Neighbours } from "@/components/neighbours";
import { DealActivity } from "@/components/sales/activity";
import { CloseButtons, Ending } from "@/components/sales/closing";
import { DealContacts } from "@/components/sales/deal-contacts";
import { TrashDeal } from "@/components/sales/deal-menu";
import { DealProperties } from "@/components/sales/deal-properties";
import { DealText } from "@/components/sales/deal-text";
import { FollowUps } from "@/components/sales/follow-ups";
import { MissingCustomer } from "@/components/sales/missing-customer";
import { NewDealDialog } from "@/components/sales/new-deal-dialog";
import { Screen } from "@/components/screen";
import { Shown, useKept } from "@/components/shown";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuShortcut,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { WorkLinks } from "@/components/work-links";
import { WorkThreads } from "@/components/work-threads";
import { useDealEdit } from "@/hooks/use-deal-edit";
import { useDealList } from "@/hooks/use-deal-list";
import { useShell } from "@/hooks/use-shell";
import { call } from "@/lib/api";
import { salesPath } from "@/lib/customers";
import { dealListName, dealPath, dealStartIn, dealsPath } from "@/lib/deals";
import { placeAmong } from "@/lib/issues";
import { useKeys } from "@/lib/keys";
import { dealQuery } from "@/lib/queries";

export function DealScreen() {
  const { workspace } = useShell();
  const { dealId = "" } = useParams();
  return (
    <Shown
      missing={<MissingCustomer kind="deal" id={dealId} />}
      query={useKept(useQuery(dealQuery(workspace.id, dealId)))}
    >
      {(deal) => <DealView key={deal.id} deal={deal} />}
    </Shown>
  );
}

function DealView({ deal }: { deal: Deal }) {
  const { workspace } = useShell();
  const { address, savedView, deals } = useDealList();
  return (
    <Screen
      isFilled
      title={deal.name}
      workspace={workspace.name}
      trail={[
        { label: "Sales", to: salesPath(workspace.id) },
        {
          label: dealListName(address, savedView),
          to: dealsPath(workspace.id, address),
        },
      ]}
      actions={
        <Actions
          deal={deal}
          address={address}
          place={placeAmong(
            deals.map(({ id }) => id),
            deal.id,
          )}
        />
      }
    >
      <IssueLayout
        text={
          <>
            <Ending deal={deal} />
            <DealText deal={deal} />
            <FollowUps deal={deal} />
          </>
        }
        properties={
          <>
            <DealProperties deal={deal} />
            <DealContacts deal={deal} />
            <DealLinks deal={deal} />
            <WorkThreads threads={deal.threads} />
          </>
        }
        activity={<DealActivity deal={deal} />}
      />
    </Screen>
  );
}

function DealLinks({ deal }: { deal: Deal }) {
  const { workspace } = useShell();
  return (
    <WorkLinks
      name={deal.name}
      links={deal.links}
      edit={useDealEdit(deal)}
      unlink={(id) =>
        call(
          endpoints.changeDeal,
          { workspaceId: workspace.id, dealId: deal.id },
          { property: "unlink", id },
        )
      }
    />
  );
}

function Actions({
  deal,
  address,
  place,
}: Pick<ReturnType<typeof useDealList>, "address"> & {
  deal: Deal;
  /** In the list it was opened from. */
  place: ReturnType<typeof placeAmong<string>>;
}) {
  const { me, workspace } = useShell();
  const navigate = useNavigate();
  const [open, setOpen] = useState<"new" | "trash" | null>(null);
  const add = () => {
    setOpen("new");
  };
  const close = () => {
    setOpen(null);
  };
  useKeys({ c: add });
  const pathOf = (id: string | undefined) =>
    id === undefined ? undefined : dealPath(workspace.id, id, address);
  return (
    <>
      {place ? (
        <div className="flex items-center gap-2 max-sm:hidden">
          <Neighbours
            what="deal"
            position={place.position}
            count={place.count}
            previous={pathOf(place.previous)}
            next={pathOf(place.next)}
          />
        </div>
      ) : null}
      <CopyLink path={dealPath(workspace.id, deal.id)} />
      <DropdownMenu>
        <DropdownMenuTrigger
          render={<Button variant="ghost" size="icon-sm" aria-label="More actions" />}
        >
          <MoreHorizontal aria-hidden />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="min-w-56">
          <DropdownMenuItem onClick={add}>
            <Plus />
            New deal
            <DropdownMenuShortcut aria-hidden>C</DropdownMenuShortcut>
          </DropdownMenuItem>
          <DropdownMenuItem
            variant="destructive"
            onClick={() => {
              setOpen("trash");
            }}
          >
            <Trash2 />
            Move to Trash
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <CloseButtons deal={deal} />
      <TrashDeal
        deal={deal}
        isOpen={open === "trash"}
        onOpenChange={close}
        onDone={() => void navigate(dealsPath(workspace.id, address), { replace: true })}
      />
      {open === "new" ? (
        <NewDealDialog
          start={dealStartIn(address, me.user.id)}
          pathOf={({ id }) => dealPath(workspace.id, id, address)}
          onClose={close}
        />
      ) : null}
    </>
  );
}
