import { expect, it } from "vite-plus/test";
import { Refusal } from "./api.ts";
import {
  describeUsed,
  explain,
  explainDraft,
  formatAge,
  formatAgo,
  formatClock,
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

it("names the person whose budget is used up, and whom to ask", () => {
  const refused = new Refusal("weekly_budget_used_up", { people: ["Sam"] });
  const text =
    "Sam has used their budget for this week. Ask the owner or an admin to raise it in Teammates. It starts again on Monday.";
  expect(explain(refused)).toBe(text);
  const reason = { kind: "weekly_budget_used_up", person: "Sam" } as const;
  expect([pauseText(reason), explainDraft(reason)]).toEqual([text, text]);
});

it("says what the coding tool of a thread needs, without a word about the other one", () => {
  const all = (["signed_out", "limit", "third_party"] as const).map((because) =>
    (["claude", "codex"] as const).map((harness) =>
      pauseText({ kind: "plan_failed", harness, because, resetsAt: null }),
    ),
  );
  for (const [ofClaude, ofCodex] of all) {
    expect(ofClaude).toMatch(/Claude/u);
    expect(ofCodex).toMatch(/ChatGPT/u);
    expect(ofCodex).not.toMatch(/Claude|Anthropic/u);
  }
  expect(
    harnessText({ harness: "codex", state: "outdated", version: "0.170.0", needs: "0.180.0" }),
  ).toBe("Codex · version 0.170.0 is too old. Run codex update there. It needs 0.180.0.");
  const ready = { harness: "codex", state: "ready", pays: "plan", plan: null } as const;
  expect(harnessText({ ...ready, models: [] })).toBe(
    "Codex · OpenAI did not say which models your plan has. It may be busy, or not take your plan here. Runhall asks again within 10 minutes.",
  );
});
