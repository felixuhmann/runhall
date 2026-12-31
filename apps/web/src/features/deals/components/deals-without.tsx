import { NO_OWNER } from "@company/shared";
import type { DealSummary } from "@company/shared";
import { Plus, TriangleAlert } from "lucide-react";
import { Link } from "react-router";
import { BoardColumn } from "@/components/common/board";
import { Button } from "@/components/ui/button";
import { dealPath } from "@/features/deals/model/deals";
import { formatDay } from "@/features/issues/model/issues";
import { AssigneeIcon } from "@/features/issues/parts/icons";
import { useShell } from "@/hooks/use-shell";

const TITLE = "Open deals without a follow-up";

/** Nobody has planned what to do next on these. They stand behind the follow-ups. */
export function DealsWithout({
  deals,
  isBoard,
  onAdd,
}: {
  deals: Array<DealSummary>;
  isBoard: boolean;
  onAdd: (dealId: string) => void;
}) {
  const header = (
    <>
      <TriangleAlert aria-hidden className="size-4 shrink-0 text-destructive" />
      <h2 title={TITLE} className="min-w-0 truncate font-medium">
        {TITLE}
      </h2>
      <span className="text-muted-foreground tabular-nums">{deals.length}</span>
    </>
  );
  const lines = deals.map((deal) => <DealLine key={deal.id} deal={deal} onAdd={onAdd} />);
  return isBoard ? (
    <BoardColumn
      aria-label={TITLE}
      isOver={false}
      header={
        <div className="flex h-11 shrink-0 items-center gap-2 pr-2 pl-3 text-sm">{header}</div>
      }
    >
      <ul className="divide-y rounded-xl bg-card">{lines}</ul>
    </BoardColumn>
  ) : (
    <section aria-label={TITLE}>
      <div className="flex h-10 items-center gap-3 bg-muted/60 pr-2 pl-4 text-sm">{header}</div>
      <ul className="divide-y">{lines}</ul>
    </section>
  );
}

function DealLine({
  deal: { id, name, company, stage, owner, lastContact },
  onAdd,
}: {
  deal: DealSummary;
  onAdd: (dealId: string) => void;
}) {
  const { workspace } = useShell();
  const about = [
    company.name,
    stage.name,
    lastContact ? `last contact ${formatDay(lastContact.day)}` : "no contact yet",
  ];
  return (
    <li className="@container flex min-h-14 items-center gap-3 py-1.5 pr-4 pl-4 text-sm hover:bg-muted/40">
      <span className="grid min-w-0 flex-1">
        <Link
          to={dealPath(workspace.id, id)}
          title={name}
          className="truncate rounded-md font-medium outline-none hover:underline focus-visible:ring-3 focus-visible:ring-ring/50"
        >
          {name}
        </Link>
        <span className="truncate text-xs text-muted-foreground">{about.join(" · ")}</span>
      </span>
      <Button
        variant="outline"
        size="sm"
        aria-label={`Add follow-up to ${name}`}
        onClick={() => {
          onAdd(id);
        }}
      >
        <Plus aria-hidden data-icon="inline-start" />
        Add<span className="@max-md:hidden"> follow-up</span>
      </Button>
      <span title={owner?.name ?? NO_OWNER}>
        <AssigneeIcon name={owner?.name} />
      </span>
      <span className="sr-only">{owner?.name ?? NO_OWNER}</span>
    </li>
  );
}
