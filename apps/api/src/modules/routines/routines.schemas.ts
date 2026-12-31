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

/** What `find_routines` gives back, as far as a step shows it. */
export const foundRoutines = z.object({ routines: z.array(z.unknown()) });
