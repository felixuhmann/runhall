import type { Database } from "@company/db";
import { storable, storableText } from "../../platform/stored-json.ts";
import type { DeviceRequest } from "./devices.repository.ts";
import { savedNews } from "./turns.schemas.ts";
import type { SentDraft, SentPart } from "./turns.schemas.ts";

/** What each connection still has of its turns, and the number of the last result that went down. */
type HeldTurns = Array<{
  workspaceId: string;
  deviceId: string;
  connection: string;
  turns: Array<{ turnId: string; heard: number }>;
}>;

/** `asked` is held too, and should report again. `expired` has not answered for too long. */
type ConnectionState = "held" | "asked" | "replaced" | "expired";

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
        message: savedNews.parse({ type: kind, turnId, number, [kind]: content }),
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
