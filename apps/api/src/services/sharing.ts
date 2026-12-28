import { randomUUID } from "node:crypto";
import { pauseReason } from "@company/shared";
import type { Conversation, ShareInput, SharePreview, ThreadFile } from "@company/shared";
import { pagesNamedIn, withoutClosedLinks } from "../domain/links.ts";
import type { Copied } from "../domain/run.ts";
import { offeredIn, requestOf, reviewOf } from "../domain/share.ts";
import { pickedModel } from "../repositories/picked-model.ts";
import { describe } from "./conversations.ts";
import { enter } from "./gate.ts";
import type { Entry } from "./gate.ts";
import { Problem } from "./problem.ts";
import type { Actor, Runtime } from "./runtime.ts";
import { holdThread } from "./threads.ts";

interface Target {
  workspaceId: string;
  conversationId: string;
}

/** An Only me thread that is no task, once nothing in it works, waits or can be continued. */
async function finishedRun({ runs, tasks, threads }: Entry["records"], conversationId: string) {
  const thread = await runs.thread(conversationId);
  if (!thread || thread.shared || (await tasks.of(conversationId))) {
    throw new Problem("invalid");
  }
  const all = await runs.list(conversationId);
  const newest = all.at(-1);
  if (
    !newest ||
    all.some(({ status }) => status !== "complete" && status !== "stopped") ||
    (await threads.holds(conversationId)).length > 0 ||
    (await tasks.open(conversationId)).length > 0
  ) {
    throw new Problem("not_finished");
  }
  const ended = all.map(({ id, status, reason }) => ({
    id,
    status,
    reason: pauseReason.nullable().parse(reason),
  }));
  return { ended, newest, writer: thread.agent.id };
}

/** Needs `holdThread` and a lock on the workspace, so that what it shows stays true until the end. */
async function prepare(
  { baseUrl }: Runtime,
  { records, workspace }: Entry,
  conversationId: string,
  agentId: string,
) {
  const { agents, pages, runs, threads } = records;
  const { ended, newest, writer } = await finishedRun(records, conversationId);
  const [agent] = await agents.usable(agentId);
  if (!agent) {
    throw new Problem("not_found");
  }
  if (agent.kind !== "public") {
    throw new Problem("invalid");
  }
  const offered = offeredIn(await runs.events(conversationId), ended, writer);
  const named = offered.flatMap(({ text }) => pagesNamedIn(text));
  // Everyone who can use the agent can read what it reads in a shared thread.
  const open = await records.actingAs({ agentId }, () => pages.readable([...new Set(named)]));
  const here = { baseUrl, workspaceId: workspace.id };
  const shown: Omit<SharePreview, "review"> = {
    agent: { id: agent.id, name: agent.name, face: agent.face },
    model: pickedModel(agent),
    people: await threads.people(agentId),
    names: Object.fromEntries(
      await runs.names(offered.flatMap(({ by, for: person }) => (person ? [by, person] : [by]))),
    ),
    messages: offered.map((message) => {
      const { text, removed } = withoutClosedLinks(message.text, here, (id) => open.has(id));
      return { ...message, text, linksRemoved: removed };
    }),
  };
  return {
    agent,
    preview: { ...shown, review: reviewOf(shown, { workspace: workspace.name, run: newest }) },
  };
}

export function previewShare(
  runtime: Runtime,
  actor: Actor,
  { workspaceId, conversationId }: Target,
  { agentId }: { agentId: string },
): Promise<SharePreview> {
  return enter(
    runtime.database,
    { userId: actor.id, workspaceId, lock: "shared" },
    async (entry) => {
      await holdThread(entry.records, conversationId);
      return (await prepare(runtime, entry, conversationId, agentId)).preview;
    },
  );
}

/** The messages that go along, each with the chosen ones of its files. */
function chosen({ messages }: SharePreview, { leftOut, files }: ShareInput) {
  const included = messages.filter(({ position }) => !leftOut.includes(position));
  const offered = new Set(included.flatMap((message) => message.files.map(({ id }) => id)));
  const isKnown =
    leftOut.every((left) => messages.some(({ position }) => position === left)) &&
    files.every((id) => offered.has(id));
  const kept = included
    .map((message) => ({
      ...message,
      files: message.files.filter(({ id }) => files.includes(id)),
    }))
    .filter((message) => message.text !== "" || message.files.length > 0);
  const [first, ...others] = kept;
  if (!isKnown || !first) {
    throw new Problem("invalid");
  }
  return { first, others };
}

export function shareThread(
  runtime: Runtime,
  actor: Actor,
  { workspaceId, conversationId }: Target,
  input: ShareInput,
): Promise<Conversation> {
  const { id, agentId } = input;
  return enter(
    runtime.database,
    { userId: actor.id, workspaceId, lock: "shared" },
    async (entry) => {
      const { records } = entry;
      const { files, runs, threads } = records;
      await holdThread(records, conversationId);
      const request = requestOf(conversationId, input);
      const begun = await runs.event(id, 1);
      if (begun) {
        if (begun.kind !== "copied" || begun.content.request !== request) {
          throw new Problem("already_created");
        }
        return describe(records, id);
      }
      const { agent, preview } = await prepare(runtime, entry, conversationId, agentId);
      if (preview.review !== input.review) {
        throw new Problem("changed_elsewhere");
      }
      const { first, others } = chosen(preview, input);
      const isOpened = await runs.open({
        id,
        privateTo: null,
        agentId,
        agentKind: agent.kind,
        startedBy: actor.id,
        connectionId: agent.connectionId,
        model: agent.model,
      });
      if (!isOpened) {
        throw new Problem("already_created");
      }
      await threads.addOwner(id, actor.id);
      const copyFile = async ({ id: from, name, size }: ThreadFile) => {
        const file = { id: randomUUID(), name, size };
        if (!(await files.copy(from, file, id))) {
          throw new Problem("file_gone");
        }
        return file;
      };
      const copied = async (
        { text, by, for: person, isAnswer, at, files: sent }: SharePreview["messages"][number],
        its: string | null,
      ): Promise<{ kind: "copied"; content: Copied }> => {
        const copies = [];
        for (const file of sent) {
          copies.push(await copyFile(file));
        }
        return {
          kind: "copied",
          content: { text, by, for: person, isAnswer, at, files: copies, request: its },
        };
      };
      const events = [];
      for (const message of others) {
        events.push(await copied(message, null));
      }
      await runs.addCopied(
        { userId: actor.id, version: agent.number },
        { conversationId: id, runId: randomUUID() },
        await copied(first, request),
        events,
      );
      return describe(records, id);
    },
  );
}
