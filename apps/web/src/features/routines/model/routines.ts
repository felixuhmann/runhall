import { nextTime } from "@company/shared";
import type {
  ConversationEvent,
  MissedBecause,
  PauseReason,
  RoutineRun,
  RoutineRunState,
  RoutineSummary,
  RoutineTrouble,
  Thread,
} from "@company/shared";
import { useLocation, useSearchParams } from "react-router";
import { pauseText } from "@/features/chat/model/pauses";
import { formatDayAndTime } from "@/lib/format/time";

const PARAM = "routine";

/** The routine in the address, which stands beside whatever is open. */
export const useOpenRoutine = () => useSearchParams()[0].get(PARAM);

/** The same screen with another routine beside it, or with none. */
export function useRoutineAt() {
  const { pathname, search } = useLocation();
  return (routineId: string | null) => {
    const params = new URLSearchParams(search);
    if (routineId) {
      params.set(PARAM, routineId);
    } else {
      params.delete(PARAM);
    }
    return { pathname, search: params.toString() };
  };
}

/** Where the next screen begins its message with these words. */
export const writing = (text: string) => ({ write: text });
export const writtenIn = ({ state }: { state?: unknown }) =>
  typeof state === "object" && state !== null && "write" in state && typeof state.write === "string"
    ? state.write
    : null;

/** What the thread of a run begins with. */
export type RunBegan = Extract<ConversationEvent, { kind: "routine" }>;

export const routineStates: Record<RoutineSummary["state"], string> = {
  on: "Active",
  paused: "Paused",
  finished: "Finished",
};

/** Whether it runs now or could again. One that only ran once has nothing left to resume. */
export const canRun = (
  { state, runsLeft, when }: Pick<RoutineSummary, "state" | "runsLeft" | "when">,
  now = new Date(),
) => state === "on" || (runsLeft !== 0 && nextTime(when, now) !== null);

/** Whether its time has come. It stays while other work goes on in the thread where it answers. */
export const isDue = ({ nextAt }: Thread["returns"][number], now = Date.now()) =>
  Date.parse(nextAt) <= now;

export const runStates: Record<RoutineRunState, string> = {
  working: "Working",
  waits: "Waiting for a person",
  done: "Done",
  stopped: "Stopped",
  missed: "Missed",
  skipped: "Skipped",
  expired: "Expired",
  failed: "Failed",
};

/** Why its run failed. A model that someone picks in the thread of a run is not there in the next one. */
export const failureText = (reason: PauseReason) =>
  reason === "model_removed"
    ? "The model of its agent was removed, or its computer was disconnected. Choose a model in the settings of the agent, or ask the agent to run it in the workspace."
    : pauseText(reason, "Try again");

const missedText = (because: MissedBecause, computer: string | null) =>
  ({
    off: "Runhall was off",
    away: `${computer ?? "The computer"} was away until the next run`,
    busy: "Other work went on in its thread",
    working: "The last run still worked",
    failed: "The runs before it failed",
    access: "You could not use its agent then",
  })[because];

type Went = Pick<RoutineRun, "state" | "reason" | "computer" | "missedBecause">;

/**
 * Why a run did not do its work, or what it waits for. Null when its state says enough, or when it
 * failed for the reason why its routine was paused, which stands above all runs.
 */
export function whyOf(
  { state, reason, computer, missedBecause }: Went,
  pausedBecause: PauseReason | null = null,
): string | null {
  switch (state) {
    case "waits":
      return computer && `Begins once ${computer} is back`;
    case "missed":
      return missedBecause && missedText(missedBecause, computer);
    case "skipped":
      return reason
        ? `The run before it failed. ${failureText(reason)}`
        : "The last run still worked";
    case "expired":
      return "Nobody answered before the next run";
    case "failed": {
      const why = reason && failureText(reason);
      return pausedBecause && why === failureText(pausedBecause) ? null : why;
    }
    case "working":
    case "done":
    case "stopped":
      return null;
  }
}

/** What the inbox says about a routine: in one line, and why. */
export function describeTrouble(trouble: RoutineTrouble): { line: string; why: string } {
  switch (trouble.kind) {
    case "missed": {
      const { because, computer, dueAt } = trouble;
      return {
        line: "Missed a run",
        why: `${formatDayAndTime(dueAt)}. ${missedText(because, computer)}`,
      };
    }
    case "failed":
      return { line: "Its last run failed", why: failureText(trouble.reason) };
    case "paused":
      return {
        line: "Paused after failures",
        why: failureText(trouble.reason),
      };
    case "unavailable":
      return { line: "Works without some of its tools", why: trouble.reasons.join("\n") };
  }
}
