import { randomUUID } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import { LEAST_MINUTES, whens } from "@company/shared";
import type { ChangeStart } from "@company/shared";
import type { Runtime } from "../../app/runtime.ts";
import type { Reader } from "../../database/actors.ts";
import { enterAs } from "../../database/gate.ts";
import type { WorkspaceRecords } from "../../database/records.ts";
import { logFailure } from "../../platform/failure-log.ts";
import { changesIn, contentsOf, isFailed, seen, seenOf } from "../tools/changes.rules.ts";
import type { Contents, Seen } from "../tools/changes.rules.ts";
import { namesIn, newsIn, toTell } from "../tools/news.rules.ts";
import type { News } from "../tools/news.rules.ts";
import { hasPerson, readFor } from "../tools/reading.service.ts";
import type { Answer } from "../tools/reading.service.ts";
import { identityOf } from "../tools/written.rules.ts";
import { heldBackNow } from "./events.service.ts";
import { holdPlace, isAtWork, isTaken, placeNow } from "./place.service.ts";
import type { RoutineRow } from "./routines.repository.ts";
import { beginRun, makeRoom } from "./routines.service.ts";
import {
  afterFailure,
  changeStartsIn,
  minutesAfter,
  startKey,
  watchProblem,
} from "./watches.rules.ts";

const WAIT_MS = 10_000;
/** So many servers are asked at once, and each of them one thing at a time. */
const SERVERS_AT_ONCE = 8;

interface Target {
  workspaceId: string;
  routineId: string;
  /** The key of the start. */
  start: string;
}
/** A look that this worker does now. */
interface Held {
  change: ChangeStart;
  agentId: string;
  /** Null when this look only remembers what is there. */
  seen: Seen | null;
  /** When another worker looks if this one is lost. It also tells the two apart. */
  until: Date;
}

const startIn = ({ when }: Pick<RoutineRow, "when">, start: string) =>
  changeStartsIn(whens.parse(when)).find((one) => startKey(one) === start);

/**
 * Takes a look that is due. It is put off while a run of the routine works, because that run changes what
 * is there, and while no run could begin. What was seen stays, so the next look finds all that came
 * meanwhile. Returns whether it was due here, and what to look at.
 */
async function take(
  records: WorkspaceRecords,
  reader: Reader,
  { routineId, start }: Target,
  now: Date,
): Promise<{ isMine: boolean; held: Held | null }> {
  const { routines, watches } = records;
  const routine = await routines.lockFree(routineId);
  const watch = routine && (await watches.lockDue(routineId, start, now));
  const change = routine && startIn(routine, start);
  if (!watch || !change || routine.state !== "on") {
    return { isMine: false, held: null };
  }
  const putOff = async (minutes: number) => {
    const nextAt = minutesAfter(now, minutes);
    await watches.change(routineId, start, { nextAt });
    return nextAt;
  };
  const back = await heldBackNow(records, routine, now);
  if (back?.isOver) {
    await routines.pause(routineId, back.by, now);
  }
  if (back || !(await hasPerson(records, reader))) {
    await putOff(change.every);
    return { isMine: true, held: null };
  }
  const until = await putOff(LEAST_MINUTES);
  const isLater =
    isTaken(await placeNow(records, routine)) ||
    (await isAtWork(records, routine, await routines.open(routineId), { withAside: true }));
  return {
    isMine: true,
    held: isLater
      ? null
      : {
          change,
          agentId: routine.agentId,
          seen: seen.nullable().parse(watch.seen),
          until,
        },
  };
}

/** What is new since `before`, without the entries that runs of routines made. */
async function othersNews(
  { watches }: WorkspaceRecords,
  contents: Contents,
  server: string,
  before: Seen | null,
): Promise<Array<News>> {
  const changes = before ? changesIn(contents, before) : [];
  if (changes.length === 0) {
    return [];
  }
  const asked = new Set(namesIn(changes).map((id) => identityOf(server, id)));
  const written = new Set(await watches.written([...asked]));
  return newsIn(changes, (id) => written.has(identityOf(server, id)));
}

/** What the answer shows, or why it says nothing about what is there. */
function readIn(answer: Answer, before: Seen | null, now: Date) {
  if (answer.kind === "not_read") {
    return answer;
  }
  const contents = contentsOf(answer.shown, now);
  if (!contents) {
    return {
      because: "too_much",
      reason: `${answer.name}. It shows too much to be compared.`,
    } as const;
  }
  return isFailed(contents, before)
    ? ({ because: "refused", reason: `${answer.name}. The server refused to answer.` } as const)
    : { contents, serverId: answer.serverId };
}

/** What a server sent is nobody's any more once the account or the tool was taken away. */
async function readNow(records: WorkspaceRecords, answer: Answer, before: Seen | null, now: Date) {
  const lost = answer.kind === "read" ? await answer.lostNow(records) : null;
  return readIn(lost ?? answer, before, now);
}

/**
 * Keeps what a look saw. The run that hears what is new and its job commit together with that, so a worker
 * that dies loses nothing, and nothing comes twice. Ending what failed in the thread where the routine
 * answers needs the workspace alone. Without `isAlone` it then does nothing yet and returns false.
 */
async function keep(
  records: WorkspaceRecords,
  runtime: Runtime,
  { workspaceId, routineId, start }: Target,
  {
    held,
    reader,
    answer,
    began,
    now,
    isAlone,
  }: { held: Held; reader: Reader; answer: Answer; began: Date; now: Date; isAlone: boolean },
): Promise<boolean> {
  const { routines, watches } = records;
  const found = await routines.find(routineId);
  const place = found && (await holdPlace(records, found));
  // So that nobody takes the tool away between the last check and the end of this. Whoever decides about a
  // request holds its thread first too.
  await records.toolRules.lockShared(held.agentId);
  const routine = place && (await routines.lock(routineId));
  const watch = routine && (await watches.lockHeld(routineId, start, held.until));
  // Someone paused it or gave it another start meanwhile, or another worker looks.
  if (!watch || routine.state !== "on") {
    return true;
  }
  // Another start of it can have begun a run while the server answered, and its person can have lost the
  // agent. What was seen stays as it was, so the next look finds the same again.
  if (
    (await isAtWork(records, routine, await routines.open(routineId), { withAside: true })) ||
    !(await hasPerson(records, reader))
  ) {
    return true;
  }
  // Someone can have given it another interval meanwhile.
  const change = startIn(routine, start);
  if (!change) {
    return true;
  }
  const read = await readNow(records, answer, held.seen, now);
  if (!("contents" in read)) {
    const known = watchProblem.nullable().parse(watch.problem);
    const after = afterFailure({ failures: watch.failures, problem: known }, read, change, now);
    await watches.change(routineId, start, after);
    return true;
  }
  const { contents, serverId } = read;
  const news = await othersNews(records, contents, serverId ?? workspaceId, held.seen);
  if (news.length > 0 && isTaken(place)) {
    return true;
  }
  if (news.length > 0 && place.left && !isAlone) {
    return false;
  }
  await watches.change(routineId, start, {
    seen: seenOf(contents, held.seen),
    seenAt: began,
    nextAt: minutesAfter(now, change.every),
    failures: 0,
    problem: null,
  });
  if (news.length === 0) {
    return true;
  }
  // Runs that wait were about something else, so they stay.
  await makeRoom(records, routine, { open: [], place });
  const runsLeft = routine.runsLeft && routine.runsLeft - 1;
  const isLast = runsLeft === 0;
  const { tool, input } = change;
  await beginRun(records, routine, {
    id: randomUUID(),
    dueAt: now,
    startedBy: "change",
    eventId: null,
    happened: null,
    news: { tool, input, ...toTell(news) },
    isLast,
    late: null,
  });
  await routines.change(routineId, {
    runsLeft,
    ...(isLast && { state: "finished", nextAt: null }),
  });
  return true;
}

/**
 * One look for a routine. It holds no transaction while a server answers. Returns false when there was
 * nothing to do for this worker.
 */
export async function lookOnce(
  runtime: Runtime,
  target: Target,
  stop: AbortSignal,
  at = new Date(),
): Promise<boolean> {
  const { database } = runtime;
  const { workspaceId, routineId } = target;
  const reader = await database.clock.reader(workspaceId, routineId);
  if (!reader) {
    return false;
  }
  const { isMine, held } = await enterAs(database, workspaceId, reader, ({ records }) =>
    take(records, reader, target, at),
  );
  if (!held) {
    return isMine;
  }
  const { change, agentId } = held;
  const { tool, input } = change;
  const began = new Date();
  const reads = { workspaceId, agentId, reader, routineId, tool, input };
  const answer = await readFor(runtime, reads, stop);
  const now = new Date();
  const save = (lock: true | "shared") =>
    enterAs(
      database,
      workspaceId,
      reader,
      ({ records }) =>
        keep(records, runtime, target, {
          held,
          reader,
          answer,
          began,
          now,
          isAlone: lock === true,
        }),
      lock,
    );
  if (!(await save("shared"))) {
    await save(true);
  }
  return true;
}

const rest = (until: AbortSignal) =>
  sleep(WAIT_MS, undefined, { signal: until }).catch(() => undefined);

/**
 * Looks for what is new, beside the clock, so that a slow server holds up no routine that has its time.
 * One that is slow holds up only what waits for it too. Any number of workers can do it at once. Returns
 * how to stop.
 */
export function watchChanges(runtime: Runtime): () => Promise<void> {
  const { database } = runtime;
  const stopping = new AbortController();
  const { signal } = stopping;
  const asking = new Map<string, Promise<void>>();
  const ask = async (server: string, target: Target) => {
    const did = await lookOnce(runtime, target, signal).catch((error: unknown) => {
      if (!signal.aborted) {
        logFailure("Looking for what is new for a routine failed", error);
      }
      return false;
    });
    // Someone else has it now, or it would fail again at once.
    if (!did) {
      await rest(signal);
    }
    asking.delete(server);
  };
  const work = async () => {
    await database.queue.ready();
    while (!signal.aborted) {
      const free = SERVERS_AT_ONCE - asking.size;
      const due = await database.clock
        .dueLooks(new Date(), [...asking.keys()], free)
        .catch((error: unknown) => {
          logFailure("Looking what routines watch failed", error);
          return [];
        });
      for (const { server, ...target } of due) {
        asking.set(server, ask(server, target));
      }
      const round = new AbortController();
      await Promise.race([rest(AbortSignal.any([signal, round.signal])), ...asking.values()]);
      round.abort();
    }
    await Promise.all(asking.values());
  };
  const working = work();
  return () => {
    stopping.abort();
    return working;
  };
}
