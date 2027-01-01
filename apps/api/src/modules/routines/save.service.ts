import { isDeepStrictEqual } from "node:util";
import { areSameStarts, planStarts, routinePause, whens } from "@company/shared";
import type {
  CreateRoutineInput,
  EditRoutineInput,
  Routine,
  RoutineChoices,
  SaveProblem,
} from "@company/shared";
import type { Actor, Runtime } from "../../app/runtime.ts";
import { enter } from "../../database/gate.ts";
import type { Entry } from "../../database/gate.ts";
import type { WorkspaceRecords } from "../../database/records.ts";
import { Problem } from "../../platform/problem.ts";
import { openPlace } from "../models/open-model.service.ts";
import { describeRoutine } from "./overview.service.ts";
import type { RoutineRow } from "./routines.repository.ts";
import { computerOf } from "./routines.rules.ts";
import { ONLY_THEIRS } from "./routines.text.ts";
import { placeSuggested } from "./suggestions.service.ts";
import { firstLooksOf, readerOf, watchesOf, withToolNames } from "./watches.service.ts";
import type { FirstLook } from "./watches.service.ts";

/** What someone chooses. Undefined stays as it is. */
export type Given = { [Key in keyof RoutineChoices]?: RoutineChoices[Key] | undefined };
type NewRoutine = Pick<
  RoutineRow,
  "id" | "agentId" | "agentKind" | "privateTo" | "ownerId" | "answersIn"
>;
/** A new one needs all its settings, and one that exists only what changes. */
type Saving = { old: RoutineRow; given: Given } | { fresh: NewRoutine; given: RoutineChoices };

const NO_COMPUTER = { deviceId: null, harness: null, model: null };

const refusal = (field: SaveProblem["field"], text: string): { problem: SaveProblem } => ({
  problem: { field, text },
});

/** The others who hear of it, and who of them is new, or why that cannot be. */
async function hearers(
  records: WorkspaceRecords,
  { agentId, privateTo, ownerId }: NewRoutine,
  known: RoutineRow["alsoHear"],
  given: Array<string> = known.map(({ id }) => id),
) {
  const ids = [...new Set(given)].filter((id) => id !== ownerId);
  const added = ids.filter((id) => !known.some((it) => it.id === id));
  if (added.length > 0 && privateTo !== null) {
    return refusal("alsoHear", ONLY_THEIRS);
  }
  const able = added.length > 0 ? await records.threads.people(agentId) : [];
  const named = [...known, ...able.map(({ userId: id, name }) => ({ id, name }))];
  const all = ids.flatMap((id) => named.find((it) => it.id === id) ?? []);
  return all.length === ids.length
    ? { all, added }
    : refusal("alsoHear", "Someone whom you chose cannot use this agent.");
}

function computerProblem({ privateTo, answersIn }: NewRoutine, computer: Given["computer"]) {
  if (!computer) {
    return null;
  }
  if (privateTo === null) {
    return refusal("computer", "A routine for everyone cannot run on the computer of one person.");
  }
  return answersIn === null
    ? null
    : refusal("computer", "A routine that answers in a thread runs where that thread does.");
}

/** All settings but its starts: what someone chose, and else what it had. */
function chosenOr(old: RoutineRow | null, given: Given) {
  const { deviceId, harness, model } =
    given.computer === undefined && old ? old : (given.computer ?? NO_COMPUTER);
  return {
    name: given.name ?? old?.name ?? "",
    instruction: given.instruction ?? old?.instruction ?? "",
    runsLeft: given.runsLeft === undefined ? (old?.runsLeft ?? null) : given.runsLeft,
    deviceId,
    harness,
    model,
  };
}

/**
 * What a routine will be when these settings are saved, or why they cannot be. The form and
 * `save_routine` both save it with this, so the same rules hold for them. Needs the lock on the routine.
 * `looks` are those at the tools that it is about to watch.
 */
export async function planSave(
  records: WorkspaceRecords,
  saving: Saving,
  timeZone: string,
  looks: Array<FirstLook>,
) {
  const { routines, threads } = records;
  const { given } = saving;
  const old = "old" in saving ? saving.old : null;
  const routine: NewRoutine = "old" in saving ? saving.old : saving.fresh;
  const wrong = computerProblem(routine, given.computer);
  if (wrong) {
    return wrong;
  }
  const told = await hearers(records, routine, old?.alsoHear ?? [], given.alsoHear);
  if ("problem" in told) {
    return told;
  }
  // Read again, because what a start names can be gone since someone chose it.
  const before = old ? whens.parse(old.when) : [];
  const when = given.when
    ? withToolNames(whens.parse(await routines.named(given.when)), before, looks)
    : before;
  if (!when) {
    return refusal("when", "Someone changed this routine just now. Read it and try again.");
  }
  const chosen = chosenOr(old, given);
  const now = new Date();
  const plan = planStarts(
    old && {
      ...old,
      ...(await routines.lastTimes(old.id)),
      when: before,
      pausedBecause: routinePause.nullable().parse(old.pausedBecause),
    },
    {
      when,
      runsLeft: chosen.runsLeft,
      isGiven: given.when !== undefined || given.runsLeft !== undefined,
    },
    { now, timeZone },
  );
  if ("problem" in plan) {
    return plan;
  }
  const { state, nextAt, isAgain, listensAnew } = plan;
  const settings = { ...chosen, when, state, nextAt };
  const alsoHear = told.all.map(({ id }) => id);
  return {
    settings,
    others: told.all.map(({ name }) => name),
    /** Returns whether it did, which it does not when its ID belongs to something else. */
    write: async () => {
      if (old) {
        await routines.change(old.id, {
          ...settings,
          revision: old.revision + 1,
          ...(isAgain && { stateAt: now, pausedBecause: null, pausedBy: null }),
          ...(listensAnew && { listensSince: now }),
        });
      } else if (!(await routines.create({ ...settings, ...routine }))) {
        return false;
      }
      await records.watches.keep(routine.id, watchesOf(when, before, looks), now);
      if (given.alsoHear) {
        await routines.setAlsoHear(routine.id, alsoHear);
      }
      if (routine.privateTo === null && routine.answersIn) {
        // So that they hear of what comes back, also in the thread of someone else.
        for (const id of old ? told.added : [routine.ownerId, ...alsoHear]) {
          await threads.addOwner(routine.answersIn, id);
        }
      }
      return true;
    },
  };
}

const refuse = ({ problem: { field, text } }: { problem: SaveProblem }) =>
  new Problem("routine_refused", { field, detail: text });

/** Only a computer that offers this now. An agent takes the one that its thread uses already. */
async function checkComputer(
  runtime: Runtime,
  entry: Entry,
  personId: string,
  computer: Given["computer"],
) {
  if (!computer) {
    return;
  }
  const found = await openPlace(runtime, entry, computer, {
    personId: null,
    privateTo: personId,
    isKept: false,
  });
  if ("refusal" in found) {
    throw refuse(refusal("computer", "Your computer does not offer this model now."));
  }
}

async function save(
  records: WorkspaceRecords,
  personId: string,
  saving: Saving,
  looks: Awaited<ReturnType<typeof firstLooksOf>>,
) {
  if ("reason" in looks) {
    throw refuse(refusal("when", looks.reason));
  }
  const { timeZone } = await records.members.clockOf(personId);
  const plan = await planSave(records, saving, timeZone, looks);
  if ("problem" in plan) {
    throw refuse(plan);
  }
  if (!(await plan.write())) {
    throw new Problem("already_created");
  }
}

/** Repeating the request finds the one that it added. With the ID of a suggestion it adds that. */
export async function createRoutine(
  runtime: Runtime,
  actor: Actor,
  { workspaceId }: { workspaceId: string },
  { id, agentId, isShared, ...given }: CreateRoutineInput,
  closing: AbortSignal,
): Promise<Routine> {
  const privateTo = isShared ? null : actor.id;
  // A look waits for a server, so it comes before the transaction.
  const asked = { when: given.when, closing };
  const looks = await firstLooksOf(runtime, actor, workspaceId, asked, async (records) => {
    const [agent] = await records.agents.usable(agentId);
    return agent && !(await records.routines.find(id))
      ? {
          agentId,
          reader: readerOf({ agentId, agentKind: agent.kind, privateTo }),
          routineId: null,
        }
      : null;
  });
  const request = { userId: actor.id, workspaceId, lock: "shared" } as const;
  return enter(runtime.database, request, async (entry) => {
    const { records } = entry;
    const suggested = await placeSuggested(records, actor.id, { id, agentId, isShared });
    if (!(await records.routines.find(id))) {
      const [agent] = await records.agents.usable(agentId);
      if (!agent) {
        throw new Problem("not_found");
      }
      if (isShared && agent.kind !== "public") {
        throw new Problem("invalid");
      }
      const answersIn = suggested?.answersIn ?? null;
      const fresh = { id, agentId, agentKind: agent.kind, privateTo, ownerId: actor.id, answersIn };
      await checkComputer(runtime, entry, actor.id, given.computer);
      await save(records, actor.id, { fresh, given }, looks);
      if (suggested) {
        await records.suggestions.settle(id, "added", actor.id, { onlyOpen: false });
      }
    }
    return describeRoutine(records, actor.id, id);
  });
}

const differs = (one: unknown, other: unknown) =>
  one !== undefined && !isDeepStrictEqual(one, other);

/** Only what is not so already, so that repeating a request changes nothing. */
function changesOf(old: RoutineRow, given: Given): Given {
  const { name, instruction, when, runsLeft, computer, alsoHear } = given;
  const heard = old.alsoHear.map(({ id }) => id).toSorted();
  return {
    ...(differs(name, old.name) && { name }),
    ...(differs(instruction, old.instruction) && { instruction }),
    ...(when && !areSameStarts(when, whens.parse(old.when)) && { when }),
    ...(differs(runsLeft, old.runsLeft) && { runsLeft }),
    ...(differs(computer, computerOf(old)) && { computer }),
    ...(differs(alsoHear?.toSorted(), heard) && { alsoHear }),
  };
}

export async function editRoutine(
  runtime: Runtime,
  actor: Actor,
  { workspaceId, routineId }: { workspaceId: string; routineId: string },
  { revision, changes }: EditRoutineInput,
  closing: AbortSignal,
): Promise<Routine> {
  const looks = await firstLooksOf(
    runtime,
    actor,
    workspaceId,
    { when: changes.when ?? [], closing },
    async ({ routines }) => {
      const routine = await routines.find(routineId);
      return routine?.revision === revision
        ? { agentId: routine.agentId, reader: readerOf(routine), routineId }
        : null;
    },
  );
  const request = { userId: actor.id, workspaceId, lock: "shared" } as const;
  return enter(runtime.database, request, async (entry) => {
    const { records } = entry;
    const old = await records.routines.lock(routineId);
    if (!old) {
      throw new Problem("not_found");
    }
    const given = changesOf(old, changes);
    if (Object.keys(given).length > 0) {
      if (revision !== old.revision) {
        throw new Problem("changed_elsewhere");
      }
      await checkComputer(runtime, entry, actor.id, given.computer);
      await save(records, actor.id, { old, given }, looks);
    }
    return describeRoutine(records, actor.id, routineId);
  });
}
