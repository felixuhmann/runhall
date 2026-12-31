import { describe, expect, it } from "vite-plus/test";
import type { When } from "./routine.ts";
import { areSameStarts, GONE_START, NO_RUN_LEFT, planStarts, SAME_LOOK } from "./saving.ts";
import type { Standing } from "./saving.ts";

const clock = { now: new Date("2027-01-06T10:00Z"), timeZone: "Europe/Vienna" };
const daily = (...at: Array<string>): When => ({
  on: "time",
  days: {
    week: ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"],
  },
  times: { at },
  timeZone: "UTC",
});
const once = (at: string): When => ({ on: "once", at, timeZone: "UTC" });
const bug = (name: string | null): When => ({
  on: "event",
  event: "issue_labeled",
  only: { label: { id: "0b9f8d5e-9c7f-4b0e-8d3b-0a4a3c1f7e11", name } },
});
const mail = (input: Record<string, string>, name = "Mail", every = 30): When => ({
  on: "change",
  tool: "read_mail",
  name,
  input,
  every,
});
const old: Standing = {
  state: "on",
  pausedBecause: null,
  when: [daily("12:00")],
  runsLeft: null,
  nextAt: new Date("2027-01-06T12:00Z"),
  ran: null,
  came: null,
};
const plan = (
  standing: Partial<Standing> | null,
  given: { when?: Array<When>; runsLeft?: number | null },
) => {
  const before = standing && { ...old, ...standing };
  const { when = before?.when ?? [], runsLeft = before?.runsLeft ?? null } = given;
  return planStarts(before, { when, runsLeft, isGiven: Object.keys(given).length > 0 }, clock);
};
const nextOf = (planned: ReturnType<typeof plan>) =>
  "nextAt" in planned ? planned.nextAt?.toISOString().slice(0, 16) : planned.problem;

describe("a new routine", () => {
  it("runs at its next time", () => {
    expect(nextOf(plan(null, { when: [daily("09:00")] }))).toBe("2027-01-07T09:00");
  });

  it("cannot be one whose only time has passed, and says what time it is where they are", () => {
    expect(plan(null, { when: [once("2027-01-06T09:00")] })).toEqual({
      problem: { field: "when", text: expect.stringContaining("January 6, 2027 at 11:00") },
    });
  });

  it("needs a run", () => {
    expect(plan(null, { when: [daily("09:00")], runsLeft: 0 })).toEqual({
      problem: { field: "runsLeft", text: NO_RUN_LEFT },
    });
  });
});

describe("one that exists", () => {
  // Its time came, and it waits for its thread.
  const due = { nextAt: new Date("2027-01-06T09:59Z"), came: new Date("2027-01-05T09:59Z") };

  it("keeps a time that is due when something else changes, and drops it for other times", () => {
    expect(nextOf(plan(due, {}))).toBe("2027-01-06T09:59");
    expect(nextOf(plan(due, { when: [daily("12:00"), bug("Bug")] }))).toBe("2027-01-06T09:59");
    expect(nextOf(plan(due, { when: [daily("13:00")] }))).toBe("2027-01-06T13:00");
  });

  it("runs no sooner than 15 minutes after its last run", () => {
    const ran = { ran: new Date("2027-01-06T10:00Z") };
    expect(nextOf(plan(ran, { when: [daily("10:10")] }))).toBe("2027-01-07T10:10");
    expect(nextOf(plan(ran, { when: [daily("10:15")] }))).toBe("2027-01-06T10:15");
  });

  it("stays paused when a person paused it", () => {
    expect(plan({ state: "paused", nextAt: null }, { when: [daily("13:00")] })).toMatchObject({
      state: "paused",
      nextAt: null,
      isAgain: false,
    });
  });

  it("goes on when it was finished and gets new times, and not for a new name", () => {
    const finished: Partial<Standing> = {
      state: "finished",
      when: [once("2027-01-05T09:00")],
      nextAt: null,
    };
    expect(plan(finished, { when: [once("2027-01-07T09:00")] })).toMatchObject({
      state: "on",
      isAgain: true,
    });
    expect(plan(finished, {})).toMatchObject({ state: "finished", isAgain: false });
  });

  it("goes on once nothing that its starts name is gone, if Runhall paused it for that", () => {
    const waiting: Partial<Standing> = {
      state: "paused",
      pausedBecause: { kind: "start_gone", what: "label", name: "Bug" },
      when: [bug(null)],
      nextAt: null,
    };
    expect(plan(waiting, { when: [bug("Bug")] })).toMatchObject({
      state: "on",
      isAgain: true,
      listensAnew: true,
    });
    expect(plan(waiting, {})).toMatchObject({ state: "paused" });
    expect(plan(waiting, { when: [bug(null), daily("09:00")] })).toEqual({
      problem: { field: "when", text: GONE_START },
    });
  });

  it("goes on without a next time when a tool can show something new, until its runs are over", () => {
    expect(plan(null, { when: [mail({})] })).toMatchObject({ state: "on", nextAt: null });
    expect(plan({}, { when: [mail({})] })).toMatchObject({ nextAt: null, listensAnew: false });
    expect(plan({ state: "finished", runsLeft: 0 }, { when: [mail({})] })).toEqual({
      problem: { field: "runsLeft", text: NO_RUN_LEFT },
    });
    const due = { when: [daily("12:00"), mail({})], nextAt: old.nextAt };
    expect(nextOf(plan(due, { when: [daily("12:00"), mail({ from: "Ada" })] }))).toBe(
      "2027-01-06T12:00",
    );
  });

  it("does not look at the same thing twice, whatever the interval and the order of the input", () => {
    const one = mail({ from: "Ada", name: "Bo" });
    const same = mail({ name: "Bo", from: "Ada" }, "Mail", 60);
    expect(plan(null, { when: [one, same] })).toEqual({
      problem: { field: "when", text: SAME_LOOK },
    });
    expect(plan(null, { when: [one, mail({ from: "Ada", name: "Cleo" })] })).toMatchObject({
      state: "on",
    });
  });

  it("listens anew only when what starts it by an event changes", () => {
    const listening = { when: [bug("Bug")], nextAt: null };
    expect(plan(listening, { when: [bug("Error")] })).toMatchObject({ listensAnew: false });
    expect(plan(listening, { when: [bug("Bug"), daily("09:00")] })).toMatchObject({
      listensAnew: false,
    });
    expect(plan({}, { when: [daily("12:00"), bug("Bug")] })).toMatchObject({ listensAnew: true });
  });
});

it("knows the same starts whatever the names in them are now", () => {
  expect(areSameStarts([bug("Bug")], [bug("Error")])).toBe(true);
  expect(areSameStarts([daily("09:00")], [daily("09:15")])).toBe(false);
  expect(areSameStarts([mail({ name: "Ada" })], [mail({ name: "Ada" }, "Post")])).toBe(true);
  // In what a tool is asked, a name is no label.
  expect(areSameStarts([mail({ name: "Ada" })], [mail({ name: "Bo" })])).toBe(false);
});
