import type { PlanLimits } from "@company/shared";
import { z } from "zod";

const HOUR = 60;
const WEEK = 7 * 24 * HOUR;

const share = z.object({
  utilization: z.number().nonnegative().nullish(),
  resets_at: z.string().nullish(),
});
const window = share.nullish().catch(null);
/** What this needs of the answer. The SDK says that it can change, so another shape is no window. */
const answer = z.object({
  rate_limits: z.object({
    five_hour: window,
    seven_day: window,
    seven_day_opus: window,
    seven_day_sonnet: window,
    model_scoped: z
      .array(share.extend({ display_name: z.string().min(1) }))
      .nullish()
      .catch(null),
    extra_usage: z
      .object({
        is_enabled: z.boolean(),
        monthly_limit: z.number().nullish(),
        used_credits: z.number().nullish(),
        utilization: z.number().nonnegative().nullish(),
      })
      .nullish()
      .catch(null),
  }),
});

const instantOf = (text: string | null | undefined) =>
  text && Number.isFinite(Date.parse(text)) ? new Date(text).toISOString() : null;

/** What Claude Code says about the limits of a plan. Null when it says nothing that this knows. */
export function limitsOf(said: unknown, readAt: Date): PlanLimits | null {
  const { data } = answer.safeParse(said);
  if (!data) {
    return null;
  }
  const { rate_limits: all } = data;
  const windows: PlanLimits["windows"] = [];
  const add = (label: string, minutes: number | null, it: z.infer<typeof window>) => {
    if (typeof it?.utilization === "number") {
      const { utilization: used, resets_at: resets } = it;
      windows.push({ label: label.slice(0, 100), minutes, used, resetsAt: instantOf(resets) });
    }
  };
  add("Session", 5 * HOUR, all.five_hour);
  add("Weekly", WEEK, all.seven_day);
  const models = new Map([
    ["Opus", all.seven_day_opus],
    ["Sonnet", all.seven_day_sonnet],
    ...(all.model_scoped ?? []).map((it) => [it.display_name, it] as const),
  ]);
  for (const [name, it] of models) {
    add(`${name}, weekly`, WEEK, it);
  }
  if (all.extra_usage?.is_enabled) {
    const { utilization, monthly_limit: limit, used_credits: used } = all.extra_usage;
    const share = limit ? (100 * (used ?? 0)) / limit : null;
    add("Extra usage this month", null, { utilization: utilization ?? share });
  }
  return windows.length > 0
    ? { readAt: readAt.toISOString(), windows: windows.slice(0, 20) }
    : null;
}
