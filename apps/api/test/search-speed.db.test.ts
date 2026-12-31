import { randomUUID } from "node:crypto";
import { api } from "@company/shared";
import { expect, it, vi } from "vite-plus/test";
import {
  addPage,
  askingHelper,
  found,
  person,
  pickModel,
  unrestricted,
  untilRead,
  untilRun,
  work,
} from "./harness.ts";
import { PAGES } from "./questions.ts";
import { DISTRACTORS } from "./search-pages.ts";
import { QUERIES } from "./search-queries.ts";
import { cloned } from "./threads.ts";

const COUNT = 5000;
/** So many companies, each with a contact, a deal and five calls about it. */
const CUSTOMERS = 1000;
const FAST_MS = 300;

it(`answers in ${FAST_MS} ms among ${COUNT} pages, ${COUNT} threads, ${COUNT} issues with a comment each and ${CUSTOMERS} customers`, async () => {
  const owner = await person("Mira");
  await work();
  const workspaceId = await found(owner);
  await pickModel(owner, workspaceId, "steps-0");
  const pages = [...PAGES, ...DISTRACTORS];
  for (let at = 0; at < pages.length; at += 20) {
    await Promise.all(
      pages
        .slice(at, at + 20)
        .map(({ title, body }) => addPage(owner, workspaceId, { title, body })),
    );
  }
  const target = { workspaceId, conversationId: randomUUID() };
  await owner.ask(api.conversations.ask, target, await askingHelper(owner, workspaceId, "Who?"));
  await untilRun(owner, target, "complete");
  await untilRead();
  await cloned(target, COUNT);

  // Copies of the pages, and what they say as the first message of each thread. A number makes each
  // text another one. The meanings are copied too, because reading them all takes the model minutes.
  await unrestricted(
    async (tx) => {
      await tx.$executeRaw`
      CREATE TEMP TABLE source ON COMMIT DROP AS
      SELECT row_number() OVER (ORDER BY r.title, p.id) - 1 AS n, p.id, r.title, r.body, passage.meaning
      FROM page p JOIN page_revision r ON r.workspace_id = p.workspace_id AND r.page_id = p.id
      JOIN LATERAL (
        SELECT meaning FROM passage WHERE workspace_id = p.workspace_id AND page_id = p.id LIMIT 1
      ) passage ON true WHERE p.workspace_id = ${workspaceId}::uuid`;
      await tx.$executeRaw`
      CREATE TEMP TABLE copy ON COMMIT DROP AS
      SELECT gen_random_uuid() AS id, source.title || ' ' || number AS title, source.body, source.meaning
      FROM generate_series(1, ${COUNT}::int) number
      JOIN source ON source.n = number % (SELECT count(*) FROM source)`;
      await tx.$executeRaw`
      INSERT INTO page (workspace_id, id, access, revision, created_by)
      SELECT ${workspaceId}::uuid, id, 'everyone', 1, ${owner.id}::uuid FROM copy`;
      await tx.$executeRaw`
      INSERT INTO page_revision (workspace_id, page_id, number, title, body, author_id)
      SELECT ${workspaceId}::uuid, id, 1, title, body, ${owner.id}::uuid FROM copy`;
      await tx.$executeRaw`
      UPDATE passage SET meaning = copy.meaning FROM copy
      WHERE workspace_id = ${workspaceId}::uuid AND page_id = copy.id`;
      await tx.$executeRaw`
      INSERT INTO issue (workspace_id, id, number, revision, status, priority)
      SELECT ${workspaceId}::uuid, id, row_number() OVER (), 1, 'todo', 'none' FROM copy`;
      await tx.$executeRaw`
      INSERT INTO issue_revision (workspace_id, issue_id, number, title, body, author_id)
      SELECT ${workspaceId}::uuid, id, 1, title, body, ${owner.id}::uuid FROM copy`;
      await tx.$executeRaw`
      UPDATE passage SET meaning = copy.meaning FROM copy
      WHERE workspace_id = ${workspaceId}::uuid AND issue_id = copy.id`;
      // Each issue has one comment, with a text and a meaning of its own.
      await tx.$executeRaw`
      INSERT INTO issue_comment (workspace_id, issue_id, id, author_id, body, named, position)
      SELECT ${workspaceId}::uuid, id, id, ${owner.id}::uuid, 'About ' || title || E'\n' || body, '{}', 1 FROM copy`;
      await tx.$executeRaw`
      UPDATE passage SET meaning = copy.meaning FROM copy
      WHERE workspace_id = ${workspaceId}::uuid AND comment_id = copy.id`;
      await tx.$executeRaw`
      CREATE TEMP TABLE customer ON COMMIT DROP AS
      SELECT *, row_number() OVER () AS number FROM copy LIMIT ${CUSTOMERS}`;
      await tx.$executeRaw`
      INSERT INTO company (workspace_id, id, name, about, relationship)
      SELECT ${workspaceId}::uuid, id, title, left(body, 200), 'prospect' FROM customer`;
      await tx.$executeRaw`
      INSERT INTO contact (workspace_id, id, name, role, company_id, do_not_contact)
      SELECT ${workspaceId}::uuid, id, 'Person ' || number, left(body, 60), id, false FROM customer`;
      await tx.$executeRaw`
      INSERT INTO deal (workspace_id, id, name, description, company_id, added_on, stage_id)
      SELECT ${workspaceId}::uuid, id, title, body, id, '2026-12-03',
        (SELECT id FROM deal_stage WHERE workspace_id = ${workspaceId}::uuid AND position = 1) FROM customer`;
      await tx.$executeRaw`
      INSERT INTO sales_activity (workspace_id, id, deal_id, kind, author_id, body, named, day, position)
      SELECT ${workspaceId}::uuid, gen_random_uuid(), id, 'call', ${owner.id}::uuid,
        'Call ' || call || ' about ' || title || E'\n' || body, '{}', '2026-12-03', call
      FROM customer CROSS JOIN generate_series(1, 5) call`;
      await tx.$executeRaw`
      UPDATE passage SET meaning = customer.meaning FROM customer
      WHERE workspace_id = ${workspaceId}::uuid AND customer.id IN (company_id, contact_id, deal_id)`;
      await tx.$executeRaw`
      WITH thread AS (
        SELECT conversation_id, row_number() OVER (ORDER BY conversation_id) - 1 AS n FROM event
        WHERE workspace_id = ${workspaceId}::uuid AND position = 1
      )
      UPDATE event SET words = source.title || ' ' || thread.n || E'\n' || source.body
      FROM thread JOIN source ON source.n = thread.n % (SELECT count(*) FROM source)
      WHERE event.workspace_id = ${workspaceId}::uuid AND event.position = 1
        AND event.conversation_id = thread.conversation_id`;
      await tx.$executeRaw`
      UPDATE passage SET meaning = source.meaning FROM source
      WHERE workspace_id = ${workspaceId}::uuid AND passage.position = 1
        AND passage.meaning IS NULL AND passage.text LIKE '%' || left(source.body, 40) || '%'`;
    },
    { timeout: 60_000 },
  );
  // PostgreSQL does this by itself within a minute or so. Until then a search takes half as long again,
  // and this test would measure that.
  await unrestricted(async (tx) => {
    await tx.$executeRaw`ANALYZE`;
    await tx.$queryRaw`
      SELECT gin_clean_pending_list(c.oid) FROM pg_class c JOIN pg_am a ON a.oid = c.relam
      WHERE a.amname = 'gin' AND c.relnamespace = 'public'::regnamespace`;
  });

  const queries = Object.values(QUERIES)
    .flat()
    .map(([query]) => query);
  // Again when it was slow, because the files of tests beside this one take the processor too. The
  // fastest time of each query counts, which says what the search itself needs.
  const fastest = new Map<string, number>();
  await vi.waitFor(
    async () => {
      for (const query of queries) {
        const start = performance.now();
        const { pages: hits, threads } = await owner.ask(
          api.search.find,
          { workspaceId },
          { query },
        );
        const took = performance.now() - start;
        fastest.set(query, Math.min(took, fastest.get(query) ?? took));
        expect([query, hits.length + threads.length]).not.toEqual([query, 0]);
      }
      const sorted = [...fastest.values()].toSorted((a, b) => a - b).map(Math.round);
      const [half, most] = [sorted.at(sorted.length / 2), sorted.at(sorted.length * 0.95)];
      console.info(`The search took ${half} ms, and ${most} ms at the 95th percentile`);
      expect(most).toBeLessThan(FAST_MS);
    },
    { timeout: 80_000, interval: 1000 },
  );
}, 180_000);
