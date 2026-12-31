import { MOST_FAILURES } from "@company/shared";
import type { When } from "@company/shared";
import type { Reader } from "../../database/actors.ts";
import type { WorkspaceRecords } from "../../database/records.ts";
import { startCalled } from "./events.rules.ts";
import type { CalledWhen } from "./events.rules.ts";
import type { RoutineRow } from "./routines.repository.ts";
import { failuresIn, heldBack } from "./routines.rules.ts";

/** Runs that events started work side by side, so many can be newer than those that failed. */
const LOOKED_AT = 10 * MOST_FAILURES;

/** Nobody works for a person who can no longer use the agent. */
export const hasPerson = async ({ threads }: WorkspaceRecords, reader: Reader) =>
  !("agentId" in reader) ||
  !reader.privateTo ||
  (await threads.people(reader.agentId)).some(({ userId }) => userId === reader.privateTo);

/**
 * The starts with their time zones and with what they name, or why one cannot be that. A tool that
 * Runhall looks with gets the name that people know once it is saved.
 */
export async function startsCalled(
  { records, reader }: { records: WorkspaceRecords; reader: Reader },
  given: Array<CalledWhen> | undefined,
  timeZone: string,
): Promise<Array<When> | string | undefined> {
  const filters = given?.flatMap((start) => (start.on === "event" && start.only) || []) ?? [];
  const isNamed = (key: keyof (typeof filters)[number]) =>
    filters.some((only) => only[key] !== undefined);
  const known = {
    stages: isNamed("stage") ? await records.stages.all() : [],
    labels: isNamed("label") ? await records.labels.all() : [],
    projects: isNamed("project") ? await records.projects.choices() : [],
    people:
      isNamed("owner") || isNamed("assignee")
        ? (await records.members.list()).map(({ userId, user }) => ({
            id: userId,
            name: user.name,
          }))
        : [],
    me: "userId" in reader ? reader.userId : reader.privateTo,
  };
  const starts = given?.map((start): When | string => {
    if (start.on === "event") {
      return startCalled(start, known);
    }
    if (start.on === "change") {
      return { ...start, name: start.tool };
    }
    return { ...start, timeZone: start.timeZone ?? timeZone };
  });
  return (
    starts?.find((start) => typeof start === "string") ??
    starts?.filter((start) => typeof start !== "string")
  );
}

/** Why its last failures let no other run begin now. */
export const heldBackNow = async ({ routines }: WorkspaceRecords, routine: RoutineRow, now: Date) =>
  heldBack(failuresIn(await routines.recent([routine.id], LOOKED_AT), routine.stateAt), now);
