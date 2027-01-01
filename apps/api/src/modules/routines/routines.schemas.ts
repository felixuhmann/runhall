import { routineChoices, routineRef } from "@company/shared";
import { z } from "zod";
import { calledWhen } from "./events.rules.ts";

/** What `save_routine` and `control_routine` give back when they did something. Otherwise a sentence. */
export const changedRoutine = z.object({
  routine: routineRef,
  did: z.enum([
    "created",
    "changed",
    "paused",
    "resumed",
    "started",
    "ended",
    "trashed",
    "restored",
  ]),
  text: z.string(),
});
export type ChangedRoutine = z.infer<typeof changedRoutine>;

/** What `suggest_routine` gives back when a card stands in the thread. Otherwise a sentence. */
export const suggested = z.object({ suggestion: routineRef, text: z.string() });
export type Suggested = z.infer<typeof suggested>;

/** What `find_routines` gives back, as far as a step shows it. */
export const foundRoutines = z.object({ routines: z.array(z.unknown()) });

const settings = routineChoices.shape;

/** What an agent gives, with the names of what it means. */
export const askedInput = z.object({
  name: settings.name.optional(),
  instruction: settings.instruction.optional(),
  when: z.array(calledWhen).min(1).max(8).optional(),
  /** Null runs until it is ended. */
  runs: settings.runsLeft.optional(),
  answersIn: z.enum(["this_thread", "new_threads"]).optional(),
  who: z.enum(["only_me", "everyone"]).optional(),
  where: z.enum(["this_computer", "workspace"]).optional(),
  alsoHear: z.array(z.string().trim().min(1)).max(50).optional(),
});
