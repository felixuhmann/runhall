import { createHash } from "node:crypto";
import { LEAST_MINUTES, MOST_FAILURES } from "@company/shared";
import type { ChangeStart, When } from "@company/shared";
import { z } from "zod";
import type { Answer } from "../tools/changes.rules.ts";

export const changeStartsIn = (when: Array<When>): Array<ChangeStart> =>
  when.filter((start) => start.on === "change");

/** The same however the input is ordered. Another interval looks at the same thing. */
export const startKey = ({ tool, input }: Pick<ChangeStart, "tool" | "input">) =>
  createHash("sha256")
    .update(
      JSON.stringify([tool, input], (_key, value: unknown) =>
        typeof value === "object" && value !== null && !Array.isArray(value)
          ? Object.fromEntries(
              Object.entries(value).toSorted(([one], [other]) => (one < other ? -1 : 1)),
            )
          : value,
      ),
    )
    .digest("base64url");

export const minutesAfter = (at: Date, minutes: number) =>
  new Date(at.getTime() + minutes * 60_000);

/** Why Runhall cannot look for a routine, and since when. */
export const watchProblem = z.object({ reason: z.string(), at: z.iso.datetime() });
type WatchProblem = z.infer<typeof watchProblem>;

/** These last until someone does something about it. */
const LASTING = new Set(["signed_out", "gone", "not_allowed", "invalid"]);

/**
 * What a look that failed leaves behind. A server that is away for a moment is no news, so its people hear
 * of it only after several looks. Until then the next one comes as soon as it may.
 */
export function afterFailure(
  { failures, problem }: { failures: number; problem: WatchProblem | null },
  { because, reason }: Pick<Extract<Answer, { kind: "not_read" }>, "because" | "reason">,
  { every }: Pick<ChangeStart, "every">,
  now: Date,
) {
  const count = failures + 1;
  const isTold = problem !== null || LASTING.has(because) || count >= MOST_FAILURES;
  return {
    failures: count,
    nextAt: minutesAfter(now, isTold ? every : LEAST_MINUTES),
    // The same trouble is no news again.
    problem: isTold
      ? { reason, at: problem?.reason === reason ? problem.at : now.toISOString() }
      : null,
  };
}
