import {
  NO_OWNER,
  dealSourceName,
  formatMoney,
  lostReasonName,
  periodInWords,
} from "@company/shared";
import type { Lookup } from "@company/shared";
import { said } from "../tools/wording.text.ts";
import { toHundredths, valueOf } from "./amounts.rules.ts";
import { readSalesReportTool, USUAL_PERIOD } from "./report.schemas.ts";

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
