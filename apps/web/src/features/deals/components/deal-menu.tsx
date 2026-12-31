import { TRASH_DAYS, endpoints } from "@company/shared";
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
import { toast } from "sonner";
import { Confirm } from "@/components/common/confirm";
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
import { stageOptions } from "@/features/customers/parts/pickers";
import { LostDialog } from "@/features/deals/components/lost-dialog";
import { WonDialog } from "@/features/deals/components/won-dialog";
import { useReopen } from "@/features/deals/hooks/use-closing";
import type { DealEdits } from "@/features/deals/hooks/use-deal-edit";
import { dealPath } from "@/features/deals/model/deals";
import { useShell } from "@/hooks/use-shell";
import { call } from "@/lib/api/call";
import { useChange } from "@/lib/api/use-change";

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

export function TrashDeal({
  deal: { id, name },
  isOpen,
  onOpenChange,
  onDone,
}: {
  deal: Pick<DealSummary, "id" | "name">;
  isOpen: boolean;
  onOpenChange: (isOpen: boolean) => void;
  onDone?: () => void;
}) {
  const { workspace } = useShell();
  const trash = useChange(workspace.id, () =>
    call(endpoints.trashDeal, { workspaceId: workspace.id, dealId: id }, null),
  );
  return (
    <Confirm
      isOpen={isOpen}
      onOpenChange={onOpenChange}
      icon={Trash2}
      title={`Move ${name} to Trash?`}
      body={`It leaves every list right away. Its follow-ups stay, without this deal until it is restored. You can restore the deal for ${TRASH_DAYS} days.`}
      action="Move to Trash"
      mutation={trash}
      onDone={() => {
        toast.success(`${name} is in Trash.`);
        onDone?.();
      }}
    />
  );
}
