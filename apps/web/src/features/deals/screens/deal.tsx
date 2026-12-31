import { endpoints } from "@company/shared";
import type { Deal } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import { MoreHorizontal, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { useNavigate, useParams } from "react-router";
import { CopyLink } from "@/components/common/copy-link";
import { DetailLayout } from "@/components/common/detail-layout";
import { Neighbours } from "@/components/common/neighbours";
import { Screen } from "@/components/common/screen";
import { Shown, useKept } from "@/components/common/shown";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuShortcut,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { MissingCustomer } from "@/features/customers/components/missing-customer";
import { salesPath } from "@/features/customers/model/customers";
import { CloseButtons, Ending } from "@/features/deals/components/closing";
import { DealContacts } from "@/features/deals/components/deal-contacts";
import { TrashDeal } from "@/features/deals/components/deal-menu";
import { DealProperties } from "@/features/deals/components/deal-properties";
import { DealText } from "@/features/deals/components/deal-text";
import { FollowUps } from "@/features/deals/components/follow-ups";
import { NewDealDialog } from "@/features/deals/components/new-deal-dialog";
import { useDealEdit } from "@/features/deals/hooks/use-deal-edit";
import { useDealList } from "@/features/deals/hooks/use-deal-list";
import { dealListName, dealPath, dealStartIn, dealsPath } from "@/features/deals/model/deals";
import { placeAmong } from "@/features/issues/model/issues";
import { WorkLinks } from "@/features/pages/parts/work-links";
import { DealActivity } from "@/features/sales-activity/components/activity";
import { WorkThreads } from "@/features/threads/parts/work-threads";
import { useKeys } from "@/hooks/use-keys";
import { useShell } from "@/hooks/use-shell";
import { call } from "@/lib/api/call";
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
      <DetailLayout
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
