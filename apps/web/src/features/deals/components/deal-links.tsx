import type { Deal } from "@company/shared";
import { changeDeal } from "@/features/deals/api/mutations";
import { useDealEdit } from "@/features/deals/hooks/use-deal-edit";
import { WorkLinks } from "@/features/pages/parts/work-links";
import { useShell } from "@/hooks/use-shell";

export function DealLinks({ deal }: { deal: Deal }) {
  const { workspace } = useShell();
  return (
    <WorkLinks
      name={deal.name}
      links={deal.links}
      edit={useDealEdit(deal)}
      titleEdit={useDealEdit(deal)}
      unlink={(id) => changeDeal(workspace.id, deal.id, { property: "unlink", id })}
    />
  );
}
