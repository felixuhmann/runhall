import { dealStateName, lostReasonName } from "@company/shared";
import type { Deal } from "@company/shared";
import { Ban, RotateCcw, Trophy } from "lucide-react";
import { useState } from "react";
import { PendingButton } from "@/components/common/buttons";
import { Button } from "@/components/ui/button";
import { LostDialog } from "@/features/deals/components/lost-dialog";
import { WonDialog } from "@/features/deals/components/won-dialog";
import { useReopen } from "@/features/deals/hooks/use-closing";
import { StateIcon } from "@/features/deals/parts/icons";
import { formatDay } from "@/lib/format/time";

/** What ends a deal, and what opens it again. */
export function CloseButtons({ deal }: { deal: Deal }) {
  const [open, setOpen] = useState<"won" | "lost" | null>(null);
  const { reopen, isPending } = useReopen();
  const close = () => {
    setOpen(null);
  };
  return (
    <>
      {deal.state === "open" ? (
        <>
          <Button
            variant="outline"
            size="sm"
            title="Lost"
            onClick={() => {
              setOpen("lost");
            }}
          >
            <Ban aria-hidden data-icon="inline-start" />
            <span className="max-sm:sr-only">Lost</span>
          </Button>
          <Button
            variant="outline"
            size="sm"
            title="Won"
            onClick={() => {
              setOpen("won");
            }}
          >
            <Trophy aria-hidden data-icon="inline-start" />
            <span className="max-sm:sr-only">Won</span>
          </Button>
        </>
      ) : (
        <PendingButton
          icon={RotateCcw}
          variant="outline"
          size="sm"
          pending={isPending}
          onClick={() => {
            reopen(deal);
          }}
        >
          Reopen
        </PendingButton>
      )}
      {open === "won" ? <WonDialog deal={deal} onClose={close} /> : null}
      {open === "lost" ? <LostDialog deal={deal} onClose={close} /> : null}
    </>
  );
}

/** How a deal ended, above its name. */
export function Ending({ deal: { state, closedOn, lostReason, lostNote } }: { deal: Deal }) {
  if (closedOn === null) {
    return null;
  }
  const words = [
    `${dealStateName[state]} on ${formatDay(closedOn, true)}`,
    ...(lostReason ? [lostReasonName[lostReason]] : []),
    ...(lostNote ? [lostNote] : []),
  ];
  return (
    <p className="flex items-start gap-2 text-sm text-muted-foreground">
      <span className="mt-0.5">
        <StateIcon state={state} />
      </span>
      <span className="min-w-0 wrap-anywhere">{words.join(" · ")}</span>
    </p>
  );
}
