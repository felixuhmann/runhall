import type { PlanLimits } from "@company/shared";
import { z } from "zod";

const HOUR = 60;
const WEEK = 7 * 24 * HOUR;

const window = z.object({ utilization: z.number().nonnegative(), resets_at: z.string().nullish() });
/** What this needs of the answer. The SDK says that it can change, so another shape is no window. */
const answer = z.object({ rate_limits: z.record(z.string(), z.unknown()) });
const model = window.extend({ display_name: z.string().min(1) });
const scoped = z.array(model.nullable().catch(null)).catch([]);
const extraUsage = z.object({
  is_enabled: z.literal(true),
  monthly_limit: z.number().nullish(),
  used_credits: z.number().nullish(),
  utilization: z.number().nonnegative().nullish(),
});

/** Claude Code can name a window that nobody here knows, so its own name says what it is. */
function nameOf(key: string) {
  if (key === "five_hour") {
    return { label: "Session", minutes: 5 * HOUR };
  }
  if (key === "seven_day") {
    return { label: "Weekly", minutes: WEEK };
  }
  const isWeekly = key.startsWith("seven_day_");
  const words = key.replace("seven_day_", "").replaceAll("_", " ");
  const label = words.charAt(0).toUpperCase() + words.slice(1);
  return isWeekly ? { label: `${label}, weekly`, minutes: WEEK } : { label, minutes: null };
}

const instantOf = (text: string | null | undefined) =>
  text && Number.isFinite(Date.parse(text)) ? new Date(text).toISOString() : null;

/** What Claude Code says about the limits of a plan. Null when it says nothing that this knows. */
export function limitsOf(said: unknown, readAt: Date): PlanLimits | null {
  const { data } = answer.safeParse(said);
  if (!data) {
    return null;
  }
  const { model_scoped: models, extra_usage: extra, ...all } = data.rate_limits;
  /** By name, because a model can be there twice. */
  const windows = new Map<string, PlanLimits["windows"][number]>();
  const add = (name: string, minutes: number | null, it: unknown) => {
    const { data: read } = window.safeParse(it);
    if (read) {
      const label = name.slice(0, 100);
      const { utilization: used, resets_at: resets } = read;
      windows.set(label, { label, minutes, used, resetsAt: instantOf(resets) });
    }
  };
  for (const [key, it] of Object.entries(all)) {
    const { label, minutes } = nameOf(key);
    add(label, minutes, it);
  }
  for (const it of scoped.parse(models)) {
    if (it) {
      add(`${it.display_name}, weekly`, WEEK, it);
    }
  }
  const { data: paid } = extraUsage.safeParse(extra);
  if (paid) {
    const { utilization, monthly_limit: limit, used_credits: used } = paid;
    const share = limit && typeof used === "number" ? (100 * used) / limit : null;
    add("Extra usage this month", null, { utilization: utilization ?? share });
  }
  return windows.size > 0
    ? { readAt: readAt.toISOString(), windows: [...windows.values()].slice(0, 20) }
    : null;
}
