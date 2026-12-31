import { MOST_EVENT_RUNS } from "@company/shared";
import type {
  EventStart,
  MissedBecause,
  PauseReason,
  RoutineEvent,
  RoutineOutcome,
  RoutineState,
  When,
} from "@company/shared";
import { HOUR_MS, STILL_USEFUL_MS } from "./routines.rules.ts";

/** Something that a person or their agent did, as the row says that `source` and `id` name. */
export interface Noted {
  source: "work_event" | "issue_revision" | "issue_comment" | "sales_activity";
  id: string;
  at: Date;
  /** What the activity calls it. Null for an issue that was added and for a comment on one. */
  kind: string | null;
  /** Null once it is deleted, and for what starts no routine, such as a project. */
  about: "issue" | "deal" | "contact" | "company" | null;
  /** Whether a label was put on it, or an import made it instead of filling it. */
  isAdded: boolean;
  status: string | null;
  stage: string | null;
  project: string | null;
  assignee: string | null;
  owner: string | null;
  /** The one that it got or lost. */
  label: string | null;
  labels: Array<string>;
}

const OF_DEAL: Record<string, RoutineEvent> = {
  created: "deal_added",
  imported: "deal_added",
  stage: "deal_moved",
  won: "deal_won",
  lost: "deal_lost",
};

/** Null for all that starts no routine. */
export function eventOf({ source, kind, about, isAdded }: Noted): RoutineEvent | null {
  if (about === null) {
    return null;
  }
  if (source === "issue_revision") {
    return "issue_added";
  }
  if (source === "issue_comment" || (source === "sales_activity" && kind === "comment")) {
    return "comment_added";
  }
  // An import also says so for what was there before.
  if (source === "sales_activity" || kind === null || (kind === "imported" && !isAdded)) {
    return null;
  }
  switch (about) {
    case "issue":
      return kind === "status"
        ? "issue_moved"
        : kind === "label" && isAdded
          ? "issue_labeled"
          : null;
    case "deal":
      return OF_DEAL[kind] ?? null;
    case "contact":
      return kind === "created" || kind === "imported" ? "contact_added" : null;
    case "company":
      return null;
  }
}

/** Whether this start waits for it, with its whole filter. */
export function fits(start: EventStart, event: RoutineEvent, noted: Noted): boolean {
  // An issue also gets the labels that it is added with.
  const isLabeled =
    event === "issue_added" && start.event === "issue_labeled" && noted.labels.length > 0;
  if (start.event !== event && !isLabeled) {
    return false;
  }
  const { about, status, stage, project, assignee, owner, label } = noted;
  const has: Record<string, ReadonlyArray<string | null> | undefined> = {
    about: [about],
    status: [status],
    stage: [stage],
    project: [project],
    assignee: [assignee],
    owner: [owner],
    label: event === "issue_labeled" ? [label] : noted.labels,
  };
  return Object.entries<string | { id: string } | undefined>(start.only).every(
    ([key, wanted]) =>
      wanted === undefined ||
      has[key]?.includes(typeof wanted === "object" ? wanted.id : wanted) === true,
  );
}

export const isAwaited = (when: ReadonlyArray<When>, event: RoutineEvent, noted: Noted) =>
  when.some((start) => start.on === "event" && fits(start, event, noted));

/** A start of a routine by an event, one that waits for its thread, or the line that says that there were too many. */
export interface Start {
  id: string;
  at: Date;
  isLimit: boolean;
}

/** How a routine stands when something happened that it waits for. */
export interface Standing {
  state: RoutineState;
  listensSince: Date;
  /** Whether whoever it works for can still use its agent. */
  isForSomeone: boolean;
  /** Why its last failures let no other run begin now. */
  held: { by: PauseReason; isOver: boolean } | null;
  /** Whether nothing else goes on in the thread where it answers. */
  isFree: boolean;
  starts: ReadonlyArray<Start>;
}

/** Without a run, `end` is what its history says instead. */
export type Next =
  | { does: "nothing" | "begin" | "wait" }
  | { does: "pause"; because: PauseReason }
  | { does: "end"; outcome: RoutineOutcome };

const missed = (because: MissedBecause): Next => ({
  does: "end",
  outcome: { kind: "missed", because },
});

/**
 * What becomes of it for this routine. It does nothing when the routine did not wait for it then, had it
 * already or has a line within an hour that says that there were too many. The limit counts the hour
 * before it, whatever began first, so an older one that comes later has its own.
 */
export function startFor(
  { id, at }: Pick<Noted, "id" | "at">,
  { state, listensSince, isForSomeone, held, isFree, starts }: Standing,
  now: Date,
): Next {
  if (state !== "on" || at < listensSince || starts.some((start) => start.id === id)) {
    return { does: "nothing" };
  }
  const sinceThen = (start: Start) => at.getTime() - start.at.getTime();
  const before = starts.filter((start) => {
    const since = sinceThen(start);
    return !start.isLimit && since < HOUR_MS && (since > 0 || (since === 0 && start.id < id));
  });
  if (before.length >= MOST_EVENT_RUNS) {
    const isTold = starts.some((start) => start.isLimit && Math.abs(sinceThen(start)) < HOUR_MS);
    return isTold ? { does: "nothing" } : missed("limit");
  }
  if (!isForSomeone) {
    return missed("access");
  }
  if (held) {
    return held.isOver
      ? { does: "pause", because: held.by }
      : { does: "end", outcome: { kind: "skipped", reason: held.by } };
  }
  if (isFree) {
    return { does: "begin" };
  }
  return now.getTime() - at.getTime() < STILL_USEFUL_MS ? { does: "wait" } : missed("busy");
}
