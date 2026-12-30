import type { PauseReason, RoutineRunState } from "@company/shared";
import { describe, expect, it } from "vite-plus/test";
import { formatDay } from "./messages.ts";
import { describeTrouble, whyOf } from "./routines.ts";

const thread = "4d1c5a4e-6f0c-4d0e-9d3b-0a4a3c1f7e11";
const limit: PauseReason = {
  kind: "plan_failed",
  because: "limit",
  harness: "claude",
  device: "MacBook",
  resetsAt: null,
};
const run = (
  state: RoutineRunState,
  more: { reason?: PauseReason; computer?: string; conversationId?: null } = {},
) => ({ state, reason: null, computer: null, conversationId: thread, ...more });

describe("the reason below a run", () => {
  it("tells apart why a time brought nothing", () => {
    expect(whyOf(run("missed", { conversationId: null }))).toBe("Runhall was off");
    expect(whyOf(run("missed", { computer: "MacBook" }))).toBe(
      "MacBook was away until the next run",
    );
    expect(whyOf(run("skipped", { conversationId: null }))).toBe("The last run still worked");
    expect(whyOf(run("skipped", { conversationId: null, reason: limit }))).toMatch(
      /^The run before it failed\. Your Claude plan/u,
    );
    expect(whyOf(run("expired"))).toBe("Nobody answered before the next run");
    expect(whyOf(run("failed", { reason: limit }))).toMatch(/Try again/u);
    expect(whyOf(run("failed", { reason: "model_removed" }))).toMatch(/settings of the agent/u);
  });

  it("says a reason once that the routine was paused for already", () => {
    expect(whyOf(run("failed", { reason: limit }), limit)).toBeNull();
    expect(whyOf(run("failed", { reason: "model_removed" }), limit)).toMatch(/settings/u);
    expect(whyOf(run("expired"), limit)).toBe("Nobody answered before the next run");
  });

  it("names the computer that a run waits for, and says nothing where the state is enough", () => {
    expect(whyOf(run("waits", { computer: "MacBook" }))).toBe("Begins once MacBook is back");
    for (const state of ["waits", "working", "done", "stopped"] as const) {
      expect(whyOf(run(state))).toBeNull();
    }
  });
});

describe("a routine in the inbox", () => {
  const at = "2027-01-08T15:00:00.000Z";

  it("says in one line what happened, and why", () => {
    expect(
      describeTrouble({ kind: "missed", dueAt: at, conversationId: null, computer: null, at }),
    ).toEqual({ line: "Missed a run", why: `${formatDay(at)}. Runhall was off` });
    expect(
      describeTrouble({ kind: "failed", conversationId: thread, reason: limit, at }).line,
    ).toBe("Its last run failed");
    expect(describeTrouble({ kind: "paused", reason: limit, at }).line).toBe(
      "Paused after failures",
    );
    expect(describeTrouble({ kind: "unavailable", reasons: ["Mail: sign in", "CRM"], at })).toEqual(
      { line: "Works without some of its tools", why: "Mail: sign in\nCRM" },
    );
  });
});
