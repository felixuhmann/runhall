import type { HarnessName, PlanFailure } from "@company/shared";
import { expect, it } from "vite-plus/test";
import { Refusal } from "@/lib/api/call";
import {
  describeUsed,
  explain,
  explainDraft,
  formatAge,
  formatAgo,
  formatClock,
  formatDay,
  harnessText,
  pauseText,
} from "./messages.ts";

it.each([
  [{ usd: 0.000625, tokens: 125, isAtLeast: false }, "Used $0.000625."],
  [{ usd: 1.5, tokens: 125, isAtLeast: true }, "Used at least $1.50."],
  [{ usd: null, tokens: 12_345, isAtLeast: false }, "Used 12,345 tokens."],
  [{ usd: null, tokens: 0, isAtLeast: true }, "The model did not report what this used."],
  [{ usd: null, tokens: 0, isAtLeast: false }, null],
])("says that %o was used", (used, text) => {
  expect(describeUsed(used)).toBe(text);
});

it.each([
  [-5, "just now", "now"],
  [59, "just now", "now"],
  [60, "1 minute ago", "1m"],
  [2 * 3600, "2 hours ago", "2h"],
  [47 * 3600, "1 day ago", "1d"],
  [15 * 24 * 3600, "2 weeks ago", "15d"],
  [800 * 24 * 3600, "2 years ago", "800d"],
])("says that %i seconds have passed", (seconds, text, short) => {
  const instant = "2026-12-25T10:00:00.000Z";
  const now = Date.parse(instant) + seconds * 1000;
  expect([formatAgo(instant, now), formatAge(instant, now)]).toEqual([text, short]);
});

it.each([
  ["2027-01-01T08:30", "Today, 08:30"],
  ["2027-01-02T00:05", "Tomorrow, 00:05"],
  ["2026-12-31T23:59", "Yesterday, 23:59"],
  ["2027-01-08T16:00", "Fri 8 Jan, 16:00"],
])("names the day of %s in the time of the reader", (at, text) => {
  const now = new Date("2027-01-01T12:00");
  expect(formatDay(new Date(at).toISOString(), now)).toBe(text);
});

it.each([
  [999, "0:00"],
  [83_000, "1:23"],
  [600_000, "10:00"],
])("shows %i milliseconds as a clock", (milliseconds, text) => {
  expect(formatClock(milliseconds)).toBe(text);
});

it("names who cannot open a thread when words for them were not sent", () => {
  const refused = new Refusal("not_a_reader", { people: ["Ana Berg", "Alex"] });
  expect(explain(refused)).toBe(
    "Ana Berg and Alex cannot open this thread, so this was not sent. Write the whole name of someone who can, or leave out the @.",
  );
});

it("names the provider whose budget is used up", () => {
  const refused = new Refusal("budget_used_up", { provider: "Hosted" });
  const text = "Hosted has used its budget for this month. The owner can raise it in Models.";
  expect(explain(refused)).toBe(text);
  const reason = { kind: "budget_used_up", provider: "Hosted" } as const;
  expect([pauseText(reason), explainDraft(reason)]).toEqual([text, text]);
});

const refusedBy = (
  because: PlanFailure,
  resetsAt: string | null = null,
  harness: HarnessName = "claude",
) => pauseText({ kind: "plan_failed", because, harness, device: "Mira's MacBook", resetsAt });

it("says why a plan does not work, and what to do about it", () => {
  const at = "2026-12-29T13:00:00.000Z";
  // In the time zone of whoever reads it.
  const reset = /29 Dec at \d\d:00 \S+\./u;
  expect(refusedBy("signed_out")).toBe(
    "Claude Code is signed out on Mira's MacBook. Sign in there, then press Continue.",
  );
  expect(refusedBy("limit", at)).toMatch(/^Your Claude plan is used up\. It resets on 29 Dec/u);
  expect(refusedBy("limit", at)).toMatch(reset);
  expect(refusedBy("limit")).toContain("Claude did not say when it resets.");
  expect(refusedBy("extra_usage")).toBe(
    "The last request may have cost money. Turn extra usage off or wait until your plan resets. Try again or a new message goes on with this thread and all its tasks, and that can cost money too.",
  );
  expect(refusedBy("extra_usage", at)).toMatch(reset);
  expect(refusedBy("third_party")).toBe(
    "Anthropic says third-party apps now draw from your extra usage. Runhall stopped here.",
  );
});

it("names the button of a draft when a plan does not write it", () => {
  for (const harness of ["claude", "codex"] as const) {
    const because = "signed_out" as const;
    const reason = { harness, because, device: "Mira's MacBook", resetsAt: null };
    expect(explainDraft({ kind: "plan_failed", ...reason })).toMatch(/then press Try again\.$/u);
  }
});

it("says what Try again does for a draft that may have cost money", () => {
  const reason = { harness: "claude", device: "Mira's MacBook", resetsAt: null } as const;
  expect(explainDraft({ kind: "plan_failed", because: "extra_usage", ...reason })).toBe(
    "The last request may have cost money. Turn extra usage off or wait until your plan resets. Try again writes only this draft, and that can cost money too. It also counts as your yes for the thread and its tasks, but what is paused there stays paused.",
  );
});

it("names the person whose budget is used up, and whom to ask", () => {
  const refused = new Refusal("weekly_budget_used_up", { people: ["Sam"] });
  const text =
    "Sam has used their budget for this week. Ask the owner or an admin to raise it in Teammates. It starts again on Monday.";
  expect(explain(refused)).toBe(text);
  const reason = { kind: "weekly_budget_used_up", person: "Sam" } as const;
  expect([pauseText(reason), explainDraft(reason)]).toEqual([text, text]);
});

it("says what the coding tool of a thread needs, without a word about the other one", () => {
  for (const because of ["signed_out", "limit", "third_party"] as const) {
    const ofCodex = refusedBy(because, null, "codex");
    expect(ofCodex).toMatch(/ChatGPT/u);
    expect(ofCodex).not.toMatch(/Claude|Anthropic/u);
  }
  expect(refusedBy("signed_out", null, "codex")).toMatch(
    /Codex on Mira's MacBook\. .* in Your devices, then press Continue\.$/u,
  );
  // What to press is the same as for Claude.
  expect(refusedBy("limit", null, "codex")).toMatch(/Manage usage, then press Continue\.$/u);
  expect(
    harnessText({ harness: "codex", state: "outdated", version: "0.170.0", needs: "0.180.0" }),
  ).toBe("Codex · version 0.170.0 is too old. Run codex update there. It needs 0.180.0.");
  const ready = {
    harness: "codex",
    state: "ready",
    pays: "plan",
    plan: null,
    limits: null,
  } as const;
  expect(harnessText({ ...ready, models: [] })).toBe(
    "Codex · OpenAI did not say which models your plan has. It may be busy, or not take your plan here. Runhall asks again within 10 minutes.",
  );
});
