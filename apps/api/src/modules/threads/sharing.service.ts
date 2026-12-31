import { randomUUID } from "node:crypto";
import { pauseReason } from "@company/shared";
import type { Conversation, ShareInput, SharePreview, ThreadFile } from "@company/shared";
import type { Actor, Runtime } from "../../app/runtime.ts";
import { enter } from "../../database/gate.ts";
import type { Entry } from "../../database/gate.ts";
import { Problem } from "../../platform/problem.ts";
import { pickedModel } from "../models/picked-model.rules.ts";
import type { Copied } from "../runs/runs.schemas.ts";
import { idsIn, withoutClosedLinks } from "./closed-links.rules.ts";
import { describe } from "./conversations.service.ts";
import { offeredIn, requestOf, reviewOf } from "./sharing.rules.ts";
import { holdThread } from "./threads.service.ts";

interface Target {
  workspaceId: string;
  conversationId: string;
}

/** An Only me thread that is no task, once nothing in it works, waits or can be continued. */
async function finishedRun({ runs, tasks, threads }: Entry["records"], conversationId: string) {
  const thread = await threads.thread(conversationId);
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
  const { actors, agents, events, pages, routines, threads } = records;
  const { ended, newest, writer } = await finishedRun(records, conversationId);
  const [agent] = await agents.usable(agentId);
  if (!agent) {
    throw new Problem("not_found");
  }
  if (agent.kind !== "public") {
    throw new Problem("invalid");
  }
  const offered = offeredIn(await events.list(conversationId), ended, writer);
  const named = [...new Set(offered.flatMap(({ text }) => idsIn(text, baseUrl)))];
  // Everyone who can use the agent can read what it reads in a shared thread.
  const seenRoutines = async () => (await routines.names(named)).map(({ id }) => id);
  const open = await records.actingAs(
    { agentId },
    async () => new Set([...(await pages.readable(named)), ...(await seenRoutines())]),
  );
  const known = new Set([...(await pages.here(named)), ...(await seenRoutines())]);
  const here = {
    baseUrl,
    workspaceId: workspace.id,
    isOpen: (id: string) => open.has(id),
    isHere: (id: string) => known.has(id),
  };
  const shown: Omit<SharePreview, "review"> = {
    agent: { id: agent.id, name: agent.name, face: agent.face },
    model: pickedModel(agent),
    people: await threads.people(agentId),
    names: Object.fromEntries(
      await actors.names(offered.flatMap(({ by, for: person }) => (person ? [by, person] : [by]))),
    ),
    messages: offered.map((message) => {
      const { text, removed } = withoutClosedLinks(message.text, here);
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
      const { files, runs, events, threads } = records;
      await holdThread(records, conversationId);
      const request = requestOf(conversationId, input);
      const begun = await events.find(id, 1);
      if (begun) {
        if (begun.kind !== "copied" || begun.content.request !== request) {
          throw new Problem("already_created");
        }
        return describe(runtime.tools, records, id);
      }
      const { agent, preview } = await prepare(runtime, entry, conversationId, agentId);
      if (preview.review !== input.review) {
        throw new Problem("changed_elsewhere");
      }
      const { first, others } = chosen(preview, input);
      const isOpened = await threads.open({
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
      // The same file can come with several messages.
      const copies = new Map<string, ThreadFile>();
      for (const { id: from, name, size } of [first, ...others].flatMap((it) => it.files)) {
        if (!copies.has(from)) {
          const file = { id: randomUUID(), name, size };
          if (!(await files.copy(from, file, id))) {
            throw new Problem("file_gone");
          }
          copies.set(from, file);
        }
      }
      const copied = (
        { text, by, for: person, isAnswer, at, files: sent }: SharePreview["messages"][number],
        its: string | null,
      ): { kind: "copied"; content: Copied } => ({
        kind: "copied",
        content: {
          text,
          by,
          for: person,
          isAnswer,
          at,
          files: sent.flatMap(({ id: from }) => copies.get(from) ?? []),
          request: its,
        },
      });
      await runs.addCopied(
        { userId: actor.id, version: agent.number },
        { conversationId: id, runId: randomUUID() },
        copied(first, request),
        others.map((message) => copied(message, null)),
      );
      return describe(runtime.tools, records, id);
    },
  );
}
