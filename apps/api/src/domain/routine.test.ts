import { expect, it } from "vite-plus/test";
import {
  failuresIn,
  heldBack,
  outcomeOf,
  routineMessage,
  stateAfter,
  troubleOf,
} from "./routine.ts";
import type { RoutineStarted, RunState } from "./routine.ts";

it("does not pause one whose work is over, and runs it again only when someone resumes it", () => {
  expect(stateAfter("on", "pause")).toBe("paused");
  expect(stateAfter("paused", "pause")).toBe("paused");
  expect(stateAfter("paused", "resume")).toBe("on");
  expect(stateAfter("on", "stop")).toBe("finished");
  expect(stateAfter("paused", "stop")).toBe("finished");
  expect(stateAfter("finished", "pause")).toBe("finished");
  expect(stateAfter("finished", "resume")).toBe("on");
});

const started: RoutineStarted = {
  routine: { id: "aaaaaaaa-6f0c-4d0e-9d3b-0a4a3c1f7e11", name: "Late issues" },
  text: "Tell which issues are late.",
  at: "2027-01-08T15:00:00.000Z",
  timeZone: "Europe/Vienna",
  startedBy: "time",
  late: null,
  unavailable: [],
  last: null,
};

it("tells the agent the instruction, the time where the routine lives, and that nobody is watching", () => {
  const words = routineMessage(started);
  expect(words).toContain("“Late issues”");
  expect(words).toContain("Tell which issues are late.");
  expect(words).toContain("January 8, 2027 at 4:00 PM");
  expect(words).toContain("Europe/Vienna");
  expect(words).toContain("It started by itself.");
  expect(words).toContain("Nobody is watching this thread");
  expect(words).toContain("flag_result");
  expect(words).toContain("It is the first run.");
  expect(routineMessage({ ...started, startedBy: "hand" })).toContain("started it by hand");
});

it("tells the agent what the last run answered, and how it ended", () => {
  const last = {
    at: "2027-01-01T15:00:00.000Z",
    state: "stopped" as const,
    text: "Two are late.",
    threadId: "bbbbbbbb-6f0c-4d0e-9d3b-0a4a3c1f7e11",
  };
  const words = routineMessage({ ...started, last });
  expect(words).toContain("in thread bbbbbbbb-6f0c-4d0e-9d3b-0a4a3c1f7e11");
  expect(words).toContain("A person stopped it. It answered:\nTwo are late.");
  expect(words).not.toContain("It is the first run.");
  expect(routineMessage({ ...started, last: { ...last, state: "done", text: "" } })).toContain(
    "It has no answer.",
  );
});

it("tells the agent that it is late, and which times the run stands for", () => {
  const late = { since: started.at, at: "2027-01-08T17:30:00.000Z" };
  const one = routineMessage({ ...started, late });
  expect(one).toContain("It begins late, on");
  expect(one).toContain("6:30 PM");
  expect(one).not.toContain("stands for all times");
  const since = "2027-01-08T13:00:00.000Z";
  expect(routineMessage({ ...started, late: { ...late, since } })).toContain(
    "It stands for all times that passed since",
  );
  expect(routineMessage(started)).not.toContain("late, on");
});

it("tells the agent which tools do not work, so that it does not repeat it to people", () => {
  const words = routineMessage({ ...started, unavailable: ["Mail is signed out."] });
  expect(words).toContain("do not tell them again");
  expect(words).toContain("Mail is signed out.");
});

const noon = Date.parse("2027-01-08T12:00:00.000Z");
const hour = (hours: number) => new Date(noon + hours * 60 * 60_000);
/** One run each hour, the newest at the beginning. */
const went = (...states: Array<RunState>) =>
  states.map((state, index) => ({
    state,
    reason: state === "failed" ? "model_failed" : null,
    conversationId: `thread ${index}`,
    dueAt: hour(-index),
    computer: null,
    at: hour(-index),
  }));
const failed = "failed" as const;

it("counts failures in a row over times that say nothing, and none from before it was switched on", () => {
  const count = (states: Array<RunState>, since = hour(-100)) =>
    failuresIn(went(...states), since).length;
  expect(count([failed, "skipped", failed, "missed", "working", failed])).toBe(3);
  expect(count([failed, "done", failed])).toBe(1);
  expect(count([failed, "expired", failed])).toBe(1);
  expect(count(["done", failed])).toBe(0);
  expect(count([failed, failed, failed], hour(-1))).toBe(2);
});

const plan = (resetsAt: string | null) => ({
  reason: {
    kind: "plan_failed" as const,
    because: "limit" as const,
    harness: "claude" as const,
    device: "MacBook",
    resetsAt,
  },
});

it("pauses after five failures, and at once for a plan that does not say when it works again", () => {
  const model = { reason: "model_failed" as const };
  expect(heldBack([], hour(0))).toBeNull();
  expect(heldBack([model, model, model, model], hour(0))).toBeNull();
  expect(heldBack([model, model, model, model, model], hour(0))).toEqual({
    by: "model_failed",
    isOver: true,
  });
  expect(heldBack([plan(null)], hour(0))).toMatchObject({ isOver: true });
  expect(heldBack([plan(hour(1).toISOString())], hour(0))).toMatchObject({ isOver: false });
  expect(heldBack([plan(hour(1).toISOString())], hour(2))).toBeNull();
});

it("says what became of a run that makes room, and nothing for one whose thread says it", () => {
  const run = { reason: null, isAway: false };
  expect(outcomeOf({ ...run, state: "waits" })).toEqual({ kind: "expired" });
  expect(outcomeOf({ ...run, state: "waits", isAway: true })).toEqual({ kind: "missed" });
  expect(outcomeOf({ ...run, state: "failed", reason: "too_long" })).toEqual({
    kind: "failed",
    reason: "too_long",
  });
  expect(outcomeOf({ ...run, state: "working" })).toBeNull();
});

it("tells each trouble once, from when it began until a person has seen it", () => {
  const on = {
    state: "on" as const,
    stateAt: hour(-100),
    pausedBecause: null,
    unavailable: null,
    readAt: null,
  };
  expect(troubleOf(on, went("done", "missed"))).toMatchObject([{ kind: "missed" }]);
  const runs = went(failed, failed, "done");
  expect(troubleOf(on, runs)).toEqual([
    {
      kind: "failed",
      conversationId: "thread 0",
      reason: "model_failed",
      at: hour(-1).toISOString(),
    },
  ]);
  // The next failure is the same trouble. It is news again after a run that worked.
  expect(troubleOf({ ...on, readAt: hour(-1) }, runs)).toEqual([]);
  expect(troubleOf({ ...on, readAt: hour(-1) }, went(failed, "done", failed))).toHaveLength(1);
  const paused = { ...on, state: "paused" as const, stateAt: hour(1), pausedBecause: "too_long" };
  expect(troubleOf(paused, runs)).toMatchObject([{ kind: "paused", reason: "too_long" }]);
});
