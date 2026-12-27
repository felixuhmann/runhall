import { randomUUID } from "node:crypto";
import { endpoints } from "@company/shared";
import { expect, it } from "vite-plus/test";
import { DAY, found, join, person, pickModel, unrestricted, untilRun, work } from "./harness.ts";
import { cloned, countedNow, inTime, listOf, openCard, organize } from "./threads.ts";

/**
 * Alone in its file, so that the database last counted one thread. Then it plans for one, as on a
 * day when many are added, and a lookup that reads every thread for each thread never ends.
 */
it("lists, counts and searches thousands of threads, whatever the database last counted", async () => {
  const [kim, mira] = await Promise.all([person("Kim"), person("Mira")]);
  await work();
  const workspaceId = await found(kim);
  await join(kim, workspaceId, mira);
  const model = await pickModel(kim, workspaceId, "steps-0");
  // Mira can use the agent only through a role, so the database has to look that up.
  const roleId = randomUUID();
  await kim.ask(
    endpoints.saveReadRole,
    { workspaceId, roleId },
    { name: "Finance", unrestricted: false, memberIds: [mira.id] },
  );
  const at = { workspaceId, agentId: randomUUID() };
  const access = { kind: "public" as const, reads: [roleId], edits: [] };
  const agent = {
    skillIds: [],
    name: "Helpdesk",
    face: "🛟",
    instructions: "Help.",
    model,
    access,
  };
  await kim.ask(endpoints.createAgent, at, agent);
  const target = { workspaceId, conversationId: randomUUID() };
  const question = {
    agentId: at.agentId,
    shared: true,
    question: "Who gets paid?",
    files: [],
    skills: [],
  };
  await mira.ask(endpoints.ask, target, question);
  await untilRun(mira, target, "complete");
  await countedNow();

  await organize(mira, target, { action: "snooze", until: inTime(DAY) });
  await cloned(target, 1000);
  await organize(mira, target, { action: "wake" });
  await cloned(target, 3500);
  await unrestricted(async (tx) => {
    await openCard(tx, target, at.agentId);
    // Copies keep the time of the thread, and those with a card have to come first.
    await tx.conversation.updateMany({
      where: { workspaceId, id: target.conversationId },
      data: { activeAt: new Date() },
    });
  });
  await cloned(target, 500);
  const counts = { active: 4001, snoozed: 1000, settled: 0 };
  const first = await listOf(mira, at, "active");
  expect([first.conversations.length, first.counts]).toEqual([20, counts]);
  const second = await listOf(mira, at, "active", first.next);
  const ids = [...first.conversations, ...second.conversations].map(({ id }) => id);
  expect(new Set(ids).size).toBe(40);
  expect(first.conversations.every(({ isWaiting }) => isWaiting)).toBe(true);
  const settled = await listOf(mira, at, "settled");
  expect(settled).toEqual({ conversations: [], counts, next: null });
  const { threads } = await mira.ask(endpoints.search, { workspaceId }, { query: "paid" });
  expect(threads).toHaveLength(20);
});
