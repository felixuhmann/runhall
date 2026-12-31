import { dealStateName, lostReasonName } from "@company/shared";
import type { Deal } from "@company/shared";
import { Ban, RotateCcw, Trophy, Undo2 } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router";
import { PendingButton } from "@/components/common/buttons";
import { Fact } from "@/components/common/property-row";
import { Button } from "@/components/ui/button";
import { LostDialog } from "@/features/deals/components/lost-dialog";
import { RenewalLink, StartRenewal } from "@/features/deals/components/renewal";
import { WonDialog } from "@/features/deals/components/won-dialog";
import { useRenewal, useReopen } from "@/features/deals/hooks/use-closing";
import { dealPath } from "@/features/deals/model/deals";
import { StateIcon } from "@/features/deals/parts/icons";
import { formatDay } from "@/features/issues/model/issues";
import { useShell } from "@/hooks/use-shell";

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

/** The deal before this one, and the one that carries it on. */
export function Renewals({ deal }: { deal: Deal }) {
  const { workspace } = useShell();
  const renewing = useRenewal();
  const { state, endsOn, renews, renewal, willRenew } = deal;
  return (
    <>
      {renews ? (
        <Fact label="Renews">
          <Link
            to={dealPath(workspace.id, renews.id)}
            title={renews.name}
            className="min-w-0 truncate rounded-md px-2.5 leading-7 outline-none hover:underline focus-visible:ring-3 focus-visible:ring-ring/50"
          >
            {renews.name}
          </Link>
        </Fact>
      ) : null}
      {renewal ? (
        <Fact label="Renewal">
          <span className="min-w-0 px-2.5">
            <RenewalLink renewal={renewal} />
          </span>
        </Fact>
      ) : state === "won" && endsOn !== null ? (
        <Fact label="Renewal">
          {willRenew ? (
            <span className="grid min-w-0 justify-items-start gap-1 px-2.5">
              <StartRenewal deal={deal} renewal={renewing} />
              <Button
                variant="ghost"
                size="sm"
                className="-ml-2.5"
                onClick={() => void renewing.setWillRenew(deal, false)}
              >
                <Ban aria-hidden data-icon="inline-start" />
                Will not be renewed
              </Button>
            </span>
          ) : (
            <span className="grid min-w-0 justify-items-start gap-1 px-2.5">
              <span className="leading-7">Will not be renewed</span>
              <Button
                variant="ghost"
                size="sm"
                className="-ml-2.5"
                onClick={() => void renewing.setWillRenew(deal, true)}
              >
                <Undo2 aria-hidden data-icon="inline-start" />
                Expect it again
              </Button>
            </span>
          )}
        </Fact>
      ) : null}
    </>
  );
}
