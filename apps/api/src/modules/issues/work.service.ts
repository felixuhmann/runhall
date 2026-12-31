import { issueKey, mentionedIn, withNames } from "@company/shared";
import type { ChangeIssueInput, CreateCommentInput, Issue } from "@company/shared";
import type { Actor, Runtime } from "../../app/runtime.ts";
import { byPerson } from "../../database/actors.ts";
import { enter } from "../../database/gate.ts";
import type { Entry } from "../../database/gate.ts";
import { reachAgents } from "../threads/work.service.ts";
import { changeProperty } from "./change.service.ts";
import { addComment } from "./comments.service.ts";
import { describeNow, liveIssue } from "./issues.service.ts";
import type { Target } from "./issues.service.ts";

/**
 * Comes right after the workspace. Whoever gives work on an issue to an agent takes turns on its
 * threads. Then come the locks that everyone takes and, by whoever calls this, the issue.
 */
async function reach(
  runtime: Runtime,
  entry: Entry,
  actor: Actor,
  number: number,
  agentIds: Array<string>,
) {
  if (agentIds.length > 0) {
    await entry.records.issues.lockThreads(number);
  }
  const key = issueKey(entry.workspace.issuePrefix, number);
  const about = { on: { kind: "issue" as const, number }, title: `Work on ${key}` };
  const send = await reachAgents(runtime, entry, actor, about, agentIds);
  return (agentId: string, textFor: (key: string) => string) => send(agentId, textFor(key));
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
      const names = await records.actors.names(named.map((it) => it.id));
      const words = withNames(input.body, (each) => names.get(each));
      const what = input.parentId === null ? "Comment" : "Reply";
      for (const agentId of told) {
        await send(agentId, (key) => `${what} on ${key}:\n\n${words}`);
      }
    }
    return describeNow(entry, number);
  });
}
