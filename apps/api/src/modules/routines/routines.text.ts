import { z } from "zod";

export const foundRoutines = z.object({ routines: z.array(z.unknown()) });
