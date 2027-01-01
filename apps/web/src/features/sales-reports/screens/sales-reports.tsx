import { salesReport } from "@company/shared";
import { ChartColumn, Handshake } from "lucide-react";
import { LinkButton } from "@/components/common/buttons";
import { EmptyState, Loaded } from "@/components/common/feedback";
import { Screen } from "@/components/common/screen";
import { salesPath } from "@/features/customers/model/address";
import { useDeals } from "@/features/deals/hooks/use-deal-list";
import { dealsPath } from "@/features/deals/model/address";
import type { DealAddress } from "@/features/deals/model/address";
import { ExportReport } from "@/features/sales-reports/components/export-report";
import { OwnerSelect } from "@/features/sales-reports/components/owner-select";
import { PeriodSelect } from "@/features/sales-reports/components/period-select";
import { ReportFigures } from "@/features/sales-reports/components/report-figures";
import {
  LostByReason,
  OpenByMonth,
  WonBySource,
} from "@/features/sales-reports/components/report-lists";
import { WonByMonth } from "@/features/sales-reports/components/won-by-month";
import { useReportAddress } from "@/features/sales-reports/hooks/use-report-address";
import { useShell, useToday } from "@/hooks/use-shell";

/** What was won and lost in a period, and what is open now. */
export function SalesReportsScreen() {
  const { me, workspace } = useShell();
  const today = useToday();
  const query = useDeals();
  const [{ period, owner: whose }, setAddress] = useReportAddress();
  const deals = query.data?.deals ?? [];
  const owner = whose === null ? [] : [whose];
  const report = salesReport(deals, { period, owner }, { me: me.user.id, today });
  const part = {
    report,
    listOf: (shown: Partial<DealAddress>) =>
      dealsPath(workspace.id, { closed: [period], owner, ...shown }),
  };
  return (
    <Screen
      isFilled
      title="Reports"
      trail={[{ label: "Sales", to: salesPath(workspace.id) }]}
      actions={
        deals.length > 0 ? <ExportReport report={report} deals={deals} owner={whose} /> : null
      }
      tools={
        deals.length > 0 ? (
          <div className="flex flex-wrap items-center gap-2 px-4 pb-3">
            <PeriodSelect period={period} onChange={(next) => void setAddress({ period: next })} />
            <OwnerSelect
              deals={deals}
              owner={whose}
              onChange={(next) => void setAddress({ owner: next })}
            />
          </div>
        ) : null
      }
    >
      <Loaded query={query}>
        {() =>
          deals.length === 0 ? (
            <EmptyState
              icon={ChartColumn}
              title="Nothing to count yet"
              body="Here you see what you win and lose, and why, once there are deals."
            >
              <LinkButton icon={Handshake} variant="outline" to={dealsPath(workspace.id)}>
                Deals
              </LinkButton>
            </EmptyState>
          ) : (
            <div className="@container h-full overflow-y-auto border-t">
              <div className="mx-auto grid max-w-7xl grid-cols-1 gap-4 px-4 pt-4 pb-16">
                <ReportFigures {...part} />
                <div className="grid grid-cols-1 gap-4 @4xl:grid-cols-5">
                  <div className="grid grid-cols-1 @4xl:col-span-3">
                    <WonByMonth {...part} />
                  </div>
                  <div className="grid grid-cols-1 @4xl:col-span-2">
                    <OpenByMonth {...part} />
                  </div>
                </div>
                <div className="grid grid-cols-1 gap-4 @4xl:grid-cols-2">
                  <WonBySource {...part} />
                  <LostByReason {...part} />
                </div>
              </div>
            </div>
          )
        }
      </Loaded>
    </Screen>
  );
}
