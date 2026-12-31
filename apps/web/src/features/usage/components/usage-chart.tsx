import type { Budget, UsageReport } from "@company/shared";
import { useState } from "react";
import { Bar, BarChart, CartesianGrid, XAxis, YAxis } from "recharts";
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { ChartContainer, ChartTooltip, ChartTooltipContent } from "@/components/ui/chart";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import {
  costOf,
  formatAxis,
  formatMonth,
  formatShortMonth,
  formatTokens,
  withoutPrice,
} from "@/features/usage/model/spending";

interface MonthBar {
  month: string;
  amount: number;
  texts: Array<string | null>;
}

/** One bar for each month. The table says the same to those who cannot see them. */
export function UsageChart({ months }: Pick<UsageReport, "months">) {
  const [picked, setPicked] = useState<Budget["unit"]>();
  // Without any reported cost its bars would all be empty.
  const shown = picked ?? (months.some(({ usage }) => usage.cost > 0) ? "usd" : "tokens");
  const bars = months.map(({ month, usage }): MonthBar => ({
    month,
    amount: shown === "usd" ? usage.cost : usage.tokensIn + usage.tokensOut,
    texts:
      shown === "usd"
        ? [costOf(usage), withoutPrice(usage)]
        : [
            `${formatTokens(usage.tokensIn)} tokens in`,
            `${formatTokens(usage.tokensOut)} tokens out`,
          ],
  }));
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>Last 12 months</h2>
        </CardTitle>
        <CardDescription>Calendar months in UTC</CardDescription>
        <CardAction>
          <ToggleGroup
            variant="outline"
            size="sm"
            aria-label="Show bars in"
            value={[shown]}
            onValueChange={([next]) => {
              if (next === "usd" || next === "tokens") {
                setPicked(next);
              }
            }}
          >
            <ToggleGroupItem value="usd">Cost</ToggleGroupItem>
            <ToggleGroupItem value="tokens">Tokens</ToggleGroupItem>
          </ToggleGroup>
        </CardAction>
      </CardHeader>
      <CardContent>
        <ChartContainer
          config={{ amount: { color: "var(--chart-2)" } }}
          className="aspect-auto h-56 w-full"
        >
          <BarChart data={bars} aria-label="Usage of the last 12 months">
            <CartesianGrid vertical={false} />
            <XAxis
              dataKey="month"
              tickLine={false}
              axisLine={false}
              tick={{ fill: "var(--muted-foreground)" }}
              interval="equidistantPreserveEnd"
              tickFormatter={formatShortMonth}
            />
            <YAxis
              width="auto"
              tickLine={false}
              axisLine={false}
              tick={{ fill: "var(--muted-foreground)" }}
              tickFormatter={(value: number) => formatAxis(shown, value)}
            />
            <ChartTooltip
              content={
                <ChartTooltipContent
                  labelFormatter={(_, [item]: ReadonlyArray<{ payload?: MonthBar }>) =>
                    item?.payload ? formatMonth(item.payload.month) : null
                  }
                  formatter={(_, __, { payload }: { payload?: MonthBar }) => (
                    <span className="grid gap-1 tabular-nums">
                      {payload?.texts.map((text) => (text ? <span key={text}>{text}</span> : null))}
                    </span>
                  )}
                />
              }
            />
            <Bar dataKey="amount" fill="var(--color-amount)" radius={[4, 4, 0, 0]} />
          </BarChart>
        </ChartContainer>
        <table className="sr-only">
          <caption>Usage of the last 12 months</caption>
          <thead>
            <tr>
              <th scope="col">Month</th>
              <th scope="col">Cost</th>
              <th scope="col">Tokens in</th>
              <th scope="col">Tokens out</th>
            </tr>
          </thead>
          <tbody>
            {months.map(({ month, usage }) => (
              <tr key={month}>
                <th scope="row">{formatMonth(month)}</th>
                <td>{[costOf(usage), withoutPrice(usage)].filter(Boolean).join(", ")}</td>
                <td>{formatTokens(usage.tokensIn)}</td>
                <td>{formatTokens(usage.tokensOut)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </CardContent>
    </Card>
  );
}
