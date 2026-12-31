import { z } from "zod";
import { tokenCounts, harnessName, planLimits } from "../devices/harness.ts";
import { id, instant } from "../primitives.ts";

/** The last 24 hours, or so many days until today. */
const planPeriod = z.enum(["24h", "7d", "30d", "90d"]);
export type PlanPeriod = z.infer<typeof planPeriod>;
export const planUsageInput = z.object({ period: planPeriod });
/** What the caller used of their own plans in Runhall. */
export const planUsage = z.object({
  /** When each bar begins, oldest first: hours for 24h and otherwise days, in UTC. */
  starts: z.array(instant),
  /** Empty bars have none. */
  rows: z.array(
    tokenCounts.extend({
      start: instant,
      harness: harnessName,
      model: z.string(),
      /** In US dollars, what it would cost through the API. Null without a known price. */
      cost: z.number().nullable(),
      /** How much more it would cost without a cache. */
      saved: z.number().nullable(),
    }),
  ),
  /** False when nobody could get the list of prices. */
  hasPrices: z.boolean(),
  /** The coding tools that a plan pays now, on each computer. */
  plans: z.array(
    z.object({
      harness: harnessName,
      plan: z.string().nullable(),
      limits: planLimits.nullable(),
      device: z.object({
        id,
        name: z.string(),
        isOnline: z.boolean(),
        /** Someone chose Refresh, and it has not answered yet. */
        isReading: z.boolean(),
      }),
    }),
  ),
});
export type PlanUsage = z.infer<typeof planUsage>;
