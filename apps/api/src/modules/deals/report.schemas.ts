import { currency, dealSource, lostReason, period } from "@company/shared";
import { z } from "zod";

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
