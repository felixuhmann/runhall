import { MAC } from "@company/shared";
import type { Change, RequestCard } from "@company/shared";

/** Whether someone can allow more on this card than its one call, or did so for its routine. */
export const canAllowMore = ({
  kind,
  state,
  allowance,
}: {
  kind: string;
  state: string;
  allowance: string | null;
}) => kind === "approval" && (state === "open" || state === "expired" || allowance === "routine");

/**
 * How far a call on the computer of the person is, and null for any other call. `change` is what its
 * result says, and `isRunning` whether the allowed call was sent.
 */
export function macStatusOf(
  { tool, result }: { tool: string; result: unknown },
  change: Change | null,
  isRunning: boolean,
): RequestCard["mac"] {
  if (tool !== MAC) {
    return null;
  }
  if (result === null) {
    return isRunning ? "running" : "waiting";
  }
  return change?.kind === "mac" ? change.status : "not_run";
}
