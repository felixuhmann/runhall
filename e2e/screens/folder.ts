import { z } from "zod";

/** Where `pnpm run screens:record` keeps the answers and the pictures. Git leaves this folder alone. */
export const ANSWERS = ".local/screens/answers";

/**
 * What `answers.spec.ts` saved: the moment, and the addresses that each file of answers is for. In the
 * threads at `unsent` someone also sends a message that does not arrive.
 */
export const recorded = z.object({
  at: z.string(),
  visits: z.array(
    z.object({ who: z.string(), paths: z.array(z.string()), unsent: z.array(z.string()) }),
  ),
});
export const harOf = (who: string) => `${ANSWERS}/${who}.har`;
