ALTER TABLE "agent" ADD COLUMN "learns" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "run" ADD COLUMN "look_back" INTEGER;
-- In steps, because PostgreSQL adds no column with a default while `news_done` takes a whole row.
ALTER TABLE "conversation" ADD COLUMN "looked_back_to" INTEGER;
UPDATE "conversation" SET "looked_back_to" = 0;
ALTER TABLE "conversation" ALTER COLUMN "looked_back_to" SET DEFAULT 0, ALTER COLUMN "looked_back_to" SET NOT NULL;

ALTER TABLE "skill" ADD COLUMN "agent_id" UUID, ADD COLUMN "agent_kind" "agent_kind" NOT NULL DEFAULT 'public',
  ADD CONSTRAINT "skill_agent_is_public" CHECK ("agent_kind" = 'public'),
  ADD CONSTRAINT "skill_has_one_owner" CHECK (num_nonnulls("user_id", "agent_id") <= 1),
  DROP CONSTRAINT "skill_for_all_is_team",
  ADD CONSTRAINT "skill_for_all_is_team" CHECK (NOT ("for_all" AND num_nonnulls("user_id", "agent_id") > 0));
ALTER TABLE "skill" ADD CONSTRAINT "skill_workspace_id_agent_id_agent_kind_fkey" FOREIGN KEY ("workspace_id", "agent_id", "agent_kind") REFERENCES "agent"("workspace_id", "id", "kind") ON DELETE CASCADE ON UPDATE NO ACTION;

-- Everything below is maintained by hand. Prisma does not model it.

GRANT UPDATE ("learns") ON "agent" TO company_app;
GRANT UPDATE ("looked_back_to") ON "conversation" TO company_app;
GRANT UPDATE ("look_back") ON "run" TO company_app;
GRANT UPDATE ("agent_id") ON "skill" TO company_app;

DROP INDEX "skill_team_name_key";
CREATE UNIQUE INDEX "skill_team_name_key" ON "skill"("workspace_id", "name")
  WHERE "archived_at" IS NULL AND "user_id" IS NULL AND "agent_id" IS NULL;
CREATE UNIQUE INDEX "skill_agent_name_key" ON "skill"("workspace_id", "agent_id", "name")
  WHERE "archived_at" IS NULL AND "agent_id" IS NOT NULL;

-- What a public agent learned belongs to it, and is for whoever can use it. Everyone who can has all
-- the roles it reads with, so it shows them nothing that they could not read. The agent can use
-- itself. Queries leave out the skills of other agents, because no agent works with them.
DROP POLICY visible ON "skill";
CREATE POLICY visible ON "skill" FOR SELECT USING (
  workspace_id = scope_workspace()
  AND (user_id IS NULL OR user_id = scope_user())
  AND (agent_id IS NULL OR can_use_agent(agent_id))
);
-- A public agent writes only what is its own. A person writes for the team or for themselves, also
-- through a private agent.
DROP POLICY add ON "skill";
CREATE POLICY add ON "skill" FOR INSERT WITH CHECK (
  workspace_id = scope_workspace() AND created_by = scope_actor()
  AND CASE WHEN scope_user() IS NULL
    THEN user_id IS NULL AND agent_id = scope_agent()
    ELSE agent_id IS NULL AND (user_id IS NULL OR user_id = scope_user())
  END
);
DROP POLICY change ON "skill";
CREATE POLICY change ON "skill" FOR UPDATE USING (
  workspace_id = scope_workspace()
  AND CASE WHEN scope_user() IS NULL
    THEN user_id IS NULL AND agent_id = scope_agent()
    ELSE (user_id IS NULL OR user_id = scope_user()) AND (agent_id IS NULL OR can_use_agent(agent_id))
  END
);

DROP POLICY add ON "skill_version";
CREATE POLICY add ON "skill_version" FOR INSERT WITH CHECK (
  workspace_id = scope_workspace() AND created_by = scope_actor()
  AND EXISTS (
    SELECT 1 FROM "skill" s WHERE s.workspace_id = "skill_version".workspace_id AND s.id = skill_id
      AND (scope_user() IS NOT NULL OR s.agent_id = scope_agent())
  )
);
DROP POLICY add ON "skill_file";
CREATE POLICY add ON "skill_file" FOR INSERT WITH CHECK (
  workspace_id = scope_workspace()
  AND EXISTS (
    SELECT 1 FROM "skill" s WHERE s.workspace_id = "skill_file".workspace_id AND s.id = skill_id
      AND (scope_user() IS NOT NULL OR s.agent_id = scope_agent())
  )
);

-- A queue of its own, so that looking back never takes the place of a question or of results. Only a
-- lost worker brings a job back, and not forever.
SELECT pgboss.create_queue('look-backs', '{
  "policy": "standard",
  "heartbeatSeconds": 10,
  "retryLimit": 3,
  "retryDelay": 0,
  "expireInSeconds": 3600,
  "retentionSeconds": 86400,
  "deleteAfterSeconds": 3600,
  "notify": true
}');
