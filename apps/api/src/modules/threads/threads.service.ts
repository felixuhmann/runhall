import type {
  ConversationList,
  ConversationsInput,
  OrganizeInput,
  Thread,
  ThreadPeople,
} from "@company/shared";
import type { Actor, Runtime } from "../../app/runtime.ts";
import { enter } from "../../database/gate.ts";
import type { WorkspaceRecords } from "../../database/records.ts";
import { Problem } from "../../platform/problem.ts";
import type { ThreadRow } from "./threads.repository.ts";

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
  agent: row.agent,
  model: row.model,
  device: row.device,
  shared: row.shared,
  starter: row.starter,
  isYours: row.isYours,
  owners: row.owners,
  status: row.status,
  waitsForDevice: row.waitsForDevice,
  isWaiting: row.isWaiting,
  issueNumber: row.issueNumber,
  sales: row.sales,
  routine: row.routine,
  returns: row.returns,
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
  const thread = await records.threads.thread(conversationId);
  if (!thread) {
    throw new Problem("not_found");
  }
  if (!thread.shared) {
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

/** Who changes a thread. An agent signs as itself, for the person whose work its step does. */
interface Organizer {
  actorId: string;
  userId: string;
  ownRunId: string | null;
}

/**
 * Adds an owner. Someone who names another person gives up their own place. Everyone else who was
 * responsible until now is kept, also whoever only took over because the owners before them left.
 */
async function assign(
  records: WorkspaceRecords,
  { actorId, userId: from }: Organizer,
  { id: conversationId, owners }: Thread,
  userId: string,
) {
  if (!(await peopleOf(records, conversationId)).some((person) => person.userId === userId)) {
    const name = (await records.actors.names([userId])).get(userId);
    throw name ? new Problem("not_a_reader", { people: [name] }) : new Problem("invalid");
  }
  const isPassedOn = userId !== from && owners.some((owner) => owner.userId === from);
  const isNew = !owners.some((owner) => owner.userId === userId);
  const kept = owners.filter((owner) => !isPassedOn || owner.userId !== from);
  for (const id of new Set([...kept.map((owner) => owner.userId), userId])) {
    await records.threads.addOwner(conversationId, id);
  }
  if (isPassedOn) {
    await records.threads.removeOwner(conversationId, from);
  }
  if (isNew || isPassedOn) {
    await records.workspaces.record(actorId, {
      kind: "thread.assigned",
      detail: { conversationId, userId, from: isPassedOn ? from : null },
    });
  }
}

type Move = Extract<OrganizeInput, { action: "snooze" | "settle" | "wake" | "undo" }>;

/**
 * Throws while a card waits for a person or someone works, here or in a task at any depth. An agent
 * can settle the thread of its own run, which counts once that run has ended.
 */
export async function checkSettles(
  records: WorkspaceRecords,
  conversationId: string,
  run: { id: string },
  ownRunId: string | null,
) {
  const holds = await records.threads.holds(conversationId);
  if (holds.some(({ kind }) => kind === "card")) {
    const requests = await records.requests.openIn(conversationId);
    throw new Problem("request_open", { requests });
  }
  const working = holds.filter(({ kind }) => kind !== "run" || run.id !== ownRunId);
  if (working.length > 0) {
    const agents = await records.actors.names(working.map(({ agentId }) => agentId));
    throw new Problem("still_working", { agents: [...agents.values()] });
  }
}

/** Changes and messages take turns on the run of a thread. */
export async function holdThread({ runs }: WorkspaceRecords, conversationId: string) {
  const run = await runs.hold(conversationId);
  if (!run) {
    throw new Problem("not_found");
  }
  return run;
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
      await threads.takeBack(conversationId);
      if (move.snoozedUntil !== null) {
        await threads.putAside(conversationId, by, new Date(move.snoozedUntil));
      }
  }
}

/**
 * Changes a thread inside a transaction that can already see it and holds a lock on the workspace,
 * so that nobody loses access halfway. Needs `holdThread`, and `changeOf` hears how the thread stands
 * then.
 * Whoever comes second has seen an older thread, and nothing of theirs is saved.
 */
export async function organize(
  records: WorkspaceRecords,
  organizer: Organizer,
  conversationId: string,
  run: { id: string },
  changeOf: (thread: Thread) => OrganizeInput,
): Promise<Thread> {
  // A card of a task below can wake it without the lock on its run.
  await records.threads.lock(conversationId);
  const thread = await existing(records, organizer.userId, conversationId);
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
    await assign(records, organizer, thread, change.userId);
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
  return enter(database, { userId: actor.id, workspaceId, lock: "shared" }, async ({ records }) =>
    organize(
      records,
      organizer,
      conversationId,
      await holdThread(records, conversationId),
      () => change,
    ),
  );
}
