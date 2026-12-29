import { expect, it } from "vite-plus/test";
import { limitsOf } from "./limits.ts";

const now = new Date("2026-12-29T10:00:00.000Z");
const resets_at = "2026-12-29T12:10:00.123456+00:00";
const resetsAt = "2026-12-29T12:10:00.123Z";

it("reads every window that Claude Code names, and nothing about the account", () => {
  const said = {
    subscription_type: "max",
    account: { email: "ana@example.test" },
    rate_limits_available: true,
    rate_limits: {
      five_hour: { utilization: 38, resets_at },
      seven_day: { utilization: 29.4, resets_at },
      seven_day_opus: null,
      seven_day_sonnet: { utilization: 3, resets_at: null },
      seven_day_oauth_apps: { utilization: 1, resets_at },
      one_month: { utilization: 12, resets_at },
      model_scoped: [{ display_name: "Fable", utilization: 62, resets_at }],
      extra_usage: { is_enabled: true, monthly_limit: 50, used_credits: 10, utilization: null },
    },
  };
  expect(limitsOf(said, now)).toEqual({
    readAt: now.toISOString(),
    windows: [
      { label: "Session", minutes: 300, used: 38, resetsAt },
      { label: "Weekly", minutes: 10_080, used: 29.4, resetsAt },
      { label: "Sonnet, weekly", minutes: 10_080, used: 3, resetsAt: null },
      { label: "Oauth apps, weekly", minutes: 10_080, used: 1, resetsAt },
      { label: "One month", minutes: null, used: 12, resetsAt },
      { label: "Fable, weekly", minutes: 10_080, used: 62, resetsAt },
      { label: "Extra usage this month", minutes: null, used: 20, resetsAt: null },
    ],
  });
});

it("says nothing when there are none, or when a later version answers in another way", () => {
  const session = { utilization: 5, resets_at: "soon" };
  for (const said of [
    undefined,
    { rate_limits: null },
    { rate_limits: {} },
    { rate_limits: { five_hour: "low" } },
    { rate_limits: { extra_usage: { is_enabled: false, utilization: 4 } } },
    // How much of it is used is not known, which is not the same as nothing.
    { rate_limits: { extra_usage: { is_enabled: true, monthly_limit: 50, used_credits: null } } },
  ]) {
    expect(limitsOf(said, now)).toBeNull();
  }
  expect(limitsOf({ rate_limits: { five_hour: session, seven_day: 7 } }, now)?.windows).toEqual([
    { label: "Session", minutes: 300, used: 5, resetsAt: null },
  ]);
});
