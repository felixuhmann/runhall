import { randomUUID } from "node:crypto";
import { api, endpoints } from "@company/shared";
import type { PickedModel } from "@company/shared";
import { describe, expect, it, vi } from "vite-plus/test";
import { calls, delegate, jay, owner, untilSaid } from "./cards.ts";
import {
  connectModels,
  found,
  holdAfter,
  holdAnswer,
  jobsOf,
  join,
  modelServer,
  outcome,
  problem,
  read,
  refusedBy,
  requestsAbout,
  say,
  stored,
  unrestricted,
  untilBlocked,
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
      api.agents.create,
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
    await who.ask(api.conversations.ask, target, input);
    return target;
  };
  const allow = (connectionId: string, amount: number | null) =>
    owner.ask(
      api.models.setBudget,
      { workspaceId, connectionId },
      { budget: amount === null ? null : { unit: "usd", amount } },
    );
  return { workspaceId, agentId, hostedId, localId, onHosted, onLocal, create, ask, allow };
}

const continuing = (target: Target, model?: PickedModel, who = owner, text: string | null = null) =>
  outcome(
    who.call(api.conversations.say, target, {
      files: [],
      skills: [],
      id: randomUUID(),
      text,
      ...(model && { model }),
    }),
  );

const inUse = async (workspaceId: string) =>
  (await owner.ask(api.models.readSettings, { workspaceId }, null)).connections.map(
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
async function pausedOnHosted(local: Array<string> = ["steps-2"]) {
  const place = await team({ hosted: ["steps-2"], local });
  const question = "How far " + place.workspaceId;
  const held = holdAfter(question, "step 1");
  const target = await place.ask(question);
  await held.entered;
  await place.allow(place.hostedId, COST);
  held.release();
  const paused = await untilRun(owner, target, "paused");
  return { ...place, target, question, paused };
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

  it("goes on in the same thread with a model of another one", async () => {
    const { workspaceId, target, question, hostedId, onLocal } = await pausedOnHosted();
    await expect(continuing(target, onLocal("unknown"))).resolves.toEqual(
      problem(409, "model_removed"),
    );
    // Another person can do it too, and the thread stays with the new model.
    await expect(continuing(target, onLocal(), jay)).resolves.toMatchObject([
      200,
      expect.anything(),
    ]);
    const done = await untilRun(owner, target, "complete");
    expect(done.model).toEqual(onLocal());
    const sent = requestsAbout(question);
    expect(sent.map(({ path }) => path.split("/")[1])).toEqual(["v1", "second", "second"]);

    // The reason names the provider as it was called then.
    const input = { name: "Renamed", address: modelServer.address, key: null };
    await owner.ask(api.models.saveConnection, { workspaceId, connectionId: hostedId }, input);
    const { events } = await read(owner, target);
    expect(events.find(({ kind }) => kind === "continued")).toMatchObject({
      reason: usedUp("Hosted"),
    });
  });

  it("takes one of two models that arrive together", async () => {
    const { target, onLocal } = await pausedOnHosted(["steps-2-every-300", "steps-3-every-300"]);
    const picks = [onLocal("steps-2-every-300"), onLocal("steps-3-every-300")];
    const answers = await Promise.all(
      picks.map((model) => continuing(target, model, owner, "Go on")),
    );
    expect(answers.filter(([status]) => status === 200)).toHaveLength(1);
    expect(answers).toContainEqual(problem(409, "changed_elsewhere"));
    const winner = picks[answers.findIndex(([status]) => status === 200)];
    await expect(untilRun(owner, target, "complete")).resolves.toMatchObject({ model: winner });
  });

  it("summarizes first when the other model reads less at once", async () => {
    const place = await team({
      hosted: ["notes-20-within-32000"],
      local: ["notes-20-within-32000"],
    });
    await unrestricted((tx) =>
      tx.model.updateMany({
        where: { workspaceId: place.workspaceId, connectionId: place.localId },
        data: { contextWindow: 1000 },
      }),
    );
    const question = "List the notes of " + place.workspaceId;
    const held = holdAfter(question, "note 15");
    const target = await place.ask(question);
    await held.entered;
    await place.allow(place.hostedId, 0.001);
    held.release();
    await untilRun(owner, target, "paused");

    await continuing(target, place.onLocal());
    const { events } = await untilRun(owner, target, "complete");
    const since = events.slice(events.findIndex(({ kind }) => kind === "continued"));
    expect(since[1]).toMatchObject({ kind: "summary" });
    expect(events.at(-1)).toMatchObject({ text: "Done after 20 notes." });
  });

  it("sends the other model no reasoning of the first one within an answer", async () => {
    const place = await team({ hosted: ["thinks"], local: ["researcher"] });
    const question = "Think it over " + place.workspaceId;
    await place.allow(place.hostedId, COST);
    const target = await place.ask(question);
    await untilRun(owner, target, "paused");
    await continuing(target, place.onLocal());
    await untilRun(owner, target, "complete");
    const sent = JSON.stringify(requestsAbout(question).at(-1)?.body);
    expect(sent).toContain("search_pages");
    expect(sent).not.toMatch(/reasoning|Thought about|signed-/u);
  });

  it("names the provider on the task, and in what continuing the task answers", async () => {
    const place = await team({ hosted: ["steps-2"], local: ["teammate"] });
    const { workspaceId, hostedId, onHosted, onLocal } = place;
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
    const leaf = { workspaceId, conversationId: row?.conversationId ?? "" };
    await expect(outcome(owner.call(api.tasks.continue, key, null))).resolves.toEqual(
      problem(409, "budget_used_up", {
        provider: "Hosted",
        blocked: { conversationId: leaf.conversationId, agent: "Helper" },
      }),
    );
    // Its own thread can go on elsewhere, and then the lead hears about it.
    await untilSaid(target, "I handed over the work.");
    await continuing(leaf, { ...onLocal(), model: "teammate" });
    await untilRun(owner, leaf, "complete");
    await vi.waitFor(
      async () => expect((await read(owner, target)).tasks).toMatchObject([{ state: "complete" }]),
      { timeout: 15_000, interval: 100 },
    );
  });
});

describe.concurrent("a thread keeps its model", () => {
  it("while it works, once it is done, and when it paused for something else", async () => {
    const place = await team({ hosted: ["steps-2-every-300"], local: ["steps-0"] });
    const target = await place.ask("Work " + place.workspaceId);
    const other = { files: [], skills: [], text: "Go on", model: place.onLocal() };
    const saying = () =>
      outcome(owner.call(api.conversations.say, target, { ...other, id: randomUUID() }));
    await expect(saying()).resolves.toEqual(problem(409, "changed_elsewhere"));
    await untilRun(owner, target, "complete");
    await expect(saying()).resolves.toEqual(problem(409, "changed_elsewhere"));

    await unrestricted((tx) =>
      tx.run.updateMany({
        where: { conversationId: target.conversationId },
        data: { status: "paused", pausedAt: new Date(), reason: "too_many_steps" },
      }),
    );
    await expect(continuing(target, place.onLocal())).resolves.toEqual(
      problem(409, "changed_elsewhere"),
    );
    await expect(read(owner, target)).resolves.toMatchObject({ model: place.onHosted() });
  });

  it("until its model fails", async () => {
    const { ask, onLocal } = await team({ hosted: ["refuses-401"], local: ["steps-0"] });
    const target = await ask("Will it fail?");
    await expect(untilRun(owner, target, "paused")).resolves.toMatchObject({
      run: { reason: "model_failed" },
    });
    await continuing(target, onLocal());
    await expect(untilRun(owner, target, "complete")).resolves.toMatchObject({ model: onLocal() });
  });
});

describe.concurrent("a budget in dollars", () => {
  it("counts only what is reported, once a model without charges was added", async () => {
    const place = await team({ hosted: ["steps-0"] });
    const { workspaceId, hostedId, ask, allow, onHosted } = place;
    await allow(hostedId, 2 * COST);
    const unpriced = "steps-1-unpriced";
    await owner.ask(api.models.add, { workspaceId, connectionId: hostedId }, { name: unpriced });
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
        owner.call(api.conversations.say, target, {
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
    await owner.ask(api.agents.delete, { workspaceId, agentId }, null);
    await owner.ask(api.people.remove, { workspaceId, userId: jay.id }, null);
    await owner.ask(api.models.removeConnection, { workspaceId, connectionId: hostedId }, null);
    expect(before).toHaveLength(1);
    await expect(used(workspaceId)).resolves.toEqual(before);
    const { actors } = await stored(workspaceId);
    expect(actors.find(({ id }) => id === agentId)?.name).toBe("Research");
    expect(actors.find(({ id }) => id === jay.id)).toBeDefined();
  });

  it("adds nothing for the answer of a worker that lost its run while it saved", async () => {
    const place = await team();
    const question = "Who saves this " + randomUUID();
    const held = holdAnswer(question);
    const target = await place.ask(question);
    await held.entered;
    // Its answer is there and waits for the workspace. Meanwhile another worker takes the run.
    await unrestricted(async (tx) => {
      await tx.$queryRaw`SELECT 1 FROM "workspace" WHERE "id" = ${place.workspaceId}::uuid FOR UPDATE`;
      held.release();
      await untilBlocked(tx);
      await tx.run.updateMany({
        where: { conversationId: target.conversationId },
        data: { claim: { increment: 1 } },
      });
    });
    await vi.waitFor(
      async () => expect(await jobsOf(target)).toMatchObject([{ state: "completed" }]),
      { timeout: 15_000, interval: 100 },
    );
    const { log, usage } = await stored(place.workspaceId);
    expect(log.map(({ kind }) => kind)).toEqual(["question"]);
    expect(usage).toEqual([]);
  });

  it("goes under the new name of a provider from its next request on", async () => {
    const { workspaceId, hostedId, ask } = await team();
    await untilRun(owner, await ask("Before"), "complete");
    const input = { name: "Renamed", address: modelServer.address, key: null };
    await owner.ask(api.models.saveConnection, { workspaceId, connectionId: hostedId }, input);
    await untilRun(owner, await ask("After"), "complete");
    await expect(used(workspaceId)).resolves.toMatchObject([
      { provider: "Renamed", tokens: [2 * TOKENS_IN, 2 * TOKENS_OUT, 0] },
    ]);
  });
});
