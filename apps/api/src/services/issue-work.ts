import { issueKey, mentionedIn, withNames } from "@company/shared";
import type { ChangeIssueInput, CreateCommentInput, Issue } from "@company/shared";
import { byPerson } from "../repositories/actor-records.ts";
import { addComment } from "./comments.ts";
import { sendOnIssue } from "./conversations.ts";
import type { HeldRun } from "./conversations.ts";
import { enter } from "./gate.ts";
import type { Entry } from "./gate.ts";
import { changeProperty, checkAgent, describeNow, liveIssue } from "./issues.ts";
import type { Target } from "./issues.ts";
import type { Actor, Runtime } from "./runtime.ts";
import { holdThread } from "./threads.ts";

/**
 * For a person who gives work to agents, in one transaction with what they change on the issue.
 * Whoever does that takes turns on the threads of the issue, so the second finds the thread that the
 * first began. Then come the locks that everyone takes: threads, agents and, in `work`, the issue.
 */
async function withAgents(
  runtime: Runtime,
  actor: Actor,
  { workspaceId, number }: Target,
  agentIds: Array<string>,
  work: (entry: Entry, send: (agentId: string, text: string) => Promise<void>) => Promise<void>,
): Promise<Issue> {
  const { database } = runtime;
  if (agentIds.length > 0) {
    await database.queue.ready();
  }
  return enter(database, { userId: actor.id, workspaceId, lock: "shared" }, async (entry) => {
    const { issues, threads, agents } = entry.records;
    const held = new Map<string, { conversationId: string; run: HeldRun }>();
    if (agentIds.length > 0) {
      await issues.lockThreads(number);
      for (const { id, agentId } of await threads.onIssue(number, agentIds)) {
        held.set(agentId, { conversationId: id, run: await holdThread(entry.records, id) });
      }
      await agents.lockShared(agentIds);
    }
    const title = `Work on ${issueKey(entry.workspace.issuePrefix, number)}`;
    await work(entry, (agentId, text) =>
      sendOnIssue(
        runtime,
        entry,
        actor,
        { agentId, text, issueNumber: number, title },
        held.get(agentId),
      ),
    );
    return describeNow(entry, number);
  });
}

/** Choosing an agent tells it to work. Repeating the choice, or taking the agent away, tells nobody. */
export const changeIssue = (
  runtime: Runtime,
  actor: Actor,
  target: Target,
  input: ChangeIssueInput,
): Promise<Issue> => {
  const agentId = input.property === "agent" ? input.to : null;
  return withAgents(runtime, actor, target, agentId ? [agentId] : [], async (entry, send) => {
    const { events, row } = await changeProperty(entry, actor, target.number, input);
    if (agentId && events.some(({ kind }) => kind === "agent")) {
      // They want to hear what comes of it.
      await entry.records.comments.follow(row.id, [actor.id], row.news);
      await send(agentId, `Work on ${issueKey(entry.workspace.issuePrefix, target.number)}.`);
    }
  });
};

/** Each agent that a new comment names gets its words once. */
export const createComment = (
  runtime: Runtime,
  actor: Actor,
  target: Target,
  input: CreateCommentInput,
): Promise<Issue> => {
  const named = mentionedIn(input.body);
  const agentIds = named.flatMap(({ kind, id }) => (kind === "agent" ? [id] : []));
  return withAgents(runtime, actor, target, agentIds, async (entry, send) => {
    const { records, workspace } = entry;
    await records.issues.lock(target.number);
    const { id } = await liveIssue(entry, target.number);
    const told = await addComment(records, byPerson(actor), id, input);
    if (!told?.length) {
      return;
    }
    const names = await records.runs.names(named.map((it) => it.id));
    const words = withNames(input.body, (each) => names.get(each));
    const what = input.parentId === null ? "Comment" : "Reply";
    const text = `${what} on ${issueKey(workspace.issuePrefix, target.number)}:\n\n${words}`;
    for (const agentId of told) {
      await checkAgent(records, agentId);
      await send(agentId, text);
    }
  });
};
