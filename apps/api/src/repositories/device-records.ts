import type { Database, Transaction } from "@company/db";

export interface DeviceRequest {
  id: string;
  name: string;
  platform: "macos" | "linux";
  keyHash: string;
  codeHash: string;
}
export type DeviceOfKey = NonNullable<
  Awaited<ReturnType<ReturnType<typeof deviceLookups>["ofKey"]>>
>;
/** `expired` has not answered for too long. */
export type ConnectionState = "held" | "replaced" | "expired";

/** Only whoever connected a device sees it, and none of their agents does. */
export function deviceRecords(tx: Transaction, workspaceId: string) {
  return {
    /** Whether one is online depends on the clock of the database. */
    all: () => tx.$queryRaw<
      Array<{
        id: string;
        name: string;
        platform: DeviceRequest["platform"];
        isOnline: boolean;
        seenAt: Date | null;
      }>
    >`
      SELECT "id"::text, "name", "platform"::text, "seen_at" AS "seenAt",
        "connection" IS NOT NULL AND is_recent("seen_at") AS "isOnline"
      FROM "device" WHERE "workspace_id" = ${workspaceId}::uuid ORDER BY "created_at", "id"`,

    /** Two tries at once wait for each other here. Null when the request is over by then. */
    lockRequest: async (id: string, tries: number) => {
      await tx.$queryRaw`SELECT 1 FROM "device_request" WHERE "id" = ${id}::uuid FOR UPDATE`;
      const [request] = await tx.$queryRaw<Array<DeviceRequest & { wrongTries: number }>>`
        SELECT "id"::text, "name", "platform"::text, "key_hash" AS "keyHash",
          "code_hash" AS "codeHash", "wrong_tries" AS "wrongTries"
        FROM "device_request" WHERE "id" = ${id}::uuid
          AND "expires_at" > clock_timestamp() AND "wrong_tries" < ${tries}`;
      return request ?? null;
    },

    countWrongTry: (id: string) =>
      tx.deviceRequest.updateMany({ where: { id }, data: { wrongTries: { increment: 1 } } }),

    /** Uses the request up. */
    add: async ({ id, name, platform, keyHash }: DeviceRequest, userId: string) => {
      await tx.deviceRequest.deleteMany({ where: { id } });
      await tx.device.createMany({ data: { workspaceId, id, userId, name, platform, keyHash } });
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
      { id, name, platform, keyHash, codeHash }: DeviceRequest,
      { minutes, most }: { minutes: number; most: number },
    ) =>
      (await db.$executeRaw`
        INSERT INTO "device_request" ("id", "name", "platform", "key_hash", "code_hash", "expires_at")
        SELECT ${id}::uuid, ${name}, ${platform}::"device_platform", ${keyHash}, ${codeHash},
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
  };
}
