import { z } from "zod";

const BUDGET = "Enter an amount above zero, or leave it empty.";
const amount = z.number(BUDGET).positive(BUDGET);
/** What a provider may use in a calendar month, or a person in a week from Monday, both in UTC. */
export const budget = z.discriminatedUnion("unit", [
  z.object({ unit: z.literal("usd"), amount: amount.max(1_000_000, "Use 1,000,000 or less.") }),
  z.object({
    unit: z.literal("tokens"),
    amount: amount
      .int("Enter a whole number of tokens.")
      .max(1_000_000_000_000, "Use 1,000,000,000,000 or less."),
  }),
]);
/** Dollars only count what an endpoint reports, so they need all its models to report it. */
export const budgetUnitOf = (models: Array<{ reportsCost: boolean }>): Budget["unit"] =>
  models.every(({ reportsCost }) => reportsCost) ? "usd" : "tokens";

export type Budget = z.infer<typeof budget>;

/**
 * The monthly budget of a provider or the weekly one of a person. Both are named as they were called
 * then, because they can be renamed or removed.
 */
export const budgetUsedUp = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("budget_used_up"), provider: z.string() }),
  z.object({ kind: z.literal("weekly_budget_used_up"), person: z.string() }),
]);

export type BudgetUsedUp = z.infer<typeof budgetUsedUp>;
