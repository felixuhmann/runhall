import { expect, it } from "vite-plus/test";
import { pauseText } from "@/features/chat/model/pauses";
import { explain } from "@/lib/api/explain";
import { Refusal } from "@/lib/api/refusal";
import { explainDraft } from "./wording.ts";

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
