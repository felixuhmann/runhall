import {
  closesInWords,
  dealSourceName,
  firstYear,
  formatMoney,
  formatMonthOf,
  formatValue,
  lostReasonName,
} from "@company/shared";
import type { SalesReport } from "@company/shared";
import { useId } from "react";
import type { ReactNode } from "react";
import { Link, useNavigate } from "react-router";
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
import { countRecords } from "@/features/customers/model/customers";
import type { DealAddress } from "@/features/deals/model/deals";
import {
  daysSoFar,
  formatMonthTick,
  formatMoneyTick,
} from "@/features/sales-reports/model/sales-report";
import { Figure } from "@/features/usage/components/usage-report";
import { useShell, useToday } from "@/hooks/use-shell";

const countDeals = (count: number) => countRecords("deal", count);
interface Part {
  report: SalesReport;
  /** The list of the deals behind a number, for the same period and owner. */
  listOf: (shown: Partial<DealAddress>) => string;
}

const TextLink = ({ to, children }: { to: string; children: ReactNode }) => (
  <Link
    to={to}
    className="rounded-sm underline underline-offset-4 outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50"
  >
    {children}
  </Link>
);
/** So many deals, with the way to them unless there are none. */
const Deals = ({ count, to }: { count: number; to: string }) =>
  count === 0 ? countDeals(0) : <TextLink to={to}>{countDeals(count)}</TextLink>;

export function ReportFigures({ report, listOf }: Part) {
  const { currency } = useShell().workspace;
  const { won, wonMonthly, lost, share, daysToWin } = report;
  const closed = won.deals + lost;
  const wonDeals = (
    <TextLink to={listOf({ state: ["won"] })}>
      {won.deals === 1 ? "1 won deal" : `${won.deals.toLocaleString("en")} won deals`}
    </TextLink>
  );
  return (
    <section aria-label="Won and lost" className="@container">
      <div className="grid gap-4 @lg:grid-cols-2 @4xl:grid-cols-4">
        <Figure label="Won once" note={<Deals count={won.deals} to={listOf({ state: ["won"] })} />}>
          {formatMoney(won.once, currency)}
        </Figure>
        <Figure
          label="Won monthly"
          note={
            won.deals === 0 ? (
              "No new money each month"
            ) : (
              <>
                {wonMonthly.deals} of {wonDeals} {wonMonthly.deals === 1 ? "brings" : "bring"} new
                money each month. Renewals count only what they add.
              </>
            )
          }
        >
          {formatMoney(wonMonthly.monthly, currency)}
        </Figure>
        <Figure
          label="Deals won"
          note={
            closed === 0 ? (
              "None was won or lost"
            ) : (
              <>
                {won.deals} of{" "}
                <TextLink to={listOf({ state: ["won", "lost"] })}>
                  {closed === 1 ? "1 closed deal" : `${closed} closed deals`}
                </TextLink>
              </>
            )
          }
        >
          {share === null ? "–" : `${share} %`}
        </Figure>
        <Figure
          label="Days to win"
          note={
            won.deals === 0 ? (
              "Not known yet"
            ) : (
              <>
                {daysToWin === null ? "Not known" : "Half were faster"}. {wonDeals}
              </>
            )
          }
        >
          {daysToWin === null ? "–" : String(daysToWin)}
        </Figure>
      </div>
    </section>
  );
}

type Month = SalesReport["months"][number];
/** One bar for each month. The table says the same, and shows up for whoever gets there by keyboard. */
export function WonByMonth({ report: { months, won }, listOf }: Part) {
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
                    <Deals count={month.deals} to={pathOf(month)} />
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

export function OpenByMonth({ report: { open }, listOf }: Part) {
  const { currency } = useShell().workspace;
  const all = { state: ["open" as const], closed: [] };
  return (
    <Rows
      title="Open deals, by expected month"
      note={
        <>
          <Deals count={open.deals} to={listOf(all)} />
          {open.once + open.monthly > 0 ? `, ${formatValue(open, currency)}` : null}
        </>
      }
      nothing="No deal is open now."
      rows={open.months.map(({ closes, deals, once, monthly }) => ({
        key: closes,
        name: closesInWords(closes),
        size: firstYear({ once, monthly }),
        value: {
          text: once + monthly > 0 ? formatValue({ once, monthly }, currency) : countDeals(deals),
          to: listOf({ ...all, closes: [closes] }),
        },
      }))}
    />
  );
}

export const WonBySource = ({ report: { sources }, listOf }: Part) => (
  <Rows
    title="Where won deals came from"
    note="Won deals, and how many of all closed ones from there"
    nothing="No deal was won or lost in this period."
    rows={sources.map(({ source, won, closed }) => {
      const from = { source: [source ?? ("none" as const)] };
      return {
        key: source ?? "none",
        name: source ? dealSourceName[source] : "No source",
        size: won,
        value: { text: String(won), to: won > 0 ? listOf({ ...from, state: ["won"] }) : null },
        of: { text: String(closed), to: listOf({ ...from, state: ["won", "lost"] }) },
      };
    })}
  />
);

export const LostByReason = ({ report: { lost, reasons }, listOf }: Part) => (
  <Rows
    title="Why we lost"
    note={<Deals count={lost} to={listOf({ state: ["lost"] })} />}
    nothing="No deal was lost in this period."
    rows={reasons.map(({ reason, deals }) => ({
      key: reason,
      name: lostReasonName[reason],
      size: deals,
      value: { text: String(deals), to: listOf({ state: ["lost"], lostReason: [reason] }) },
    }))}
  />
);

const Nothing = ({ children }: { children: string }) => (
  <p className="py-8 text-center text-sm text-muted-foreground">{children}</p>
);

interface Value {
  text: string;
  /** Null for no deals. */
  to: string | null;
}
interface Row {
  key: string;
  name: string;
  size: number;
  value: Value;
  /** Everything that the value is a part of. */
  of?: Value;
}

/** A bar for each row. Its value stands beside it, so the bar itself says nothing more. */
function Rows({
  title,
  note,
  nothing,
  rows,
}: {
  title: string;
  note: ReactNode;
  nothing: string;
  rows: Array<Row>;
}) {
  const id = useId();
  const longest = Math.max(1, ...rows.map(({ size }) => size));
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2 id={id}>{title}</h2>
        </CardTitle>
        <CardDescription>
          <span className="tabular-nums">{note}</span>
        </CardDescription>
      </CardHeader>
      <CardContent>
        {rows.length === 0 ? (
          <Nothing>{nothing}</Nothing>
        ) : (
          <ul aria-labelledby={id} className="grid gap-4 text-sm">
            {rows.map(({ key, name, size, value, of }) => (
              <li key={key} className="grid gap-1.5">
                <div className="flex justify-between gap-4">
                  <span className="min-w-0 wrap-anywhere">{name}</span>
                  <span className="text-right text-muted-foreground tabular-nums">
                    <ValueLink {...value} label={of ? `${name}: ${value.text} won` : null} />
                    {of ? (
                      <>
                        {" of "}
                        <ValueLink {...of} label={`${name}: ${of.text} won or lost`} />
                      </>
                    ) : null}
                  </span>
                </div>
                <span
                  aria-hidden
                  className="h-2.5 min-w-px rounded-r-sm bg-chart-2"
                  style={{ width: `${(100 * size) / longest}%` }}
                />
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}

const ValueLink = ({ text, to, label }: Value & { label: string | null }) =>
  to === null ? (
    text
  ) : (
    <TextLink to={to}>
      {label ? (
        <>
          <span aria-hidden>{text}</span>
          <span className="sr-only">{label}</span>
        </>
      ) : (
        text
      )}
    </TextLink>
  );
