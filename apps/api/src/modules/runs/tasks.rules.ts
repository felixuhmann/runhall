import { pauseReason, waitReason } from "@company/shared";
import type { RunStatus } from "@company/shared";

/**
 * Even a finished child keeps its caller busy until the caller has taken its report. An answer is no
 * result while a card of the thread is open, because a decision goes on with the work.
 */
export function stateOf(
  run: { status: RunStatus; reason: unknown },
  agentId: string,
  open: Array<{ state: string; waitingFor: unknown; waitingAgentId: string | null }>,
  hasRequest: boolean,
) {
  if (
    run.status === "running" ||
    run.status === "queued" ||
    open.some(({ state }) => state !== "waiting")
  ) {
    return { state: "working", waitingFor: null, waitingAgentId: null } as const;
  }
  if (run.status === "paused") {
    return {
      state: "waiting",
      waitingFor: pauseReason.parse(run.reason),
      waitingAgentId: agentId,
    } as const;
  }
  if (hasRequest) {
    return { state: "waiting", waitingFor: "request", waitingAgentId: agentId } as const;
  }
  const [child] = open;
  if (child) {
    return {
      state: "waiting",
      waitingFor: waitReason.parse(child.waitingFor),
      waitingAgentId: child.waitingAgentId,
    } as const;
  }
  return { state: run.status, waitingFor: null, waitingAgentId: null } as const;
}
