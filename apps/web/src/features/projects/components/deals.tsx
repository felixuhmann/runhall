import { formatValue } from "@company/shared";
import type { Project } from "@company/shared";
import { SideSection } from "@/components/common/side-section";
import { TextLink } from "@/components/common/text-link";
import { dealPath } from "@/features/deals/model/address";
import { StateIcon } from "@/features/deals/parts/icons";
import { useShell } from "@/hooks/use-shell";

/** What was sold, or may be, that this project is for. */
export function ProjectDeals({ project: { deals } }: { project: Project }) {
  const { workspace } = useShell();
  return deals.length === 0 ? null : (
    <SideSection label="Deals">
      <ul>
        {deals.map((deal) => (
          <li key={deal.id}>
            <TextLink
              to={dealPath(workspace.id, deal.id)}
              title={deal.name}
              className="flex min-h-8 min-w-0 flex-wrap items-center gap-x-2 py-1"
            >
              <StateIcon state={deal.state} />
              <span className="min-w-0 flex-1 truncate">{deal.name}</span>
              <span className="w-full pl-6 text-xs text-muted-foreground tabular-nums">
                {formatValue(deal, workspace.currency)}
              </span>
            </TextLink>
          </li>
        ))}
      </ul>
    </SideSection>
  );
}
