import { happenedInWords, hasEvents, isGone, MOST_EVENT_RUNS, nextTime } from "@company/shared";
import type {
  ConversationEvent,
  ListedRoutine,
  MissedBecause,
  PastRun,
  PauseReason,
  Routine,
  RoutinePause,
  RoutineRun,
  RoutineRunState,
  RoutineSummary,
  RoutineTrouble,
  Thread,
} from "@company/shared";
import { useLocation, useSearchParams, matchPath } from "react-router";
import { agentsPath } from "@/features/agents/model/agents";
import { pauseText } from "@/features/chat/model/pauses";
import { formatDayAndTime, formatDayWithin } from "@/lib/format/time";

export const routinesPath = (workspaceId: string) => `${agentsPath(workspaceId)}/routines`;
export const routinePath = (workspaceId: string, routineId: string) =>
  `${routinesPath(workspaceId)}/${routineId}`;

const PARAM = "routine";
const CHATS = [
  "/w/:workspaceId/agents/:agentId",
  "/w/:workspaceId/agents/:agentId/threads/:conversationId",
  "/w/:workspaceId/agents/threads/:conversationId",
];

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

/** Leads to a routine: beside the chat where there is one, and else to its page. */
export function useRoutineLink() {
  const { pathname } = useLocation();
  const at = useRoutineAt();
  const chat = CHATS.map((path) => matchPath(path, pathname)).find((match) => match !== null);
  return (workspaceId: string, routineId: string) =>
    chat ? at(routineId) : routinePath(workspaceId, routineId);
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

/**
 * Whether it runs now or could again. One that only ran once has nothing left to resume, and one that
 * waits for something which was deleted needs another start first.
 */
export const canRun = (
  { state, runsLeft, when }: Pick<RoutineSummary, "state" | "runsLeft" | "when">,
  now = new Date(),
) =>
  state === "on" ||
  (runsLeft !== 0 &&
    !when.some((start) => start.on === "event" && isGone(start)) &&
    (hasEvents(when) || nextTime(when, now) !== null));

/** Whether its time has come. It stays while other work goes on in the thread where it answers. */
export const isDue = ({ nextAt }: Pick<Thread["returns"][number], "nextAt">, now = Date.now()) =>
  nextAt !== null && Date.parse(nextAt) <= now;

/** Such as “tomorrow, 08:30”. Null for one without a next time. */
export function nextText(
  { nextAt, answersIn }: Pick<RoutineSummary, "nextAt" | "answersIn">,
  now = new Date(),
): string | null {
  if (nextAt === null) {
    return null;
  }
  if (isDue({ nextAt }, now.getTime())) {
    return answersIn ? "once nothing else goes on in its thread" : "now";
  }
  return formatDayWithin(nextAt, now);
}

/** Whether it is on, or who or what paused it. */
export function stateText(
  { state, pausedBy, pausedBecause }: Pick<ListedRoutine, "state" | "pausedBy" | "pausedBecause">,
  userId: string,
): string {
  if (pausedBecause) {
    return describePause(pausedBecause).title;
  }
  if (state !== "paused" || !pausedBy) {
    return routineStates[state];
  }
  return `Paused by ${pausedBy.id === userId ? "you" : pausedBy.name}`;
}

const newest = (one: string | undefined, other: string | undefined) =>
  (other ?? "").localeCompare(one ?? "", "en");

/** The groups of the page in their order, without those that have none. */
export function groupsOf(routines: Array<ListedRoutine>) {
  const fine = routines.filter(({ trouble }) => trouble.length === 0);
  const inState = (state: RoutineSummary["state"]) => fine.filter((it) => it.state === state);
  return [
    {
      name: "Needs attention",
      routines: needAttention(routines).toSorted((one, other) =>
        newest(one.trouble[0]?.at, other.trouble[0]?.at),
      ),
    },
    {
      name: "Scheduled",
      // Those without a next time come last.
      routines: inState("on").toSorted((one, other) =>
        (one.nextAt ?? "z").localeCompare(other.nextAt ?? "z", "en"),
      ),
    },
    { name: "Paused", routines: inState("paused") },
    {
      name: "Finished",
      routines: inState("finished").toSorted((one, other) =>
        newest(one.last?.dueAt, other.last?.dueAt),
      ),
    },
  ].filter((group) => group.routines.length > 0);
}

/** The same ones that have a line in the inbox of whoever they belong to. */
export const needAttention = <It extends Pick<ListedRoutine, "trouble">>(routines: Array<It>) =>
  routines.filter(({ trouble }) => trouble.length > 0);

const waitsForGone = (reason: RoutinePause) =>
  typeof reason === "object" && reason.kind === "start_gone";

/** Trying it again helps only where its runs failed, and not where a start waits for what is gone. */
export const hasFailed = ({ trouble }: Pick<ListedRoutine, "trouble">) =>
  trouble.some((it) => it.kind === "failed" || (it.kind === "paused" && !waitsForGone(it.reason)));

const runStates: Record<RoutineRunState, string> = {
  working: "Working",
  waits: "Waits for a person",
  done: "Done",
  stopped: "Stopped",
  missed: "Missed",
  skipped: "Skipped",
  expired: "Expired",
  failed: "Failed",
};

/** What became of a run. `isMine` is whether it waits for whoever looks. */
export function outcomeText({ state, computer }: Pick<Went, "state" | "computer">, isMine = false) {
  if (state !== "waits") {
    return runStates[state];
  }
  if (computer) {
    return "Waits for a computer";
  }
  return isMine ? "Waits for you" : runStates.waits;
}

export const timeOf = ({ dueAt, startedBy }: Pick<RoutineRun, "dueAt" | "startedBy">) =>
  formatDayAndTime(dueAt) + (startedBy === "hand" ? ", by hand" : "");

/** Its time and what started it. */
export const runName = (run: Pick<RoutineRun, "dueAt" | "startedBy" | "happened">) =>
  timeOf(run) + (run.happened ? `, ${happenedInWords(run.happened)}` : "");

/** Such as 40 s, 2 min or 1 h 5 min. */
export function tookText(seconds: number): string {
  if (seconds < 59.5) {
    return `${Math.max(1, Math.round(seconds))} s`;
  }
  const minutes = Math.round(seconds / 60);
  const rest = minutes % 60;
  return minutes < 60
    ? `${minutes} min`
    : `${Math.floor(minutes / 60)} h${rest > 0 ? ` ${rest} min` : ""}`;
}

/** What a run did, or why it did nothing. */
export function happenedText(run: PastRun, pausedBecause: Routine["pausedBecause"]): string {
  const { line, state } = run;
  if (line) {
    return line;
  }
  const why = whyOf(run, pausedBecause);
  if (why) {
    return why;
  }
  const words: Partial<Record<RoutineRunState, string>> = {
    waits: "Nobody answered yet",
    done: "Nothing to say",
    stopped: "Someone stopped it",
    failed: "For the reason above",
  };
  return words[state] ?? "";
}

/** Why its run failed. A model that someone picks in the thread of a run is not there in the next one. */
const failureText = (reason: PauseReason) =>
  reason === "model_removed"
    ? "The model of its agent was removed, or its computer was disconnected. Choose a model in the settings of the agent, or ask the agent to run it in the workspace."
    : pauseText(reason, "Try again");

/** Why Runhall paused it: what is the matter, and what someone can do about it. */
export const describePause = (reason: RoutinePause): { title: string; why: string } =>
  typeof reason === "object" && reason.kind === "start_gone"
    ? {
        title:
          reason.what === "person"
            ? `Paused, because ${reason.name} left`
            : `Paused, because the ${reason.what} ${reason.name} was deleted`,
        why: "One of its starts waits for that. Edit it to give it another one.",
      }
    : { title: "Paused after failures", why: failureText(reason) };

const missedText = (because: MissedBecause, computer: string | null) =>
  ({
    off: "Runhall was off",
    away: `${computer ?? "The computer"} was away until the next run`,
    busy: "Other work went on in its thread",
    working: "The last run still worked",
    failed: "The runs before it failed",
    access: "You could not use its agent then",
    limit: `More than ${MOST_EVENT_RUNS} things that start it happened within an hour. The others started nothing`,
  })[because];

type Went = Pick<RoutineRun, "state" | "reason" | "computer" | "missedBecause">;

/**
 * Why a run did not do its work, or what it waits for. Null when its state says enough, or when it
 * failed for the reason why its routine was paused, which stands above all runs.
 */
export function whyOf(
  { state, reason, computer, missedBecause }: Went,
  pausedBecause: RoutinePause | null = null,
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
      return pausedBecause && why === describePause(pausedBecause).why ? null : why;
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
    case "paused": {
      const { title: line, why } = describePause(trouble.reason);
      return { line, why };
    }
    case "unavailable":
      return { line: "Works without some of its tools", why: trouble.reasons.join("\n") };
    case "overdue":
      return {
        line: "Did not start",
        why: `It was due ${formatDayWithin(trouble.dueAt)}. Whoever runs this server can check that its worker runs.`,
      };
  }
}
