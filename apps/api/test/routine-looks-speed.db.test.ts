import { randomUUID } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import { expect, it } from "vite-plus/test";
import { closeRuntime, createRuntime } from "../src/app/create-runtime.ts";
import { enterAs } from "../src/database/gate.ts";
import { aliasOf } from "../src/modules/connections/connected-tools.rules.ts";
import { startKey } from "../src/modules/routines/watches.rules.ts";
import { identityOf } from "../src/modules/tools/written.rules.ts";
import { options, requestsAbout, unrestricted, work } from "./harness.ts";
import { addFor, connectMail, FRIDAY, office, untilLast } from "./routines.ts";

const [SERVERS, ROUTINES] = [20, 200];
const EACH = ROUTINES / SERVERS;
/** Far less than the quarter of an hour that is between two looks. */
const LIMIT_MS = 100_000;
/** As long as a mailbox takes. */
const ANSWER_MS = 200;
const SILENT = "Box 0";

/** Alone in its file, so that no other test keeps its worker busy. */
it(
  `looks for ${ROUTINES} routines at ${SERVERS} servers, while one of them never answers`,
  { timeout: 180_000 },
  async () => {
    await work();
    const at = await office();
    const { server, fill } = await connectMail(at.mira, at);
    const mailbox = fill({ id: "mail-1", from: "Ada", subject: "Invoice" });
    const change = { on: "change", tool: aliasOf(server.serverId, "read"), every: 15 };
    const words = "Sort what came.";
    const id = await addFor(at.mira, at, [{ ...change, input: { subject: "Invoice" } }], {
      instruction: words,
    });
    const timed = await addFor(at.mira, at, [FRIDAY]);

    const boxes = new Map(
      Array.from({ length: SERVERS }, (_, box) => [`Box ${box}`, { asked: 0, now: 0, most: 0 }]),
    );
    mailbox.before = async (subject) => {
      const box = boxes.get(subject);
      if (box) {
        box.asked += 1;
        box.now += 1;
        box.most = Math.max(box.most, box.now);
        await (subject === SILENT ? Promise.withResolvers<void>().promise : sleep(ANSWER_MS));
        box.now -= 1;
      }
    };
    const asked = requestsAbout(words).length;
    await unrestricted(async (tx) => {
      // One server stands for all of them. A worker tells them apart by the ID that is saved with each start.
      for (const subject of boxes.keys()) {
        const input = { subject };
        const start = startKey({ tool: change.tool, input });
        await tx.$executeRaw`
        WITH copy AS (
          INSERT INTO "routine" SELECT (jsonb_populate_record(r, jsonb_build_object(
            'id', gen_random_uuid(), 'when', jsonb_set("when", '{0,input}', ${JSON.stringify(input)}::jsonb)
          ))).*
          FROM "routine" r, generate_series(1, ${EACH}::int) WHERE r."id" = ${id}::uuid RETURNING "id"
        )
        INSERT INTO "routine_watch" SELECT (jsonb_populate_record(w, jsonb_build_object(
          'routine_id', copy."id", 'start', ${start}::text, 'server', ${randomUUID()}::uuid,
          'next_at', now() - interval '1 minute'
        ))).*
        FROM "routine_watch" w, copy WHERE w."routine_id" = ${id}::uuid`;
      }
      await tx.$executeRaw`UPDATE "routine" SET "next_at" = now() WHERE "id" = ${timed}::uuid`;
    });

    const start = performance.now();
    const began = untilLast(at.mira, at, timed, "done").then(() => performance.now());
    const others = [...boxes].flatMap(([subject, box]) => (subject === SILENT ? [] : [box]));
    await expect
      .poll(() => others.map((box) => box.asked), { timeout: LIMIT_MS, interval: 50 })
      .toEqual(others.map(() => EACH));
    const took = performance.now() - start;
    console.info(
      `${others.length * EACH} looks took ${Math.round(took)} ms, and the routine with its time was done after ${Math.round((await began) - start)} ms`,
    );
    // Each server is asked one thing at a time, and the silent one holds up only its own.
    expect(others.map(({ most }) => most)).toEqual(others.map(() => 1));
    expect(boxes.get(SILENT)?.asked).toBeLessThan(EACH);
    expect(requestsAbout(words)).toHaveLength(asked);
  },
);

const [NEW, WRITTEN] = [1000, 200_000];

it(`knows ${NEW} new things among ${WRITTEN} that runs wrote`, { timeout: 180_000 }, async () => {
  const at = await office();
  const { workspaceId, agentId } = at;
  const runtime = createRuntime(options);
  try {
    await unrestricted(
      (tx) => tx.$executeRaw`
        INSERT INTO "routine_write" ("workspace_id", "identity", "is_made", "at")
        SELECT ${workspaceId}::uuid, 'old-' || n, n % 2 = 0, now() - n * interval '1 second'
        FROM generate_series(1, ${WRITTEN}::int) n`,
    );
    const identities = Array.from({ length: NEW }, () => identityOf("mail", randomUUID()));
    const [own = ""] = identities;
    const took: Array<number> = [];
    await enterAs(
      runtime.database,
      workspaceId,
      { agentId, privateTo: null },
      async ({ records: { watches } }) => {
        const now = new Date();
        await watches.note([{ identity: own, isMade: true }], now);
        const since = new Date(now.getTime() - 24 * 60 * 60_000);
        for (let count = 0; count < 5; count += 1) {
          const start = performance.now();
          const written = await watches.written(identities, since);
          took.push(performance.now() - start);
          expect(written).toEqual([{ identity: own, isMade: true }]);
        }
      },
    );
    const best = Math.min(...took);
    console.info(`Comparing ${NEW} IDs with ${WRITTEN} took ${took.map(Math.round).join(", ")} ms`);
    expect(best).toBeLessThan(500);
  } finally {
    await closeRuntime(runtime);
  }
});
