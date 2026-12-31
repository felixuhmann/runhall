import { routineRef } from "@company/shared";
import { z } from "zod";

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
