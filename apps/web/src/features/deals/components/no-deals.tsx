import { Bookmark, Handshake, Layers, ListFilter, X } from "lucide-react";
import type { ReactNode } from "react";
import { LinkButton } from "@/components/common/buttons";
import { EmptyState } from "@/components/common/feedback";
import { Button } from "@/components/ui/button";
import type { ShownDeals } from "@/features/deals/hooks/use-deal-list";
import {
  dealsPath,
  endedView,
  hasDealFilter,
  withoutDealFilters,
} from "@/features/deals/model/address";
import { stateIcon } from "@/features/deals/parts/icons";
import { ImportButton } from "@/features/sales-import/parts/list-menu";
import { useShell } from "@/hooks/use-shell";

export function NoView() {
  const { workspace } = useShell();
  return (
    <EmptyState
      icon={Bookmark}
      title="This view is unavailable"
      body="Someone may have deleted it. Its deals are still in the other lists."
    >
      <LinkButton icon={Handshake} to={dealsPath(workspace.id)}>
        Open Deals
      </LinkButton>
    </EmptyState>
  );
}

/** Why a list has no deals. `create` adds the first one. */
export function NoDeals({
  list: { address, change },
  create,
}: {
  list: Pick<ShownDeals, "address" | "change">;
  create: ReactNode;
}) {
  const { workspace } = useShell();
  const isAll = address.view === "all";
  const ended = endedView(address);
  if (ended && !hasDealFilter({ ...address, state: [] })) {
    return (
      <EmptyState
        icon={stateIcon[ended]}
        title={isAll ? `No ${ended} deals yet` : `You own no ${ended} deal`}
        body={`Deals that someone marks as ${ended} show up here.`}
      >
        <LinkButton icon={Layers} variant="outline" to={dealsPath(workspace.id)}>
          Open deals
        </LinkButton>
      </EmptyState>
    );
  }
  if (hasDealFilter(address)) {
    return (
      <EmptyState
        icon={ListFilter}
        title="No deals match these filters"
        body="Other deals in this list are hidden by them."
      >
        <Button
          variant="outline"
          onClick={() => {
            change(withoutDealFilters(address));
          }}
        >
          <X aria-hidden data-icon="inline-start" />
          Clear filters
        </Button>
      </EmptyState>
    );
  }
  return isAll ? (
    <EmptyState
      icon={Handshake}
      title="No deals yet"
      body="A deal is something you may sell to a customer. It moves from stage to stage."
    >
      {create}
      <ImportButton kind="deal" />
    </EmptyState>
  ) : (
    <EmptyState
      icon={Handshake}
      title="You own no deal"
      body="Deals with you as their owner show up here."
    >
      <LinkButton icon={Layers} variant="outline" to={dealsPath(workspace.id)}>
        All deals
      </LinkButton>
    </EmptyState>
  );
}
