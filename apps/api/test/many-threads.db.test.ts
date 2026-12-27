import { randomUUID } from "node:crypto";
import { endpoints } from "@company/shared";
import { expect, it, vi } from "vite-plus/test";
import { DAY, found, join, person, pickModel, unrestricted, untilRun, work } from "./harness.ts";
import { cloned, countedNow, inTime, listOf, openCard, organize, PLACES } from "./threads.ts";

const AGENTS = 20;
const FAST_MS = 300;

/**
 * Alone in its file, so that the database last counted one thread for each agent. Then it plans for
 * those, as on a day when many are added, and a lookup that reads every thread for each thread never
 * ends.
 */
it(`lists 5,000 threads of ${AGENTS} agents in ${FAST_MS} ms, whatever the database last counted`, async () => {
  const [kim, mira] = await Promise.all([person("Kim"), person("Mira")]);
  await work();
  const workspaceId = await found(kim);
  await join(kim, workspaceId, mira);
  const model = await pickModel(kim, workspaceId, "steps-0");
  // Mira can use the agents only through a role, so the database has to look that up.
  const roleId = randomUUID();
  await kim.ask(
    endpoints.saveReadRole,
    { workspaceId, roleId },
    { name: "Finance", unrestricted: false, memberIds: [mira.id] },
  );
  const access = { kind: "public" as const, reads: [roleId], edits: [] };
  const threads = await Promise.all(
    Array.from({ length: AGENTS }, async (_, number) => {
      const target = { workspaceId, agentId: randomUUID(), conversationId: randomUUID() };
      const name = `Helpdesk ${number}`;
      const agent = { skillIds: [], name, face: "🛟", instructions: "Help.", model, access };
      await kim.ask(endpoints.createAgent, target, agent);
      const words = { shared: true, question: "Who gets paid?", files: [], skills: [] };
      await mira.ask(endpoints.ask, target, { ...words, agentId: target.agentId });
      await untilRun(mira, target, "complete");
      return target;
    }),
  );
  await countedNow();

  const copy = async (target: (typeof threads)[number]) => {
    await organize(mira, target, { action: "snooze", until: inTime(DAY) });
    await cloned(target, 50);
    await organize(mira, target, { action: "wake" });
    await organize(mira, target, { action: "settle" });
    await cloned(target, 50);
    await organize(mira, target, { action: "wake" });
    await cloned(target, 124);
    await unrestricted(async (tx) => {
      await openCard(tx, target, target.agentId);
      // Copies keep the time of the thread, and those with a card have to come first.
      await tx.conversation.updateMany({
        where: { workspaceId, id: target.conversationId },
        data: { activeAt: new Date() },
      });
    });
    await cloned(target, 25);
  };
  for (let at = 0; at < AGENTS; at += 5) {
    await Promise.all(threads.slice(at, at + 5).map(copy));
  }
  const all = { workspaceId, agentId: null };
  const counts = { active: 150 * AGENTS, snoozed: 50 * AGENTS, settled: 50 * AGENTS };
  const first = await listOf(mira, all, "active");
  expect([first.conversations.length, first.counts]).toEqual([20, counts]);
  const second = await listOf(mira, all, "active", first.next);
  const ids = [...first.conversations, ...second.conversations].map(({ id }) => id);
  expect(new Set(ids).size).toBe(40);
  expect(first.conversations.every(({ isWaiting }) => isWaiting)).toBe(true);
  const one = await listOf(mira, { workspaceId, agentId: threads[0]?.agentId ?? null }, "active");
  expect(one.counts).toEqual({ active: 150, snoozed: 50, settled: 50 });
  const { threads: hits } = await mira.ask(endpoints.search, { workspaceId }, { query: "paid" });
  expect(hits).toHaveLength(20);

  // Again when it was slow, because the files of tests beside this one take the processor too. The
  // fastest time of each page counts, which says what the list itself needs.
  const fastest = new Map<string, number>();
  await vi.waitFor(
    async () => {
      for (const place of PLACES) {
        let after = null;
        for (let page = 0; page < 7; page++) {
          const start = performance.now();
          const { next } = await listOf(mira, all, place, after);
          const took = performance.now() - start;
          const key = place + page;
          fastest.set(key, Math.min(took, fastest.get(key) ?? took));
          after = next;
        }
      }
      const sorted = [...fastest.values()].toSorted((a, b) => a - b).map(Math.round);
      const [half, most] = [sorted.at(sorted.length / 2), sorted.at(sorted.length * 0.95)];
      console.info(`A page of threads took ${half} ms, and ${most} ms at the 95th percentile`);
      expect(most).toBeLessThan(FAST_MS);
    },
    { timeout: 20_000, interval: 1000 },
  );
});
