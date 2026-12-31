import type { PlanPeriod, PlanUsage } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import { ChartColumn, Laptop, TriangleAlert } from "lucide-react";
import { parseAsStringLiteral, useQueryState } from "nuqs";
import { LinkButton } from "@/components/common/buttons";
import { EmptyState, Loaded } from "@/components/common/feedback";
import { Segmented } from "@/components/common/segmented";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { planUsageQuery } from "@/features/usage/api/queries";
import { PlanChart } from "@/features/usage/components/plan-chart";
import { PlanLimitCards } from "@/features/usage/components/plan-limits";
import { PlanSummary, PlanTotals } from "@/features/usage/components/plan-summary";
import { PlanModelTable, PlanTimeTable } from "@/features/usage/components/plan-tables";
import { amountOf, overviewOf, periods } from "@/features/usage/model/plan-usage";
import type { PlanMeasure } from "@/features/usage/model/plan-usage";

const views = ["cost", "tokens", "limits"] as const;
type View = (typeof views)[number];
const viewNames: Record<View, string> = { cost: "Cost", tokens: "Tokens", limits: "Limits" };
const lengths = ["24h", "7d", "30d", "90d"] as const satisfies Array<PlanPeriod>;

/** What someone used of their own plans in Runhall, and what is left of them. */
export function PlanUsageView({ workspaceId }: { workspaceId: string }) {
  const [view, setView] = useQueryState("view", parseAsStringLiteral(views).withDefault("cost"));
  const [period, setPeriod] = useQueryState(
    "period",
    parseAsStringLiteral(lengths).withDefault("7d"),
  );
  const query = useQuery(planUsageQuery(workspaceId, period));
  return (
    <>
      <div className="flex flex-wrap gap-2">
        <Segmented
          label="Show"
          options={views.map((value) => ({ value, name: viewNames[value] }))}
          value={view}
          onChange={(next) => void setView(next)}
        />
        {view === "limits" ? null : (
          <Segmented
            label="Period"
            options={lengths.map((value) => ({ value, name: value }))}
            value={period}
            onChange={(next) => void setPeriod(next)}
          />
        )}
      </div>
      <Loaded query={query}>
        {(usage) => {
          if (usage.plans.length === 0 && (usage.rows.length === 0 || view === "limits")) {
            return <NoPlan workspaceId={workspaceId} />;
          }
          return view === "limits" ? (
            <PlanLimitCards
              workspaceId={workspaceId}
              plans={usage.plans}
              now={query.dataUpdatedAt}
            />
          ) : (
            <div
              aria-busy={query.isPlaceholderData}
              className="grid grid-cols-1 gap-6 aria-busy:opacity-60"
            >
              <PlanOverviewParts usage={usage} measure={view} period={period} />
            </div>
          );
        }}
      </Loaded>
    </>
  );
}

const NoPlan = ({ workspaceId }: { workspaceId: string }) => (
  <EmptyState
    icon={Laptop}
    title="No plan is connected"
    body="Connect a computer where Claude Code or Codex uses your own plan."
  >
    <LinkButton icon={Laptop} to={`/w/${workspaceId}/settings/devices`}>
      Your devices
    </LinkButton>
  </EmptyState>
);

function PlanOverviewParts({
  usage,
  measure,
  period,
}: {
  usage: PlanUsage;
  measure: PlanMeasure;
  period: PlanPeriod;
}) {
  const overview = overviewOf(usage);
  if (overview.all.tokens === 0) {
    return (
      <EmptyState
        icon={ChartColumn}
        title="Nothing used yet"
        body={`Your plans did no work in Runhall in ${periods[period]}.`}
      />
    );
  }
  const isHour = usage.starts.length === 24;
  return (
    <>
      {usage.hasPrices ? null : (
        <Alert role="note">
          <TriangleAlert />
          <AlertDescription>
            Runhall could not get the list of prices. It tries again in a few minutes.
          </AlertDescription>
        </Alert>
      )}
      <PlanSummary overview={overview} measure={measure} />
      {amountOf(measure, overview.all) > 0 ? (
        <PlanChart overview={overview} measure={measure} isHour={isHour} />
      ) : null}
      <PlanTotals overview={overview} />
      <PlanModelTable overview={overview} measure={measure} />
      <PlanTimeTable overview={overview} measure={measure} isHour={isHour} />
      <p className="text-sm text-muted-foreground">
        Only work in Runhall counts here. Days and hours are in UTC. A turn that was interrupted can
        be missing a little.
      </p>
    </>
  );
}
