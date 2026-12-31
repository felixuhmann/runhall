import { isTimed, shownIn, whens, whensInWords } from "@company/shared";
import type { Routine, When } from "@company/shared";
import type { RoutineRow } from "./routines.repository.ts";

export const timesOf = (row: Pick<RoutineRow, "when">) => whens.parse(row.when);

const zonesOf = (all: Array<When>) => [
  ...new Set(all.flatMap((start) => (isTimed(start) ? [start.timeZone] : []))),
];

/** All its starts, and the time zones of those that are times. */
export const startsInWords = (all: Array<When>) => [whensInWords(all), ...zonesOf(all)].join(", ");

/** Its next time in the zone of its first start by time. */
function nextInWords({ nextAt, ...row }: Pick<RoutineRow, "when" | "nextAt">) {
  const [zone] = zonesOf(timesOf(row));
  return nextAt && zone ? shownIn(nextAt.toISOString(), zone) : null;
}

/** When it runs next, for one that is on. Without a time it waits for something. */
export const nextToTell = (row: Pick<RoutineRow, "when" | "nextAt">) =>
  nextInWords(row) ?? "when that happens";

export function found(row: RoutineRow, [last]: Routine["runs"]) {
  return {
    id: row.id,
    name: row.name,
    state: row.state,
    when: startsInWords(timesOf(row)),
    next: nextInWords(row),
    runsLeft: row.runsLeft,
    answersInThread: row.answersIn,
    who: row.privateTo === null ? "everyone" : "only_me",
    alsoHear: row.alsoHear.map(({ name }) => name),
    where:
      row.answersIn !== null
        ? "where its thread runs"
        : row.harness === null
          ? "workspace"
          : "computer of its person",
    lastRun: last ? { at: last.dueAt, state: last.state } : null,
  };
}
