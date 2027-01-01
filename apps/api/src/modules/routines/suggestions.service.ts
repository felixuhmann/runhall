import { suggestedRoutine, whens } from "@company/shared";
import type { CreateRoutineInput, RoutineSuggestion } from "@company/shared";
import type { Actor, Runtime } from "../../app/runtime.ts";
import { enter } from "../../database/gate.ts";
import type { WorkspaceRecords } from "../../database/records.ts";
import { Problem } from "../../platform/problem.ts";
import type { SuggestionRow } from "./suggestions.repository.ts";
import { whyNot } from "./suggestions.rules.ts";

async function describe(
  { routines, threads }: WorkspaceRecords,
  { privateTo: _, content: written, ...row }: SuggestionRow,
): Promise<RoutineSuggestion> {
  const { when, alsoHear: ids, ...content } = suggestedRoutine.parse(written);
  const able = ids.length > 0 ? await threads.people(row.agent.id) : [];
  const alsoHear = able.flatMap(({ userId: id, name }) => (ids.includes(id) ? [{ id, name }] : []));
  return {
    ...row,
    content: {
      ...content,
      when: whens.parse(await routines.named(when)),
      alsoHear: alsoHear.map(({ id }) => id),
    },
    alsoHear,
  };
}

interface InWorkspace {
  workspaceId: string;
}
interface Target extends InWorkspace {
  suggestionId: string;
}

export const listSuggestions = (
  { database }: Runtime,
  actor: Actor,
  { workspaceId }: InWorkspace,
): Promise<Array<RoutineSuggestion>> =>
  enter(database, { userId: actor.id, workspaceId }, async ({ records }) => {
    const all: Array<RoutineSuggestion> = [];
    for (const row of await records.suggestions.open()) {
      all.push(await describe(records, row));
    }
    return all;
  });

const found = (row: SuggestionRow | undefined) => {
  if (!row) {
    throw new Problem("not_found");
  }
  return row;
};

export const readSuggestion = (
  { database }: Runtime,
  actor: Actor,
  { workspaceId, suggestionId }: Target,
): Promise<RoutineSuggestion> =>
  enter(database, { userId: actor.id, workspaceId }, async ({ records }) =>
    describe(records, found(await records.suggestions.find(suggestionId))),
  );

export const dismissSuggestion = (
  { database }: Runtime,
  actor: Actor,
  { workspaceId, suggestionId }: Target,
): Promise<RoutineSuggestion> =>
  enter(database, { userId: actor.id, workspaceId, lock: "shared" }, async ({ records }) => {
    const { suggestions } = records;
    await suggestions.settle(suggestionId, "dismissed", actor.id, { onlyOpen: true });
    return describe(records, found(await suggestions.find(suggestionId)));
  });

/** Why this agent cannot suggest a routine with this name to these readers, or null when it can. */
export async function whyNotSuggest(
  { routines, suggestions }: WorkspaceRecords,
  agentId: string,
  { name, privateTo }: { name: string; privateTo: string | null },
): Promise<string | null> {
  const [before] = await suggestions.called(agentId, name);
  const waiting = await suggestions.waiting(agentId, privateTo);
  return whyNot(name, { routines: await routines.of(agentId), before, waiting });
}

interface AgreedTo {
  id: string;
  /** Null until someone adds it, and “elsewhere” when this thread does not see the one that they added. */
  routine: "here" | "elsewhere" | null;
}

/**
 * The suggestion that a person says yes to in words, also one that was dismissed before. Nobody else
 * decides about it until the transaction ends.
 */
export async function agreedTo(
  { routines, suggestions }: WorkspaceRecords,
  agentId: string,
  { name, privateTo, threadId }: { name: string; privateTo: string | null; threadId: string },
): Promise<AgreedTo | null> {
  // One that answers in its thread is a promise for that thread.
  const isMeant = ({ conversationId, content }: SuggestionRow) =>
    conversationId === threadId || !suggestedRoutine.parse(content).answersHere;
  const row = (await suggestions.called(agentId, name)).find(
    (it) => it.privateTo === privateTo && isMeant(it),
  );
  const locked = row && (await suggestions.lock(row.id));
  if (!locked) {
    return null;
  }
  const { id, state } = locked;
  if (state !== "added") {
    return { id, routine: null };
  }
  if (await routines.find(id)) {
    return { id, routine: "here" };
  }
  // A new one can follow after someone deleted its routine. One that is not even in Trash can be that of
  // somebody who added it for themselves.
  return (await routines.here([id])).length > 0 ? null : { id, routine: "elsewhere" };
}

/**
 * Where a new routine with this ID answers, when that is the ID of a suggestion. It stays as it is until
 * the transaction ends, so of two people who add it at once only one does.
 */
export async function placeSuggested(
  { suggestions }: WorkspaceRecords,
  personId: string,
  { id, agentId, isShared }: Pick<CreateRoutineInput, "id" | "agentId" | "isShared">,
): Promise<{ answersIn: string | null } | null> {
  const row = await suggestions.lock(id);
  if (!row) {
    return null;
  }
  if (row.state === "added" && row.settledBy?.id !== personId) {
    throw new Problem("changed_elsewhere");
  }
  const { answersHere } = suggestedRoutine.parse(row.content);
  // What answers in a thread is for whoever reads that.
  if (row.agent.id !== agentId || (answersHere && isShared !== (row.privateTo === null))) {
    throw new Problem("invalid");
  }
  return { answersIn: answersHere ? row.conversationId : null };
}
