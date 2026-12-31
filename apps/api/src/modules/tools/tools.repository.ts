import type { Prisma, Transaction } from "@company/db";
import { actorFields, nameOf } from "../../database/actors.ts";
import type { Grant, SavedRule } from "./tools.rules.ts";

/** The rules that editors set for the tools of an agent, and what people allowed beyond one call. */
export function toolRuleRecords(tx: Transaction, workspaceId: string) {
  const lockName = (agentId: string) => `tools:${workspaceId}:${agentId}`;
  /** What someone allowed for a routine counts for nothing while that is in Trash. */
  const counting = async <Given extends Pick<Grant, "routineId">>(grants: Array<Given>) => {
    const ids = [...new Set(grants.flatMap(({ routineId }) => routineId ?? []))];
    if (ids.length === 0) {
      return grants;
    }
    const rows = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT "id" FROM unnest(${ids}::uuid[]) "id" WHERE routine_is_trashed("id")`;
    const trashed = new Set(rows.map(({ id }) => id));
    return grants.filter(({ routineId }) => routineId === null || !trashed.has(routineId));
  };
  return {
    /**
     * Everyone who changes a rule or what is allowed holds this until the transaction ends. It waits
     * for the calls that hold `lockShared`.
     */
    lock: async (agentId: string) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${lockName(agentId)}, 0))`;
    },

    /** A call holds this from the look at its rule until what it did is saved. */
    lockShared: async (agentId: string) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock_shared(hashtextextended(${lockName(agentId)}, 0))`;
    },

    of: async (agentId: string): Promise<{ rules: Array<SavedRule>; grants: Array<Grant> }> => ({
      rules: await tx.agentToolRule.findMany({
        where: { workspaceId, agentId },
        select: { tool: true, rule: true },
      }),
      grants: await counting(
        await tx.toolGrant.findMany({
          where: { workspaceId, agentId },
          select: { tool: true, userId: true, conversationId: true, routineId: true },
        }),
      ),
    }),

    /** Who set each rule, and who allowed what, oldest first. */
    history: async (agentId: string) => {
      const rules = await tx.agentToolRule.findMany({
        where: { workspaceId, agentId },
        select: { tool: true, rule: true, setAt: true, setter: { select: actorFields } },
      });
      const grants = await tx.toolGrant.findMany({
        where: { workspaceId, agentId },
        select: {
          requestId: true,
          tool: true,
          userId: true,
          conversationId: true,
          routineId: true,
          grantedAt: true,
          granter: { select: actorFields },
        },
        orderBy: [{ grantedAt: "asc" }, { requestId: "asc" }],
      });
      const holding = await counting(grants);
      return {
        rules: rules.map(({ setter, ...rule }) => ({ ...rule, by: nameOf(setter) })),
        grants: holding.map(({ granter, ...grant }) => ({ ...grant, by: nameOf(granter) })),
      };
    },

    /** Needs `lock`. What anyone allowed before ends with it. */
    set: async (setBy: string, agentId: string, tool: string, rule: SavedRule["rule"]) => {
      const setAt = new Date();
      await tx.agentToolRule.upsert({
        where: { workspaceId_agentId_tool: { workspaceId, agentId, tool } },
        create: { workspaceId, agentId, tool, rule, setBy, setAt },
        update: { rule, setBy, setAt },
      });
      await tx.toolGrant.deleteMany({ where: { workspaceId, agentId, tool } });
    },

    /** Needs `lock`, and a rule that asks. */
    allow: async (grant: Omit<Prisma.ToolGrantCreateManyInput, "workspaceId">) => {
      await tx.toolGrant.createMany({ data: { workspaceId, ...grant } });
    },

    /** Needs `lock`. */
    takeBack: (requestId: string) => tx.toolGrant.deleteMany({ where: { workspaceId, requestId } }),

    /** Of these cards, those whose allowance still holds. */
    stillAllowed: async (requestIds: Array<string>) => {
      const grants = await tx.toolGrant.findMany({
        where: { workspaceId, requestId: { in: requestIds } },
        select: { requestId: true },
      });
      return new Set(grants.map(({ requestId }) => requestId));
    },
  };
}
