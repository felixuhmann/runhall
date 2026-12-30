import { routineRef, routineRunState, routineStart, shownIn } from "@company/shared";
import type { RoutineChange, RoutineRunState, RoutineState, When } from "@company/shared";
import { z } from "zod";

/** Everything that starts one. */
export type Starts = Array<When>;
export type RunState = RoutineRunState;

const ENDS = { pause: "paused", resume: "on", stop: "finished" } as const satisfies Record<
  RoutineChange,
  RoutineState
>;

/** One whose work is over is not paused as well. It runs again only when someone resumes it. */
export const stateAfter = (state: RoutineState, change: RoutineChange): RoutineState =>
  state === "finished" && change === "pause" ? state : ENDS[change];

/** Whether the next run can begin without two of them side by side. */
export const isOver = (state: RoutineRunState) => state === "done" || state === "stopped";

/** Of what the last run answered. More than that is in its thread. */
export const LAST_LENGTH = 4000;

const lastRun = z.object({
  at: z.iso.datetime(),
  state: routineRunState,
  text: z.string(),
  threadId: z.uuid(),
});
export type LastRun = z.infer<typeof lastRun>;

/**
 * Begins a run, in a thread of its own or in the one where the routine answers. It keeps the
 * instruction, so a later change of the routine is not here.
 */
export const routineStarted = z.object({
  routine: routineRef,
  text: z.string(),
  /** The time it was for. */
  at: z.iso.datetime(),
  timeZone: z.string(),
  startedBy: routineStart,
  /** Whether it answers in a thread that was there before, where the agent sees what it did last. */
  isBack: z.boolean(),
  /** Whether its time does not come again. */
  isLast: z.boolean(),
  /** Null when there is none, and when the agent is back in the thread that has it. */
  last: lastRun.nullable(),
});
export type RoutineStarted = z.infer<typeof routineStarted>;

const ENDED = {
  working: "It still works.",
  waits: "It waits for a person.",
  paused: "It is paused until a person continues it.",
  stopped: "A person stopped it.",
  done: "",
} satisfies Record<RoutineRunState, string>;

function lastInWords({ at, state, text, threadId }: LastRun, timeZone: string) {
  const answer = text ? `It answered:\n${text}` : "It has no answer.";
  return [
    `Your last run was for ${shownIn(at, timeZone)}, in thread ${threadId}. ${ENDED[state]}`.trim(),
    answer,
  ].join(" ");
}

/** What the model hears instead of the words of a person. */
export function routineMessage({
  routine,
  text,
  at,
  timeZone,
  startedBy,
  isBack,
  isLast,
  last,
}: RoutineStarted): string {
  return [
    `${isBack ? "You are back in this thread. " : ""}This is a run of your routine “${routine.name}” (routine ID ${routine.id}) for ${shownIn(at, timeZone)}, ${timeZone}. ${startedBy === "hand" ? "A person started it by hand." : "It started by itself."} Nobody is watching this thread, and nobody reads your answer unless you say so.`,
    `Do now what the instruction says:\n${text}`,
    isBack
      ? "What stands above is from before, so look again at what can have changed."
      : last
        ? lastInWords(last, timeZone)
        : "It is the first run.",
    "When there is something to say, call flag_result with one line and give the whole result in your answer. There is something to say when the instruction asks for a result each time, or when you found or did what its people need to know. Otherwise do not call flag_result, and end with one short sentence. Then nobody is disturbed.",
    isLast
      ? "This is its last run, so there is something to say in any case, also when nothing changed. You cannot add or change routines here. When someone should look again later, say so in your answer, and a person decides."
      : "In this run you cannot add or change routines. When the work of this routine is over for good, end it with control_routine and stop.",
  ].join("\n\n");
}
