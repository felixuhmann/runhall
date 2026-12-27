import type {
  ConversationList,
  ConversationsInput,
  OrganizeInput,
  Thread,
  ThreadPeople,
} from "@company/shared";
import { blockersOf } from "../domain/thread.ts";
import type { ThreadRow } from "../repositories/thread-records.ts";
import type { WorkspaceRecords } from "../repositories/workspace-records.ts";
import { enter } from "./gate.ts";
import { Problem } from "./problem.ts";
import type { Actor, Runtime } from "./runtime.ts";

interface Target {
  workspaceId: string;
  conversationId: string;
}

/** How many threads a list has at a time. */
const LIST_LENGTH = 20;

function placeOf(row: ThreadRow): Thread["place"] {
  switch (row.place) {
    case "active":
      return { kind: "active" };
    case "snoozed":
      return { kind: "snoozed", until: row.snoozedUntil.toISOString(), by: row.by };
    case "settled":
      return { kind: "settled", at: row.settlesAt.toISOString(), by: row.by };
  }
}

const toThread = (row: ThreadRow): Thread => ({
  id: row.id,
  title: row.title,
  question: row.question,
  shared: row.shared,
  starter: row.starter,
  isYours: row.isYours,
  owners: row.owners,
  status: row.status,
  isWaiting: row.isWaiting,
  at: row.at.toISOString(),
  place: placeOf(row),
  revision: row.revision,
});

/** Newest activity first. Row-level security leaves out what is only for others. */
export function listThreads(
  { database }: Runtime,
  actor: Actor,
  workspaceId: string,
  { after, ...which }: ConversationsInput,
): Promise<ConversationList> {
  return enter(
    database,
    { userId: actor.id, workspaceId, lock: "shared" },
    async ({ records: { threads } }) => {
      const found = await threads.list(actor.id, which, after, LIST_LENGTH + 1);
      const conversations = found.threads.slice(0, LIST_LENGTH).map(toThread);
      const last = conversations.at(-1);
      return {
        conversations,
        counts: found.counts,
        next: last && found.threads.length > LIST_LENGTH ? { at: last.at, id: last.id } : null,
      };
    },
  );
}

async function existing(
  { threads }: WorkspaceRecords,
  userId: string,
  conversationId: string,
): Promise<Thread> {
  const row = await threads.find(userId, conversationId);
  if (!row) {
    throw new Problem("not_found");
  }
  return toThread(row);
}

export function readThread(
  { database }: Runtime,
  actor: Actor,
  { workspaceId, conversationId }: Target,
): Promise<Thread> {
  return enter(database, { userId: actor.id, workspaceId }, ({ records }) =>
    existing(records, actor.id, conversationId),
  );
}

/** Whoever can own a thread. An Only me thread stays with its person. */
export async function peopleOf(
  records: WorkspaceRecords,
  conversationId: string,
): Promise<ThreadPeople> {
  const thread = await records.runs.thread(conversationId);
  if (!thread) {
    throw new Problem("not_found");
  }
  if (!thread.shared || !thread.agent) {
    throw new Problem("invalid");
  }
  return records.threads.people(thread.agent.id);
}

export function listThreadPeople(
  { database }: Runtime,
  actor: Actor,
  { workspaceId, conversationId }: Target,
): Promise<ThreadPeople> {
  return enter(database, { userId: actor.id, workspaceId, lock: "shared" }, ({ records }) =>
    peopleOf(records, conversationId),
  );
}

/**
 * Brings back a thread and those it works for, because a card in it waits for a person or someone
 * decided on it. Each is changed as its own reader. The locks on these threads come last.
 */
export async function wakeWithAbove(records: WorkspaceRecords, conversationId: string) {
  for (const id of [conversationId, ...(await records.requests.above(conversationId))]) {
    await records.asThreadReader(id, () => records.threads.wake(id));
  }
}

/** Who changes a thread. An agent signs as itself, for the person whose words began its run. */
interface Organizer {
  actorId: string;
  userId: string;
  ownRunId: string | null;
}

async function assign(
  records: WorkspaceRecords,
  { actorId, userId: from }: Organizer,
  conversationId: string,
  userId: string,
) {
  if (!(await peopleOf(records, conversationId)).some((person) => person.userId === userId)) {
    const name = (await records.runs.names([userId])).get(userId);
    throw name ? new Problem("not_a_reader", { people: [name] }) : new Problem("invalid");
  }
  const isPassedOn = userId !== from && (await records.threads.removeOwner(conversationId, from));
  const isNew = await records.threads.addOwner(conversationId, userId);
  if (isNew || isPassedOn) {
    await records.record(actorId, {
      kind: "thread.assigned",
      detail: { conversationId, userId, from: isPassedOn ? from : null },
    });
  }
}

type Move = Extract<OrganizeInput, { action: "snooze" | "settle" | "wake" | "undo" }>;

/** Throws when someone still works on the thread, here or in a task, or a card waits for a person. */
export async function checkSettles(
  records: WorkspaceRecords,
  conversationId: string,
  run: Parameters<typeof blockersOf>[0]["run"],
  ownRunId: string | null,
) {
  const requests = await records.requests.openIn(conversationId);
  if (requests.length > 0) {
    throw new Problem("request_open", { requests });
  }
  const agentId = (await records.runs.thread(conversationId))?.agent?.id ?? null;
  const tasks = await records.tasks.open(conversationId);
  const blockers = blockersOf({ run, agentId, tasks }, ownRunId);
  if (blockers.length > 0) {
    const ids = blockers.filter((id) => id !== null);
    const agents = [...(await records.runs.names(ids)).values()];
    throw new Problem("still_working", agents.length > 0 ? { agents } : {});
  }
}

/** Whether the thread already stands where this would put it. */
function isThere({ place }: Thread, move: Move): boolean {
  switch (move.action) {
    case "snooze":
      return place.kind === "snoozed" && place.until === move.until;
    case "settle":
      return place.kind === "settled";
    case "wake":
      return place.kind === "active";
    case "undo":
      // A snooze that has ended since leaves the thread active.
      return place.kind === "snoozed"
        ? place.until === move.snoozedUntil
        : place.kind === "active" &&
            (move.snoozedUntil === null || Date.parse(move.snoozedUntil) <= Date.now());
  }
}

async function put({ threads }: WorkspaceRecords, by: string, conversationId: string, move: Move) {
  switch (move.action) {
    case "snooze":
      return threads.putAside(conversationId, by, new Date(move.until));
    case "settle":
      return threads.putAside(conversationId, by, null);
    case "wake":
      return threads.wake(conversationId);
    case "undo":
      return move.snoozedUntil === null
        ? threads.takeBack(conversationId)
        : threads.putAside(conversationId, by, new Date(move.snoozedUntil));
  }
}

/**
 * Changes a thread inside a transaction that can already see it and holds a lock on the workspace,
 * so that nobody loses access halfway. The lock on the thread lets changes and messages take turns,
 * and `changeOf` hears how it stands then.
 * Whoever comes second has seen an older thread, and nothing of theirs is saved.
 */
export async function organize(
  records: WorkspaceRecords,
  organizer: Organizer,
  conversationId: string,
  changeOf: (thread: Thread) => OrganizeInput,
): Promise<Thread> {
  const run = await records.runs.hold(conversationId);
  // A card of a task below can wake it without the lock on its run.
  await records.threads.lock(conversationId);
  const thread = await existing(records, organizer.userId, conversationId);
  if (!run) {
    throw new Problem("not_found");
  }
  const change = changeOf(thread);
  if (change.action === "rename") {
    const title = change.title || null;
    if (title !== thread.title) {
      if (change.base !== thread.title) {
        throw new Problem("changed_elsewhere");
      }
      await records.threads.rename(conversationId, title);
    }
  } else if (change.action === "assign") {
    await assign(records, organizer, conversationId, change.userId);
  } else if (!isThere(thread, change)) {
    if (change.action === "settle") {
      await checkSettles(records, conversationId, run, organizer.ownRunId);
    }
    if (change.base !== thread.revision) {
      throw new Problem("changed_elsewhere");
    }
    if (change.action === "snooze" && Date.parse(change.until) <= Date.now()) {
      throw new Problem("invalid");
    }
    await put(records, organizer.actorId, conversationId, change);
  }
  return existing(records, organizer.userId, conversationId);
}

export function organizeThread(
  { database }: Runtime,
  actor: Actor,
  { workspaceId, conversationId }: Target,
  change: OrganizeInput,
): Promise<Thread> {
  const organizer = { actorId: actor.id, userId: actor.id, ownRunId: null };
  return enter(database, { userId: actor.id, workspaceId, lock: "shared" }, ({ records }) =>
    organize(records, organizer, conversationId, () => change),
  );
}
