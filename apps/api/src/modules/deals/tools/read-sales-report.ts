import {
  closesInWords,
  currency as currencies,
  dealsInOrder,
  formatMonthOf,
  noDealFilter,
  salesReport,
  todayIn,
} from "@company/shared";
import type { z } from "zod";
import { enterAs } from "../../../database/gate.ts";
import { reads } from "../../tools/tool.ts";
import type { RunContext } from "../../tools/tool.ts";
import { ownersCalled } from "../by-name.service.ts";
import { PERIODS } from "../deals.text.ts";
import { USUAL_PERIOD, readSalesReportTool } from "../report.text.ts";

/** So many closed deals come with their names. */
const FEW = 10;

function readSalesReport(
  { runtime, reader, job: { workspaceId } }: RunContext,
  { period = USUAL_PERIOD, owner: called }: z.output<typeof readSalesReportTool.input>,
): Promise<z.output<typeof readSalesReportTool.output> | string> {
  return enterAs(runtime.database, workspaceId, reader, async (entry) => {
    const { records, workspace } = entry;
    const deals = await records.deals.live();
    const { me, owner } = await ownersCalled(
      entry,
      reader,
      deals,
      called === undefined ? [] : [called],
    );
    if (typeof owner === "string") {
      return owner;
    }
    const today = todayIn(workspace.timeZone, new Date());
    const report = salesReport(deals, { period, owner }, { me, today });
    const closed = dealsInOrder(deals, [{ ...noDealFilter, owner, closed: [period] }], "closes", {
      me,
      today,
      followUps: new Map(),
    });
    const named = (state: "won" | "lost") =>
      closed.flatMap((deal) => (deal.state === state ? [{ id: deal.id, name: deal.name }] : []));
    const { days, won, wonMonthly, lost, share, daysToWin, months, open, sources, reasons } =
      report;
    return {
      ...days,
      currency: currencies.parse(workspace.currency),
      won: { deals: won.deals, once: won.once / 100 },
      wonMonthly: { deals: wonMonthly.deals, monthly: wonMonthly.monthly / 100 },
      lost,
      shareWonPercent: share,
      daysToWin,
      months: months.map(({ month, deals: many, once }) => ({
        month: formatMonthOf(month),
        deals: many,
        once: once / 100,
      })),
      openNow: {
        deals: open.deals,
        once: open.once / 100,
        monthly: open.monthly / 100,
        expected: open.months.map(({ closes, deals: many, once, monthly }) => ({
          month: closesInWords(closes),
          deals: many,
          once: once / 100,
          monthly: monthly / 100,
        })),
      },
      sources,
      lostReasons: reasons,
      ...(closed.length > 0 &&
        closed.length <= FEW && { names: { won: named("won"), lost: named("lost") } }),
    };
  });
}

export const salesReportTools = {
  read_sales_report: reads({
    setting: {
      title: "Read the sales report",
      about: "What was won and lost in a period, from where and why, and what is open.",
    },
    description: `Returns the numbers of Reports in Sales, already counted, so never add them up yourself. Use it for how much was won, how often and how fast the team wins, where won deals come from and why deals are lost. period is ${PERIODS}, and the last 12 months without it. owner is the name of one person, me or none, and without it everyone counts. won and lost count by the day a deal was won or lost. wonMonthly is new money each month: a renewal counts only with what it adds. sources say how many of the closed deals from there were won. daysToWin is the median. openNow is what is open today, whatever the period. A few closed deals come with names, and find_deals finds the others with closed.`,
    input: readSalesReportTool.input,
    run: readSalesReport,
  }),
};
