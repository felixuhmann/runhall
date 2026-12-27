import { randomUUID } from "node:crypto";
import { Prisma } from "@company/db";
import { endpoints } from "@company/shared";
import { expect, it } from "vite-plus/test";
import { DAY, found, join, person, pickModel, unrestricted, untilRun, work } from "./harness.ts";
import type { Target } from "./harness.ts";
import { inTime, listOf, openCard, organize } from "./threads.ts";

/** Copies a thread with its runs, events and cards, as if people had started that many more like it. */
const cloned = ({ workspaceId, conversationId }: Target, count: number) =>
  unrestricted(async (tx) => {
    // The copies refer to what the original does, and checking that again takes seconds.
    await tx.$executeRaw`SET LOCAL session_replication_role = replica`;
    const batch = randomUUID();
    const copies = Prisma.sql`generate_series(1, ${count}::int) AS copy`;
    // The same ID for the same original in all tables, with the version digits of a UUID.
    const idOf = (id: Prisma.Sql) =>
      Prisma.sql`overlay(overlay(md5(${batch} || copy || ${id}) PLACING '4' FROM 13) PLACING '8' FROM 17)::uuid`;
    const thread = idOf(Prisma.sql`${conversationId}`);
    await tx.$executeRaw`
      INSERT INTO "conversation"
      SELECT (jsonb_populate_record(c, jsonb_build_object('id', ${thread}))).*
      FROM "conversation" c, ${copies}
      WHERE c."workspace_id" = ${workspaceId}::uuid AND c."id" = ${conversationId}::uuid`;
    await tx.$executeRaw`
      INSERT INTO "run"
      SELECT (jsonb_populate_record(r, jsonb_build_object('id', ${idOf(Prisma.sql`r."id"`)}, 'conversation_id', ${thread}))).*
      FROM "run" r, ${copies}
      WHERE r."workspace_id" = ${workspaceId}::uuid AND r."conversation_id" = ${conversationId}::uuid`;
    await tx.$executeRaw`
      INSERT INTO "event"
      SELECT (jsonb_populate_record(e, jsonb_build_object('run_id', ${idOf(Prisma.sql`e."run_id"`)}, 'conversation_id', ${thread}))).*
      FROM "event" e, ${copies}
      WHERE e."workspace_id" = ${workspaceId}::uuid AND e."conversation_id" = ${conversationId}::uuid`;
    await tx.$executeRaw`
      INSERT INTO "request"
      SELECT (jsonb_populate_record(q, jsonb_build_object('id', ${idOf(Prisma.sql`q."id"`)}, 'run_id', ${idOf(Prisma.sql`q."run_id"`)}, 'conversation_id', ${thread}))).*
      FROM "request" q, ${copies}
      WHERE q."workspace_id" = ${workspaceId}::uuid AND q."conversation_id" = ${conversationId}::uuid`;
    await tx.$executeRaw`
      INSERT INTO "request_thread"
      SELECT (jsonb_populate_record(t, jsonb_build_object('request_id', ${idOf(Prisma.sql`t."request_id"`)}, 'conversation_id', ${thread}))).*
      FROM "request_thread" t, ${copies}
      WHERE t."workspace_id" = ${workspaceId}::uuid AND t."conversation_id" = ${conversationId}::uuid`;
  });

/**
 * Alone in its file, so that the database last counted one thread. Then it plans for one, as on a
 * day when many are added, and a lookup that reads every thread for each thread never ends.
 */
it("lists and counts thousands of threads, whatever the database last counted", async () => {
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
  const agent = { name: "Helpdesk", face: "🛟", instructions: "Help.", model, access };
  await kim.ask(endpoints.createAgent, at, agent);
  const target = { workspaceId, conversationId: randomUUID() };
  const question = { agentId: at.agentId, shared: true, question: "Who gets paid?" };
  await mira.ask(endpoints.ask, target, question);
  await untilRun(mira, target, "complete");
  await unrestricted(async (tx) => {
    for (const name of ["conversation", "run", "event", "task", "request", "request_thread"]) {
      const table = Prisma.raw(`"${name}"`);
      await tx.$executeRaw`ALTER TABLE ${table} SET (autovacuum_enabled = false)`;
      await tx.$executeRaw`ANALYZE ${table}`;
    }
  });

  await organize(mira, target, { action: "snooze", until: inTime(DAY) });
  await cloned(target, 1000);
  await organize(mira, target, { action: "wake" });
  await cloned(target, 3500);
  await unrestricted((tx) => openCard(tx, target, at.agentId));
  await cloned(target, 500);
  const counts = { active: 4001, snoozed: 1000, settled: 0 };
  const first = await listOf(mira, at, "active");
  expect([first.conversations.length, first.counts]).toEqual([20, counts]);
  const second = await listOf(mira, at, "active", first.next);
  const ids = [...first.conversations, ...second.conversations].map(({ id }) => id);
  expect(new Set(ids).size).toBe(40);
  // The newest copies have the cards.
  expect(first.conversations.some(({ isWaiting }) => isWaiting)).toBe(true);
  const settled = await listOf(mira, at, "settled");
  expect(settled).toEqual({ conversations: [], counts, next: null });
});
