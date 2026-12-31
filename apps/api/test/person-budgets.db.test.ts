import { randomUUID } from "node:crypto";
import { api } from "@company/shared";
import type { PauseReason, PickedModel } from "@company/shared";
import { beforeAll, describe, expect, it, vi } from "vite-plus/test";
import { calls, delegate } from "./cards.ts";
import {
  connectModels,
  found,
  invite,
  join,
  later,
  modelServer,
  newEmail,
  outcome,
  person,
  problem,
  read,
  refusedBy,
  refusedFor,
  requestsAbout,
  setPersonBudget,
  stored,
  untilRun,
  usedUp,
  usedUpBy,
  work,
} from "./harness.ts";
import type { Person, Target } from "./harness.ts";
import { MODEL_KEY } from "./model-server.ts";

/** What the scripted models report for a request. */
const [COST, TOKENS] = [0.000125, 25];

/** Mira owns the workspace, Ana is an admin and Sam a member. */
let mira: Person;
let ana: Person;
let sam: Person;
beforeAll(async () => {
  [mira, ana, sam] = await Promise.all([person("Mira"), person("Ana"), person("Sam")]);
  await work();
  await work();
});

/** Two providers, “Hosted” and “Local”, and a public agent on the first model of Hosted. */
async function team({ hosted = ["steps-0"], local = ["steps-0"] } = {}) {
  const workspaceId = await found(mira);
  await join(mira, workspaceId, ana, "admin");
  await join(mira, workspaceId, sam);
  const hostedId = await connectModels(mira, workspaceId, { name: "Hosted", models: hosted });
  const localId = await connectModels(mira, workspaceId, {
    name: "Local",
    address: modelServer.origin + "/second",
    key: MODEL_KEY,
    models: local,
  });
  const onHosted = { connectionId: hostedId, model: hosted[0] ?? "" };
  const onLocal = { connectionId: localId, model: local[0] ?? "" };
  const create = async (
    who: Person,
    name: string,
    model: PickedModel,
    kind: "public" | "private" = "public",
  ) => {
    const agentId = randomUUID();
    const access = kind === "public" ? { kind, reads: [], edits: [] } : { kind };
    const agent = { name, model, access, face: "📊", instructions: "Help.", skillIds: [] };
    await who.ask(api.agents.create, { workspaceId, agentId }, agent);
    return agentId;
  };
  const agentId = await create(mira, "Research", onHosted);
  const asking = (who: Person, question: string, model = onHosted, agent = agentId) => {
    const target = { workspaceId, conversationId: randomUUID() };
    const shared = agent === agentId;
    const input = { agentId: agent, shared, question, model, files: [], skills: [] };
    return { target, answer: () => outcome(who.call(api.conversations.ask, target, input)) };
  };
  const ask = async (...asked: Parameters<typeof asking>) => {
    const { target, answer } = asking(...asked);
    expect(await answer()).toMatchObject([200, expect.anything()]);
    return target;
  };
  const allow = (who: Person, amount: number | null, unit: "usd" | "tokens" = "usd") =>
    setPersonBudget(ana, workspaceId, who, amount === null ? null : { unit, amount });
  const allowHosted = (amount: number | null) =>
    mira.ask(
      api.models.setBudget,
      { workspaceId, connectionId: hostedId },
      { budget: amount === null ? null : { unit: "usd", amount } },
    );
  return { workspaceId, agentId, onHosted, onLocal, create, asking, ask, allow, allowHosted };
}

const saying = (who: Person, target: Target, text: string | null, model?: PickedModel) =>
  outcome(
    who.call(api.conversations.say, target, {
      files: [],
      skills: [],
      id: randomUUID(),
      text,
      ...(model && { model }),
    }),
  );
const TAKEN = [200, expect.anything()];

/** A shared thread that Sam began, paused after its first step. */
async function pausedForSam(local: Array<string> = ["steps-2"]) {
  const place = await team({ hosted: ["steps-2"], local });
  await place.allow(sam, COST);
  const question = "How far " + place.workspaceId;
  const target = await place.ask(sam, question);
  const paused = await untilRun(sam, target, "paused");
  return { ...place, target, question, paused };
}

describe.concurrent("when one person has used their budget", () => {
  it("pauses their thread, and others go on with the same agent", async () => {
    const { workspaceId, target, paused, onHosted, onLocal, ask, asking } = await pausedForSam();
    expect(paused.run.reason).toEqual(usedUpBy(sam));
    await expect(saying(sam, target, null)).resolves.toEqual(refusedFor(sam));
    await expect(asking(sam, "Something else").answer()).resolves.toEqual(refusedFor(sam));

    // A model of another provider changes nothing, also for the thread.
    await expect(saying(sam, target, null, onLocal)).resolves.toEqual(refusedFor(sam));
    await expect(asking(sam, "Elsewhere", onLocal).answer()).resolves.toEqual(refusedFor(sam));
    await expect(read(sam, target)).resolves.toMatchObject({
      model: onHosted,
      run: { status: "paused", reason: usedUpBy(sam) },
    });

    // Neither Ana nor Mira has a budget, and both use more than Sam did.
    for (const who of [ana, mira]) {
      await untilRun(who, await ask(who, "Does this work?"), "complete");
    }
    // The paused work still counts for Sam, whoever continues it.
    await expect(saying(ana, target, null)).resolves.toEqual(refusedFor(sam));
    const { usage } = await stored(workspaceId);
    const steps = (who: Person) => usage.find((row) => row.personId === who.id)?.tokensIn;
    expect([sam, ana, mira].map(steps)).toEqual([20, 60, 60]);
  });

  it("goes on where it stopped once it is raised", async () => {
    const { target, question, allow, onLocal } = await pausedForSam();
    await allow(sam, 5);
    await expect(saying(sam, target, null, onLocal)).resolves.toEqual(
      problem(409, "changed_elsewhere"),
    );
    await expect(saying(sam, target, null)).resolves.toMatchObject(TAKEN);
    const { events } = await untilRun(sam, target, "complete");
    expect(events.filter(({ kind }) => kind === "step")).toHaveLength(3);
    expect(events.find(({ kind }) => kind === "continued")).toMatchObject({
      reason: usedUpBy(sam),
    });
    expect(requestsAbout(question)).toHaveLength(3);
  });

  it("counts what they write for them, and what others add in the same thread for those", async () => {
    const { ask, allow } = await team();
    const target = await ask(sam, "First");
    await untilRun(sam, target, "complete");
    await allow(sam, COST);
    await expect(saying(sam, target, "Second")).resolves.toEqual(refusedFor(sam));
    await expect(saying(ana, target, "Second")).resolves.toMatchObject(TAKEN);
    await untilRun(ana, target, "complete");
  });

  it("adds up all agents and providers, also their own agents", async () => {
    const { workspaceId, create, ask, asking, allow, onHosted, onLocal } = await team();
    const own = await create(sam, "Mine", onLocal, "private");
    await allow(sam, 3 * COST);
    await untilRun(sam, await ask(sam, "One"), "complete");
    await untilRun(sam, await ask(sam, "Two", onLocal), "complete");
    await untilRun(sam, await ask(sam, "Three", onLocal, own), "complete");
    for (const model of [onHosted, onLocal]) {
      await expect(asking(sam, "Four", model).answer()).resolves.toEqual(refusedFor(sam));
    }
    await expect(asking(sam, "Four", onLocal, own).answer()).resolves.toEqual(refusedFor(sam));
    const target = { workspaceId, userId: sam.id };
    const { used } = await sam.ask(api.spending.readPersonBudget, target, null);
    expect(used.tokens).toBe(3 * TOKENS);
    expect(used.usd).toBeCloseTo(3 * COST, 9);
  });

  it("pauses a task that their words began, and says so on its row", async () => {
    const place = await team({ hosted: ["teammate"], local: ["steps-2"] });
    const helper = await place.create(mira, "Helper", place.onLocal);
    // Three requests: two of the lead, or one of them and the first step of the helper.
    const target = await place.ask(sam, calls(delegate("Count " + randomUUID(), helper)));
    await place.allow(sam, 3 * COST);
    const row = await vi.waitFor(
      async () => {
        const [task] = (await read(sam, target)).tasks;
        expect(task).toMatchObject({ state: "waiting", reason: usedUpBy(sam) });
        return task;
      },
      { timeout: 30_000, interval: 100 },
    );
    const key = { ...target, taskId: row?.id ?? "" };
    for (const who of [sam, ana]) {
      await expect(outcome(who.call(api.tasks.continue, key, null))).resolves.toEqual(
        refusedFor(sam),
      );
    }
    await place.allow(sam, null);
    await sam.ask(api.tasks.continue, key, null);
    await vi.waitFor(
      async () => expect((await read(sam, target)).tasks).toMatchObject([{ state: "complete" }]),
      { timeout: 30_000, interval: 100 },
    );
  });
});

describe.concurrent("beside the budget of a provider", () => {
  it("names the provider while the person has something left", async () => {
    const { workspaceId, ask, asking, allow, allowHosted, onLocal } = await team();
    await untilRun(sam, await ask(sam, "One"), "complete");
    await allow(sam, 10);
    await allowHosted(COST);
    await expect(asking(sam, "Two").answer()).resolves.toEqual(refusedBy("Hosted"));
    await untilRun(sam, await ask(sam, "Two", onLocal), "complete");
    expect((await stored(workspaceId)).usage).toHaveLength(2);
  });

  it("names the person when both have nothing left, and then the provider", async () => {
    const { target, onLocal, allow, allowHosted } = await pausedForSam();
    await allowHosted(COST);
    await expect(saying(sam, target, null)).resolves.toEqual(refusedFor(sam));

    // With room for Sam again the thread waits for Hosted, so it can take a model of Local.
    await allow(sam, 5);
    await expect(saying(sam, target, null)).resolves.toMatchObject(TAKEN);
    const paused = await untilRun(sam, target, "paused");
    expect(paused.run.reason).toEqual(usedUp("Hosted"));
    await expect(saying(sam, target, null)).resolves.toEqual(refusedBy("Hosted"));
    await expect(saying(sam, target, null, onLocal)).resolves.toMatchObject(TAKEN);
    await untilRun(sam, target, "complete");
  });

  it("names the person on the row of a task once they have nothing left either", async () => {
    const place = await team({ hosted: ["steps-2"], local: ["teammate"] });
    const helper = await place.create(mira, "Helper", place.onHosted);
    const lead = await place.create(mira, "Lead", place.onLocal);
    await place.allowHosted(COST);
    const target = { workspaceId: place.workspaceId, conversationId: randomUUID() };
    await sam.ask(api.conversations.ask, target, {
      agentId: lead,
      shared: true,
      question: calls(delegate("Count " + randomUUID(), helper)),
      files: [],
      skills: [],
    });
    const rowFor = (reason: PauseReason) =>
      vi.waitFor(
        async () => {
          const [task] = (await read(sam, target)).tasks;
          expect(task).toMatchObject({ state: "waiting", reason });
          return { ...target, taskId: task?.id ?? "" };
        },
        { timeout: 30_000, interval: 100 },
      );
    const key = await rowFor(usedUp("Hosted"));
    const onRow = () => outcome(sam.call(api.tasks.continue, key, null));
    expect((await onRow())[1]).toMatch(/"blocked"/u);

    // Going on asks no model and saves why it waits now.
    await place.allow(sam, COST);
    await expect(onRow()).resolves.toMatchObject(TAKEN);
    await rowFor(usedUpBy(sam));
    await expect(onRow()).resolves.toEqual(refusedFor(sam));
  });

  it("asks no other model for a thread that waited for the provider first", async () => {
    const { workspaceId, ask, allow, allowHosted, onLocal } = await team({ hosted: ["steps-2"] });
    await allowHosted(COST);
    const target = await ask(sam, "How far " + workspaceId);
    await untilRun(sam, target, "paused");
    await allow(sam, COST);
    await expect(saying(sam, target, null)).resolves.toMatchObject(TAKEN);
    const paused = await untilRun(sam, target, "paused");
    expect(paused.run.reason).toEqual(usedUpBy(sam));
    await expect(saying(sam, target, null, onLocal)).resolves.toEqual(refusedFor(sam));
    expect(requestsAbout("How far " + workspaceId)).toHaveLength(1);
  });
});

describe.concurrent("what a budget counts", () => {
  it("leaves out of dollars what nobody reports a charge for, and of tokens nothing", async () => {
    const { workspaceId, ask, asking, allow, onLocal } = await team({
      local: ["steps-0-unpriced"],
    });
    const set = await allow(sam, COST);
    expect(set).toEqual({
      budget: { unit: "usd", amount: COST },
      used: { usd: 0, tokens: 0 },
      unpriced: [{ provider: "Local", model: "steps-0-unpriced" }],
    });
    for (const question of ["One", "Two"]) {
      await untilRun(sam, await ask(sam, question, onLocal), "complete");
    }
    await expect(
      sam.ask(api.spending.readPersonBudget, { workspaceId, userId: sam.id }, null),
    ).resolves.toEqual({ ...set, used: { usd: 0, tokens: 2 * TOKENS } });
    await allow(sam, 2 * TOKENS, "tokens");
    await expect(asking(sam, "Three", onLocal).answer()).resolves.toEqual(refusedFor(sam));
  });

  it("is used up at its exact amount, also when the costs do not add up exactly", async () => {
    const { ask, asking, allow, onLocal } = await team({ hosted: ["byok"], local: ["steps-1"] });
    expect(0.0021 + 0.00025).toBeLessThan(0.00235);
    await allow(sam, 0.00235);
    await untilRun(sam, await ask(sam, "One"), "complete");
    await untilRun(sam, await ask(sam, "Two", onLocal), "complete");
    await expect(asking(sam, "Three").answer()).resolves.toEqual(refusedFor(sam));
  });
});

describe.concurrent("who sets and sees it", () => {
  it("is the owner or an admin, also for themselves and each other", async () => {
    const { workspaceId } = await team();
    // So long that no random ID or address in an answer holds it by chance.
    const amount = 987_654_321;
    const budget = { unit: "tokens" as const, amount };
    for (const [setter, who] of [
      [ana, ana],
      [ana, mira],
      [mira, mira],
      [mira, sam],
    ] as const) {
      await expect(setPersonBudget(setter, workspaceId, who, budget)).resolves.toMatchObject({
        budget,
      });
    }
    const { events } = await stored(workspaceId);
    expect(events.at(-1)).toMatchObject({
      kind: "member.budget_changed",
      actorId: mira.id,
      detail: { userId: sam.id, isOn: true },
    });

    // Sam sees their own and no other, and changes none.
    const about = ({ id: userId }: Person) => ({ workspaceId, userId });
    await expect(sam.ask(api.spending.readPersonBudget, about(sam), null)).resolves.toMatchObject({
      budget,
    });
    const raised = { budget: { ...budget, amount: 9999 } };
    for (const answer of [
      sam.call(api.spending.readPersonBudget, about(ana), null),
      sam.call(api.spending.setPersonBudget, about(sam), raised),
      sam.call(api.spending.setPersonBudget, about(ana), raised),
    ]) {
      await expect(outcome(answer)).resolves.toEqual(problem(403, "forbidden"));
    }
    const [, people] = await outcome(sam.call(api.people.list, { workspaceId }, null));
    expect(people).not.toContain("budget");
    expect(people).not.toContain(String(amount));
    const { personBudgets } = await stored(workspaceId);
    expect(personBudgets.map((one) => one.amount)).toEqual([amount, amount, amount]);
  });

  it("ends with the membership, and an invitation has none", async () => {
    const { workspaceId, ask, asking, allow } = await team();
    await untilRun(sam, await ask(sam, "Before"), "complete");
    await allow(sam, COST);
    const { id } = await invite(mira, workspaceId, newEmail());
    const about = { workspaceId, userId: sam.id };
    await mira.ask(api.people.remove, about, null);
    expect((await stored(workspaceId)).personBudgets).toEqual([]);
    const budget = { unit: "usd" as const, amount: COST };
    for (const userId of [sam.id, id]) {
      const target = { workspaceId, userId };
      for (const answer of [
        mira.call(api.spending.readPersonBudget, target, null),
        mira.call(api.spending.setPersonBudget, target, { budget }),
      ]) {
        await expect(outcome(answer)).resolves.toEqual(problem(404, "not_found"));
      }
    }

    // Back again, Sam has no limit. A new one counts what they used this week before they left.
    await join(mira, workspaceId, sam);
    await untilRun(sam, await ask(sam, "After"), "complete");
    await expect(allow(sam, COST)).resolves.toMatchObject({ used: { tokens: 2 * TOKENS } });
    await expect(asking(sam, "Once more").answer()).resolves.toEqual(refusedFor(sam));
  });
});

const on = <T>(moment: string, act: () => Promise<T>) =>
  later(Date.parse(moment) - Date.now(), act);

// Alone, because it sets the clock for everything in this process.
describe("a new week", () => {
  it("begins on Monday at 00:00 UTC, also when a month begins before", async () => {
    const { workspaceId, ask, allow } = await team({ hosted: ["steps-2"] });
    await allow(sam, COST);
    const wednesday = "2026-12-30T12:00:00Z";
    const target = await on(wednesday, async () => {
      const asked = await ask(sam, "How far?");
      await untilRun(sam, asked, "paused");
      return asked;
    });
    const { usage } = await stored(workspaceId);
    expect(usage.map(({ day }) => day.toISOString())).toEqual(["2026-12-30T00:00:00.000Z"]);

    for (const moment of ["2027-01-01T12:00:00Z", "2027-01-03T23:59:00Z"]) {
      await on(moment, () => expect(saying(sam, target, null)).resolves.toEqual(refusedFor(sam)));
    }
    await on("2027-01-04T00:01:00Z", async () => {
      const about = { workspaceId, userId: sam.id };
      await expect(sam.ask(api.spending.readPersonBudget, about, null)).resolves.toMatchObject({
        budget: { amount: COST },
        used: { usd: 0, tokens: 0 },
      });
      await expect(saying(sam, target, null)).resolves.toMatchObject(TAKEN);
      // One more step fits, because the whole budget is there again.
      const { events } = await untilRun(sam, target, "paused");
      expect(events.filter(({ kind }) => kind === "step")).toHaveLength(2);
    });
  });
});
