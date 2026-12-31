import { Prisma } from "@company/db";
import type { Transaction } from "@company/db";
import { skillFileRecords } from "../skills/files.repository.ts";
import { loadedSkill, startSkill } from "../skills/loaded-skill.text.ts";
import { requiredServers } from "../skills/markdown.rules.ts";
import type { StartedSkill, UsedSkill } from "../skills/skills.schemas.ts";

/** Of one name, an agent uses its own before that of its person, and that before the team's. */
const ownFirst = Prisma.sql`s."agent_id" IS NULL, s."user_id" IS NULL`;

/** The skills that runs have, in the versions they got. */
export function runSkillRecords(tx: Transaction, workspaceId: string) {
  const files = skillFileRecords(tx, workspaceId);

  const key = (id: string) => ({ workspaceId_id: { workspaceId, id } });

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
    return { body, files: await files.list(id, version), requires: requiredServers(frontmatter) };
  };

  return {
    usedBy,
    pin,
    load,

    /**
     * The skills that a run can use, one for each name. Those it has count first, in the versions it
     * got: what someone started or it loaded, then what is switched on. The agent can also use all
     * others, in their newest versions. Only for the agent itself, at work in the thread. `listed` is
     * whether it is switched on, and null for one that the run does not have.
     */
    ofRun: (runId: string) =>
      tx.$queryRaw<
        Array<{ id: string; name: string; description: string; listed: boolean | null }>
      >`
      SELECT DISTINCT ON (v."name" COLLATE "C") s."id", v."name", v."description", u."listed"
      FROM "run" r
      JOIN "skill" s ON s."workspace_id" = r."workspace_id"
      LEFT JOIN "run_skill" u
        ON u."workspace_id" = r."workspace_id" AND u."run_id" = r."id" AND u."skill_id" = s."id"
      JOIN "skill_version" v
        ON v."workspace_id" = s."workspace_id" AND v."skill_id" = s."id"
          AND v."number" = COALESCE(u."version", s."version")
      WHERE r."workspace_id" = ${workspaceId}::uuid AND r."id" = ${runId}::uuid
        AND (u."skill_id" IS NOT NULL OR s."archived_at" IS NULL)
      ORDER BY v."name" COLLATE "C", u."listed", ${ownFirst}`,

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

    /**
     * Gives a new run the skills that its agent has switched on, its own and those it made, in their
     * newest versions, or its own or the person's of the same name. It keeps those to its end, so
     * its instructions stay the same whatever people change meanwhile. Only for the agent itself, at
     * work in the thread.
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
          AND (chosen."for_all" OR chosen."id" = ANY(v."skill_ids") OR c."agent_id" IN (chosen."agent_id", chosen."created_by"))
        JOIN "skill" s ON s."workspace_id" = r."workspace_id" AND s."archived_at" IS NULL
          AND s."name" = chosen."name"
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
