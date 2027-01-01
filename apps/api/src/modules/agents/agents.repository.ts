import { Prisma } from "@company/db";
import type { Transaction } from "@company/db";
import type { AboutSales } from "@company/shared";
import { actorFields } from "../../database/actors.ts";
import { unlessModelRemoved } from "../models/models.repository.ts";
import type { PickedModel } from "../models/picked-model.rules.ts";
import { salesOf, SETTLES_AT } from "../threads/threads.repository.ts";
import type { ThreadRow } from "../threads/threads.repository.ts";

/** The roles a public agent reads with, and the roles whose people can change it. */
interface AgentRoles {
  reads: Array<string>;
  edits: Array<string>;
}
type AgentAccess = { kind: "private" } | ({ kind: "public" } & AgentRoles);

const versionFields = {
  number: true,
  tools: true,
  instructions: true,
  skillIds: true,
  connectionId: true,
  model: true,
  createdAt: true,
  author: { select: actorFields },
} satisfies Prisma.AgentVersionSelect;

const agentFields = {
  id: true,
  kind: true,
  createdBy: true,
  learns: true,
  roles: { select: { roleId: true, grants: true } },
  actor: { select: { name: true, face: true } },
  creator: { select: actorFields },
  newest: { select: versionFields },
  shares: {
    select: {
      userId: true,
      member: { select: { user: { select: { name: true } } } },
      taken: { select: versionFields },
    },
  },
} satisfies Prisma.AgentSelect;

interface Named {
  name: string;
  face: string;
}
export interface Told {
  tools: Prisma.InputJsonArray;
  instructions: string;
  model: PickedModel | null;
  skillIds: Array<string>;
}

export type NamedAgent = ThreadRow["agent"];

export const asAgent = Prisma.sql`
  json_build_object('id', agent."id", 'name', agent."name", 'face', agent."face")`;

/**
 * The agents of one workspace that the acting person can use or edit, inside one transaction.
 * Row-level security leaves out the rest, and the shares of others for someone who cannot edit one.
 */
export function agentRecords(tx: Transaction, workspaceId: string) {
  const key = (id: string) => ({ workspaceId_id: { workspaceId, id } });
  const lockName = (id: string) => `agent:${workspaceId}:${id}`;

  /**
   * Adds what the acting person may do with each agent, as the policies decide it. Needs a lock on
   * the workspace, because this is a second query and access could end before it.
   */
  const withAccess = async <Row extends { id: string }>(rows: Array<Row>) => {
    const allowed = await tx.$queryRaw<Array<{ id: string; canUse: boolean; canEdit: boolean }>>`
      SELECT a."id", a."id" IN (SELECT usable_agents()) AS "canUse", can_edit_agent(a."id") AS "canEdit"
      FROM "agent" a
      WHERE a."workspace_id" = ${workspaceId}::uuid AND a."id" = ANY(${rows.map(({ id }) => id)}::uuid[])`;
    const byId = new Map(allowed.map((it) => [it.id, it]));
    return rows.flatMap((row) => {
      const found = byId.get(row.id);
      return found ? [{ ...row, canUse: found.canUse, canEdit: found.canEdit }] : [];
    });
  };

  const addRoles = async (agentId: string, { reads, edits }: AgentRoles) => {
    await tx.agentRole.createMany({
      data: [
        ...reads.map((roleId) => ({ workspaceId, agentId, roleId, grants: "reads" as const })),
        ...edits.map((roleId) => ({ workspaceId, agentId, roleId, grants: "edits" as const })),
      ],
      skipDuplicates: true,
    });
  };

  /** Returns false when the model was removed. */
  const addVersion = async (
    authorId: string,
    agentId: string,
    number: number,
    { instructions, model, tools, skillIds }: Told,
  ) =>
    (await unlessModelRemoved(
      tx.agentVersion.createMany({
        data: {
          workspaceId,
          agentId,
          number,
          instructions,
          skillIds,
          tools,
          ...model,
          createdBy: authorId,
        },
      }),
    )) !== null;

  return {
    /** The versions this reader may use, including a teammate's pinned versions. */
    usable: (id?: string) => tx.$queryRaw<
      Array<{
        id: string;
        kind: "private" | "public";
        name: string;
        face: string;
        instructions: string;
        number: number;
        connectionId: string | null;
        model: string | null;
        /** As `chosenTools` in the contract. */
        tools: unknown;
      }>
    >`
      SELECT a.id, a.kind::text, n.name, n.face, v.instructions, v.number,
        v.connection_id AS "connectionId", v.model, v.tools
      FROM agent a
      JOIN actor n ON n.workspace_id = a.workspace_id AND n.id = a.id
      LEFT JOIN agent_share s ON s.workspace_id = a.workspace_id AND s.agent_id = a.id AND s.user_id = scope_user()
      JOIN agent_version v ON v.workspace_id = a.workspace_id AND v.agent_id = a.id
        AND v.number = coalesce(s.version, a.version)
      WHERE a.workspace_id = ${workspaceId}::uuid AND (${id ?? null}::uuid IS NULL OR a.id = ${id ?? null}::uuid) AND can_use_agent(a.id)
      ORDER BY n.name`,

    canUse: async (id: string) => {
      const [row] = await tx.$queryRaw<
        Array<{ allowed: boolean }>
      >`SELECT can_use_agent(${id}::uuid) AS allowed`;
      return row?.allowed === true;
    },

    /** The oldest first. */
    all: async () =>
      withAccess(
        await tx.agent.findMany({
          where: { workspaceId },
          select: agentFields,
          orderBy: [{ createdAt: "asc" }, { id: "asc" }],
        }),
      ),

    find: async (id: string) => {
      const row = await tx.agent.findUnique({ where: key(id), select: agentFields });
      return row ? (await withAccess([row])).at(0) : undefined;
    },

    /**
     * What it does in the threads that the acting person can open. A paused run waits for a person
     * until its thread is settled.
     */
    state: async (id: string): Promise<"working" | "waiting" | "idle"> => {
      const [work] = await tx.$queryRaw<Array<{ isWorking: boolean | null }>>`
        SELECT bool_or("isWorking") AS "isWorking" FROM (
          SELECT r."status" <> 'paused' AS "isWorking" FROM "run" r
          JOIN "conversation" c ON c."workspace_id" = r."workspace_id" AND c."id" = r."conversation_id"
          WHERE r."workspace_id" = ${workspaceId}::uuid AND c."agent_id" = ${id}::uuid AND (
            r."status" IN ('queued', 'running') OR (r."status" = 'paused' AND ${SETTLES_AT} > statement_timestamp())
          )
          UNION ALL
          SELECT false FROM "request" q
          WHERE q."workspace_id" = ${workspaceId}::uuid AND q."agent_id" = ${id}::uuid AND q."state" = 'open'
        ) work`;
      const isWorking = work?.isWorking ?? null;
      if (isWorking === null) {
        return "idle";
      }
      return isWorking ? "working" : "waiting";
    },

    /** Whether the acting person or agent can see it. An agent sees itself until it is deleted. */
    exists: async (id: string) => (await tx.agent.count({ where: { workspaceId, id } })) === 1,

    /**
     * Holds until the transaction ends, so that edits of one agent take turns. It waits for the calls
     * that hold `lockShared`.
     */
    lock: async (id: string) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${lockName(id)}, 0))`;
      await tx.$queryRaw`
        SELECT 1 FROM "agent" WHERE "workspace_id" = ${workspaceId}::uuid AND "id" = ${id}::uuid FOR UPDATE`;
    },

    /**
     * These agents keep their names and versions until the transaction ends. Whoever may not edit an
     * agent cannot lock its row. They come in one order, so that two calls never wait for each other.
     */
    lockShared: async (ids: ReadonlyArray<string>) => {
      for (const id of [...new Set(ids)].toSorted()) {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock_shared(hashtextextended(${lockName(id)}, 0))`;
      }
    },

    /** Returns false when the ID was taken before, also by an agent that is deleted by now. */
    reserve: async (id: string, { name, face }: Named) => {
      const { count } = await tx.actor.createMany({
        data: { workspaceId, id, kind: "agent", name, face },
        skipDuplicates: true,
      });
      return count === 1;
    },

    /**
     * Needs `reserve`. Returns false when the model was removed. The roles come before the version,
     * because whoever creates a public agent may not be able to edit it once it has one.
     */
    create: async (creatorId: string, id: string, told: Told, access: AgentAccess) => {
      await tx.agent.createMany({
        data: { workspaceId, id, kind: access.kind, createdBy: creatorId, version: 1 },
      });
      if (access.kind === "public") {
        await addRoles(id, access);
      }
      return addVersion(creatorId, id, 1, told);
    },

    /**
     * Of a public agent. Applies at once, also to what it is doing. Adds before it removes, because
     * removing can end the right to add.
     */
    setRoles: async (agentId: string, roles: AgentRoles) => {
      await addRoles(agentId, roles);
      await tx.agentRole.deleteMany({
        where: {
          workspaceId,
          agentId,
          NOT: [
            { grants: "reads", roleId: { in: roles.reads } },
            { grants: "edits", roleId: { in: roles.edits } },
          ],
        },
      });
    },

    setLearns: (id: string, learns: boolean) =>
      tx.agent.updateMany({ where: { workspaceId, id }, data: { learns } }),

    rename: (id: string, { name, face }: Named) =>
      tx.actor.updateMany({ where: { workspaceId, id }, data: { name, face } }),

    /** The only way instructions change. Needs `lock`. Returns false when the model was removed. */
    saveVersion: async (authorId: string, id: string, number: number, told: Told) => {
      await tx.agent.updateMany({ where: { workspaceId, id }, data: { version: number } });
      return addVersion(authorId, id, number, told);
    },

    versions: (agentId: string) =>
      tx.agentVersion.findMany({
        where: { workspaceId, agentId },
        select: versionFields,
        orderBy: { number: "desc" },
      }),

    version: (agentId: string, number: number) =>
      tx.agentVersion.findUnique({
        where: { workspaceId_agentId_number: { workspaceId, agentId, number } },
        select: versionFields,
      }),

    /** Leaves out those who have it already, so they keep the version they use. */
    share: (agentId: string, version: number, userIds: Array<string>) =>
      tx.agentShare.createMany({
        data: userIds.map((userId) => ({ workspaceId, agentId, userId, version })),
        skipDuplicates: true,
      }),

    unshare: (agentId: string, userId: string) =>
      tx.agentShare.deleteMany({ where: { workspaceId, agentId, userId } }),

    /** Only ever forward. */
    take: (agentId: string, userId: string, version: number) =>
      tx.agentShare.updateMany({
        where: { workspaceId, agentId, userId, version: { lt: version } },
        data: { version },
      }),

    /** Its versions, shares and threads go with it. What it did keeps its name. */
    remove: (id: string) => tx.agent.deleteMany({ where: { workspaceId, id } }),

    /**
     * Who a run works as, on the version it began with, and whose words began it. Undefined for whoever cannot open the thread any more.
     */
    agentOf: async (runId: string) => {
      const [found] = await tx.$queryRaw<
        Array<{
          id: string;
          kind: "private" | "public";
          name: string;
          instructions: string;
          version: number;
          tools: unknown;
          connected: unknown;
          forId: string;
          person: string;
          beganAt: Date;
          workspace: string;
          /** The key of the issue that the thread is the work on, unless that is in Trash. */
          issue: string | null;
          /** The same for a company or a deal. */
          sales: AboutSales | null;
        }>
      >`
        SELECT c."agent_id" AS "id", c."agent_kind"::text AS "kind", a."name", v."instructions", v."number" AS version, v.tools, r.connected, r."for_id" AS "forId",
          u."name" AS "person", r."created_at" AS "beganAt",
          w."name" AS "workspace", w."issue_prefix" || '-' || i."number" AS "issue",
          ${salesOf("c")} AS "sales"
        FROM "run" r
        JOIN "conversation" c ON c."workspace_id" = r."workspace_id" AND c."id" = r."conversation_id"
        JOIN "agent_version" v
          ON v."workspace_id" = r."workspace_id" AND v."agent_id" = c."agent_id" AND v."number" = r."agent_version"
        JOIN "actor" a ON a."workspace_id" = r."workspace_id" AND a."id" = c."agent_id"
        JOIN "user" u ON u."id" = r."for_id"
        JOIN "workspace" w ON w."id" = r."workspace_id"
        LEFT JOIN "issue" i ON i."workspace_id" = c."workspace_id" AND i."number" = c."issue_number"
          AND i."trashed_at" IS NULL
        WHERE r."workspace_id" = ${workspaceId}::uuid AND r."id" = ${runId}::uuid`;
      return found;
    },

    /** What the agents on issues are called now, also those that whoever acts cannot use. */
    onIssues: async () => {
      const rows = await tx.$queryRaw<Array<{ agent: NamedAgent }>>`
        SELECT ${asAgent} AS "agent" FROM "actor" agent
        WHERE agent."workspace_id" = ${workspaceId}::uuid AND agent."id" IN (
          SELECT "agent_id" FROM "issue" WHERE "workspace_id" = ${workspaceId}::uuid
        ) ORDER BY agent."name", agent."id"`;
      return rows.map(({ agent }) => agent);
    },
  };
}
