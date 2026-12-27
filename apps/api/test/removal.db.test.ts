import { randomUUID } from "node:crypto";
import { endpoints } from "@company/shared";
import { expect, it, vi } from "vite-plus/test";
import {
  holdAfter,
  askNew,
  found,
  join,
  person,
  pickModel,
  unrestricted,
  untilBlocked,
  work,
} from "./harness.ts";
import type { Person } from "./harness.ts";

interface Case {
  owner: Person;
  mira: Person;
  alex: Person;
  target: { workspaceId: string; agentId: string };
}

const removals: Array<[string, (setup: Case) => Promise<Response>]> = [
  ["deleting an agent", ({ mira, target }) => mira.call(endpoints.deleteAgent, target, null)],
  [
    "no longer sharing an agent",
    ({ mira, alex, target }) =>
      mira.call(endpoints.stopSharingAgent, { ...target, userId: alex.id }, null),
  ],
  [
    "removing a member",
    ({ owner, alex, target }) =>
      owner.call(endpoints.removeMember, { ...target, userId: alex.id }, null),
  ],
  [
    "deleting a workspace",
    ({ owner, target }) => owner.call(endpoints.deleteWorkspace, target, null),
  ],
];

/** Alex writes to an agent of Mira. */
async function start(question = "Go") {
  const [owner, mira, alex] = [await person("Owner"), await person("Mira"), await person("Alex")];
  const workspaceId = await found(owner);
  await join(owner, workspaceId, mira);
  await join(owner, workspaceId, alex);
  const model = await pickModel(owner, workspaceId, "steps-1");
  const target = { workspaceId, agentId: randomUUID() };
  const agent = {
    name: "Payroll",
    face: "🧮",
    instructions: "Look it up.",
    model,
    skillIds: [],
    access: { kind: "private" as const },
  };
  await mira.ask(endpoints.createAgent, target, agent);
  await mira.ask(endpoints.shareAgent, target, { userIds: [alex.id] });
  const { conversationId } = await askNew(alex, workspaceId, question, target.agentId);
  return { owner, mira, alex, target, conversationId };
}

// No worker has started yet, so the run stays in the queue.
it.each(removals)("%s works while someone stops the run", async (_, remove) => {
  const { conversationId, ...setup } = await start();
  const target = { workspaceId: setup.target.workspaceId, conversationId };
  const { run } = await setup.alex.ask(endpoints.conversation, target, null);

  const answers = await unrestricted(async (tx) => {
    // The removal waits for the thread with the workspace in its hands. If stopping took the run
    // first and the thread after that, each would wait for the other.
    await tx.$queryRaw`
      SELECT 1 FROM "conversation" WHERE "id" = ${conversationId}::uuid FOR UPDATE`;
    const removing = remove(setup);
    await untilBlocked(tx);
    const stopping = setup.alex.call(endpoints.stopRun, target, { runId: run.id });
    await untilBlocked(tx, 2);
    return [removing, stopping] as const;
  });
  expect((await answers[0]).status).toBe(200);
  expect((await answers[1]).status).toBe(404);
});

it.each(removals)("%s works while a run saves its first step", async (_, remove) => {
  const logged = vi.spyOn(console, "error");
  await work();
  const question = randomUUID();
  const held = holdAfter(question, "step 1");
  const { conversationId, ...setup } = await start(question);
  const { workspaceId } = setup.target;

  const removing = await unrestricted(async (tx) => {
    // The step waits for its place among the events, after it locked the run. Then it counts its
    // usage, and only the first of a month locks the workspace.
    await tx.modelUsage.deleteMany({ where: { workspaceId } });
    const place = { workspaceId, conversationId, position: 2 };
    const { runId } = await tx.event.findFirstOrThrow({ where: { workspaceId, conversationId } });
    await tx.event.createMany({
      data: { ...place, runId, kind: "message", content: {}, words: "" },
    });
    held.release();
    await untilBlocked(tx);
    const request = remove(setup);
    await untilBlocked(tx, 2);
    await tx.event.deleteMany({ where: place });
    return [request] as const;
  });
  expect((await removing[0]).status).toBe(200);
  expect(logged).not.toHaveBeenCalled();
});
