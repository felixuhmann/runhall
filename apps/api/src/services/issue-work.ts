import { issueKey, mentionedIn, withNames } from "@company/shared";
import type { ChangeIssueInput, CreateCommentInput, Issue } from "@company/shared";
import { byPerson } from "../repositories/actor-records.ts";
import { addComment } from "./comments.ts";
import { sendOnIssue } from "./conversations.ts";
import type { HeldRun } from "./conversations.ts";
import { enter } from "./gate.ts";
import type { Entry } from "./gate.ts";
import { changeProperty, describeNow, liveIssue } from "./issues.ts";
import type { Target } from "./issues.ts";
import type { Actor, Runtime } from "./runtime.ts";
import { holdThread } from "./threads.ts";

/**
 * Lets a person give work to these agents, in one transaction with what they change on the issue.
 * Comes right after the workspace. Whoever does that takes turns on the threads of the issue, so the
 * second finds the thread that the first began. Then come the locks that everyone takes: threads,
 * agents and, by whoever calls this, the issue.
 */
async function reach(
  runtime: Runtime,
  entry: Entry,
  actor: Actor,
  number: number,
  agentIds: Array<string>,
) {
  const { issues, threads, turns, agents } = entry.records;
  const held = new Map<string, { conversationId: string; run: HeldRun }>();
  if (agentIds.length > 0) {
    await issues.lockThreads(number);
    const working = await threads.onIssue(number, agentIds);
    for (const { id } of working) {
      await turns.holdTree(id);
    }
    for (const { id, agentId } of working) {
      held.set(agentId, { conversationId: id, run: await holdThread(entry.records, id) });
    }
    await agents.lockShared(agentIds);
  }
  const key = issueKey(entry.workspace.issuePrefix, number);
  return (agentId: string, textFor: (key: string) => string) =>
    sendOnIssue(
      runtime,
      entry,
      actor,
      { agentId, text: textFor(key), issueNumber: number, title: `Work on ${key}` },
      held.get(agentId),
    );
}

/** Choosing an agent tells it to work. Repeating the choice, or taking the agent away, tells nobody. */
export async function changeIssue(
  runtime: Runtime,
  actor: Actor,
  { workspaceId, number }: Target,
  input: ChangeIssueInput,
): Promise<Issue> {
  const { database } = runtime;
  const agentId = input.property === "agent" ? input.to : null;
  // A new parent or relation must not close a loop together with another one.
  const isAlone = input.property === "parent" || input.property === "relation";
  await database.queue.ready();
  return enter(
    database,
    { userId: actor.id, workspaceId, lock: isAlone ? true : "shared" },
    async (entry) => {
      const send = await reach(runtime, entry, actor, number, agentId ? [agentId] : []);
      const { events, row } = await changeProperty(entry, actor, number, input);
      if (agentId && events.some(({ kind }) => kind === "agent")) {
        // They want to hear what comes of it.
        await entry.records.comments.follow(row.id, [actor.id], row.news);
        await send(agentId, (key) => `Work on ${key}.`);
      }
      return describeNow(entry, number);
    },
  );
}

/** Each agent that a new comment names gets its words once. */
export async function createComment(
  runtime: Runtime,
  actor: Actor,
  { workspaceId, number }: Target,
  input: CreateCommentInput,
): Promise<Issue> {
  const { database } = runtime;
  const named = mentionedIn(input.body);
  const agentIds = named.flatMap(({ kind, id }) => (kind === "agent" ? [id] : []));
  await database.queue.ready();
  return enter(database, { userId: actor.id, workspaceId, lock: "shared" }, async (entry) => {
    const { records } = entry;
    const send = await reach(runtime, entry, actor, number, agentIds);
    await records.issues.lock(number);
    const { id } = await liveIssue(entry, number);
    const told = await addComment(records, byPerson(actor), id, input);
    if (told?.length) {
      const names = await records.runs.names(named.map((it) => it.id));
      const words = withNames(input.body, (each) => names.get(each));
      const what = input.parentId === null ? "Comment" : "Reply";
      for (const agentId of told) {
        await send(agentId, (key) => `${what} on ${key}:\n\n${words}`);
      }
    }
    return describeNow(entry, number);
  });
}
