import type { PlanPeriod, PlanUsage } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import { ChartColumn, Laptop, TriangleAlert } from "lucide-react";
import { parseAsStringLiteral, useQueryState } from "nuqs";
import { LinkButton } from "@/components/common/buttons";
import { EmptyState, Loaded } from "@/components/common/feedback";
import { Figure } from "@/components/common/figure";
import { TableSection } from "@/components/common/table-section";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { planNameOf } from "@/features/chat/model/pauses";
import { ModelIcon } from "@/features/models/parts/model-icon";
import { planUsageQuery } from "@/features/usage/api/queries";
import { PlanChart, PlanDot } from "@/features/usage/components/plan-chart";
import { PlanLimitCards } from "@/features/usage/components/plan-limits";
import {
  amountOf,
  formatShare,
  formatStart,
  formatTokenCount,
  formatUsed,
  missingPrice,
  overviewOf,
  periods,
} from "@/features/usage/model/plan-usage";
import type { PlanMeasure, PlanOverview, Used } from "@/features/usage/model/plan-usage";
import { formatAxis, formatSum } from "@/features/usage/model/spending";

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
        <Choice
          label="Show"
          options={views.map((value) => ({ value, name: viewNames[value] }))}
          value={view}
          onChange={(next) => void setView(next)}
        />
        {view === "limits" ? null : (
          <Choice
            label="Period"
            options={lengths.map((value) => ({ value, name: value }))}
            value={period}
            onChange={(next) => void setPeriod(next)}
          />
        )}
      </div>
      <Loaded query={query}>
        {(usage) =>
          usage.plans.length === 0 && (usage.rows.length === 0 || view === "limits") ? (
            <EmptyState
              icon={Laptop}
              title="No plan is connected"
              body="Connect a computer where Claude Code or Codex uses your own plan."
            >
              <LinkButton icon={Laptop} to={`/w/${workspaceId}/settings/devices`}>
                Your devices
              </LinkButton>
            </EmptyState>
          ) : view === "limits" ? (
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
          )
        }
      </Loaded>
    </>
  );
}

function Choice<Value extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: Array<{ value: Value; name: string }>;
  value: Value;
  onChange: (value: Value) => void;
}) {
  return (
    <ToggleGroup
      variant="outline"
      size="sm"
      spacing={0}
      aria-label={label}
      value={[value]}
      onValueChange={([next]) => {
        const picked = options.find((option) => option.value === next);
        // Pressing the one that is on would leave none.
        if (picked) {
          onChange(picked.value);
        }
      }}
    >
      {options.map(({ value: each, name }) => (
        <ToggleGroupItem key={each} value={each}>
          {name}
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  );
}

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
      <Summary overview={overview} measure={measure} />
      {amountOf(measure, overview.all) > 0 ? (
        <PlanChart overview={overview} measure={measure} isHour={isHour} />
      ) : null}
      <Totals overview={overview} />
      <ModelTable overview={overview} measure={measure} />
      <TimeTable overview={overview} measure={measure} isHour={isHour} />
      <p className="text-sm text-muted-foreground">
        Only work in Runhall counts here. Days and hours are in UTC. A turn that was interrupted can
        be missing a little.
      </p>
    </>
  );
}

function Summary({
  overview: { all, plans },
  measure,
}: {
  overview: PlanOverview;
  measure: PlanMeasure;
}) {
  const missing = measure === "cost" ? missingPrice(all) : null;
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <span className="text-3xl wrap-anywhere">{formatUsed(measure, all)}</span>
        </CardTitle>
        <CardDescription>
          {measure === "cost"
            ? "What it would cost through the API, not what you pay."
            : "Tokens processed"}
          {missing ? <span className="block">{missing}</span> : null}
        </CardDescription>
      </CardHeader>
      <CardContent>
        <ul aria-label="By plan" className="grid gap-4 sm:grid-cols-2">
          {plans.map(({ harness, used }) => (
            <li key={harness} className="grid gap-0.5">
              <span className="flex items-center gap-2">
                <PlanDot harness={harness} />
                {planNameOf(harness)}
                <span className="ml-auto font-medium">{formatUsed(measure, used)}</span>
              </span>
              <span className="text-muted-foreground">
                {[
                  formatShare(amountOf(measure, used), amountOf(measure, all)),
                  measure === "cost" ? formatTokenCount(used.tokens) : formatUsed("cost", used),
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </span>
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  );
}

const count = (tokens: number) => formatAxis("tokens", tokens);

function Totals({
  overview: { all, cached, uncached, written, output, saved },
}: {
  overview: PlanOverview;
}) {
  return (
    <section aria-label="Totals" className="@container">
      <div className="grid gap-4 @md:grid-cols-2 @2xl:grid-cols-3">
        <Figure label="Processed tokens">{count(all.tokens)}</Figure>
        <Figure label="Cached input">{count(cached)}</Figure>
        <Figure
          label="Uncached input"
          note={written > 0 ? `${count(written)} of it went into the cache` : null}
        >
          {count(uncached)}
        </Figure>
        <Figure label="Output">{count(output)}</Figure>
        <Figure label="Cache savings">
          {saved === null ? "No known price" : formatSum("usd", saved)}
        </Figure>
      </div>
    </section>
  );
}

function ModelTable({
  overview: { all, models },
  measure,
}: {
  overview: PlanOverview;
  measure: PlanMeasure;
}) {
  const sorted = models.toSorted(
    (one, other) =>
      amountOf(measure, other.used) - amountOf(measure, one.used) ||
      other.used.tokens - one.used.tokens,
  );
  return (
    <TableSection title="Models">
      <TableHeader>
        <TableRow>
          <TableHead>Name</TableHead>
          <TableHead className="text-right">Cost</TableHead>
          <TableHead className="text-right">Tokens</TableHead>
          <TableHead className="text-right">Share</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {sorted.map(({ harness, model, used }) => (
          <TableRow key={`${harness}/${model}`}>
            <TableCell>
              <span className="flex w-max max-w-40 items-center gap-2 wrap-anywhere whitespace-normal sm:max-w-56">
                <ModelIcon name={model} />
                {model}
              </span>
            </TableCell>
            <Amounts used={used} />
            <TableCell className="text-right">
              <span className="tabular-nums">
                {measure === "cost" && used.tokensWithoutPrice > 0
                  ? null
                  : formatShare(amountOf(measure, used), amountOf(measure, all))}
              </span>
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </TableSection>
  );
}

/** Says all that the bars show. */
function TimeTable({
  overview: { bars, plans },
  measure,
  isHour,
}: {
  overview: PlanOverview;
  measure: PlanMeasure;
  isHour: boolean;
}) {
  return (
    <TableSection
      title={isHour ? "Hours" : "Days"}
      note={isHour ? "Hours without any use are left out." : "Days without any use are left out."}
    >
      <TableHeader>
        <TableRow>
          <TableHead>{isHour ? "Hour" : "Day"}</TableHead>
          {plans.length > 1
            ? plans.map(({ harness }) => (
                <TableHead key={harness} className="text-right whitespace-normal">
                  {planNameOf(harness)}
                </TableHead>
              ))
            : null}
          <TableHead className="text-right">Cost</TableHead>
          <TableHead className="text-right">Tokens</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {bars
          .filter(({ all }) => all.tokens > 0)
          .toReversed()
          .map(({ start, all, plans: each }) => (
            <TableRow key={start}>
              <TableCell className="whitespace-normal">{formatStart(start, isHour)}</TableCell>
              {plans.length > 1
                ? each.map(({ harness, used }) => (
                    <TableCell key={harness} className="text-right whitespace-normal">
                      <span className="tabular-nums">
                        {used.tokens > 0 ? formatUsed(measure, used) : null}
                      </span>
                    </TableCell>
                  ))
                : null}
              <Amounts used={all} />
            </TableRow>
          ))}
      </TableBody>
    </TableSection>
  );
}

function Amounts({ used }: { used: Used }) {
  return (
    <>
      <TableCell className="text-right">
        <span className="whitespace-normal tabular-nums">{formatUsed("cost", used)}</span>
        {missingPrice(used) ? (
          <span className="block text-xs whitespace-normal text-muted-foreground">
            {formatAxis("tokens", used.tokensWithoutPrice)} without a price
          </span>
        ) : null}
      </TableCell>
      <TableCell className="text-right">
        <span className="tabular-nums">{formatUsed("tokens", used)}</span>
      </TableCell>
    </>
  );
}
