import { z } from "zod";
import { deviceModel } from "../devices/harness.ts";
import { shownIn } from "../local-time.ts";
import { id } from "../primitives.ts";
import { LEAST_MINUTES } from "./change-start.ts";
import type { ChangeStart } from "./change-start.ts";
import { isGone } from "./event-start.ts";
import { routineSettings } from "./routine.ts";
import type { RoutinePause, RoutineState, When } from "./routine.ts";
import { canStartAnytime, isTimed, nextStart } from "./time.ts";
import type { LastTimes } from "./time.ts";

const RUNS = "Give a number from 1 to 1000.";

/** The settings that someone can change. Whom it is for and where it answers never do. */
export const routineChoices = routineSettings
  .pick({ name: true, instruction: true, when: true })
  .extend({
    /** How many times it still runs by itself. Null goes on until someone ends it. */
    runsLeft: z.int(RUNS).min(1, RUNS).max(1000, RUNS).nullable(),
    /** The computer of its person that its new threads use. Null for the workspace. */
    computer: deviceModel.nullable(),
    /** The others who hear of it, besides whoever asked for it. */
    alsoHear: z.array(id).max(50),
  });
export type RoutineChoices = z.infer<typeof routineChoices>;

/**
 * The client picks the ID, so that repeating the request adds one. With that of a suggestion it adds what
 * the agent proposed, which answers where that says. Any other answers in new threads.
 */
export const createRoutineInput = routineChoices.extend({
  id,
  agentId: id,
  isShared: routineSettings.shape.isShared,
});
export type CreateRoutineInput = z.infer<typeof createRoutineInput>;

export const editRoutineInput = z.object({
  /** The one that the caller saw. */
  revision: z.int(),
  /** Only what they changed. */
  changes: routineChoices.partial(),
});
export type EditRoutineInput = z.infer<typeof editRoutineInput>;

/** Why a routine cannot be saved, and which of its settings has to change. */
export interface SaveProblem {
  field: keyof RoutineChoices;
  text: string;
}

export const GONE_START = "Something that its start names was deleted.";
export const SAME_LOOK = "Two of its starts look at the same thing. Take one out.";
export const NO_RUN_LEFT = "It has no run left.";

/** Whether one of its starts names something that was deleted. Then nothing may switch it on. */
export const isStuck = (when: Array<When>) =>
  when.some((start) => start.on === "event" && isGone(start));

/** Whether it has work left: a next time, or something that can happen or be new. */
export const goesOn = (
  { when, runsLeft }: { when: Array<When>; runsLeft: number | null },
  nextAt: Date | null,
) => nextAt !== null || (runsLeft !== 0 && canStartAnytime(when));

const byTime = (all: Array<When>) => all.filter(isTimed);
const byEvent = (all: Array<When>) => all.filter((one) => one.on === "event");

/**
 * In one order and without the names, because an ID says enough. In the input of a tool a name is one of
 * its words.
 */
const keyOf = (value: unknown, isInput = false): string => {
  if (Array.isArray(value)) {
    return `[${value.map((it) => keyOf(it, isInput)).join()}]`;
  }
  if (typeof value !== "object" || value === null) {
    return JSON.stringify(value);
  }
  const parts = Object.entries(value)
    .filter(([key, it]) => (isInput || key !== "name") && it !== undefined)
    .map(([key, it]) => `${JSON.stringify(key)}:${keyOf(it, isInput || key === "input")}`);
  return `{${parts.toSorted().join()}}`;
};
export const areSameStarts = (one: Array<When>, other: Array<When>) => keyOf(one) === keyOf(other);

/** Whether two starts ask the same tool the same. Another interval makes no difference. */
export function looksTwice(when: ReadonlyArray<Pick<ChangeStart, "tool" | "input"> | When>) {
  const looks = when.flatMap((one) =>
    "tool" in one ? `${one.tool} ${keyOf(one.input, true)}` : [],
  );
  return new Set(looks).size < looks.length;
}

/** How a routine stands before someone saves it. */
export interface Standing extends LastTimes {
  state: RoutineState;
  pausedBecause: RoutinePause | null;
  when: Array<When>;
  runsLeft: number | null;
  nextAt: Date | null;
}

const waitsForGone = (reason: RoutinePause | null) =>
  typeof reason === "object" && reason?.kind === "start_gone";

/**
 * New times for one whose work was over are new work. One that Runhall paused because a start waited for
 * something that is gone goes on once it has other starts. Any other paused one stays paused.
 */
const startsAgain = (
  { state, pausedBecause }: Standing,
  { isGiven, isGone: hasGone }: { isGiven: boolean; isGone: boolean },
) =>
  (state === "finished" && isGiven) ||
  (state === "paused" && waitsForGone(pausedBecause) && !hasGone);

/** Why it would never run. */
const noneLeft = (runsLeft: number | null, now: Date, timeZone: string): SaveProblem =>
  runsLeft === 0
    ? { field: "runsLeft", text: NO_RUN_LEFT }
    : {
        field: "when",
        text: `It is ${shownIn(now.toISOString(), timeZone)} now. Give a time after that, and at least ${LEAST_MINUTES} minutes after its last run.`,
      };

/**
 * What becomes of a routine when someone saves these starts and runs, or why they cannot. The form asks
 * the same before it sends them. `isGiven` is whether they chose either of the two just now.
 */
export function planStarts(
  old: Standing | null,
  { when, runsLeft, isGiven }: Pick<Standing, "when" | "runsLeft"> & { isGiven: boolean },
  { now, timeZone }: { now: Date; timeZone: string },
):
  | { problem: SaveProblem }
  | { state: RoutineState; nextAt: Date | null; isAgain: boolean; listensAnew: boolean } {
  if (looksTwice(when)) {
    return { problem: { field: "when", text: SAME_LOOK } };
  }
  const gone = isStuck(when);
  const isAgain = old !== null && startsAgain(old, { isGiven, isGone: gone });
  const state = !old || isAgain ? "on" : old.state;
  if (gone && (state === "on" || isGiven)) {
    return { problem: { field: "when", text: GONE_START } };
  }
  // A time that is due and waits for its thread stays when only other settings change.
  const isSameTime =
    old?.state === "on" &&
    old.runsLeft === runsLeft &&
    areSameStarts(byTime(old.when), byTime(when));
  const nextAt = isSameTime ? old.nextAt : nextStart({ when, runsLeft }, old, now);
  if ((state === "on" || isGiven) && !goesOn({ when, runsLeft }, nextAt)) {
    return { problem: noneLeft(runsLeft, now, timeZone) };
  }
  return {
    state,
    nextAt: state === "on" ? nextAt : null,
    isAgain,
    // What happened before it waited for this starts nothing.
    listensAnew: isAgain || (old !== null && !areSameStarts(byEvent(old.when), byEvent(when))),
  };
}
