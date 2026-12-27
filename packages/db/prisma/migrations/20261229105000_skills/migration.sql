CREATE TABLE "skill" (
    "workspace_id" UUID NOT NULL,
    "id" UUID NOT NULL,
    "user_id" UUID,
    "name" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "source" JSONB NOT NULL,
    "for_all" BOOLEAN NOT NULL DEFAULT false,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "archived_at" TIMESTAMPTZ(3),

    CONSTRAINT "skill_pkey" PRIMARY KEY ("workspace_id","id"),
    CONSTRAINT "skill_for_all_is_team" CHECK (NOT ("for_all" AND "user_id" IS NOT NULL))
);
CREATE UNIQUE INDEX "skill_workspace_id_id_version_key" ON "skill"("workspace_id", "id", "version");

CREATE TABLE "skill_version" (
    "workspace_id" UUID NOT NULL,
    "skill_id" UUID NOT NULL,
    "number" INTEGER NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "frontmatter" JSONB NOT NULL,
    "reason" TEXT NOT NULL,
    "commit" TEXT,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "skill_version_pkey" PRIMARY KEY ("workspace_id","skill_id","number")
);

CREATE TABLE "skill_file" (
    "workspace_id" UUID NOT NULL,
    "skill_id" UUID NOT NULL,
    "number" INTEGER NOT NULL,
    "path" TEXT NOT NULL,
    "bytes" BYTEA NOT NULL,
    "executable" BOOLEAN NOT NULL,

    CONSTRAINT "skill_file_pkey" PRIMARY KEY ("workspace_id","skill_id","number","path")
);

CREATE TABLE "run_skill" (
    "workspace_id" UUID NOT NULL,
    "run_id" UUID NOT NULL,
    "skill_id" UUID NOT NULL,
    "version" INTEGER NOT NULL,
    "listed" BOOLEAN NOT NULL,

    CONSTRAINT "run_skill_pkey" PRIMARY KEY ("workspace_id","run_id","skill_id")
);
CREATE INDEX "run_skill_workspace_id_skill_id_version_idx" ON "run_skill"("workspace_id", "skill_id", "version");

ALTER TABLE "skill" ADD CONSTRAINT "skill_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "skill" ADD CONSTRAINT "skill_workspace_id_user_id_fkey" FOREIGN KEY ("workspace_id", "user_id") REFERENCES "membership"("workspace_id", "user_id") ON DELETE CASCADE ON UPDATE NO ACTION;
ALTER TABLE "skill" ADD CONSTRAINT "skill_workspace_id_created_by_fkey" FOREIGN KEY ("workspace_id", "created_by") REFERENCES "actor"("workspace_id", "id") ON DELETE NO ACTION ON UPDATE NO ACTION DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE "skill" ADD CONSTRAINT "skill_workspace_id_id_version_fkey" FOREIGN KEY ("workspace_id", "id", "version") REFERENCES "skill_version"("workspace_id", "skill_id", "number") ON DELETE NO ACTION ON UPDATE NO ACTION DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE "skill_version" ADD CONSTRAINT "skill_version_workspace_id_skill_id_fkey" FOREIGN KEY ("workspace_id", "skill_id") REFERENCES "skill"("workspace_id", "id") ON DELETE CASCADE ON UPDATE NO ACTION;
ALTER TABLE "skill_version" ADD CONSTRAINT "skill_version_workspace_id_created_by_fkey" FOREIGN KEY ("workspace_id", "created_by") REFERENCES "actor"("workspace_id", "id") ON DELETE NO ACTION ON UPDATE NO ACTION DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE "skill_file" ADD CONSTRAINT "skill_file_workspace_id_skill_id_number_fkey" FOREIGN KEY ("workspace_id", "skill_id", "number") REFERENCES "skill_version"("workspace_id", "skill_id", "number") ON DELETE CASCADE ON UPDATE NO ACTION;
ALTER TABLE "run_skill" ADD CONSTRAINT "run_skill_workspace_id_run_id_fkey" FOREIGN KEY ("workspace_id", "run_id") REFERENCES "run"("workspace_id", "id") ON DELETE CASCADE ON UPDATE NO ACTION;
ALTER TABLE "run_skill" ADD CONSTRAINT "run_skill_workspace_id_skill_id_version_fkey" FOREIGN KEY ("workspace_id", "skill_id", "version") REFERENCES "skill_version"("workspace_id", "skill_id", "number") ON DELETE NO ACTION ON UPDATE NO ACTION DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE "agent_version" ADD COLUMN "skill_ids" UUID[] NOT NULL DEFAULT '{}';
ALTER TABLE "agent_version" ALTER COLUMN "skill_ids" DROP DEFAULT;

-- Everything below is maintained by hand. Prisma does not model it.

-- An archived name is free again. A person can still have a Mine skill with the name of a team
-- skill, when that one was hidden from whoever named the other.
CREATE UNIQUE INDEX "skill_team_name_key" ON "skill"("workspace_id", "name")
  WHERE "archived_at" IS NULL AND "user_id" IS NULL;
CREATE UNIQUE INDEX "skill_mine_name_key" ON "skill"("workspace_id", "user_id", "name")
  WHERE "archived_at" IS NULL AND "user_id" IS NOT NULL;

GRANT SELECT, INSERT, UPDATE ("user_id", "name", "version", "source", "for_all", "archived_at") ON "skill" TO company_app;
GRANT SELECT, INSERT ON "skill_version", "skill_file", "run_skill" TO company_app;

ALTER TABLE "skill" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "skill_version" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "skill_file" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "run_skill" ENABLE ROW LEVEL SECURITY;

-- Team: everyone in the workspace, people and agents. Mine: its person, also through a private
-- agent that works for them. `scope_user` is null for a public agent, so it never sees a Mine one.
CREATE POLICY visible ON "skill" FOR SELECT
  USING (workspace_id = scope_workspace() AND (user_id IS NULL OR user_id = scope_user()));
CREATE POLICY add ON "skill" FOR INSERT WITH CHECK (
  workspace_id = scope_workspace() AND created_by = scope_actor() AND scope_user() IS NOT NULL
  AND (user_id IS NULL OR user_id = scope_user())
);
CREATE POLICY change ON "skill" FOR UPDATE USING (
  workspace_id = scope_workspace() AND scope_user() IS NOT NULL
  AND (user_id IS NULL OR user_id = scope_user())
);

-- Both follow the skill.
CREATE POLICY visible ON "skill_version" FOR SELECT USING (
  workspace_id = scope_workspace()
  AND EXISTS (SELECT 1 FROM "skill" s WHERE s.workspace_id = "skill_version".workspace_id AND s.id = skill_id)
);
CREATE POLICY add ON "skill_version" FOR INSERT WITH CHECK (
  workspace_id = scope_workspace() AND created_by = scope_actor() AND scope_user() IS NOT NULL
  AND EXISTS (SELECT 1 FROM "skill" s WHERE s.workspace_id = "skill_version".workspace_id AND s.id = skill_id)
);
CREATE POLICY visible ON "skill_file" FOR SELECT USING (
  workspace_id = scope_workspace()
  AND EXISTS (SELECT 1 FROM "skill" s WHERE s.workspace_id = "skill_file".workspace_id AND s.id = skill_id)
);
CREATE POLICY add ON "skill_file" FOR INSERT WITH CHECK (
  workspace_id = scope_workspace() AND scope_user() IS NOT NULL
  AND EXISTS (SELECT 1 FROM "skill" s WHERE s.workspace_id = "skill_file".workspace_id AND s.id = skill_id)
);

-- Follows the run, for people and for the agent that works on it.
CREATE POLICY visible ON "run_skill" FOR SELECT USING (
  workspace_id = scope_workspace()
  AND EXISTS (SELECT 1 FROM "run" r WHERE r.workspace_id = "run_skill".workspace_id AND r.id = run_id)
);
CREATE POLICY add ON "run_skill" FOR INSERT WITH CHECK (
  workspace_id = scope_workspace()
  AND EXISTS (SELECT 1 FROM "run" r WHERE r.workspace_id = "run_skill".workspace_id AND r.id = run_id)
  AND EXISTS (SELECT 1 FROM "skill" s WHERE s.workspace_id = "run_skill".workspace_id AND s.id = skill_id)
);

-- What a person says can start skills. So far nothing did.
UPDATE "event" SET "content" = "content" || '{"skills": []}'
WHERE "kind" IN ('question', 'message', 'continued');

-- PostgreSQL reads `/weekly-report` as the path of a file, so the words of a message do not find it
-- by "weekly report". The names of the skills that someone started do. Their text stays out.
ALTER TABLE "event" ALTER COLUMN "search" SET EXPRESSION AS (
  to_tsvector('simple', left("words", 100000)) || to_tsvector('english', left("words", 100000))
  || to_tsvector('simple', jsonb_path_query_array("content", '$.skills[*].name'))
  || to_tsvector('english', jsonb_path_query_array("content", '$.skills[*].name'))
);
