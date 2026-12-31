import type { HarnessName, PlanFailure } from "@company/shared";
import { expect, it } from "vite-plus/test";
import { pauseText } from "@/lib/messages";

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
});
