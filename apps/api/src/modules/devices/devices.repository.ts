import type { Transaction } from "@company/db";
import { deviceHarnesses } from "@company/shared";
import type { DeviceHarness } from "@company/shared";
import { storable } from "../../platform/stored-json.ts";

export interface DeviceRequest {
  id: string;
  name: string;
  platform: "macos" | "linux";
  keyHash: string;
  codeHash: string;
  /** Where the computer keeps its devices. */
  folder: string;
}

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
        /** It is online and has said over this connection what it offers. */
        isReady: boolean;
        isReading: boolean;
        seenAt: Date | null;
        harnesses: unknown;
        threadsFolder: string;
      }>
    >`
      SELECT "id"::text, "name", "platform"::text, "folder" || '/' || "id" || '/threads' AS "threadsFolder",
        "seen_at" AS "seenAt", "harnesses",
        "connection" IS NOT NULL AND is_recent("seen_at") AS "isOnline",
        is_ready(d) AS "isReady",
        "connection" IS NOT NULL AND is_recent("seen_at") AND is_recent("asked_at") AS "isReading"
      FROM "device" d WHERE "workspace_id" = ${workspaceId}::uuid ORDER BY "created_at", "id"`;
    return rows.map((row) => ({ ...row, harnesses: deviceHarnesses.parse(row.harnesses) }));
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
    report: async (id: string, connection: string, harnesses: Array<DeviceHarness>) => {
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
