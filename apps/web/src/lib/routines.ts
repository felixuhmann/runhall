import { nextTime } from "@company/shared";
import type { ConversationEvent, RoutineSummary, Thread } from "@company/shared";
import { useLocation, useSearchParams } from "react-router";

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

export const runStates = {
  working: "Working",
  waits: "Waiting for a person",
  paused: "Paused",
  done: "Done",
  stopped: "Stopped",
};
