import type { Deal } from "@company/shared";
import { MoreHorizontal, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { useLocation, useNavigate } from "react-router";
import { CopyLink } from "@/components/common/copy-link";
import { IconButton } from "@/components/common/icon-button";
import { Neighbours } from "@/components/common/neighbours";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuShortcut,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import type { useDealList } from "@/features/deals/hooks/use-deal-list";
import { dealPath, dealsPath } from "@/features/deals/model/address";
import { dealStartIn } from "@/features/deals/model/start";
import { useKeys } from "@/hooks/use-keys";
import { useShell } from "@/hooks/use-shell";
import type { placeAmong } from "@/lib/place-among";
import { CloseButtons } from "./closing.tsx";
import { NewDealDialog } from "./new-deal-dialog.tsx";
import { TrashDeal } from "./trash-deal.tsx";

export function DealActions({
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
  const { pathname } = useLocation();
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
        <DropdownMenuTrigger render={<IconButton label="More actions" />}>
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
        onDone={() => {
          // Whoever went somewhere else meanwhile stays there.
          if (globalThis.location.pathname === pathname) {
            void navigate(dealsPath(workspace.id, address), { replace: true });
          }
        }}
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
