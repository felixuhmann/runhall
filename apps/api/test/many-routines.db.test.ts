import { endpoints } from "@company/shared";
import { expect, it } from "vite-plus/test";
import { unrestricted, untilRead, work } from "./harness.ts";
import { addRoutine, office, runNow, untilLast } from "./routines.ts";
import { cloned, countedNow } from "./threads.ts";

const ROUTINES = 200;
/** Of each routine: runs with a thread, and times before them that brought none. */
const [RUNS, SKIPPED] = [12, 300];
const FAST_MS = 300;
/** As long as with many requests, because it holds much more than routines. */
const INBOX_MS = 1000;

/** Alone in its file, so that the database last counted one routine. */
it(`lists ${ROUTINES} routines with ${RUNS + SKIPPED} runs each in ${FAST_MS} ms, and the inbox does not wait for them`, async () => {
  await work();
  const at = await office();
  const { workspaceId } = at;
  const id = await addRoutine(at.mira, at, { who: "everyone" });
  await runNow(at.jay, at, id);
  const { conversationId } = await untilLast(at.mira, at, id, "done");
  await untilRead();
  await countedNow();

  await cloned({ workspaceId, conversationId }, (ROUTINES - 1) * RUNS);
  await unrestricted(async (tx) => {
    // The copies refer to what the original does, and checking that again takes seconds.
    await tx.$executeRaw`SET LOCAL session_replication_role = replica`;
    await tx.$executeRaw`
      INSERT INTO "routine" SELECT (jsonb_populate_record(r, jsonb_build_object(
        'id', gen_random_uuid(), 'name', 'Copy ' || copy))).*
      FROM "routine" r, generate_series(1, ${ROUTINES - 1}::int) copy WHERE r."id" = ${id}::uuid`;
    await tx.$executeRaw`
      INSERT INTO "routine_run" ("workspace_id", "id", "routine_id", "conversation_id", "due_at", "started_by")
      SELECT c."workspace_id", gen_random_uuid(), r."id", c."id", now() - (c.n + 1) * interval '1 minute', 'time'
      FROM (
        SELECT *, row_number() OVER (ORDER BY "id") - 1 AS n FROM "conversation"
        WHERE "workspace_id" = ${workspaceId}::uuid AND "title" = (
          SELECT "title" FROM "conversation" WHERE "id" = ${conversationId}::uuid
        ) AND "id" <> ${conversationId}::uuid
      ) c
      JOIN (
        SELECT "id", row_number() OVER (ORDER BY "id") - 1 AS n FROM "routine" WHERE "id" <> ${id}::uuid
      ) r ON r.n = c.n % ${ROUTINES - 1}::int`;
    await tx.$executeRaw`
      UPDATE "run" SET "routine_run_id" = s."id" FROM "routine_run" s
      WHERE s."conversation_id" = "run"."conversation_id" AND s."workspace_id" = "run"."workspace_id"`;
    await tx.$executeRaw`
      INSERT INTO "routine_run" ("workspace_id", "id", "routine_id", "due_at", "started_by", "outcome", "ended_at")
      SELECT "workspace_id", gen_random_uuid(), "id", now() - interval '9 days' - n * interval '1 hour',
        'time', '{"kind": "skipped", "reason": null}', now()
      FROM "routine", generate_series(1, ${SKIPPED}::int) n WHERE "workspace_id" = ${workspaceId}::uuid`;
    // One in ten missed its last time.
    await tx.$executeRaw`
      INSERT INTO "routine_run" ("workspace_id", "id", "routine_id", "due_at", "started_by", "outcome", "ended_at")
      SELECT "workspace_id", gen_random_uuid(), "id", now(), 'time', '{"kind": "missed", "because": "off"}', now()
      FROM "routine" WHERE "workspace_id" = ${workspaceId}::uuid AND "name" LIKE 'Copy %0'`;
  });

  const troubled = Math.floor((ROUTINES - 1) / 10);
  const list = async () => {
    const routines = await at.jay.ask(endpoints.routines, { workspaceId }, null);
    expect(routines).toHaveLength(ROUTINES);
    expect(routines.filter(({ trouble }) => trouble.length > 0)).toHaveLength(troubled);
    expect(routines.filter(({ last }) => last?.state === "done")).toHaveLength(ROUTINES - troubled);
  };
  const inbox = async () => {
    const { routines } = await at.mira.ask(endpoints.inbox, { workspaceId }, null);
    expect(routines).toHaveLength(troubled);
  };
  const history = async () => {
    const target = { workspaceId, routineId: id };
    const { runs } = await at.jay.ask(endpoints.routineHistory, target, { before: null });
    expect(runs).toHaveLength(25);
  };
  for (const [name, load, limit] of [
    ["list", list, FAST_MS],
    ["history", history, FAST_MS],
    ["inbox", inbox, INBOX_MS],
  ] as const) {
    const times: Array<number> = [];
    // Until one is fast, because other tests that run beside this one slow down some of them.
    for (let round = 0; round < 20 && !times.some((time) => time < limit); round += 1) {
      const start = performance.now();
      await load();
      times.push(Math.round(performance.now() - start));
    }
    console.info(`The ${name} took ${times.join(", ")} ms`);
    expect(Math.min(...times)).toBeLessThan(limit);
  }
});
