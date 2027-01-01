import { createHash } from "node:crypto";
import { LEAST_MINUTES, MOST_FAILURES } from "@company/shared";
import type { ChangeStart, When } from "@company/shared";
import { z } from "zod";
import { inOrder } from "../tools/answers.rules.ts";
import type { NoAnswer } from "../tools/changes.rules.ts";

export const changeStartsIn = (when: Array<When>): Array<ChangeStart> =>
  when.filter((start) => start.on === "change");

/** The same however the input is ordered. Another interval looks at the same thing. */
export const startKey = ({ tool, input }: Pick<ChangeStart, "tool" | "input">) =>
  createHash("sha256")
    .update(JSON.stringify([tool, inOrder(input)]))
    .digest("base64url");

export const minutesAfter = (at: Date, minutes: number) =>
  new Date(at.getTime() + minutes * 60_000);

/** When a start last looked, and how many looks failed since. */
const lookedAt = z.object({ start: z.string(), at: z.iso.datetime(), failures: z.int() });
/**
 * When a routine should have looked again, by when it last really did. A look that is only put off moves its
 * next one, and not this. Null when it waits for nothing new. Nobody looked before `since`, when it was
 * paused. The looks that failed have a line of their own after the last of them.
 */
export function looksDue(when: Array<When>, looked: unknown, since: Date): Date | null {
  const last = new Map(
    lookedAt
      .array()
      .parse(looked)
      .map((one) => [one.start, one]),
  );
  const due = changeStartsIn(when).flatMap((start) => {
    const its = last.get(startKey(start));
    const wait = start.every + (its && its.failures > 0 ? LEAST_MINUTES : 0);
    return its ? minutesAfter(new Date(its.at), wait).getTime() : [];
  });
  return due.length > 0 ? new Date(Math.max(Math.min(...due), since.getTime())) : null;
}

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
  { because, reason }: Pick<NoAnswer, "because" | "reason">,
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
