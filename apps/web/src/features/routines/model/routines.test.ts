import type {
  ListedRoutine,
  MissedBecause,
  PauseReason,
  RoutineRunState,
  RoutineSummary,
} from "@company/shared";
import { describe, expect, it } from "vite-plus/test";
import { formatDayAndTime, formatDayWithin } from "@/lib/format/time";
import {
  canRun,
  describePause,
  describeTrouble,
  isDue,
  whyOf,
  groupsOf,
  happenedText,
  hasFailed,
  nextText,
  outcomeText,
  runName,
  stateText,
  tookText,
} from "./routines.ts";
import { suggestion } from "./suggestion.fixtures.ts";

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
) => ({ state, reason: null, computer: null, missedBecause: null, ...more });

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
    ).toEqual({ line: "Missed a run", why: `${formatDayAndTime(at)}. Runhall was off` });
    expect(
      describeTrouble({ kind: "failed", conversationId: thread, reason: limit, at }).line,
    ).toBe("Its last run failed");
    expect(describeTrouble({ kind: "paused", reason: limit, at }).line).toBe(
      "Paused after failures",
    );
    const reasons = ["Mail: sign in", "CRM"];
    const why = "Mail: sign in\nCRM";
    expect(describeTrouble({ kind: "unavailable", reasons, cannotLook: false, at })).toEqual({
      line: "Works without some of its tools",
      why,
    });
    expect(describeTrouble({ kind: "unavailable", reasons, cannotLook: true, at })).toEqual({
      line: "Cannot look for what is new",
      why,
    });
    const overdue = { kind: "overdue", dueAt: at, at } as const;
    expect(describeTrouble({ ...overdue, waitsFor: "worker" })).toMatchObject({
      line: "Did not start",
      why: expect.stringContaining(`It was due ${formatDayWithin(at)}.`),
    });
    expect(describeTrouble({ ...overdue, waitsFor: "thread" })).toMatchObject({
      line: "Waits for its thread",
      why: expect.stringContaining("once the work in the thread where it answers is done"),
    });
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
  const mail = {
    on: "change",
    tool: "mail_read",
    name: "Mail · read",
    input: {},
    every: 60,
  } as const;
  expect(canRun({ ...paused, when: [mail] }, now)).toBe(true);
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
  expect(describePause("too_long").title).toBe("Paused after failures");
  const paused = { state: "paused" as const, pausedBy: null };
  expect(stateText({ ...paused, pausedBecause: gone }, id)).toBe(
    "Paused, because the label Bug was deleted",
  );
});

it("offers to try again only where a run failed", () => {
  const at = "2027-01-01T09:00:00.000Z";
  const gone = { kind: "start_gone", what: "label", name: "Bug" } as const;
  expect(hasFailed({ trouble: [{ kind: "paused", reason: gone, at }] })).toBe(false);
  expect(hasFailed({ trouble: [{ kind: "paused", reason: "too_long", at }] })).toBe(true);
  expect(hasFailed({ trouble: failed(at) })).toBe(true);
  expect(hasFailed({ trouble: [] })).toBe(false);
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
  const time = formatDayAndTime(dueAt);
  expect(runName({ dueAt, startedBy: "time", happened: null, news: null })).toBe(time);
  expect(runName({ dueAt, startedBy: "hand", happened: null, news: null })).toBe(
    `${time}, by hand`,
  );
  expect(runName({ dueAt, startedBy: "event", happened, news: null })).toBe(
    `${time}, Jay won the deal Harbor`,
  );
  expect(runName({ dueAt, startedBy: "change", happened: null, news: 1 })).toBe(
    `${time}, 1 thing is new`,
  );
  expect(whyOf(run("missed", { missedBecause: "limit" }))).toMatch(/^More than 20 things/u);
});

it("knows that a time has come which waits for other work in the thread", () => {
  const routine = { id, name: "Look again" };
  const [soon, past] = ["2027-01-07T08:00:01.000Z", "2027-01-07T08:00:00.000Z"];
  expect(isDue({ ...routine, nextAt: soon }, now.getTime())).toBe(false);
  expect(isDue({ ...routine, nextAt: past }, now.getTime())).toBe(true);
  expect(isDue({ ...routine, nextAt: null }, now.getTime())).toBe(false);
});

const person = { id, name: "Mia" };
const routine = (more: Partial<ListedRoutine>): ListedRoutine => ({
  id,
  name: "Weekly",
  when: fridays,
  isShared: true,
  runsLeft: null,
  answersIn: null,
  state: "on",
  pausedBecause: null,
  nextAt: "2027-01-08T16:00:00.000Z",
  agent: { id, name: "Cleo", face: "🦊" },
  computer: null,
  pausedBy: null,
  trouble: [],
  last: null,
  ...more,
});
const ran = (dueAt: string): ListedRoutine["last"] => ({
  id,
  conversationId: thread,
  dueAt,
  startedBy: "time",
  happened: null,
  news: null,
  ...run("done"),
});
const failed = (at: string): ListedRoutine["trouble"] => [
  { kind: "failed", conversationId: thread, reason: "model_failed", at },
];

describe("the page of routines", () => {
  it("puts one with trouble first, whatever else is true of it, and leaves out empty groups", () => {
    const all = [
      routine({ name: "By event", nextAt: null }),
      routine({ name: "Later" }),
      routine({ name: "Soon", nextAt: "2027-01-07T16:00:00.000Z" }),
      routine({ name: "Old", state: "finished", last: ran("2027-01-01T08:00:00.000Z") }),
      routine({ name: "New", state: "finished", last: ran("2027-01-02T08:00:00.000Z") }),
      routine({ name: "Failed", trouble: failed("2027-01-02T08:00:00.000Z") }),
      routine({ name: "Stopped", state: "paused", trouble: failed("2027-01-03T08:00:00.000Z") }),
    ];
    const groups = groupsOf(all, [suggestion()]);
    expect(groups.map(({ name, routines }) => [name, routines.map((it) => it.name)])).toEqual([
      ["Needs attention", ["Stopped", "Failed"]],
      ["Suggested", []],
      ["Scheduled", ["Soon", "Later", "By event"]],
      ["Finished", ["New", "Old"]],
    ]);
    expect(groups.map(({ suggestions }) => suggestions.length)).toEqual([0, 1, 0, 0]);
    expect(groupsOf(all, []).map(({ name }) => name)).not.toContain("Suggested");
    expect(groupsOf([], [])).toEqual([]);
  });

  it("says who paused one, or that its failures did", () => {
    const paused = { state: "paused" as const, pausedBy: person, pausedBecause: null };
    expect(stateText(paused, thread)).toBe("Paused by Mia");
    expect(stateText(paused, person.id)).toBe("Paused by you");
    expect(stateText({ ...paused, pausedBy: null }, thread)).toBe("Paused");
    expect(stateText({ ...paused, pausedBy: null, pausedBecause: "too_long" }, thread)).toBe(
      "Paused after failures",
    );
  });

  it("says when one runs next, also while its time has come", () => {
    const at = (nextAt: string | null, answersIn: string | null = null) =>
      nextText({ nextAt, answersIn }, now);
    expect(at(null)).toBeNull();
    expect(at("2027-01-08T08:00:00.000Z")).toBe(formatDayWithin("2027-01-08T08:00:00.000Z", now));
    expect(at("2027-01-07T07:59:00.000Z")).toBe("now");
    expect(at("2027-01-07T07:59:00.000Z", thread)).toBe("once nothing else goes on in its thread");
  });
});

const past = (...of: Parameters<typeof run>) => ({
  id,
  conversationId: null,
  dueAt: "2027-01-07T08:00:00.000Z",
  startedBy: "time" as const,
  happened: null,
  news: null,
  line: null,
  tookSeconds: null,
  ...run(...of),
});

describe("a run in the history", () => {
  it("tells whether it waits for whoever looks, for others or for a computer", () => {
    expect(outcomeText(run("waits"), true)).toBe("Waits for you");
    expect(outcomeText(run("waits"))).toBe("Waits for a person");
    expect(outcomeText(run("waits", { computer: "MacBook" }), true)).toBe("Waits for a computer");
    expect(outcomeText(run("done"), true)).toBe("Done");
  });

  it("says what it had to say, or why there is nothing", () => {
    expect(happenedText({ ...past("done"), line: "Wrote to Forge Labs" }, null)).toBe(
      "Wrote to Forge Labs",
    );
    expect(happenedText(past("done"), null)).toBe("Nothing to say");
    expect(happenedText(past("missed", { missedBecause: "off" }), null)).toBe("Runhall was off");
    expect(happenedText(past("failed", { reason: limit }), limit)).toBe("For the reason above");
    expect(happenedText(past("working"), null)).toBe("");
  });

  it("rounds how long it took", () => {
    expect([0.2, 40, 59.6, 100, 3600, 3900].map(tookText)).toEqual([
      "1 s",
      "40 s",
      "1 min",
      "2 min",
      "1 h",
      "1 h 5 min",
    ]);
  });
});
