import type { Database, Transaction } from "@company/db";
import { readHarnesses, readNews } from "./turns.schemas.ts";
import type { Harnesses, SentDraft, SentPart } from "./turns.schemas.ts";
import { storable, storableText } from "../../platform/stored-json.ts";

export interface DeviceRequest {
  id: string;
  name: string;
  platform: "macos" | "linux";
  keyHash: string;
  codeHash: string;
  /** Where the computer keeps its devices. */
  folder: string;
}
export type DeviceOfKey = NonNullable<
  Awaited<ReturnType<ReturnType<typeof deviceLookups>["ofKey"]>>
>;
/** What each connection still has of its turns, and the number of the last result that went down. */
export type HeldTurns = Array<{
  workspaceId: string;
  deviceId: string;
  connection: string;
  turns: Array<{ turnId: string; heard: number }>;
}>;

/** `asked` is held too, and should report again. `expired` has not answered for too long. */
export type ConnectionState = "held" | "asked" | "replaced" | "expired";

/** Only whoever connected a device sees it, and none of their agents does. */
export function deviceRecords(tx: Transaction, workspaceId: string) {
  /** Whether one is online depends on the clock of the database. */
  const all = async () => {
    const rows = await tx.$queryRaw<
      Array<{
        id: string;
        name: string;
        platform: DeviceRequest["platform"];
        isOnline: boolean;
        isReading: boolean;
        seenAt: Date | null;
        harnesses: unknown;
        threadsFolder: string;
      }>
    >`
      SELECT "id"::text, "name", "platform"::text, "folder" || '/' || "id" || '/threads' AS "threadsFolder",
        "seen_at" AS "seenAt", "harnesses",
        "connection" IS NOT NULL AND is_recent("seen_at") AS "isOnline",
        "connection" IS NOT NULL AND is_recent("seen_at") AND is_recent("asked_at") AS "isReading"
      FROM "device" WHERE "workspace_id" = ${workspaceId}::uuid ORDER BY "created_at", "id"`;
    return rows.map((row) => ({ ...row, harnesses: readHarnesses(row.harnesses) }));
  };

  return {
    all,
    find: async (id: string) => (await all()).find((it) => it.id === id),

    /**
     * Whether it can take a turn: it is online and has said over this connection what it offers. Null
     * when it is gone. Nobody reports or disconnects it before the transaction ends, so a run that
     * begins to wait here is seen by the next report. Comes before a lock on a run.
     */
    lockReady: async (id: string) => {
      await tx.$queryRaw`
        SELECT 1 FROM "device" WHERE "workspace_id" = ${workspaceId}::uuid AND "id" = ${id}::uuid
        FOR NO KEY UPDATE`;
      // Another query, so that it sees what the lock waited for.
      const [device] = await tx.$queryRaw<Array<{ isReady: boolean }>>`
        SELECT is_ready(d) AS "isReady" FROM "device" d
        WHERE "workspace_id" = ${workspaceId}::uuid AND "id" = ${id}::uuid`;
      return device?.isReady ?? null;
    },

    /**
     * What the computer offers from now on. Changes nothing and returns false when a newer connection
     * counts.
     */
    report: async (id: string, connection: string, harnesses: Harnesses) => {
      const offered = storable({ harnesses });
      const count = await tx.$executeRaw`
        UPDATE "device" SET "harnesses" = ${JSON.stringify(offered)}::jsonb->'harnesses',
          "reported_by" = "connection", "asked_at" = NULL
        WHERE "workspace_id" = ${workspaceId}::uuid AND "id" = ${id}::uuid
          AND "connection" = ${connection}::uuid`;
      return count > 0;
    },

    /**
     * Whoever holds its connection notices within a second. This ends with its next report, or after 30
     * seconds without one. Returns false when the device is gone.
     */
    askReport: async (id: string) =>
      (await tx.$executeRaw`
        UPDATE "device" SET "asked_at" = now()
        WHERE "workspace_id" = ${workspaceId}::uuid AND "id" = ${id}::uuid`) > 0,

    /** Two tries at once wait for each other here. Null when the request is over by then. */
    lockRequest: async (id: string, tries: number) => {
      await tx.$queryRaw`SELECT 1 FROM "device_request" WHERE "id" = ${id}::uuid FOR UPDATE`;
      const [request] = await tx.$queryRaw<Array<DeviceRequest & { wrongTries: number }>>`
        SELECT "id"::text, "name", "platform"::text, "key_hash" AS "keyHash",
          "code_hash" AS "codeHash", "folder", "wrong_tries" AS "wrongTries"
        FROM "device_request" WHERE "id" = ${id}::uuid
          AND "expires_at" > clock_timestamp() AND "wrong_tries" < ${tries}`;
      return request ?? null;
    },

    countWrongTry: (id: string) =>
      tx.deviceRequest.updateMany({ where: { id }, data: { wrongTries: { increment: 1 } } }),

    /** Uses the request up. */
    add: async ({ id, name, platform, keyHash, folder }: DeviceRequest, userId: string) => {
      await tx.deviceRequest.deleteMany({ where: { id } });
      await tx.device.createMany({
        data: { workspaceId, id, userId, name, platform, keyHash, folder },
      });
    },

    /** Returns false when it is gone. */
    remove: async (id: string) =>
      (await tx.device.deleteMany({ where: { workspaceId, id } })).count > 0,

    /** From now on this connection counts, and no earlier one. Returns false when the device is gone. */
    claim: async (id: string, connection: string) =>
      (await tx.$executeRaw`
        UPDATE "device" SET "connection" = ${connection}::uuid, "seen_at" = now()
        WHERE "workspace_id" = ${workspaceId}::uuid AND "id" = ${id}::uuid`) > 0,

    /** Changes nothing when a newer connection counts. */
    release: (id: string, connection: string) =>
      tx.device.updateMany({ where: { workspaceId, id, connection }, data: { connection: null } }),
  };
}

/** What a computer needs before anyone is known to be in a workspace. */
export function deviceLookups(db: Database) {
  return {
    /** Returns false when `most` requests are open. A race can let a few more in. */
    addRequest: async (
      { id, name, platform, keyHash, codeHash, folder }: DeviceRequest,
      { minutes, most }: { minutes: number; most: number },
    ) =>
      (await db.$executeRaw`
        INSERT INTO "device_request" ("id", "name", "platform", "key_hash", "code_hash", "folder", "expires_at")
        SELECT ${id}::uuid, ${name}, ${platform}::"device_platform", ${keyHash}, ${codeHash}, ${folder},
          now() + make_interval(mins => ${minutes}::int)
        WHERE (SELECT count(*) FROM "device_request" WHERE "expires_at" > now()) < ${most}`) > 0,

    request: async (id: string, tries: number) => {
      const [request] = await db.$queryRaw<Array<Pick<DeviceRequest, "name" | "platform">>>`
        SELECT "name", "platform"::text FROM "device_request"
        WHERE "id" = ${id}::uuid AND "expires_at" > now() AND "wrong_tries" < ${tries}`;
      return request ?? null;
    },

    isWaiting: async (keyHash: string, tries: number) =>
      (
        await db.$queryRaw<Array<unknown>>`
          SELECT 1 FROM "device_request"
          WHERE "key_hash" = ${keyHash} AND "expires_at" > now() AND "wrong_tries" < ${tries}`
      ).length > 0,

    removeRequest: (id: string) => db.deviceRequest.deleteMany({ where: { id } }),

    ofKey: async (keyHash: string) => {
      const [device] = await db.$queryRaw<
        Array<{
          workspaceId: string;
          id: string;
          userId: string;
          workspace: string;
          person: string;
        }>
      >`
        SELECT "workspace_id"::text AS "workspaceId", "id"::text, "user_id"::text AS "userId",
          "workspace", "person" FROM device_of_key(${keyHash})`;
      return device ?? null;
    },

    /**
     * What became of these connections, and renews those that have answered. One that is missing in
     * the result has lost its device.
     */
    hold: async (
      connections: Array<{ deviceId: string; connection: string; hasAnswered: boolean }>,
    ) => {
      const rows = await db.$queryRaw<Array<{ connection: string; state: ConnectionState }>>`
        SELECT "connection"::text, "state" FROM hold_devices(
          ${connections.map(({ deviceId }) => deviceId)}::uuid[],
          ${connections.map(({ connection }) => connection)}::uuid[],
          ${connections.map(({ hasAnswered }) => hasAnswered)}::boolean[])`;
      return new Map(rows.map(({ connection, state }) => [connection, state]));
    },

    /** What to tell the computers behind these connections. */
    turnNews: async (held: HeldTurns) => {
      const rows = await db.$queryRaw<
        Array<{
          connection: string;
          turnId: string;
          kind: "begin" | "result" | "stop";
          number: number | null;
          content: unknown;
        }>
      >`
        SELECT "connection"::text, "turn_id"::text AS "turnId", "kind", "number", "content"
        FROM turn_news(${JSON.stringify(held)}::jsonb)`;
      return rows.map(({ connection, turnId, kind, number, content }) => ({
        connection,
        message: readNews({ type: kind, turnId, number, [kind]: content }),
      }));
    },

    /** Returns false when nobody waits for the turn any more. Sending a part again changes nothing. */
    addTurnPart: async (connection: string, { turnId, number, part }: SentPart) => {
      const [added] = await db.$queryRaw<[{ isOpen: boolean }]>`
        SELECT add_turn_part(${connection}::uuid, ${turnId}::uuid, ${number}::int,
          ${JSON.stringify(storable(part))}::jsonb) AS "isOpen"`;
      return added.isOpen;
    },

    draftTurn: async (connection: string, { turnId, number, text }: SentDraft) => {
      await db.$executeRaw`
        SELECT draft_turn(${connection}::uuid, ${turnId}::uuid,
          ${JSON.stringify({ number, text: storableText(text) })}::jsonb)`;
    },
  };
}
