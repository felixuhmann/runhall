import { formatMoney, formatMonthOf } from "@company/shared";
import type { SalesReport } from "@company/shared";
import { useNavigate } from "react-router";
import { Bar, BarChart, CartesianGrid, XAxis, YAxis } from "recharts";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ChartContainer, ChartTooltip, ChartTooltipContent } from "@/components/ui/chart";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  daysSoFar,
  formatMonthTick,
  formatMoneyTick,
} from "@/features/sales-reports/model/sales-report";
import { useShell, useToday } from "@/hooks/use-shell";
import type { ReportPart } from "./report-links.tsx";
import { Nothing, countDeals, CountedDeals } from "./report-links.tsx";

type Month = SalesReport["months"][number];
/** One bar for each month. The table says the same, and shows up for whoever gets there by keyboard. */
export function WonByMonth({ report: { months, won }, listOf }: ReportPart) {
  const { currency } = useShell().workspace;
  const today = useToday();
  const navigate = useNavigate();
  const pathOf = ({ closed }: Month) => listOf({ state: ["won"], closed: [closed] });
  const withYear = months.length > 12;
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>Won once, by month</h2>
        </CardTitle>
        <CardDescription>{daysSoFar(months, today)}</CardDescription>
      </CardHeader>
      <CardContent>
        {won.once === 0 ? (
          <Nothing>Nothing was won once in this period.</Nothing>
        ) : (
          <ChartContainer
            config={{ once: { color: "var(--chart-2)" } }}
            className="aspect-auto h-56 w-full"
          >
            <BarChart data={months} aria-label="Won once, by month">
              <CartesianGrid vertical={false} />
              <XAxis
                dataKey="month"
                tickLine={false}
                axisLine={false}
                tick={{ fill: "var(--muted-foreground)" }}
                interval="equidistantPreserveEnd"
                tickFormatter={(month: string) => formatMonthTick(month, withYear)}
              />
              <YAxis
                width="auto"
                tickLine={false}
                axisLine={false}
                tick={{ fill: "var(--muted-foreground)" }}
                tickFormatter={(value: number) => formatMoneyTick(value, currency)}
              />
              <ChartTooltip
                content={
                  <ChartTooltipContent
                    labelFormatter={(_, [item]: ReadonlyArray<{ payload?: Month }>) =>
                      item?.payload ? formatMonthOf(item.payload.month) : null
                    }
                    formatter={(_, __, { payload }: { payload?: Month }) =>
                      payload ? (
                        <span className="grid gap-1 tabular-nums">
                          <span>{formatMoney(payload.once, currency)}</span>
                          <span>{countDeals(payload.deals)}</span>
                        </span>
                      ) : null
                    }
                  />
                }
              />
              <Bar
                dataKey="once"
                fill="var(--color-once)"
                radius={[4, 4, 0, 0]}
                maxBarSize={48}
                className="cursor-pointer"
                onClick={({ payload }: { payload?: Month }) => {
                  if (payload) {
                    void navigate(pathOf(payload));
                  }
                }}
              />
            </BarChart>
          </ChartContainer>
        )}
        <div className="sr-only focus-within:not-sr-only">
          <Table aria-label="Won once, by month">
            <TableHeader>
              <TableRow>
                <TableHead>Month</TableHead>
                <TableHead className="text-right">Won once</TableHead>
                <TableHead className="text-right">Deals</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {months.map((month) => (
                <TableRow key={month.month}>
                  <TableCell>{formatMonthOf(month.month)}</TableCell>
                  <TableCell className="text-right">{formatMoney(month.once, currency)}</TableCell>
                  <TableCell className="text-right">
                    <CountedDeals count={month.deals} to={pathOf(month)} />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </CardContent>
    </Card>
  );
}
