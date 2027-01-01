import type { Deal } from "@company/shared";
import { useParams } from "react-router";
import { DetailLayout } from "@/components/common/detail-layout";
import { Screen } from "@/components/common/screen";
import { Shown } from "@/components/common/shown";
import { MissingCustomer } from "@/features/customers/components/missing-customer";
import { salesPath } from "@/features/customers/model/address";
import { dealQuery } from "@/features/deals/api/queries";
import { Ending } from "@/features/deals/components/closing";
import { DealActions } from "@/features/deals/components/deal-actions";
import { DealContacts } from "@/features/deals/components/deal-contacts";
import { DealLinks } from "@/features/deals/components/deal-links";
import { DealProperties } from "@/features/deals/components/deal-properties";
import { DealText } from "@/features/deals/components/deal-text";
import { FollowUps } from "@/features/deals/components/follow-ups";
import { useDealList } from "@/features/deals/hooks/use-deal-list";
import { dealListName, dealsPath } from "@/features/deals/model/address";
import { DealActivity } from "@/features/sales-activity/components/activity";
import { WorkThreads } from "@/features/threads/parts/work-threads";
import { useShell } from "@/hooks/use-shell";
import { placeAmong } from "@/lib/place-among";

export function DealScreen() {
  const { workspace } = useShell();
  const { dealId = "" } = useParams();
  return (
    <Shown
      missing={<MissingCustomer kind="deal" id={dealId} />}
      query={dealQuery(workspace.id, dealId)}
    >
      {(deal) => <DealView key={deal.id} deal={deal} />}
    </Shown>
  );
}

function DealView({ deal }: { deal: Deal }) {
  const { workspace } = useShell();
  const { address, savedView, deals } = useDealList();
  return (
    <Screen
      isFilled
      title={deal.name}
      trail={[
        { label: "Sales", to: salesPath(workspace.id) },
        {
          label: dealListName(address, savedView),
          to: dealsPath(workspace.id, address),
        },
      ]}
      actions={
        <DealActions
          deal={deal}
          address={address}
          place={placeAmong(
            deals.map(({ id }) => id),
            deal.id,
          )}
        />
      }
    >
      <DetailLayout
        text={
          <>
            <Ending deal={deal} />
            <DealText deal={deal} />
            <FollowUps deal={deal} />
          </>
        }
        properties={
          <>
            <DealProperties deal={deal} />
            <DealContacts deal={deal} />
            <DealLinks deal={deal} />
            <WorkThreads threads={deal.threads} />
          </>
        }
        activity={<DealActivity deal={deal} />}
      />
    </Screen>
  );
}
