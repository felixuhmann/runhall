import { randomUUID } from "node:crypto";
import { endpoints } from "@company/shared";
import type { AskInput, PickedModel } from "@company/shared";
import { expect, it } from "vite-plus/test";
import {
  found,
  join,
  outcome,
  person,
  pickModel,
  problem,
  stored,
  unrestricted,
  untilBlocked,
} from "./harness.ts";
import type { Person } from "./harness.ts";

// Alone in a file and without a worker, so that nothing else waits for the tables locked here.

async function team() {
  const [owner, mira, alex] = [await person("Owner"), await person("Mira"), await person("Alex")];
  const workspaceId = await found(owner);
  await join(owner, workspaceId, mira);
  await join(owner, workspaceId, alex);
  return { owner, mira, alex, workspaceId, agentId: randomUUID() };
}

const payroll = (model: PickedModel | null) => ({
  name: "Payroll",
  face: "🧮",
  instructions: "Prepare payroll.",
  model,
  skillIds: [],
  access: { kind: "private" as const },
});

const question = (agentId: string): AskInput => ({
  files: [],
  skills: [],
  agentId,
  shared: false,
  question: "Which?",
});

it.each<
  [string, (alex: Person, target: { workspaceId: string; agentId: string }) => Promise<Response>]
>([
  ["the list", (alex, target) => alex.call(endpoints.agents, target, null)],
  ["an agent", (alex, target) => alex.call(endpoints.agent, target, null)],
  ["its versions", (alex, target) => alex.call(endpoints.agentVersions, target, null)],
  [
    "a first question",
    (alex, target) =>
      alex.call(
        endpoints.ask,
        { ...target, conversationId: randomUUID() },
        question(target.agentId),
      ),
  ],
])("%s is there or not when access ends while it is read", async (_, reading) => {
  const { owner, mira, alex, ...target } = await team();
  await mira.ask(endpoints.createAgent, target, payroll(null));
  await mira.ask(endpoints.shareAgent, target, { userIds: [alex.id] });
  const [read, removed] = await unrestricted(async (tx) => {
    // Between the query for the agent and the one for its versions.
    await tx.$executeRaw`LOCK TABLE agent_version IN ACCESS EXCLUSIVE MODE`;
    const read = reading(alex, target);
    await untilBlocked(tx);
    const removed = owner.call(endpoints.removeMember, { ...target, userId: alex.id }, null);
    await Promise.race([removed, untilBlocked(tx, 2)]);
    return [read, removed] as const;
  });
  expect((await removed).status).toBe(200);
  // Without a model, a first question that comes in time is refused for that.
  expect([200, 404, 409]).toContain((await read).status);
});

it("starts a thread on the version whose model it uses", async () => {
  const { owner, mira, workspaceId, agentId } = await team();
  const target = { workspaceId, agentId };
  const model = await pickModel(owner, workspaceId, "works");
  const next = await pickModel(owner, workspaceId, "researcher");
  await mira.ask(endpoints.createAgent, target, payroll(model));
  const askDuring = (
    conversationId: string,
    number: number,
    change: PickedModel,
    picked?: PickedModel,
  ) =>
    unrestricted(async (tx) => {
      // Between the two times that asking reads the agent.
      await tx.$executeRaw`LOCK TABLE model_connection IN ACCESS EXCLUSIVE MODE`;
      const input = { ...question(agentId), ...(picked && { model: picked }) };
      const asked = mira.call(endpoints.ask, { ...target, conversationId }, input);
      await untilBlocked(tx);
      const version = {
        workspaceId,
        agentId,
        number,
        instructions: "New",
        skillIds: [],
        tools: [],
        createdBy: mira.id,
      };
      await tx.agentVersion.createMany({ data: { ...version, ...change } });
      await tx.agent.updateMany({ where: { id: agentId }, data: { version: number } });
      return [asked] as const;
    }).then(([asked]) => outcome(asked));

  const conversationId = randomUUID();
  await expect(askDuring(conversationId, 2, next)).resolves.toEqual(
    problem(409, "changed_elsewhere"),
  );
  await mira.ask(endpoints.ask, { ...target, conversationId }, question(agentId));
  // The answer got lost, and the same question arrives again.
  await expect(askDuring(conversationId, 3, model)).resolves.toMatchObject({ 0: 200 });
  // Whoever picked a model keeps it, on the version they have now.
  await expect(askDuring(randomUUID(), 4, model, next)).resolves.toMatchObject({ 0: 200 });
  const { runs, conversations } = await stored(workspaceId);
  expect(runs.map(({ agentVersion }) => agentVersion)).toEqual([2, 4]);
  expect(conversations.map((thread) => thread.model)).toEqual(["researcher", "researcher"]);
});
