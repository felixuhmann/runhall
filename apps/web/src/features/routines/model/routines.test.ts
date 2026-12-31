import type { MissedBecause, PauseReason, RoutineRunState, RoutineSummary } from "@company/shared";
import { describe, expect, it } from "vite-plus/test";
import { formatDay } from "@/lib/messages";
import { canRun, describePause, describeTrouble, isDue, runName, whyOf } from "./routines.ts";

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
  more: { reason?: PauseReason; computer?: string; missedBecause?: MissedBecause } = {},
) => ({
  state,
  reason: null,
  computer: null,
  missedBecause: null,
  startedBy: "time" as const,
  conversationId: thread,
  ...more,
});

describe("the reason below a run", () => {
  it("tells apart why a time brought nothing", () => {
    expect(whyOf(run("missed", { missedBecause: "off" }))).toBe("Runhall was off");
    expect(whyOf(run("missed", { missedBecause: "away", computer: "MacBook" }))).toBe(
      "MacBook was away until the next run",
    );
    expect(whyOf(run("missed", { missedBecause: "busy" }))).toBe(
      "Other work went on in its thread",
    );
    expect(whyOf(run("missed", { missedBecause: "working" }))).toBe("The last run still worked");
    expect(whyOf(run("missed", { missedBecause: "failed" }))).toBe("The runs before it failed");
    expect(whyOf(run("missed", { missedBecause: "access" }))).toBe(
      "You could not use its agent then",
    );
    expect(whyOf(run("skipped"))).toBe("The last run still worked");
    expect(whyOf(run("skipped", { reason: limit }))).toMatch(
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
      describeTrouble({
        kind: "missed",
        because: "off",
        dueAt: at,
        conversationId: null,
        computer: null,
        at,
      }),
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

const now = new Date("2027-01-07T08:00:00Z");
const id = "aaaaaaaa-6f0c-4d0e-9d3b-0a4a3c1f7e11";
const once = (at: string): RoutineSummary["when"] => [{ on: "once", at, timeZone: "UTC" }];
const fridays: RoutineSummary["when"] = [
  { on: "time", days: { week: ["friday"] }, times: { at: ["16:00"] }, timeZone: "UTC" },
];

it("offers to resume only a routine that has a run and a time left", () => {
  const finished = { state: "finished" as const, runsLeft: null };
  expect(canRun({ ...finished, when: once("2027-01-07T07:00") }, now)).toBe(false);
  expect(canRun({ ...finished, when: once("2027-01-07T09:00") }, now)).toBe(true);
  expect(canRun({ ...finished, when: fridays }, now)).toBe(true);
  expect(canRun({ ...finished, when: fridays, runsLeft: 0 }, now)).toBe(false);
  // Its time has just come, and the run begins in a moment.
  expect(canRun({ state: "on", runsLeft: null, when: once("2027-01-07T08:00") }, now)).toBe(true);
});

const named = (name: string | null): RoutineSummary["when"] => [
  { on: "event", event: "issue_labeled", only: { label: { id, name } } },
];
it("offers to resume one that waits for an event, unless what it waits for is gone", () => {
  const paused = { state: "paused" as const, runsLeft: null };
  expect(canRun({ ...paused, when: named("Bug") }, now)).toBe(true);
  expect(canRun({ ...paused, when: named("Bug"), runsLeft: 0 }, now)).toBe(false);
  expect(canRun({ ...paused, when: named(null) }, now)).toBe(false);
  expect(canRun({ ...paused, when: [...fridays, ...named(null)] }, now)).toBe(false);
});

it("says why Runhall paused a routine", () => {
  const gone = { kind: "start_gone", what: "label", name: "Bug" } as const;
  expect(describePause(gone).title).toBe("Paused, because the label Bug was deleted");
  expect(describePause({ ...gone, what: "person", name: "Ana" }).title).toBe(
    "Paused, because Ana left",
  );
  expect(describeTrouble({ kind: "paused", reason: gone, at: "2027-01-01T09:00:00.000Z" })).toEqual(
    {
      line: "Paused, because the label Bug was deleted",
      why: "One of its starts waits for that. Edit it to give it another one.",
    },
  );
  expect(describePause("too_long").title).toBe("Paused, because its runs failed");
});

it("names a run by what started it", () => {
  const dueAt = "2027-01-07T08:00:00.000Z";
  const happened = {
    event: "deal_won",
    at: dueAt,
    by: "Jay",
    subject: { kind: "deal", id, name: "Harbor" },
    from: null,
    to: null,
    text: null,
  } as const;
  const time = formatDay(dueAt);
  expect(runName({ dueAt, startedBy: "time", happened: null })).toBe(time);
  expect(runName({ dueAt, startedBy: "hand", happened: null })).toBe(`${time}, by hand`);
  expect(runName({ dueAt, startedBy: "event", happened })).toBe(`${time}, Jay won the deal Harbor`);
  const waiting = { ...run("working"), startedBy: "event" as const, conversationId: null };
  expect(whyOf(waiting)).toBe("Begins soon");
  expect(whyOf({ ...waiting, state: "stopped" })).toMatch(/before it began/u);
  expect(whyOf({ ...waiting, state: "missed", missedBecause: "limit" })).toMatch(
    /^More than 20 things/u,
  );
});

it("knows that a time has come which waits for other work in the thread", () => {
  const routine = { id, name: "Look again" };
  const [soon, past] = ["2027-01-07T08:00:01.000Z", "2027-01-07T08:00:00.000Z"];
  expect(isDue({ ...routine, nextAt: soon }, now.getTime())).toBe(false);
  expect(isDue({ ...routine, nextAt: past }, now.getTime())).toBe(true);
  expect(isDue({ ...routine, nextAt: null }, now.getTime())).toBe(false);
});
