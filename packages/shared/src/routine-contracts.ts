import { z } from "zod";
import { instant, personName, routineStart, uuid } from "./contracts.ts";
import { closeStarts } from "./routine-time.ts";
import { when } from "./when-contracts.ts";

const MOST_STARTS = 8;
/** As stored and sent. Rules for clocks can change later, and it still reads. */
export const whens = z
  .array(when)
  .min(1, "Choose when it runs.")
  .max(MOST_STARTS, `A routine has at most ${MOST_STARTS} times.`);
/** As someone chooses them. */
const chosenWhens = whens.check(({ value, issues }) => {
  const message = issues.length === 0 && closeStarts(value, new Date());
  if (message) {
    issues.push({ code: "custom", input: value, message });
  }
});

const name = personName.shape.name;
export const routineName = name;
const instruction = z.string().trim().min(1, "Say what to do.").max(10_000);

/** `finished` is one whose work is over. Only one that is on has a next time. */
export const routineState = z.enum(["on", "paused", "finished"]);
export type RoutineState = z.infer<typeof routineState>;
/** What can happen to one. Only its agent says that its work is over. */
export const routineChange = z.enum(["pause", "resume", "stop"]);
export type RoutineChange = z.infer<typeof routineChange>;

export const routineSettings = z.object({
  name,
  instruction,
  when: chosenWhens,
  /** Whether everyone who can use its agent sees it and its runs, or only one person. */
  isShared: z.boolean(),
});
export type RoutineSettings = z.infer<typeof routineSettings>;

export const routineSummary = routineSettings.omit({ instruction: true }).extend({
  id: uuid,
  when: whens,
  state: routineState,
  nextAt: instant.nullable(),
});
export type RoutineSummary = z.infer<typeof routineSummary>;
/** Read from the thread of the run, which goes on after it. */
export const routineRunState = z.enum(["working", "waits", "paused", "done", "stopped"]);
export type RoutineRunState = z.infer<typeof routineRunState>;
export const routineRun = z.object({
  id: uuid,
  conversationId: uuid,
  dueAt: instant,
  startedBy: routineStart,
  state: routineRunState,
});
export type RoutineRun = z.infer<typeof routineRun>;

export const routine = routineSummary.extend({
  instruction,
  agentId: uuid,
  /** The newest at the beginning. */
  runs: z.array(routineRun),
});
export type Routine = z.infer<typeof routine>;

export const changeRoutineInput = z.object({ change: routineChange.extract(["pause", "resume"]) });
/** The client picks the ID, so that repeating the request starts no second run. */
export const startRoutineInput = z.object({ runId: uuid });
