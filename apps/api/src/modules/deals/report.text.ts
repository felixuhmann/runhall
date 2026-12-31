import {
  NO_OWNER,
  currency,
  dealSource,
  dealSourceName,
  formatMoney,
  lostReason,
  lostReasonName,
  period,
  periodInWords,
} from "@company/shared";
import type { Lookup } from "@company/shared";
import { z } from "zod";
import { said } from "../issues/filter-by-name.rules.ts";
import { toHundredths, valueOf } from "./deals.text.ts";

export const USUAL_PERIOD = "twelve_months";
const count = z.int();
/** In the currency itself, as those of deals. */
const money = z.number();
const named = z.array(z.object({ id: z.string(), name: z.string() }));
export const readSalesReportTool = {
  input: z.object({ period: period.optional(), owner: z.string().optional() }),
  output: z.object({
    from: z.string(),
    to: z.string(),
    currency,
    won: z.object({ deals: count, once: money }),
    wonMonthly: z.object({ deals: count, monthly: money }),
    lost: count,
    shareWonPercent: count.nullable(),
    daysToWin: z.number().nullable(),
    /** Such as March 2026. */
    months: z.array(z.object({ month: z.string(), deals: count, once: money })),
    openNow: z.object({
      deals: count,
      once: money,
      monthly: money,
      expected: z.array(z.object({ month: z.string(), deals: count, once: money, monthly: money })),
    }),
    sources: z.array(z.object({ source: dealSource.nullable(), won: count, closed: count })),
    lostReasons: z.array(z.object({ reason: lostReason, deals: count })),
    /** Only of a few deals. */
    names: z.object({ won: named, lost: named }).optional(),
  }),
};

export function reportLookup(toolName: string, input: unknown, output?: unknown): Lookup | null {
  const { data: call } = readSalesReportTool.input.safeParse(input);
  return toolName === "read_sales_report" && call
    ? {
        kind: "report",
        filter: [
          periodInWords(call.period ?? USUAL_PERIOD),
          ...said(call.owner === undefined ? [] : [call.owner], { me: "Me", none: NO_OWNER }),
        ],
        isDone: output !== undefined,
      }
    : null;
}

const deals = (many: number) => (many === 1 ? "1 deal" : `${many} deals`);
const part = (title: string, lines: Array<string>) =>
  lines.length > 0 ? [[`**${title}**`, "", ...lines.map((line) => `- ${line}`)].join("\n")] : [];
/** The numbers as Markdown, for the person who asked. */
export function reportInWords(output: unknown): string | null {
  const { data: report } = readSalesReportTool.output.safeParse(output);
  if (!report) {
    return null;
  }
  const { won, wonMonthly, lost, shareWonPercent, daysToWin, openNow } = report;
  const amount = (value: number) => formatMoney(toHundredths(value), report.currency);
  return [
    `${periodInWords(`${report.from}..${report.to}`)}: ${deals(won.deals)} won and ${deals(lost)} lost.`,
    ...part("Won", [
      `Once: ${amount(won.once)}`,
      `New each month: ${amount(wonMonthly.monthly)}`,
      ...(shareWonPercent === null ? [] : [`Share of deals won: ${shareWonPercent} %`]),
      ...(daysToWin === null ? [] : [`Days to win: ${daysToWin}`]),
    ]),
    ...part(
      "Won once, by month",
      report.months.flatMap(({ month, once, deals: many }) =>
        many > 0 ? [`${month}: ${amount(once)}, ${deals(many)}`] : [],
      ),
    ),
    ...part(
      "Open deals, by expected month",
      openNow.expected.map(
        (it) => `${it.month}: ${valueOf(it, report.currency)}, ${deals(it.deals)}`,
      ),
    ),
    ...part(
      "Where won deals came from",
      report.sources.map(
        ({ source, won: many, closed }) =>
          `${source ? dealSourceName[source] : "No source"}: ${many} of ${closed}`,
      ),
    ),
    ...part(
      "Why we lost",
      report.lostReasons.map(({ reason, deals: many }) => `${lostReasonName[reason]}: ${many}`),
    ),
  ].join("\n\n");
}
