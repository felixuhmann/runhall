import { z } from "zod";
import { computerProblem } from "../computers/computer.ts";

/** How a command stands, as far as Runhall knows. */
export const commandOutcome = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("running") }),
  z.object({ kind: z.literal("ended"), exitCode: z.number() }),
  /** Someone stopped it, or the computer did because of its output or its time. */
  z.object({
    kind: z.literal("stopped"),
    because: z.enum(["asked", "too_much_output", "too_long", "disk_full"]),
  }),
  /** It never ran. `problem` is why the computer is off, if that is the reason. */
  z.object({ kind: z.literal("not_run"), problem: computerProblem.nullable() }),
  /** It may have run, and nobody can say to what end. */
  z.object({ kind: z.literal("unknown"), problem: computerProblem.nullable() }),
]);
export type CommandOutcome = z.infer<typeof commandOutcome>;
/** How a command stands right now, with the end of its output. */
export const commandNow = z.object({ outcome: commandOutcome, output: z.string() });
export type CommandNow = z.infer<typeof commandNow>;
/** The command that a run waits for, with the end of its output. */
export const awaitedCommand = z.object({
  id: z.string(),
  command: z.string(),
  output: z.string(),
  /** As many computers are awake as the server allows. */
  isWaiting: z.boolean(),
});
export type AwaitedCommand = z.infer<typeof awaitedCommand>;
