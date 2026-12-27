import { randomUUID } from "node:crypto";
import { Prisma } from "@company/db";
import type { Transaction } from "@company/db";
import { endpoints } from "@company/shared";
import type { OrganizeInput, Thread, ThreadPlace } from "@company/shared";
import { expect } from "vite-plus/test";
import type { z } from "zod";
import { DAY, unrestricted } from "./harness.ts";
import type { Person, Target } from "./harness.ts";

export const HOUR = DAY / 24;
export const PLACES = ["active", "snoozed", "settled"] as const;

export const threadOf = (who: Person, target: Target) => who.ask(endpoints.thread, target, null);

export const listOf = (
  who: Person,
  { workspaceId, agentId }: { workspaceId: string; agentId: string | null },
  place: ThreadPlace,
  after: z.input<typeof endpoints.conversations.input>["after"] = null,
) => who.ask(endpoints.conversations, { workspaceId }, { agentId, place, after });

/** Where one thread is for someone. The list, its counts and the thread by itself have to agree. */
export async function placeOf(
  who: Person,
  at: { workspaceId: string; agentId: string | null },
  target: Target,
) {
  const thread = await threadOf(who, target);
  for (const place of PLACES) {
    const { conversations, counts } = await listOf(who, at, place);
    const here = conversations.filter(({ id }) => id === target.conversationId);
    // Work may go on between the requests, and changes no place.
    expect(here.map((listed) => listed.place)).toEqual(
      place === thread.place.kind ? [thread.place] : [],
    );
    expect(counts[place]).toBe(conversations.length);
  }
  return thread.place;
}

type Based = "snooze" | "settle" | "wake" | "undo";
export type Move =
  | Exclude<OrganizeInput, { action: Based }>
  | (Extract<OrganizeInput, { action: Based }> extends infer Change
      ? Change extends { base: number }
        ? Omit<Change, "base"> & { base?: number }
        : never
      : never);

/** Without `base`, on the thread as it is now. */
export async function organizing(who: Person, target: Target, move: Move) {
  const { revision: base } = await threadOf(who, target);
  return who.call(
    endpoints.organize,
    target,
    endpoints.organize.input.parse(move.action === "assign" ? move : { base, ...move }),
  );
}

/** Once more if an answer ended between reading the thread and moving it. */
export async function organize(who: Person, target: Target, move: Move): Promise<Thread> {
  let response = await organizing(who, target, move);
  if (response.status === 409) {
    response = await organizing(who, target, move);
  }
  const body: unknown = await response.json();
  expect([response.status, body]).toMatchObject([200, {}]);
  return endpoints.organize.output.parse(body);
}

export const inTime = (milliseconds: number) => new Date(Date.now() + milliseconds).toISOString();

/** Lets time pass for one thread. The database keeps its own clock, so what is stored gets older. */
export const pass = ({ workspaceId, conversationId }: Target, milliseconds: number) =>
  unrestricted(async (tx) => {
    const ago = Prisma.sql`make_interval(secs => ${milliseconds / 1000}::double precision)`;
    const which = Prisma.sql`"workspace_id" = ${workspaceId}::uuid`;
    await tx.$executeRaw`
      UPDATE "conversation" SET "active_at" = "active_at" - ${ago},
        "put_aside_at" = "put_aside_at" - ${ago}, "snoozed_until" = "snoozed_until" - ${ago},
        "news_until" = "news_until" - ${ago}
      WHERE ${which} AND "id" = ${conversationId}::uuid`;
    await tx.$executeRaw`
      UPDATE "event" SET "created_at" = "created_at" - ${ago}
      WHERE ${which} AND "conversation_id" = ${conversationId}::uuid`;
    await tx.$executeRaw`
      UPDATE "run" SET "created_at" = "created_at" - ${ago}, "paused_at" = "paused_at" - ${ago}
      WHERE ${which} AND "conversation_id" = ${conversationId}::uuid`;
  });

export const ago = (milliseconds: number) => new Date(Date.now() - milliseconds);

/** Opens a card in a thread without an agent that works for it. */
export async function openCard(
  tx: Transaction,
  { workspaceId, conversationId }: Target,
  agentId: string,
) {
  const run = await tx.run.findFirstOrThrow({ where: { workspaceId, conversationId } });
  const requestId = randomUUID();
  await tx.request.create({
    data: {
      workspaceId,
      id: requestId,
      conversationId,
      agentId,
      runId: run.id,
      step: 2,
      call: 1,
      toolCallId: "call",
      tool: "ask_person",
      kind: "question",
      input: {},
      title: "Which month?",
      content: { kind: "questions", questions: [] },
    },
  });
  return { requestId };
}

/** Holds the place of a thread, so that whoever wants to change it waits for this transaction. */
export const holdPlace = (tx: Transaction, { workspaceId, conversationId }: Target) =>
  tx.$queryRaw`
    SELECT 1 FROM "conversation" WHERE "workspace_id" = ${workspaceId}::uuid
      AND "id" = ${conversationId}::uuid FOR NO KEY UPDATE`;

/** What belongs to a thread, with the columns in which each copy has IDs of its own. */
const COPIED = {
  conversation: ["id"],
  thread_owner: ["conversation_id"],
  thread_read: ["conversation_id"],
  run: ["id", "conversation_id"],
  event: ["run_id", "conversation_id"],
  passage: ["id", "conversation_id"],
  request: ["id", "run_id", "conversation_id"],
  request_thread: ["request_id", "conversation_id"],
};

/** Copies a thread with all that is in it, as if people had started that many more like it. */
export const cloned = ({ workspaceId, conversationId }: Target, count: number) =>
  unrestricted(async (tx) => {
    // The copies refer to what the original does, and checking that again takes seconds.
    await tx.$executeRaw`SET LOCAL session_replication_role = replica`;
    const batch = randomUUID();
    for (const [table, columns] of Object.entries(COPIED)) {
      // The same ID for the same original in every table, with the version digits of a UUID.
      const ids = columns.map((column) => {
        const old = Prisma.raw(`o."${column}"`);
        return Prisma.sql`${column}::text, overlay(overlay(md5(${batch} || copy || ${old}) PLACING '4' FROM 13) PLACING '8' FROM 17)::uuid`;
      });
      const name = Prisma.raw(`"${table}"`);
      const thread = Prisma.raw(table === "conversation" ? 'o."id"' : 'o."conversation_id"');
      // The database fills in generated columns itself and refuses a value for them.
      const [{ kept }] = await tx.$queryRaw<[{ kept: string }]>`
        SELECT string_agg(quote_ident(column_name), ', ') AS "kept" FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = ${table} AND is_generated = 'NEVER'`;
      await tx.$executeRaw`
        INSERT INTO ${name} (${Prisma.raw(kept)})
        SELECT ${Prisma.raw(kept)} FROM (
          SELECT (jsonb_populate_record(o, jsonb_build_object(${Prisma.join(ids)}))).*
          FROM ${name} o, generate_series(1, ${count}::int) AS copy
          WHERE o."workspace_id" = ${workspaceId}::uuid AND ${thread} = ${conversationId}::uuid
        ) copied`;
    }
  });

/** The database plans with the few rows of now from here on, whatever comes later. */
export const countedNow = () =>
  unrestricted(async (tx) => {
    for (const name of [...Object.keys(COPIED), "task"]) {
      const table = Prisma.raw(`"${name}"`);
      await tx.$executeRaw`ALTER TABLE ${table} SET (autovacuum_enabled = false)`;
      await tx.$executeRaw`ANALYZE ${table}`;
    }
  });
