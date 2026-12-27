import { randomUUID } from "node:crypto";
import { endpoints } from "@company/shared";
import type { PickedModel } from "@company/shared";
import { describe, expect, it, vi } from "vite-plus/test";
import { calls, delegate, jay, owner } from "./cards.ts";
import {
  connectModels,
  found,
  holdAfter,
  join,
  modelServer,
  outcome,
  read,
  refusedBy,
  say,
  stored,
  untilRun,
  usedUp,
} from "./harness.ts";
import type { Target } from "./harness.ts";
import { MODEL_KEY } from "./model-server.ts";

/** What the scripted models report for a request. */
const [COST, TOKENS_IN, TOKENS_OUT] = [0.000125, 20, 5];

/** Two providers, “Hosted” and “Local”, and a public agent on the first model of Hosted. */
async function team({ hosted = ["steps-0"], local = ["steps-0"] } = {}) {
  const workspaceId = await found(owner);
  await join(owner, workspaceId, jay);
  const hostedId = await connectModels(owner, workspaceId, { name: "Hosted", models: hosted });
  const localId = await connectModels(owner, workspaceId, {
    name: "Local",
    address: modelServer.origin + "/second",
    key: MODEL_KEY,
    models: local,
  });
  const onHosted = (model = hosted[0] ?? "") => ({ connectionId: hostedId, model });
  const onLocal = (model = local[0] ?? "") => ({ connectionId: localId, model });
  const create = async (name: string, model: PickedModel) => {
    const agentId = randomUUID();
    await owner.ask(
      endpoints.createAgent,
      { workspaceId, agentId },
      {
        name,
        model,
        face: "📊",
        instructions: "Prepare the report.",
        skillIds: [],
        access: { kind: "public", reads: [], edits: [] },
      },
    );
    return agentId;
  };
  const agentId = await create("Research", onHosted());
  const ask = async (
    question: string,
    { who = owner, model = onHosted(), agent = agentId } = {},
  ) => {
    const target = { workspaceId, conversationId: randomUUID() };
    const input = { agentId: agent, shared: true, question, model, files: [], skills: [] };
    await who.ask(endpoints.ask, target, input);
    return target;
  };
  const allow = (connectionId: string, amount: number | null) =>
    owner.ask(
      endpoints.setBudget,
      { workspaceId, connectionId },
      { budget: amount === null ? null : { unit: "usd", amount } },
    );
  return { workspaceId, agentId, hostedId, localId, onHosted, onLocal, create, ask, allow };
}

const continuing = (target: Target) =>
  outcome(
    owner.call(endpoints.say, target, {
      files: [],
      skills: [],
      id: randomUUID(),
      text: null,
    }),
  );

const inUse = async (workspaceId: string) =>
  (await owner.ask(endpoints.modelSettings, { workspaceId }, null)).connections.map(
    ({ name, used }) => [name, used.tokens],
  );

const used = async (workspaceId: string) =>
  (await stored(workspaceId)).usage.map((row) => ({
    person: row.personId,
    agent: row.agentId,
    provider: row.connectionName,
    model: row.model,
    tokens: [row.tokensIn, row.tokensOut, row.tokensWithoutPrice],
  }));

/** A thread at work on Hosted that pauses after its first step, because the budget is used up. */
async function pausedOnHosted() {
  const place = await team({ hosted: ["steps-2"], local: ["steps-2"] });
  const question = "How far " + place.workspaceId;
  const held = holdAfter(question, "step 1");
  const target = await place.ask(question);
  await held.entered;
  await place.allow(place.hostedId, COST);
  held.release();
  const paused = await untilRun(owner, target, "paused");
  return { ...place, target, paused };
}

describe.concurrent("when one provider has used its budget", () => {
  it("pauses its work by name, and work with the others goes on", async () => {
    const { workspaceId, target, paused, ask, onLocal, localId, allow } = await pausedOnHosted();
    expect(paused.run.reason).toEqual(usedUp("Hosted"));
    await expect(continuing(target)).resolves.toEqual(refusedBy("Hosted"));

    const other = await ask("Does this work?", { model: onLocal() });
    await untilRun(owner, other, "complete");
    // A budget of its own that still has room changes nothing.
    await allow(localId, 1);
    await say(owner, other, "Still?");
    await untilRun(owner, other, "complete");

    const { news } = await owner.ask(endpoints.inbox, { workspaceId }, null);
    expect(news.flatMap(({ items }) => items)).toContainEqual(
      expect.objectContaining({ reason: usedUp("Hosted") }),
    );
  });

  it("names the provider on the task, and in what continuing the task answers", async () => {
    const place = await team({ hosted: ["steps-2"], local: ["teammate"] });
    const { hostedId, onHosted, onLocal } = place;
    const lead = await place.create("Lead", onLocal());
    const helper = await place.create("Helper", onHosted());
    await place.allow(hostedId, COST);
    const words = "Count " + randomUUID();
    const target = await place.ask(calls(delegate(words, helper)), {
      model: onLocal(),
      agent: lead,
    });
    const row = await vi.waitFor(
      async () => {
        const [task] = (await read(owner, target)).tasks;
        expect(task).toMatchObject({ state: "waiting", reason: usedUp("Hosted") });
        return task;
      },
      { timeout: 15_000, interval: 100 },
    );
    const key = { ...target, taskId: row?.id ?? "" };
    await expect(outcome(owner.call(endpoints.continueTask, key, null))).resolves.toEqual(
      refusedBy("Hosted"),
    );
  });
});

describe.concurrent("a budget in dollars", () => {
  it("counts only what is reported, once a model without charges was added", async () => {
    const place = await team({ hosted: ["steps-0"] });
    const { workspaceId, hostedId, ask, allow, onHosted } = place;
    await allow(hostedId, 2 * COST);
    const unpriced = "steps-1-unpriced";
    await owner.ask(
      endpoints.addModel,
      { workspaceId, connectionId: hostedId },
      { name: unpriced },
    );
    const target = await ask("Free?", { model: onHosted(unpriced) });
    await untilRun(owner, target, "complete");
    await expect(inUse(workspaceId)).resolves.toEqual([
      ["Hosted", 2 * (TOKENS_IN + TOKENS_OUT)],
      ["Local", 0],
    ]);
    for (const question of ["One", "Two"]) {
      await untilRun(owner, await ask(question), "complete");
    }
    // Now nothing of this provider answers, also what costs nothing.
    await expect(
      outcome(
        owner.call(endpoints.say, target, {
          files: [],
          skills: [],
          id: randomUUID(),
          text: "And now?",
        }),
      ),
    ).resolves.toEqual(refusedBy("Hosted"));
  });
});

describe.concurrent("what was used", () => {
  it("counts for whoever asked, by agent, provider and model", async () => {
    const { workspaceId, agentId, ask, onLocal } = await team();
    const target = await ask("First");
    await untilRun(owner, target, "complete");
    // Jay follows up twice in the thread that Mira began, so those are theirs.
    for (const text of ["Second", "Third"]) {
      await say(jay, target, text);
      await untilRun(jay, target, "complete");
    }
    await untilRun(jay, await ask("Elsewhere", { who: jay, model: onLocal() }), "complete");
    const rows = await used(workspaceId);
    expect(rows).toHaveLength(3);
    const row = { agent: agentId, provider: "Hosted", model: "steps-0" };
    expect(rows).toEqual(
      expect.arrayContaining([
        { ...row, person: owner.id, tokens: [TOKENS_IN, TOKENS_OUT, 0] },
        { ...row, person: jay.id, tokens: [2 * TOKENS_IN, 2 * TOKENS_OUT, 0] },
        { ...row, person: jay.id, provider: "Local", tokens: [TOKENS_IN, TOKENS_OUT, 0] },
      ]),
    );
    const [first] = (await stored(workspaceId)).usage;
    expect(first?.day.toISOString().slice(0, 10)).toBe(new Date().toISOString().slice(0, 10));
  });

  it("counts a task for the person whose words began it, with the agent that did it", async () => {
    const place = await team({ hosted: ["teammate"] });
    const helper = await place.create("Helper", place.onLocal());
    const target = await place.ask(calls(delegate("Count", helper)), { who: jay });
    await vi.waitFor(
      async () => expect((await read(jay, target)).tasks).toMatchObject([{ state: "complete" }]),
      { timeout: 15_000, interval: 100 },
    );
    expect(await used(place.workspaceId)).toContainEqual({
      person: jay.id,
      agent: helper,
      provider: "Local",
      model: "steps-0",
      tokens: [TOKENS_IN, TOKENS_OUT, 0],
    });
  });

  it("keeps every request of threads that end at the same moment", async () => {
    const { workspaceId, ask } = await team();
    const targets = await Promise.all(
      Array.from({ length: 6 }, (_, index) => ask(`Question ${index}`)),
    );
    await Promise.all(targets.map((target) => untilRun(owner, target, "complete")));
    await expect(used(workspaceId)).resolves.toMatchObject([
      { tokens: [6 * TOKENS_IN, 6 * TOKENS_OUT, 0] },
    ]);
  });

  it("stays with its names when the agent, the person and the provider are gone", async () => {
    const { workspaceId, agentId, hostedId, ask } = await team();
    await untilRun(jay, await ask("Before", { who: jay }), "complete");
    const before = await used(workspaceId);
    await owner.ask(endpoints.deleteAgent, { workspaceId, agentId }, null);
    await owner.ask(endpoints.removeMember, { workspaceId, userId: jay.id }, null);
    await owner.ask(endpoints.removeConnection, { workspaceId, connectionId: hostedId }, null);
    expect(before).toHaveLength(1);
    await expect(used(workspaceId)).resolves.toEqual(before);
    const { actors } = await stored(workspaceId);
    expect(actors.find(({ id }) => id === agentId)?.name).toBe("Research");
    expect(actors.find(({ id }) => id === jay.id)).toBeDefined();
  });

  it("goes under the new name of a provider from its next request on", async () => {
    const { workspaceId, hostedId, ask } = await team();
    await untilRun(owner, await ask("Before"), "complete");
    const input = { name: "Renamed", address: modelServer.address, key: null };
    await owner.ask(endpoints.saveConnection, { workspaceId, connectionId: hostedId }, input);
    await untilRun(owner, await ask("After"), "complete");
    await expect(used(workspaceId)).resolves.toMatchObject([
      { provider: "Renamed", tokens: [2 * TOKENS_IN, 2 * TOKENS_OUT, 0] },
    ]);
  });
});
