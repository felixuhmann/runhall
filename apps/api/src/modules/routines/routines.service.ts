import { randomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { chosenTools, nextTime, pauseReason, timeAfter, whens } from "@company/shared";
import type {
  ReadInput,
  Routine,
  RoutineChange,
  RoutineStart,
  RoutineSummary,
} from "@company/shared";
import { LAST_LENGTH, outcomeOf, stateAfter, unavailableTools } from "./routines.rules.ts";
import type { LastRun, RoutineStarted } from "./routines.rules.ts";
import { replyOf } from "../runs/history.rules.ts";
import { deviceModelOf } from "../devices/turns.schemas.ts";
import { modelColumns, pickedModel } from "../models/picked-model.rules.ts";
import type { RoutineRow } from "./routines.repository.ts";
import { OPEN } from "../runs/runs.repository.ts";
import type { WorkspaceRecords } from "../../database/records.ts";
import { chosenWith } from "../connections/connections.service.ts";
import { enter } from "../../database/gate.ts";
import { Problem } from "../../platform/problem.ts";
import type { Actor, Runtime } from "../../app/runtime.ts";
import { stopTree } from "../runs/tasks.service.ts";

interface Target {
  workspaceId: string;
  routineId: string;
}

/** How many of its runs a routine shows. */
const RUNS_SHOWN = 5;

export const summaryOf = (row: RoutineRow): RoutineSummary => ({
  id: row.id,
  name: row.name,
  when: whens.parse(row.when),
  isShared: row.privateTo === null,
  runsLeft: row.runsLeft,
  answersIn: row.answersIn,
  state: row.state,
  pausedBecause: pauseReason.nullable().parse(row.pausedBecause),
  nextAt: row.nextAt?.toISOString() ?? null,
});

/** The newest first. */
export const runsOf = async (
  { routines }: WorkspaceRecords,
  routineId: string,
  limit: number,
): Promise<Routine["runs"]> =>
  (await routines.runs(routineId, limit)).map((run) => ({
    id: run.id,
    conversationId: run.conversationId,
    dueAt: run.dueAt.toISOString(),
    startedBy: run.startedBy,
    state: run.state,
    reason: pauseReason.nullable().parse(run.reason),
    missedBecause: run.missedBecause,
    computer: run.isAway || run.state === "missed" ? run.computer : null,
  }));

export async function describeRoutine(
  records: WorkspaceRecords,
  row: RoutineRow,
): Promise<Routine> {
  return {
    ...summaryOf(row),
    instruction: row.instruction,
    agentId: row.agentId,
    computer: row.harness === null ? null : { name: row.computer },
    runs: await runsOf(records, row.id, RUNS_SHOWN),
  };
}

/** The newest run with a thread. Whoever sees the next one can open it, because a routine keeps its people. */
async function lastOf({ routines, runs, tasks }: WorkspaceRecords, routineId: string) {
  const last = await routines.last(routineId);
  if (!last?.latestId || !last.conversationId) {
    return null;
  }
  const position = await tasks.lastReply(last.latestId);
  const event = position === null ? undefined : await runs.event(last.conversationId, position);
  const text =
    event?.kind === "step"
      ? replyOf(event.content.messages).text
      : event?.kind === "stopped"
        ? event.content.text
        : "";
  return {
    at: last.dueAt.toISOString(),
    state: last.state,
    text: text.slice(0, LAST_LENGTH).toWellFormed(),
    threadId: last.conversationId,
  } satisfies LastRun;
}

type UsableAgent = Awaited<ReturnType<WorkspaceRecords["agents"]["usable"]>>[number];

/**
 * The chosen tools that an agent cannot use now, for example because an account is signed out. The
 * inbox says it once, so the time stays until something else is missing.
 */
async function lookAtTools(records: WorkspaceRecords, routine: RoutineRow, agent: UsableAgent) {
  const chosen = chosenTools.parse(agent.tools);
  const { bindings } =
    chosen.length > 0 ? await chosenWith(records, agent, chosen) : { bindings: [] };
  const reasons = [...new Set(bindings.flatMap(({ reason }) => reason ?? []))].toSorted();
  const known = unavailableTools.nullable().parse(routine.unavailable);
  if (!isDeepStrictEqual(reasons, known?.reasons ?? [])) {
    await records.routines.change(routine.id, {
      unavailable: reasons.length > 0 ? { reasons, at: new Date().toISOString() } : null,
    });
  }
  return reasons;
}

/**
 * The model of its agent, or the one on the computer of its person. Null once either was removed, and
 * then the worker pauses the run and says so.
 */
const modelOf = ({ deviceId, harness, model }: RoutineRow, agent: UsableAgent) => {
  if (harness === null || model === null) {
    return pickedModel(agent);
  }
  return deviceId && deviceModelOf({ deviceId, harness, model });
};

type Latest = NonNullable<Awaited<ReturnType<WorkspaceRecords["runs"]["hold"]>>>;

export interface Place {
  /** Whether other work goes on or is paused there. A run begins only after that, so it never mixes with it. */
  isBusy: boolean;
  /** The last run of the routine itself, when it failed there or waits for a computer. */
  left: Latest | null;
}

/**
 * Whether this start of the routine is still its own. Once a person continued it in the thread where the
 * routine answers, it is other work there, whether it is paused, waits for a computer or works.
 */
const isItsOwn = async (
  { runs }: WorkspaceRecords,
  { answersIn }: Pick<RoutineRow, "answersIn">,
  start: { id: string; conversationId: string },
) =>
  start.conversationId !== answersIn || !(await runs.isContinued(start.conversationId, start.id));

/** Whether one of its open runs works, so that no other begins. */
export async function isAtWork(records: WorkspaceRecords, routine: RoutineRow, open: Open) {
  for (const run of open) {
    if (run.isWorking && (await isItsOwn(records, routine, run))) {
      return true;
    }
  }
  return false;
}

/** Takes the thread in which a routine answers, if it has one, and says how it stands there. */
export async function holdPlace(
  records: WorkspaceRecords,
  { id, answersIn }: RoutineRow,
): Promise<Place> {
  const { runs, turns } = records;
  if (!answersIn) {
    return { isBusy: false, left: null };
  }
  await turns.holdTree(answersIn);
  const latest = await runs.hold(answersIn);
  if (!latest || !OPEN.includes(latest.status)) {
    return { isBusy: false, left: null };
  }
  const isStuck = latest.status === "paused" || latest.waitsForDevice;
  // Not once a person gave it other work.
  const isLeft =
    isStuck &&
    latest.routineRunId !== null &&
    (await runs.workOf(latest.id)).routineId === id &&
    (await isItsOwn(
      records,
      { answersIn },
      { id: latest.routineRunId, conversationId: answersIn },
    ));
  return { isBusy: !isLeft, left: isLeft ? latest : null };
}

/**
 * Lets the agent begin, in a new thread or in the one where the routine answers. Needs the lock on the
 * routine, so that a time gets one run, and room. The thread is an ordinary one from here on. When
 * whoever asked for a shared routine no longer owns its thread or can no longer use the agent, it works
 * for whom the thread falls to.
 */
export async function beginRun(
  records: WorkspaceRecords,
  routine: RoutineRow,
  {
    id,
    dueAt,
    startedBy,
    late,
    isLast,
  }: { id: string; dueAt: Date; startedBy: RoutineStart } & Pick<RoutineStarted, "late" | "isLast">,
) {
  const { agents, routines, runs, threads } = records;
  const [agent] = await agents.usable(routine.agentId);
  const [first] = whens.parse(routine.when);
  if (!agent || !first) {
    throw new Problem("not_found");
  }
  const isBack = routine.answersIn !== null;
  const last = isBack ? null : await lastOf(records, routine.id);
  const unavailable = await lookAtTools(records, routine, agent);
  const conversationId = routine.answersIn ?? randomUUID();
  const model = modelOf(routine, agent);
  await records.signingAs(agent.id, async () => {
    if (!isBack) {
      await runs.open({
        id: conversationId,
        privateTo: routine.privateTo,
        agentId: agent.id,
        agentKind: agent.kind,
        startedBy: agent.id,
        title: routine.name,
        isQuiet: true,
        ...(model && modelColumns(model)),
      });
      if (!routine.privateTo) {
        await threads.addOwner(conversationId, routine.ownerId);
      }
    }
    const owners = await threads.owners(conversationId);
    const userId =
      owners.find((owner) => owner === routine.ownerId) ?? owners[0] ?? routine.ownerId;
    await routines.addRun({ id, routineId: routine.id, conversationId, dueAt, startedBy });
    await runs.start(
      { userId, version: agent.number },
      { conversationId, runId: id },
      {
        kind: "routine",
        content: {
          routine: { id: routine.id, name: routine.name },
          text: routine.instruction,
          at: dueAt.toISOString(),
          timeZone: first.timeZone,
          startedBy,
          isBack,
          isLast,
          late,
          unavailable,
          last,
        },
      },
      { requestId: id, handOffs: 0, isUnwatched: startedBy === "time" },
    );
  });
}

/**
 * Runs it now and leaves its times as they are. Needs the workspace alone and the lock on the routine,
 * because it takes the place of a run that waits.
 */
export async function beginByHand(records: WorkspaceRecords, routine: RoutineRow, runId: string) {
  const place = await holdPlace(records, routine);
  const open = await records.routines.open(routine.id);
  if (place.isBusy || (await isAtWork(records, routine, open))) {
    throw new Problem("already_running");
  }
  await makeRoom(records, routine, { open, place });
  await beginRun(records, routine, {
    id: runId,
    dueAt: new Date(),
    startedBy: "hand",
    late: null,
    isLast: false,
  });
}

/**
 * When it runs next, after whatever changed it. Every next time comes from here, so that none is less
 * than 15 minutes after the last run by time, or a time again that came already. Null when it has no run
 * or no time left. Needs the lock on it. `begins` is the time of a run that is only about to begin.
 */
export async function nextOf(
  { routines }: WorkspaceRecords,
  { id, when, runsLeft }: Pick<RoutineRow, "id" | "when" | "runsLeft">,
  now: Date,
  begins?: Date,
): Promise<Date | null> {
  if (runsLeft === 0) {
    return null;
  }
  const starts = whens.parse(when);
  const { ran, came } = await routines.lastTimes(id);
  const after = came && came > now ? came : now;
  const last = begins ?? ran;
  return last ? timeAfter(starts, last, after) : nextTime(starts, after);
}

/** Needs the lock on the routine. */
export async function moveOn(
  records: WorkspaceRecords,
  routine: RoutineRow,
  change: RoutineChange,
): Promise<RoutineRow> {
  const state = stateAfter(routine.state, change);
  if (state === routine.state) {
    return routine;
  }
  const now = new Date();
  const nextAt = state === "on" ? await nextOf(records, routine, now) : null;
  if (state === "on" && !nextAt) {
    throw new Problem("nothing_left");
  }
  const next = { state, stateAt: now, pausedBecause: null, nextAt };
  await records.routines.change(routine.id, next);
  return { ...routine, ...next };
}

/** Whether a person wrote, answered a question or continued work in this thread or in one of the tasks below it. */
async function hasPerson(records: WorkspaceRecords, conversationId: string): Promise<boolean> {
  const threads = [conversationId];
  for (const id of threads) {
    const isTheirs = await records.asThreadReader(id, async () => {
      const below = await records.tasks.from(id);
      threads.push(...below.flatMap((task) => task.conversationId ?? []));
      return records.runs.hasPerson(id);
    });
    if (isTheirs) {
      return true;
    }
  }
  return false;
}

type Open = Awaited<ReturnType<WorkspaceRecords["routines"]["open"]>>;

/** Needs the access of whoever reads in its thread, before the run ends there. */
async function saveOutcome({ routines }: WorkspaceRecords, id: string) {
  // Its thread does not say afterwards what it waited for.
  const run = await routines.run(id);
  const outcome = run && outcomeOf(run);
  return async () => {
    if (outcome) {
      await routines.end(id, outcome, outcome.kind === "failed" ? run.at : new Date());
    }
  };
}

/**
 * Ends these runs, whether they work or wait. Their cards expire, so that nobody can begin the work
 * again. When a person wrote or continued work in the thread of a run or in one of its tasks, it is
 * theirs with everything in it: it is in their list, and they can stop it there. The thread in which a routine
 * answers was theirs before. Needs the workspace alone.
 */
async function endRuns(records: WorkspaceRecords, { answersIn }: RoutineRow, open: Open) {
  for (const { id, conversationId } of open) {
    if (conversationId === answersIn) {
      continue;
    }
    const latest = await records.runs.hold(conversationId);
    if (!latest || (await hasPerson(records, conversationId))) {
      continue;
    }
    const save = await saveOutcome(records, id);
    await stopTree(records, conversationId, latest.id, "expired");
    await save();
  }
}

/**
 * Makes room for the next run. A thread has one run at a time, so where the routine answers, its own
 * last run that failed or waits for a computer ends. All else in that thread stays, also the cards and
 * tasks of that run. Needs the workspace alone and `holdPlace`.
 */
export async function makeRoom(
  records: WorkspaceRecords,
  routine: RoutineRow,
  { open, place: { left } }: { open: Open; place: Place },
) {
  await endRuns(records, routine, open);
  if (routine.answersIn && left?.routineRunId) {
    const save = await saveOutcome(records, left.routineRunId);
    await records.runs.stop({ conversationId: routine.answersIn, runId: left.id }, OPEN);
    await save();
  }
}

/** Ends all its runs. `except` is the thread of whoever does this, which goes on. */
export const stopRuns = async (records: WorkspaceRecords, routine: RoutineRow, except?: string) =>
  endRuns(
    records,
    routine,
    (await records.routines.open(routine.id)).filter(
      ({ conversationId }) => conversationId !== except,
    ),
  );

async function lockExisting({ routines }: WorkspaceRecords, routineId: string) {
  const routine = await routines.lock(routineId);
  if (!routine) {
    throw new Problem("not_found");
  }
  return routine;
}

export function listRoutines(
  { database }: Runtime,
  actor: Actor,
  { workspaceId, agentId }: { workspaceId: string; agentId: string },
): Promise<Array<RoutineSummary>> {
  return enter(database, { userId: actor.id, workspaceId }, async ({ records }) =>
    (await records.routines.of(agentId)).map(summaryOf),
  );
}

export function readRoutine(
  { database }: Runtime,
  actor: Actor,
  { workspaceId, routineId }: Target,
): Promise<Routine> {
  return enter(database, { userId: actor.id, workspaceId }, async ({ records }) => {
    const routine = await records.routines.find(routineId);
    if (!routine) {
      throw new Problem("not_found");
    }
    return describeRoutine(records, routine);
  });
}

export function changeRoutine(
  { database }: Runtime,
  actor: Actor,
  { workspaceId, routineId }: Target,
  change: RoutineChange,
): Promise<Routine> {
  // Ending it ends its runs, which takes the workspace alone.
  const lock = change === "stop" ? true : "shared";
  return enter(database, { userId: actor.id, workspaceId, lock }, async ({ records }) => {
    const routine = await lockExisting(records, routineId);
    if (change === "stop") {
      await stopRuns(records, routine);
    }
    return describeRoutine(records, await moveOn(records, routine, change));
  });
}

export async function startRoutine(
  { database }: Runtime,
  actor: Actor,
  { workspaceId, routineId }: Target,
  runId: string,
): Promise<Routine> {
  await database.queue.ready();
  return enter(database, { userId: actor.id, workspaceId, lock: true }, async ({ records }) => {
    const routine = await lockExisting(records, routineId);
    if (!(await records.routines.hasRun(routineId, runId))) {
      await beginByHand(records, routine, runId);
    }
    return describeRoutine(records, routine);
  });
}

/** Takes the workspace alone, because its runs end with it. Doing it twice changes nothing. */
export function deleteRoutine(
  { database }: Runtime,
  actor: Actor,
  { workspaceId, routineId }: Target,
): Promise<null> {
  return enter(database, { userId: actor.id, workspaceId, lock: true }, async ({ records }) => {
    const routine = await records.routines.lock(routineId);
    if (routine) {
      await stopRuns(records, routine);
      await records.routines.remove(routineId);
    }
    return null;
  });
}

export function markRoutineRead(
  { database }: Runtime,
  actor: Actor,
  { workspaceId, routineId }: Target,
  { through }: ReadInput,
): Promise<null> {
  return enter(database, { userId: actor.id, workspaceId }, async ({ records }) => {
    if (!(await records.routines.read(routineId, actor.id, through))) {
      throw new Problem("not_found");
    }
    return null;
  });
}
