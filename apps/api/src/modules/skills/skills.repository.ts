import type { Prisma, Transaction } from "@company/db";
import { z } from "zod";
import { actorFields } from "../../database/actors.ts";
import { ALONE } from "./skills.rules.ts";
import type { Part } from "./skills.rules.ts";
import { storedSource } from "./sources.schemas.ts";
import type { StoredSource } from "./sources.schemas.ts";

const summaryFields = {
  number: true,
  name: true,
  description: true,
  reason: true,
  source: true,
  createdAt: true,
  author: { select: actorFields },
} satisfies Prisma.SkillVersionSelect;
const versionFields = {
  ...summaryFields,
  frontmatter: true,
  body: true,
} satisfies Prisma.SkillVersionSelect;

const skillFields = {
  id: true,
  userId: true,
  agentId: true,
  checkedAt: true,
  latest: true,
  plugin: { select: { id: true, name: true } },
  pluginFolder: true,
  forAll: true,
  createdBy: true,
  archivedAt: true,
} satisfies Prisma.SkillSelect;

/** One version as it is saved. */
export interface NewVersion {
  name: string;
  description: string;
  body: string;
  frontmatter: Prisma.InputJsonObject;
  reason: string;
  source: StoredSource;
  files: Array<{ path: string; bytes: Uint8Array; isExecutable: boolean }>;
}

/** What the last look for an update found. `latest` is the commit that waits. */
interface Look {
  checkedAt: Date | null;
  latest: string | null;
}
/** Whoever installs from GitHub has just looked there. */
const lookOf = ({ source }: NewVersion): Look => ({
  checkedAt: source.kind === "github" ? new Date() : null,
  latest: null,
});

/** The person of a Mine skill or plugin, or the agent whose own it is. One of the team has neither. */
export interface Owner {
  userId: string | null;
  agentId: string | null;
}
/** A public agent works with team skills and its own, and a private one also with Mine ones. */
interface Agent {
  id: string;
  kind: "private" | "public";
}

/** How Prisma reports a value that has to be unique and is not. */
const taken = z.object({ code: z.literal("P2002") });

/** False when another skill in use has the name. PostgreSQL then ends the transaction. */
async function unlessTaken(write: Promise<unknown>): Promise<boolean> {
  try {
    await write;
    return true;
  } catch (error) {
    if (taken.safeParse(error).success) {
      return false;
    }
    throw error;
  }
}
/** Those for every agent, with those of this one. */
const worksWith = (agentId: string | null) => ({
  OR: [{ agentId: null }, ...(agentId ? [{ agentId }] : [])],
});

const readVersion = <Row extends { source: unknown }>({ source, ...row }: Row) => ({
  ...row,
  source: storedSource.parse(source),
});
const read = <Version extends { source: unknown }, Row extends { newest: Version }>({
  newest,
  ...row
}: Row & { newest: Version }) => ({ ...row, newest: readVersion(newest) });

/**
 * The team skills of one workspace, those of the acting person and those of agents they can use or
 * edit, inside one transaction. Row-level security leaves out the Mine skills of others, and all of
 * them for a public agent. An agent at work sees none of another agent.
 */
export function skillRecords(tx: Transaction, workspaceId: string) {
  const key = (id: string) => ({ workspaceId_id: { workspaceId, id } });
  const addVersion = async (
    authorId: string,
    skillId: string,
    number: number,
    { files, ...version }: NewVersion,
  ) => {
    const at = { workspaceId, skillId, number };
    await tx.skillVersion.createMany({ data: { ...at, ...version, createdBy: authorId } });
    // One statement for each, because all files together can be too much for one.
    for (const { path, bytes, isExecutable } of files) {
      await tx.skillFile.createMany({
        data: { ...at, path, bytes: Uint8Array.from(bytes), executable: isExecutable },
      });
    }
  };

  return {
    all: async () =>
      (
        await tx.skill.findMany({
          where: { workspaceId },
          select: { ...skillFields, newest: { select: { ...summaryFields, frontmatter: true } } },
        })
      ).map(read),

    find: async (id: string) => {
      const row = await tx.skill.findUnique({
        where: key(id),
        select: { ...skillFields, newest: { select: versionFields } },
      });
      return row && read(row);
    },

    /** Holds until the transaction ends, so that changes to one skill take turns. */
    lock: async (id: string) => {
      await tx.$queryRaw`
        SELECT 1 FROM "skill" WHERE "workspace_id" = ${workspaceId}::uuid AND "id" = ${id}::uuid FOR UPDATE`;
    },

    /** The skill in use under the name that is the agent's own, or else Mine of the acting person. */
    ownNamed: (agentId: string, name: string) =>
      tx.skill.findFirst({
        where: {
          workspaceId,
          name,
          archivedAt: null,
          OR: [{ agentId }, { userId: { not: null } }],
        },
        orderBy: { agentId: { sort: "asc", nulls: "last" } },
        select: { id: true, createdBy: true },
      }),

    /**
     * Whether another skill in use has the name, among those of the team, of the acting person and of
     * this agent. The database keeps the names of each owner apart, so only this compares them.
     */
    isNameTaken: async (name: string, agentId: string | null, exceptId?: string) =>
      (await tx.skill.count({
        where: {
          workspaceId,
          name,
          archivedAt: null,
          ...(exceptId && { id: { not: exceptId } }),
          ...worksWith(agentId),
        },
      })) > 0,

    /** Whether this agent can use all of these. */
    areInUse: async (ids: Array<string>, agent: Agent) =>
      (await tx.skill.count({
        where: {
          workspaceId,
          id: { in: ids },
          archivedAt: null,
          ...(agent.kind === "public" && { userId: null }),
          ...worksWith(agent.id),
        },
      })) === ids.length,

    /**
     * Returns false when the ID or the name is taken. Of two requests at once, the second waits for
     * the first.
     */
    create: async (
      creatorId: string,
      id: string,
      owner: Owner,
      version: NewVersion,
      part = ALONE,
    ) => {
      const { count } = await tx.skill.createMany({
        data: {
          workspaceId,
          id,
          ...owner,
          ...part,
          ...lookOf(version),
          name: version.name,
          version: 1,
          createdBy: creatorId,
        },
        skipDuplicates: true,
      });
      if (count === 1) {
        await addVersion(creatorId, id, 1, version);
      }
      return count === 1;
    },

    /** The only way what a skill says changes. Needs `lock`. Returns false when the name is taken. */
    saveVersion: async (
      authorId: string,
      id: string,
      number: number,
      version: NewVersion,
      look = lookOf(version),
    ) => {
      const isSaved = await unlessTaken(
        tx.skill.updateMany({
          where: { workspaceId, id },
          data: { version: number, name: version.name, ...look },
        }),
      );
      if (isSaved) {
        await addVersion(authorId, id, number, version);
      }
      return isSaved;
    },

    /** Returns false when the name is taken where the skill moves to. */
    change: (
      id: string,
      {
        part,
        ...values
      }: {
        userId?: null;
        agentId?: null;
        forAll?: boolean;
        checkedAt?: Date;
        latest?: string | null;
        archivedAt?: Date | null;
        part?: Part;
      },
    ) =>
      unlessTaken(
        tx.skill.updateMany({ where: { workspaceId, id }, data: { ...values, ...part } }),
      ),

    versions: async (skillId: string) =>
      (
        await tx.skillVersion.findMany({
          where: { workspaceId, skillId },
          select: summaryFields,
          orderBy: { number: "desc" },
        })
      ).map(readVersion),

    version: async (skillId: string, number: number) => {
      const row = await tx.skillVersion.findUnique({
        where: { workspaceId_skillId_number: { workspaceId, skillId, number } },
        select: versionFields,
      });
      return row && readVersion(row);
    },
  };
}
