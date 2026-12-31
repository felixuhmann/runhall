import type { HarnessName } from "@company/shared";
import { Bar, BarChart, BarStack, CartesianGrid, XAxis, YAxis } from "recharts";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  ChartContainer,
  ChartLegend,
  ChartLegendContent,
  ChartTooltip,
  ChartTooltipContent,
} from "@/components/ui/chart";
import type { ChartConfig } from "@/components/ui/chart";
import { planNameOf } from "@/features/chat/model/pauses";
import { amountOf, formatBar, formatStart, formatUsed } from "@/features/usage/model/plan-usage";
import type { PlanMeasure, PlanOverview } from "@/features/usage/model/plan-usage";
import { formatAxis } from "@/features/usage/model/spending";
import { cn } from "@/lib/utils";

/** The two that stand farthest apart and off the background in each theme. */
const FAR = { light: "var(--chart-5)", dark: "var(--chart-1)" };
const config = {
  claude: { label: planNameOf("claude"), color: "var(--chart-2)" },
  codex: { label: planNameOf("codex"), theme: FAR },
  scripted: { label: planNameOf("scripted"), theme: FAR },
} satisfies ChartConfig;

/** The color of a plan in the chart, beside its name. */
export function PlanDot({ harness }: { harness: HarnessName }) {
  return (
    <span
      aria-hidden
      className={cn(
        "size-2 shrink-0 rounded-full",
        harness === "claude" ? "bg-chart-2" : "bg-chart-5 dark:bg-chart-1",
      )}
    />
  );
}

/** One bar for each day or hour, with a part for each plan. The table below says the same in words. */
export function PlanChart({
  overview: { bars, plans },
  measure,
  isHour,
}: {
  overview: PlanOverview;
  measure: PlanMeasure;
  isHour: boolean;
}) {
  const unit = measure === "cost" ? "usd" : "tokens";
  const title = `${isHour ? "Hourly" : "Daily"} ${measure}`;
  const data = bars.map(({ start, all, plans: each }) => ({
    start,
    all,
    plans: each.filter(({ used }) => used.tokens > 0),
    ...Object.fromEntries(each.map(({ harness, used }) => [harness, amountOf(measure, used)])),
  }));
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>{title}</h2>
        </CardTitle>
      </CardHeader>
      <CardContent>
        <ChartContainer config={config} className="aspect-auto h-56 w-full">
          <BarChart data={data} aria-label={title}>
            <CartesianGrid vertical={false} />
            <XAxis
              dataKey="start"
              tickLine={false}
              axisLine={false}
              tick={{ fill: "var(--muted-foreground)" }}
              interval="preserveStartEnd"
              minTickGap={24}
              tickFormatter={(start: string) => formatBar(start, isHour)}
            />
            <YAxis
              width="auto"
              tickLine={false}
              axisLine={false}
              tick={{ fill: "var(--muted-foreground)" }}
              tickFormatter={(value: number) => formatAxis(unit, value)}
            />
            <ChartTooltip
              content={
                <ChartTooltipContent
                  labelFormatter={(_, [item]: ReadonlyArray<{ payload?: (typeof data)[number] }>) =>
                    item?.payload
                      ? `${formatStart(item.payload.start, isHour)} · ${formatUsed(measure, item.payload.all)}`
                      : null
                  }
                  formatter={(_, name, { payload }: { payload?: (typeof data)[number] }) => {
                    const its = payload?.plans.find(({ harness }) => harness === name);
                    return its ? (
                      <>
                        <PlanDot harness={its.harness} />
                        <span className="text-muted-foreground">{planNameOf(its.harness)}</span>
                        <span className="ml-auto font-medium tabular-nums">
                          {formatUsed(measure, its.used)}
                        </span>
                      </>
                    ) : null;
                  }}
                />
              }
            />
            {plans.length > 1 ? <ChartLegend content={<ChartLegendContent />} /> : null}
            <BarStack radius={[4, 4, 0, 0]}>
              {plans.map(({ harness }) => (
                <Bar
                  key={harness}
                  dataKey={harness}
                  fill={`var(--color-${harness})`}
                  maxBarSize={24}
                  // Keeps the parts of a bar apart, where bars are wide enough for it.
                  stroke="var(--card)"
                  strokeWidth={bars.length > 30 ? 0 : 1}
                />
              ))}
            </BarStack>
          </BarChart>
        </ChartContainer>
      </CardContent>
    </Card>
  );
}
