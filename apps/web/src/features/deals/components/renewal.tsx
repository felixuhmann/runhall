import { dealStateName } from "@company/shared";
import type { DealSummary } from "@company/shared";
import { Repeat } from "lucide-react";
import { Link } from "react-router";
import { PendingButton } from "@/components/common/buttons";
import type { useRenewal } from "@/features/deals/hooks/use-closing";
import { useDeals } from "@/features/deals/hooks/use-deal-list";
import { dealPath } from "@/features/deals/model/address";
import { StageIcon, StateIcon } from "@/features/deals/parts/icons";
import { useShell } from "@/hooks/use-shell";

/** The deal that carries this one on, and how far it is. */
export function RenewalLink({
  renewal: { id, name, state, stage },
}: {
  renewal: NonNullable<DealSummary["renewal"]>;
}) {
  const { workspace } = useShell();
  const stages = useDeals().data?.stages ?? [];
  const stageId = stages.find((each) => each.name === stage)?.id ?? "";
  return (
    <Link
      to={dealPath(workspace.id, id)}
      title={name}
      className="flex min-h-7 min-w-0 items-center gap-2 rounded-md outline-none hover:underline focus-visible:ring-3 focus-visible:ring-ring/50"
    >
      {state === "open" ? <StageIcon stages={stages} id={stageId} /> : <StateIcon state={state} />}
      <span className="truncate">{name}</span>
      <span className="shrink-0 text-muted-foreground">
        {state === "open" ? stage : dealStateName[state]}
      </span>
    </Link>
  );
}

export function StartRenewal({
  deal,
  renewal: { start, starting },
}: {
  deal: DealSummary;
  renewal: ReturnType<typeof useRenewal>;
}) {
  return (
    <PendingButton
      icon={Repeat}
      variant="outline"
      size="sm"
      aria-label={`Start renewal of ${deal.name}`}
      pending={starting === deal.id}
      onClick={() => {
        start(deal);
      }}
    >
      Start renewal
    </PendingButton>
  );
}
