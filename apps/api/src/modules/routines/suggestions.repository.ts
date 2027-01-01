import { Prisma } from "@company/db";
import type { Transaction } from "@company/db";
import type { RoutineSuggestion, SuggestedRoutine } from "@company/shared";

/** One as it stands in the database. `privateTo` is the only person who sees its thread. */
export interface SuggestionRow extends Pick<
  RoutineSuggestion,
  "id" | "state" | "settledBy" | "agent" | "conversationId"
> {
  privateTo: string | null;
  /** `SuggestedRoutine` in the contract. */
  content: unknown;
}

const ROWS = Prisma.sql`
  SELECT s."id", s."state"::text, s."conversation_id" AS "conversationId", c."private_to" AS "privateTo", s."content",
    json_build_object('id', a."id", 'name', a."name", 'face', a."face") AS "agent", (
      SELECT json_build_object('id', by."id", 'name', u."name") FROM "actor" by JOIN "user" u ON u."id" = by."user_id"
      WHERE by."workspace_id" = s."workspace_id" AND by."id" = s."settled_by"
    ) AS "settledBy"
  FROM "routine_suggestion" s
  JOIN "conversation" c ON c."workspace_id" = s."workspace_id" AND c."id" = s."conversation_id"
  JOIN "actor" a ON a."workspace_id" = c."workspace_id" AND a."id" = c."agent_id"`;

/** Enough that an agent knows what became of its ideas. */
const REMEMBERED = 100;

/** What agents proposed in the threads that whoever acts can see, inside one transaction. */
export function suggestionRecords(tx: Transaction, workspaceId: string) {
  const isSuggestion = (id: string) =>
    Prisma.sql`s."workspace_id" = ${workspaceId}::uuid AND s."id" = ${id}::uuid`;
  return {
    add: async (id: string, conversationId: string, content: SuggestedRoutine) => {
      await tx.routineSuggestion.createMany({ data: { workspaceId, id, conversationId, content } });
    },

    /** The last ones of this agent, the newest first, whatever became of them. */
    of: (agentId: string) =>
      tx.$queryRaw<Array<SuggestionRow>>`${ROWS}
        WHERE s."workspace_id" = ${workspaceId}::uuid AND c."agent_id" = ${agentId}::uuid
        ORDER BY s."created_at" DESC, s."id" LIMIT ${REMEMBERED}`,

    /** All of this agent with this name, whatever became of them, the newest first. */
    called: (agentId: string, name: string) =>
      tx.$queryRaw<Array<SuggestionRow>>`${ROWS}
        WHERE s."workspace_id" = ${workspaceId}::uuid AND c."agent_id" = ${agentId}::uuid
          AND lower(s."content"->>'name') = lower(${name})
        ORDER BY s."created_at" DESC, s."id"`,

    /** The names of those of this agent that wait for the same readers, the oldest first. */
    waiting: async (agentId: string, privateTo: string | null) => {
      const rows = await tx.$queryRaw<Array<{ name: string }>>`
        SELECT s."content"->>'name' AS "name" FROM "routine_suggestion" s
        JOIN "conversation" c ON c."workspace_id" = s."workspace_id" AND c."id" = s."conversation_id"
        WHERE s."workspace_id" = ${workspaceId}::uuid AND c."agent_id" = ${agentId}::uuid
          AND s."state" = 'open' AND c."private_to" IS NOT DISTINCT FROM ${privateTo}::uuid
        ORDER BY s."created_at", s."id"`;
      return rows.map(({ name }) => name);
    },

    /** Those that wait for a person, the newest first. */
    open: () =>
      tx.$queryRaw<Array<SuggestionRow>>`${ROWS}
        WHERE s."workspace_id" = ${workspaceId}::uuid AND s."state" = 'open'
        ORDER BY s."created_at" DESC, s."id"`,

    find: async (id: string) => {
      const [row] = await tx.$queryRaw<Array<SuggestionRow>>`${ROWS} WHERE ${isSuggestion(id)}`;
      return row;
    },

    /** The same, and it stays as it is until the transaction ends. */
    lock: async (id: string) => {
      const [row] = await tx.$queryRaw<
        Array<SuggestionRow>
      >`${ROWS} WHERE ${isSuggestion(id)} FOR UPDATE OF s`;
      return row;
    },

    /** Needs the lock, or changes only one that is still open. */
    settle: async (
      id: string,
      state: "added" | "dismissed",
      settledBy: string,
      { onlyOpen }: { onlyOpen: boolean },
    ) => {
      await tx.routineSuggestion.updateMany({
        where: { workspaceId, id, ...(onlyOpen && { state: "open" }) },
        data: { state, settledBy },
      });
    },
  };
}
