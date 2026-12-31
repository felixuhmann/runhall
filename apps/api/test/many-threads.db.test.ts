import { randomUUID } from "node:crypto";
import { api, endpoints } from "@company/shared";
import { expect, it } from "vite-plus/test";
import { found, join, person, pickModel, unrestricted, untilRun, work } from "./harness.ts";
import { cloned, countedNow, listOf, openCard, PLACES } from "./threads.ts";

const AGENTS = 20;
const FAST_MS = 300;

/**
 * Alone in its file, so that the database last counted one thread for each agent. Then it plans for
 * those, as on a day when many are added, and a lookup that reads every thread for each thread never
 * ends.
 */
it(`shows the first of 5,000 threads of ${AGENTS} agents in ${FAST_MS} ms, whatever the database last counted`, async () => {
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

  for (const target of threads) {
    await cloned(target, 224);
  }
  // Settling thousands through the API takes longer than all the rest.
  await unrestricted(async (tx) => {
    await tx.$executeRaw`
      UPDATE "conversation" c SET "put_aside_at" = now(), "put_aside_by" = c."started_by",
        "snoozed_until" = CASE WHEN n <= 50 THEN now() + interval '1 day' END
      FROM (
        SELECT "id", row_number() OVER (PARTITION BY "agent_id") AS n FROM "conversation"
        WHERE "workspace_id" = ${workspaceId}::uuid AND "id" <> ALL(${threads.map(({ conversationId }) => conversationId)}::uuid[])
      ) copies
      WHERE c."workspace_id" = ${workspaceId}::uuid AND c."id" = copies."id" AND n <= 100`;
    for (const target of threads) {
      await openCard(tx, target, target.agentId);
      // Copies keep the time of the thread, and those with a card have to come first.
      await tx.conversation.updateMany({
        where: { workspaceId, id: target.conversationId },
        data: { activeAt: new Date() },
      });
    }
  });
  for (const target of threads) {
    await cloned(target, 25);
  }

  const all = { workspaceId, agentId: null };
  const counts = { active: 150 * AGENTS, snoozed: 50 * AGENTS, settled: 50 * AGENTS };
  const first = await listOf(mira, all, "active");
  expect([first.conversations.length, first.counts]).toEqual([20, counts]);
  for (const place of PLACES) {
    const ids: Array<string> = [];
    let after = null;
    for (let page = 0; page < 4; page += 1) {
      const { conversations, next } = await listOf(mira, all, place, after);
      ids.push(...conversations.map(({ id }) => id));
      after = next;
    }
    expect(new Set(ids).size).toBe(80);
  }
  expect(first.conversations.every(({ isWaiting }) => isWaiting)).toBe(true);
  const one = await listOf(mira, { workspaceId, agentId: threads[0]?.agentId ?? null }, "active");
  expect(one.counts).toEqual({ active: 150, snoozed: 50, settled: 50 });
  const { threads: hits } = await mira.ask(api.search.find, { workspaceId }, { query: "paid" });
  expect(hits).toHaveLength(20);

  const times: Array<number> = [];
  for (let round = 0; round < 100; round += 1) {
    const start = performance.now();
    await listOf(mira, all, "active");
    times.push(performance.now() - start);
  }
  const [half = 0, most = 0] = [50, 95].map((nth) => times.toSorted((a, b) => a - b)[nth - 1]);
  console.info(
    `The first page took ${Math.round(half)} ms, and ${Math.round(most)} ms at the 95th percentile`,
  );
  expect(most).toBeLessThan(FAST_MS);
});
