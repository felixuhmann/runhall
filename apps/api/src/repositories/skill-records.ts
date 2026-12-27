import { Prisma } from "@company/db";
import type { Transaction } from "@company/db";
import { z } from "zod";
import { loadedSkill, startSkill } from "../domain/skill-use.ts";
import type { FileFacts, StartedSkill, UsedSkill } from "../domain/skill-use.ts";
import { isScript, requiredServers } from "../domain/skill-folder.ts";
import { storedSource } from "../domain/skill-source.ts";
import type { StoredSource } from "../domain/skill-source.ts";
import { actorFields } from "./actor-records.ts";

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

/** The person of a Mine skill, or the public agent whose own it is. A team skill has neither. */
export interface Owner {
  userId: string | null;
  agentId: string | null;
}
/** The place of a skill in the plugin that brought it. */
export type Part =
  | { pluginId: string; pluginFolder: string }
  | { pluginId: null; pluginFolder: null };
export const ALONE: Part = { pluginId: null, pluginFolder: null };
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

/** Whoever has a skill of their own prefers it to a team skill of the same name. */
const ownFirst = Prisma.sql`num_nonnulls(s."user_id", s."agent_id") = 0`;
/** What another agent learned stays with that agent, also for people who can use both. */
const notOfOthers = Prisma.sql`(s."agent_id" IS NULL OR s."agent_id" = c."agent_id")`;

const readVersion = <Row extends { source: unknown }>({ source, ...row }: Row) => ({
  ...row,
  source: storedSource.parse(source),
});
const read = <Version extends { source: unknown }, Row extends { newest: Version }>({
  newest,
  ...row
}: Row & { newest: Version }) => ({ ...row, newest: readVersion(newest) });

/**
 * The team skills of one workspace, those of the acting person and those of agents they can use,
 * inside one transaction. Row-level security leaves out the Mine skills of others, and all of them
 * for a public agent.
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

  /** What a list of files says, without reading them whole. */
  const files = async (
    skillId: string,
    number: number,
  ): Promise<Array<FileFacts & { isExecutable: boolean }>> => {
    const rows = await tx.$queryRaw<
      Array<{ path: string; size: number; isExecutable: boolean; start: Uint8Array }>
    >`
      SELECT "path", octet_length("bytes") AS "size", "executable" AS "isExecutable", substring("bytes" FROM 1 FOR 2) AS "start"
      FROM "skill_file"
      WHERE "workspace_id" = ${workspaceId}::uuid AND "skill_id" = ${skillId}::uuid AND "number" = ${number}::int
      ORDER BY "path" COLLATE "C"`;
    return rows.map(({ start, ...row }) => ({
      ...row,
      isScript: isScript(row.path, row.isExecutable ? 0o755 : 0o644, start),
    }));
  };

  /**
   * The skills that a run can use, one for each name. Those it has count first, in the versions it
   * got: what someone started or it loaded, then what is switched on. The agent can also use all
   * others, in their newest versions. Whoever has a skill of their own prefers it to a team skill of
   * the same name. `listed` is whether it is switched on, and null for one that the run does not have.
   */
  const ofRun = (runId: string) =>
    tx.$queryRaw<Array<{ id: string; name: string; description: string; listed: boolean | null }>>`
      SELECT DISTINCT ON (v."name" COLLATE "C") s."id", v."name", v."description", u."listed"
      FROM "run" r
      JOIN "conversation" c ON c."workspace_id" = r."workspace_id" AND c."id" = r."conversation_id"
      JOIN "skill" s ON s."workspace_id" = r."workspace_id"
      LEFT JOIN "run_skill" u
        ON u."workspace_id" = r."workspace_id" AND u."run_id" = r."id" AND u."skill_id" = s."id"
      JOIN "skill_version" v
        ON v."workspace_id" = s."workspace_id" AND v."skill_id" = s."id"
          AND v."number" = COALESCE(u."version", s."version")
      WHERE r."workspace_id" = ${workspaceId}::uuid AND r."id" = ${runId}::uuid
        AND (u."skill_id" IS NOT NULL OR (s."archived_at" IS NULL AND ${notOfOthers}))
      ORDER BY v."name" COLLATE "C", u."listed", ${ownFirst}`;

  /** The version that the run has, or else the newest one. */
  const usedBy = async (runId: string, id: string): Promise<UsedSkill> => {
    const has = await tx.runSkill.findUnique({
      where: { workspaceId_runId_skillId: { workspaceId, runId, skillId: id } },
      select: { version: true, used: { select: { name: true } } },
    });
    if (has) {
      return { id, name: has.used.name, version: has.version };
    }
    const { name, version } = await tx.skill.findUniqueOrThrow({
      where: key(id),
      select: { name: true, version: true },
    });
    return { id, name, version };
  };

  /**
   * Notes that the run loads a skill, in the version it has or else the newest one. Returns that one.
   */
  const pin = async (runId: string, id: string) => {
    await tx.$executeRaw`
      INSERT INTO "run_skill" ("workspace_id", "run_id", "skill_id", "version", "listed", "loaded")
      SELECT "workspace_id", ${runId}::uuid, "id", "version", false, true FROM "skill"
      WHERE "workspace_id" = ${workspaceId}::uuid AND "id" = ${id}::uuid
      ON CONFLICT ("workspace_id", "run_id", "skill_id") DO UPDATE SET "loaded" = true`;
    return usedBy(runId, id);
  };

  /** The instructions of a version and its files. */
  const load = async ({ id, version }: UsedSkill) => {
    const { body, frontmatter } = await tx.skillVersion.findUniqueOrThrow({
      where: {
        workspaceId_skillId_number: { workspaceId, skillId: id, number: version },
      },
      select: { body: true, frontmatter: true },
    });
    return { body, files: await files(id, version), requires: requiredServers(frontmatter) };
  };

  return {
    files,
    ofRun,
    pin,
    usedBy,
    load,

    /**
     * What a thread loaded in any of its runs, because a later one still has the text, and has files
     * that the computer with this home folder has no copy of.
     */
    uncopied: (conversationId: string, home: Date) =>
      tx.$queryRaw<Array<UsedSkill>>`
        SELECT u."skill_id" AS "id", v."name", u."version"
        FROM "run_skill" u
        JOIN "run" r ON r."workspace_id" = u."workspace_id" AND r."id" = u."run_id"
        JOIN "skill_version" v
          ON v."workspace_id" = u."workspace_id" AND v."skill_id" = u."skill_id" AND v."number" = u."version"
        WHERE u."workspace_id" = ${workspaceId}::uuid AND r."conversation_id" = ${conversationId}::uuid
          AND u."loaded" AND EXISTS (
            SELECT 1 FROM "skill_file" f
            WHERE f."workspace_id" = u."workspace_id" AND f."skill_id" = u."skill_id" AND f."number" = u."version"
          )
        GROUP BY u."skill_id", v."name", u."version"
        HAVING count(*) FILTER (WHERE u."copied_to" = ${home}) = 0`,

    setCopied: (conversationId: string, { id, version }: UsedSkill, home: Date) =>
      tx.runSkill.updateMany({
        where: { workspaceId, run: { conversationId }, skillId: id, version, loaded: true },
        data: { copiedTo: home },
      }),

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

    /** The skill in use that this owner has under the name. */
    ownNamed: (owner: Owner, name: string) =>
      tx.skill.findFirst({
        where: { workspaceId, ...owner, name, archivedAt: null },
        select: { id: true, createdBy: true },
      }),

    /**
     * Whether another skill in use has the name, among those of the team and of this owner that the
     * acting person sees. The database keeps the names of each owner apart, so only this compares
     * them.
     */
    isNameTaken: async (name: string, agentId: string | null, exceptId?: string) =>
      (await tx.skill.count({
        where: {
          workspaceId,
          name,
          archivedAt: null,
          ...(exceptId && { id: { not: exceptId } }),
          ...(agentId ? { userId: null, OR: [{ agentId: null }, { agentId }] } : { agentId: null }),
        },
      })) > 0,

    /** Whether this agent can use all of these. */
    areInUse: async (ids: Array<string>, agent: Agent) =>
      (await tx.skill.count({
        where: {
          workspaceId,
          id: { in: ids },
          archivedAt: null,
          ...(agent.kind === "public"
            ? { userId: null, OR: [{ agentId: null }, { agentId: agent.id }] }
            : { agentId: null }),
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

    file: async (skillId: string, number: number, path: string): Promise<Uint8Array | null> => {
      const found = await tx.skillFile.findUnique({
        where: { workspaceId_skillId_number_path: { workspaceId, skillId, number, path } },
        select: { bytes: true },
      });
      return found && found.bytes;
    },

    /** All files with their bytes, for a copy, a zip or a comparison. */
    contents: async (skillId: string, number: number) => {
      const rows = await tx.skillFile.findMany({
        where: { workspaceId, skillId, number },
        select: { path: true, bytes: true, executable: true },
        orderBy: { path: "asc" },
      });
      return rows.map(({ path, bytes, executable }) => ({ path, bytes, isExecutable: executable }));
    },

    /**
     * Gives a new run the skills that its agent has switched on and those it made itself, in their
     * newest versions, or its own or the person's of the same name. It keeps those to its end, so
     * its instructions stay the same whatever people change meanwhile. A public agent never works
     * with a Mine skill.
     */
    begin: async (runId: string) => {
      await tx.$executeRaw`
        INSERT INTO "run_skill" ("workspace_id", "run_id", "skill_id", "version", "listed")
        SELECT DISTINCT ON (s."name") r."workspace_id", r."id", s."id", s."version", true
        FROM "run" r
        JOIN "conversation" c ON c."workspace_id" = r."workspace_id" AND c."id" = r."conversation_id"
        JOIN "agent_version" v
          ON v."workspace_id" = r."workspace_id" AND v."agent_id" = c."agent_id" AND v."number" = r."agent_version"
        JOIN "skill" chosen ON chosen."workspace_id" = r."workspace_id" AND chosen."archived_at" IS NULL
          AND (chosen."for_all" OR chosen."id" = ANY(v."skill_ids") OR chosen."created_by" = c."agent_id")
        JOIN "skill" s ON s."workspace_id" = r."workspace_id" AND s."archived_at" IS NULL
          AND s."name" = chosen."name" AND (s."user_id" IS NULL OR c."agent_kind" = 'private') AND ${notOfOthers}
        WHERE r."workspace_id" = ${workspaceId}::uuid AND r."id" = ${runId}::uuid
        ORDER BY s."name", ${ownFirst}`;
    },

    /** Gives a run that goes on with the request of `from` the same skills, in the same versions. */
    goOn: async (runId: string, from: string) => {
      await tx.$executeRaw`
        INSERT INTO "run_skill" ("workspace_id", "run_id", "skill_id", "version", "listed")
        SELECT "workspace_id", ${runId}::uuid, "skill_id", "version", "listed" FROM "run_skill"
        WHERE "workspace_id" = ${workspaceId}::uuid AND "run_id" = ${from}::uuid`;
    },

    /** The skills that a person starts with their words, in the versions that the run has. */
    start: async (runId: string, skillIds: Array<string>): Promise<Array<StartedSkill>> => {
      const started = [];
      for (const id of skillIds) {
        const skill = await pin(runId, id);
        const folder = await load(skill);
        started.push(startSkill(loadedSkill(skill, folder), folder.requires));
      }
      return started;
    },
  };
}
