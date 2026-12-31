import { z } from "zod";
import { id } from "../primitives.ts";
import { budget } from "./budget.ts";
import { modelConnection } from "./model.ts";

/** A calendar month in UTC, such as 2026-12. */
const month = z.string().regex(/^\d{4}-(?:0[1-9]|1[0-2])$/u);

const usage = z.object({
  /** In US dollars, of the requests whose cost was reported. */
  cost: z.number(),
  tokensIn: z.number(),
  tokensOut: z.number(),
  /** Those of the tokens above whose cost nobody reported. */
  tokensWithoutPrice: z.number(),
});

/** `unpriced` are the models that a budget in dollars cannot count. */
export const personBudget = z.object({
  budget: budget.nullable(),
  /** What counted for this person this week, with all agents and providers. */
  used: modelConnection.shape.used,
  unpriced: z.array(z.object({ provider: z.string(), model: z.string() })),
});

/** What a budget allows, and what is used of it now. */
const usedBudget = personBudget.pick({ used: true }).extend({ budget });

/** Lists without months are about `month`, with the most expensive first. */
const usageReport = z.object({
  month,
  /** The last 12, oldest first, also those in which nothing was used. */
  months: z.array(z.object({ month, usage })),
  /** Without an agent it is help with writing. */
  agents: z.array(
    z.object({
      agent: z.object({ id, name: z.string(), face: z.string() }).nullable(),
      usage,
    }),
  ),
  providers: z.array(z.object({ id, name: z.string(), isRemoved: z.boolean(), usage })),
  models: z.array(z.object({ providerId: id, provider: z.string(), name: z.string(), usage })),
});

/** Null is the current month. One before the last 12 is `invalid`. */
export const ownUsageInput = z.object({ month: month.nullable() });
export const ownUsage = z.object({
  report: usageReport,
  /** For this week. Null without a limit. */
  week: usedBudget.nullable(),
  /** The names of the providers that have nothing left this month, whoever used it. */
  usedUp: z.array(z.string()),
});

export const spendingInput = ownUsageInput.extend({
  whose: z.discriminatedUnion("kind", [
    z.object({ kind: z.literal("everyone") }),
    z.object({ kind: z.literal("person"), id }),
    /** Everyone who has the role now. */
    z.object({ kind: z.literal("role"), id }),
  ]),
});
/** `whose` narrows down only the report. */
export const spending = z.object({
  report: usageReport,
  /** All members, and whoever left and used something in the last 12 months. */
  people: z.array(
    z.object({
      id,
      name: z.string(),
      isMember: z.boolean(),
      usage,
      /** For this week, whatever `month` is. Null without a limit. */
      week: usedBudget.nullable(),
    }),
  ),
  /** Someone with several roles counts in each of them. */
  roles: z.array(z.object({ id, name: z.string(), memberIds: z.array(id), usage })),
  /** Of those who have no role, also because they left. */
  withoutRole: usage,
  /** For the current month, whatever `month` is. */
  budgets: z.array(z.object({ id, name: z.string(), month: usedBudget.nullable() })),
});

export type Usage = z.infer<typeof usage>;
export type UsedBudget = z.infer<typeof usedBudget>;
export type UsageReport = z.infer<typeof usageReport>;
export type OwnUsage = z.infer<typeof ownUsage>;
export type SpendingInput = z.infer<typeof spendingInput>;
export type Spending = z.infer<typeof spending>;

export type PersonBudget = z.infer<typeof personBudget>;
