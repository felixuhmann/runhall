import { randomUUID } from "node:crypto";
import { endpoints } from "@company/shared";
import { expect, it, vi } from "vite-plus/test";
import {
  allow,
  askAgain,
  askPerson,
  calls,
  cards,
  decide,
  delegate,
  holdAnswer,
  jay,
  MONTH,
  onlyCard,
  owner,
  team,
  untilSaid,
} from "./cards.ts";
import { modelServer, read, say, setBudget, stored, untilRun } from "./harness.ts";
import type { Target } from "./harness.ts";

const soon = { timeout: 15_000, interval: 100 };

/** The thread once this many cards showed up in it. */
const withCards = (target: Target, count: number) =>
  vi.waitFor(async () => {
    const thread = await read(owner, target);
    expect(thread.requests).toHaveLength(count);
    return thread;
  }, soon);

/** Research hands this over to Helper, which asks before it hands work over itself. */
async function below(...inTask: Parameters<typeof calls>) {
  const all = await team();
  const helper = await all.create("Helper");
  await all.setRule("ask", "on", helper);
  const target = await all.ask(calls(delegate(calls(...inTask), helper)));
  const inside = (conversationId = "") => ({ workspaceId: all.workspaceId, conversationId });
  return { ...all, helper, target, inside };
}

it("shows a card in every thread above, and an allowance there covers the tasks below", async () => {
  const last = delegate(calls(delegate("Wait 50")));
  const { target, inside, workspaceId } = await below(delegate(calls(last)));
  const { requests } = await withCards(target, 1);
  const middle = inside(requests[0]?.conversationId);
  await allow(jay, target, { id: requests[0]?.id ?? "" });

  // The copy asks for itself, and all three threads show it.
  const [, card] = (await withCards(target, 2)).requests;
  expect(card).toMatchObject({ state: "open" });
  expect(card?.threads).toHaveLength(3);
  const between = await read(jay, middle);
  expect(between.requests).toMatchObject([{ state: "allowed" }, { id: card?.id, state: "open" }]);
  expect(between.requests[1]?.conversationId).not.toBe(middle.conversationId);

  await allow(jay, middle, { id: card?.id ?? "" }, "thread");
  await vi.waitFor(async () => {
    const { tasks } = await stored(workspaceId);
    expect(tasks).toHaveLength(4);
    expect(tasks.every(({ state }) => state === "complete")).toBe(true);
  }, soon);
  // The copy of the copy did not ask any more.
  await expect(read(owner, target)).resolves.toMatchObject({
    requests: [{ state: "allowed" }, { state: "allowed", isStillAllowed: true }],
  });
});

it("takes back exactly what one card allowed", async () => {
  const { target, inside, workspaceId } = await below(delegate("Wait 50"), delegate("Wait 60"));
  const [first, second] = (await withCards(target, 2)).requests;
  await allow(jay, target, { id: first?.id ?? "" }, "thread");
  await allow(jay, inside(second?.conversationId), { id: second?.id ?? "" }, "thread");
  await expect(askAgain(owner, target, { id: second?.id ?? "" })).resolves.toMatchObject({
    isStillAllowed: false,
  });
  expect((await read(owner, target)).requests).toMatchObject([
    { isStillAllowed: true },
    { isStillAllowed: false },
  ]);
  expect((await stored(workspaceId)).toolGrants).toMatchObject([
    { requestId: first?.id, conversationId: target.conversationId, grantedBy: jay.id },
  ]);
});

it("keeps Always beside the rule, says whose it is, and ends it when an editor chooses", async () => {
  const { ask, setRule, workspaceId, agentId } = await team();
  await setRule("ask");
  const target = await ask(calls(delegate("Wait 50")));
  const card = await onlyCard(target);
  await allow(jay, target, card, "always");
  const tool = async () => {
    const tools = await owner.ask(endpoints.agentTools, { workspaceId, agentId }, null);
    return tools.find((it) => it.tool === "delegate");
  };
  await expect(tool()).resolves.toMatchObject({
    rule: "ask",
    set: { by: "Mira" },
    grants: [{ by: "Jay", scope: "everyone" }],
  });
  await setRule("on", "ask");
  await expect(tool()).resolves.toMatchObject({ rule: "on", grants: [] });
  expect((await read(jay, target)).requests).toMatchObject([{ isStillAllowed: false }]);
  await setRule("ask", "on");
  await onlyCard(await ask(calls(delegate("Wait 51"))));
});

it("allows nothing beyond the call when the tool does not ask any more", async () => {
  const { ask, setRule, workspaceId } = await team();
  await setRule("ask");
  const target = await ask(calls(delegate("Wait 50")));
  const card = await onlyCard(target);
  await setRule("on", "ask");
  await expect(allow(jay, target, card, "always")).resolves.toMatchObject({
    state: "allowed",
    isStillAllowed: false,
  });
  expect((await stored(workspaceId)).toolGrants).toEqual([]);
});

it.each([
  ["reads", "search_pages", (query: string) => ({ name: "search_pages", input: { query } })],
  ["hands over", "delegate", (task: string) => delegate(task)],
] as const)(
  "%s nothing once that is switched off, also when the model was already writing",
  async (_, tool, about) => {
    const { ask, setRule, agentId, workspaceId } = await team();
    const words = randomUUID();
    const held = await holdAnswer(words);
    const target = await ask(`${calls(about(words))}\nShow tools`);
    try {
      await held.entered;
      await setRule("off", "on", agentId, tool);
    } finally {
      held.release();
    }
    const { events } = await untilSaid(target, "This tool is switched off for you.");
    expect(JSON.stringify(events)).not.toContain('"pages"');
    expect((await stored(workspaceId)).tasks).toEqual([]);
  },
);

it("asks nobody by name who cannot open the thread", async () => {
  const { ask, create, workspaceId } = await team();
  const roleId = randomUUID();
  await owner.ask(
    endpoints.saveReadRole,
    { workspaceId, roleId },
    { name: "Legal", unrestricted: false, memberIds: [] },
  );
  const lawyer = await create("Lawyer", { kind: "public", reads: [roleId], edits: [] });
  const toJay = { name: "ask_person", input: { questions: [MONTH], person: "Jay" } };
  const target = await ask(`${calls(toJay)}\nShow tools`, lawyer);
  await untilSaid(target, "Nobody called “Jay” can open this thread.");
  await cards(target, 0);
  const open = await ask(calls(toJay));
  await expect(onlyCard(open)).resolves.toMatchObject({ asked: "Jay" });
});

it("closes a question with the message that continues a paused run", async () => {
  const { ask, workspaceId } = await team();
  const question = "Which month? " + randomUUID();
  const held = await holdAnswer(question);
  const target = await ask(calls(askPerson({ question, choices: [] })));
  try {
    await held.entered;
    await setBudget(owner, workspaceId, { unit: "usd", amount: 0.0001 });
  } finally {
    held.release();
  }
  const paused = await untilRun(owner, target, "paused");
  expect(paused.requests).toMatchObject([{ state: "open" }]);
  await setBudget(owner, workspaceId, null);
  await say(owner, target, "Take May.");
  await expect(untilRun(owner, target, "complete")).resolves.toMatchObject({
    requests: [{ state: "closed" }],
  });
});

it("gives a run under way its hand-offs back when a person decides", async () => {
  const { ask, workspaceId } = await team();
  const entered = Promise.withResolvers<void>();
  const released = Promise.withResolvers<void>();
  modelServer.holdNext(
    ({ messages }) => String(messages.at(-1)?.content).startsWith("Note from Runhall"),
    () => {
      entered.resolve();
      return released.promise;
    },
  );
  const target = await ask(calls(delegate("Wait 50"), askPerson(MONTH)));
  const handOffs = async () => {
    const { runs } = await stored(workspaceId);
    return runs.find(({ status }) => status === "running")?.handOffs;
  };
  try {
    await entered.promise;
    await expect(handOffs()).resolves.toBe(1);
    const [card] = (await read(owner, target)).requests;
    await decide(jay, target, { id: card?.id ?? "" }, { decision: "answer", answers: ["May"] });
    await expect(handOffs()).resolves.toBe(0);
  } finally {
    released.resolve();
  }
  await untilSaid(target, "Answer: May");
});
