import { formatValue } from "@company/shared";
import type { Project } from "@company/shared";
import { Link } from "react-router";
import { dealPath } from "@/features/deals/model/address";
import { StateIcon } from "@/features/deals/parts/icons";
import { useShell } from "@/hooks/use-shell";

/** What was sold, or may be, that this project is for. */
export function ProjectDeals({ project: { deals } }: { project: Project }) {
  const { workspace } = useShell();
  return deals.length === 0 ? null : (
    <section aria-label="Deals" className="mt-6 grid content-start gap-1 text-sm">
      <h2 className="text-muted-foreground">Deals</h2>
      <ul>
        {deals.map((deal) => (
          <li key={deal.id}>
            <Link
              to={dealPath(workspace.id, deal.id)}
              title={deal.name}
              className="flex min-h-8 min-w-0 flex-wrap items-center gap-x-2 rounded-md py-1 outline-none hover:underline focus-visible:ring-3 focus-visible:ring-ring/50"
            >
              <StateIcon state={deal.state} />
              <span className="min-w-0 flex-1 truncate">{deal.name}</span>
              <span className="w-full pl-6 text-xs text-muted-foreground tabular-nums">
                {formatValue(deal, workspace.currency)}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
