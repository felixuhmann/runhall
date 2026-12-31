import { z } from "zod";
import { id } from "../primitives.ts";

export const routineStart = z.enum(["time", "hand", "event"]);
export type RoutineStart = z.infer<typeof routineStart>;
/** What stands for a routine wherever its name shows. */
export const routineRef = z.object({ id, name: z.string() });
