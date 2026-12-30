import type {
  ConversationEvent,
  RoutineRun,
  RoutineRunState,
  RoutineSummary,
  RoutineTrouble,
} from "@company/shared";
import { useLocation, useSearchParams } from "react-router";
import { formatDay, pauseText } from "./messages.ts";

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

type Went = Pick<RoutineRun, "state" | "reason" | "computer" | "conversationId">;

/** Why a run did not do its work, or what it waits for. Null when its state says enough. */
export function whyOf({ state, reason, computer, conversationId }: Went): string | null {
  switch (state) {
    case "waits":
      return computer && `Begins once ${computer} is back`;
    case "missed":
      return conversationId === null
        ? "Runhall was off"
        : `${computer ?? "The computer"} was away until the next run`;
    case "skipped":
      return reason ? pauseText(reason, "Try again") : "The last run still worked";
    case "expired":
      return "Nobody answered before the next run";
    case "failed":
      return reason && pauseText(reason, "Try again");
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
      const { computer, conversationId, dueAt } = trouble;
      return {
        line: `Missed its run of ${formatDay(dueAt)}`,
        why: whyOf({ state: "missed", reason: null, computer, conversationId }) ?? "",
      };
    }
    case "failed":
      return { line: "Its last run failed", why: pauseText(trouble.reason, "Try again") };
    case "paused":
      return {
        line: "Paused, because its runs failed",
        why: pauseText(trouble.reason, "Try again"),
      };
    case "unavailable":
      return { line: "Works without some of its tools", why: trouble.reasons.join("\n") };
  }
}
