import { shownIn, suggestedRoutine, whens, whensInZones, zonesOf } from "@company/shared";
import type { Routine } from "@company/shared";
import type { RoutineRow } from "./routines.repository.ts";
import type { SuggestionRow } from "./suggestions.repository.ts";

export const timesOf = (row: Pick<RoutineRow, "when">) => whens.parse(row.when);

/** Its next time in the zone of its first start by time. */
function nextInWords({ nextAt, ...row }: Pick<RoutineRow, "when" | "nextAt">) {
  const [zone] = zonesOf(timesOf(row));
  return nextAt && zone ? shownIn(nextAt.toISOString(), zone) : null;
}

/** When it runs next, for one that is on. Without a time it waits for something. */
export const nextToTell = (row: Pick<RoutineRow, "when" | "nextAt">) =>
  nextInWords(row) ?? "when that happens";

/** Enough of an earlier suggestion to know the same idea again. */
export function suggestedBefore({ state, content }: SuggestionRow) {
  const { name, instruction, when } = suggestedRoutine.parse(content);
  return { name, state, when: whensInZones(when), instruction: instruction.slice(0, 300) };
}

function whereItRuns({ answersIn, harness }: RoutineRow) {
  if (answersIn !== null) {
    return "where its thread runs";
  }
  return harness === null ? "workspace" : "computer of its person";
}

export function found(row: RoutineRow, [last]: Routine["runs"]) {
  return {
    id: row.id,
    name: row.name,
    state: row.state,
    when: whensInZones(timesOf(row)),
    next: nextInWords(row),
    runsLeft: row.runsLeft,
    answersInThread: row.answersIn,
    who: row.privateTo === null ? "everyone" : "only_me",
    alsoHear: row.alsoHear.map(({ name }) => name),
    where: whereItRuns(row),
    lastRun: last ? { at: last.dueAt, state: last.state } : null,
  };
}
