import type { DealStage, DealSummary } from "@company/shared";
import {
  ArrowRight,
  Ban,
  Link2,
  RotateCcw,
  SquareArrowOutUpRight,
  Trash2,
  Trophy,
  UserRoundCheck,
} from "lucide-react";
import { useState } from "react";
import { useNavigate } from "react-router";
import { copyPath } from "@/components/common/copy-link";
import { RowMenu } from "@/components/common/row-menu";
import {
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
} from "@/components/ui/dropdown-menu";
import { LostDialog } from "@/features/deals/components/lost-dialog";
import { WonDialog } from "@/features/deals/components/won-dialog";
import { useReopen } from "@/features/deals/hooks/use-closing";
import type { DealEdits } from "@/features/deals/hooks/use-deal-edit";
import { dealPath } from "@/features/deals/model/address";
import { stageOptions } from "@/features/deals/parts/stage-picker";
import { useShell } from "@/hooks/use-shell";
import { TrashDeal } from "./trash-deal.tsx";

/** What can be done with a deal in a list. */
export function DealMenu({
  deal,
  stages,
  path,
  edit,
}: {
  deal: DealSummary;
  stages: Array<DealStage>;
  path: string;
  edit: DealEdits["edit"];
}) {
  const { me, workspace } = useShell();
  const navigate = useNavigate();
  const [open, setOpen] = useState<"won" | "lost" | "trash" | null>(null);
  const { reopen } = useReopen();
  const { id, name, state, stage, owner } = deal;
  const close = () => {
    setOpen(null);
  };
  return (
    <>
      <RowMenu name={name}>
        {state === "open" ? (
          <>
            <DropdownMenuSub>
              <DropdownMenuSubTrigger>
                <ArrowRight />
                Move to stage
              </DropdownMenuSubTrigger>
              <DropdownMenuSubContent>
                <DropdownMenuRadioGroup
                  value={stage.id}
                  onValueChange={(to: string) => {
                    if (to !== stage.id) {
                      void edit(deal, { property: "stage", from: stage.id, to });
                    }
                  }}
                >
                  {stageOptions(stages).map(({ value, label, icon }) => (
                    <DropdownMenuRadioItem key={value} value={value} closeOnClick>
                      {icon}
                      <span className="truncate">{label}</span>
                    </DropdownMenuRadioItem>
                  ))}
                </DropdownMenuRadioGroup>
              </DropdownMenuSubContent>
            </DropdownMenuSub>
            <DropdownMenuItem
              onClick={() => {
                setOpen("won");
              }}
            >
              <Trophy />
              Mark as won
            </DropdownMenuItem>
            <DropdownMenuItem
              onClick={() => {
                setOpen("lost");
              }}
            >
              <Ban />
              Mark as lost
            </DropdownMenuItem>
          </>
        ) : (
          <DropdownMenuItem
            onClick={() => {
              reopen(deal);
            }}
          >
            <RotateCcw />
            Reopen
          </DropdownMenuItem>
        )}
        <DropdownMenuItem
          disabled={owner?.userId === me.user.id}
          onClick={() =>
            void edit(deal, { property: "owner", from: owner?.userId ?? null, to: me.user.id })
          }
        >
          <UserRoundCheck />
          Make me the owner
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem onClick={() => void navigate(path)}>
          <SquareArrowOutUpRight />
          Open
        </DropdownMenuItem>
        <DropdownMenuItem onClick={() => void copyPath(dealPath(workspace.id, id))}>
          <Link2 />
          Copy link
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
      </RowMenu>
      {open === "won" ? <WonDialog deal={deal} onClose={close} /> : null}
      {open === "lost" ? <LostDialog deal={deal} onClose={close} /> : null}
      <TrashDeal deal={deal} isOpen={open === "trash"} onOpenChange={close} />
    </>
  );
}
