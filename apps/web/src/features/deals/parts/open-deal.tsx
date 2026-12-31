import type { CustomerName } from "@company/shared";
import { OpenLink } from "@/components/common/open-link";
import { dealPath } from "@/features/deals/model/address";
import { useShell } from "@/hooks/use-shell";

export function OpenDeal({ deal: { id, name } }: { deal: CustomerName }) {
  const { workspace } = useShell();
  return <OpenLink name={name} to={dealPath(workspace.id, id)} />;
}
