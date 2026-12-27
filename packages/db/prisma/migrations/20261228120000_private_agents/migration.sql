CREATE TYPE "actor_kind" AS ENUM ('person', 'agent');
CREATE TYPE "agent_kind" AS ENUM ('private', 'public');

-- Whoever can write something. Keys to it are deferrable, because deleting a workspace deletes both
-- ends of them in one statement and in no particular order.
CREATE TABLE "actor" (
    "workspace_id" UUID NOT NULL,
    "id" UUID NOT NULL,
    "kind" "actor_kind" NOT NULL,
    "user_id" UUID,
    "name" TEXT,
    "face" TEXT,

    CONSTRAINT "actor_pkey" PRIMARY KEY ("workspace_id","id"),
    CONSTRAINT "actor_person" CHECK (("kind" = 'person') = ("user_id" IS NOT NULL)),
    CONSTRAINT "actor_person_id" CHECK ("user_id" IS NULL OR "user_id" = "id"),
    CONSTRAINT "actor_agent" CHECK (
      CASE "kind" WHEN 'agent' THEN "name" IS NOT NULL AND "face" IS NOT NULL ELSE "name" IS NULL AND "face" IS NULL END
    )
);
CREATE UNIQUE INDEX "actor_workspace_id_id_kind_key" ON "actor"("workspace_id", "id", "kind");
CREATE INDEX "actor_user_id_idx" ON "actor"("user_id");
ALTER TABLE "actor" ADD CONSTRAINT "actor_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "actor" ADD CONSTRAINT "actor_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Everyone who is a member or did something, also those who have left since.
INSERT INTO "actor" ("workspace_id", "id", "kind", "user_id")
SELECT "workspace_id", "person", 'person', "person" FROM (
  SELECT "workspace_id", "user_id" AS "person" FROM "membership"
  UNION SELECT "workspace_id", "created_by" FROM "page"
  UNION SELECT "workspace_id", "author_id" FROM "page_revision"
  UNION SELECT "workspace_id", "actor_id" FROM "workspace_event"
) known;

ALTER TABLE "membership" ADD CONSTRAINT "membership_workspace_id_user_id_fkey" FOREIGN KEY ("workspace_id", "user_id") REFERENCES "actor"("workspace_id", "id") ON DELETE NO ACTION ON UPDATE NO ACTION DEFERRABLE INITIALLY DEFERRED;

-- IDs stay as they are, so everything names the person it named before.
ALTER TABLE "page" DROP CONSTRAINT "page_created_by_fkey",
  ADD CONSTRAINT "page_workspace_id_created_by_fkey" FOREIGN KEY ("workspace_id", "created_by") REFERENCES "actor"("workspace_id", "id") ON DELETE NO ACTION ON UPDATE NO ACTION DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE "page_revision" DROP CONSTRAINT "page_revision_author_id_fkey",
  ADD CONSTRAINT "page_revision_workspace_id_author_id_fkey" FOREIGN KEY ("workspace_id", "author_id") REFERENCES "actor"("workspace_id", "id") ON DELETE NO ACTION ON UPDATE NO ACTION DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE "workspace_event" DROP CONSTRAINT "workspace_event_actor_id_fkey",
  ADD CONSTRAINT "workspace_event_workspace_id_actor_id_fkey" FOREIGN KEY ("workspace_id", "actor_id") REFERENCES "actor"("workspace_id", "id") ON DELETE NO ACTION ON UPDATE NO ACTION DEFERRABLE INITIALLY DEFERRED;

CREATE TABLE "agent" (
    "workspace_id" UUID NOT NULL,
    "id" UUID NOT NULL,
    "kind" "agent_kind" NOT NULL,
    "actor_kind" "actor_kind" NOT NULL DEFAULT 'agent',
    "created_by" UUID NOT NULL,
    "version" INTEGER NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "agent_pkey" PRIMARY KEY ("workspace_id","id"),
    CONSTRAINT "agent_is_no_person" CHECK ("actor_kind" = 'agent')
);
CREATE UNIQUE INDEX "agent_workspace_id_id_actor_kind_key" ON "agent"("workspace_id", "id", "actor_kind");
CREATE UNIQUE INDEX "agent_workspace_id_id_version_key" ON "agent"("workspace_id", "id", "version");
CREATE UNIQUE INDEX "agent_workspace_id_id_kind_key" ON "agent"("workspace_id", "id", "kind");

CREATE TABLE "agent_version" (
    "workspace_id" UUID NOT NULL,
    "agent_id" UUID NOT NULL,
    "number" INTEGER NOT NULL,
    "instructions" TEXT NOT NULL,
    "connection_id" UUID,
    "model" TEXT,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "agent_version_pkey" PRIMARY KEY ("workspace_id","agent_id","number"),
    CONSTRAINT "agent_version_model_check" CHECK (("connection_id" IS NULL) = ("model" IS NULL))
);

CREATE TABLE "agent_share" (
    "workspace_id" UUID NOT NULL,
    "agent_id" UUID NOT NULL,
    "agent_kind" "agent_kind" NOT NULL DEFAULT 'private',
    "user_id" UUID NOT NULL,
    "version" INTEGER NOT NULL,

    CONSTRAINT "agent_share_pkey" PRIMARY KEY ("workspace_id","agent_id","user_id"),
    CONSTRAINT "agent_share_is_private" CHECK ("agent_kind" = 'private')
);

ALTER TABLE "agent" ADD CONSTRAINT "agent_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "agent" ADD CONSTRAINT "agent_workspace_id_id_actor_kind_fkey" FOREIGN KEY ("workspace_id", "id", "actor_kind") REFERENCES "actor"("workspace_id", "id", "kind") ON DELETE NO ACTION ON UPDATE NO ACTION DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE "agent" ADD CONSTRAINT "agent_workspace_id_created_by_fkey" FOREIGN KEY ("workspace_id", "created_by") REFERENCES "actor"("workspace_id", "id") ON DELETE NO ACTION ON UPDATE NO ACTION DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE "agent" ADD CONSTRAINT "agent_workspace_id_id_version_fkey" FOREIGN KEY ("workspace_id", "id", "version") REFERENCES "agent_version"("workspace_id", "agent_id", "number") ON DELETE NO ACTION ON UPDATE NO ACTION DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE "agent_version" ADD CONSTRAINT "agent_version_workspace_id_agent_id_fkey" FOREIGN KEY ("workspace_id", "agent_id") REFERENCES "agent"("workspace_id", "id") ON DELETE CASCADE ON UPDATE NO ACTION;
ALTER TABLE "agent_version" ADD CONSTRAINT "agent_version_workspace_id_created_by_fkey" FOREIGN KEY ("workspace_id", "created_by") REFERENCES "actor"("workspace_id", "id") ON DELETE NO ACTION ON UPDATE NO ACTION DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE "agent_version" ADD CONSTRAINT "agent_version_workspace_id_connection_id_model_fkey" FOREIGN KEY ("workspace_id", "connection_id", "model") REFERENCES "model"("workspace_id", "connection_id", "name") ON DELETE SET NULL ("connection_id", "model") ON UPDATE NO ACTION;
ALTER TABLE "agent_share" ADD CONSTRAINT "agent_share_workspace_id_agent_id_agent_kind_fkey" FOREIGN KEY ("workspace_id", "agent_id", "agent_kind") REFERENCES "agent"("workspace_id", "id", "kind") ON DELETE CASCADE ON UPDATE NO ACTION;
ALTER TABLE "agent_share" ADD CONSTRAINT "agent_share_workspace_id_user_id_fkey" FOREIGN KEY ("workspace_id", "user_id") REFERENCES "membership"("workspace_id", "user_id") ON DELETE CASCADE ON UPDATE NO ACTION;
ALTER TABLE "agent_share" ADD CONSTRAINT "agent_share_workspace_id_agent_id_version_fkey" FOREIGN KEY ("workspace_id", "agent_id", "version") REFERENCES "agent_version"("workspace_id", "agent_id", "number") ON DELETE NO ACTION ON UPDATE NO ACTION DEFERRABLE INITIALLY DEFERRED;

-- Every thread so far is with Ask, and private to the person who asked.
DROP POLICY own ON "conversation";
ALTER TABLE "conversation" RENAME COLUMN "user_id" TO "private_to";
ALTER TABLE "conversation" RENAME CONSTRAINT "conversation_workspace_id_user_id_fkey" TO "conversation_workspace_id_private_to_fkey";
ALTER INDEX "conversation_workspace_id_user_id_idx" RENAME TO "conversation_workspace_id_private_to_idx";
ALTER TABLE "conversation" ALTER COLUMN "private_to" DROP NOT NULL,
  ADD COLUMN "agent_id" UUID, ADD COLUMN "agent_kind" "agent_kind", ADD COLUMN "started_by" UUID;
UPDATE "conversation" SET "started_by" = "private_to";
ALTER TABLE "conversation" ALTER COLUMN "started_by" SET NOT NULL,
  ADD CONSTRAINT "conversation_agent" CHECK (("agent_id" IS NULL) = ("agent_kind" IS NULL)),
  -- `IS NOT DISTINCT FROM` because a check that is null passes.
  ADD CONSTRAINT "conversation_shared_is_public" CHECK ("private_to" IS NOT NULL OR "agent_kind" IS NOT DISTINCT FROM 'public');
CREATE INDEX "conversation_workspace_id_agent_id_idx" ON "conversation"("workspace_id", "agent_id");
ALTER TABLE "conversation" ADD CONSTRAINT "conversation_workspace_id_started_by_fkey" FOREIGN KEY ("workspace_id", "started_by") REFERENCES "actor"("workspace_id", "id") ON DELETE NO ACTION ON UPDATE NO ACTION DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE "conversation" ADD CONSTRAINT "conversation_workspace_id_agent_id_agent_kind_fkey" FOREIGN KEY ("workspace_id", "agent_id", "agent_kind") REFERENCES "agent"("workspace_id", "id", "kind") ON DELETE CASCADE ON UPDATE NO ACTION;

ALTER TABLE "run" ADD COLUMN "for_id" UUID, ADD COLUMN "agent_version" INTEGER;
UPDATE "run" r SET "for_id" = c."private_to" FROM "conversation" c
WHERE c."workspace_id" = r."workspace_id" AND c."id" = r."conversation_id";
ALTER TABLE "run" ALTER COLUMN "for_id" SET NOT NULL;
ALTER TABLE "run" ADD CONSTRAINT "run_workspace_id_for_id_fkey" FOREIGN KEY ("workspace_id", "for_id") REFERENCES "actor"("workspace_id", "id") ON DELETE NO ACTION ON UPDATE NO ACTION DEFERRABLE INITIALLY DEFERRED;

GRANT SELECT, INSERT, UPDATE ("name", "face") ON "actor" TO company_app;
GRANT SELECT, INSERT, UPDATE ("version"), DELETE ON "agent" TO company_app;
GRANT SELECT, INSERT ON "agent_version" TO company_app;
GRANT SELECT, INSERT, UPDATE ("version"), DELETE ON "agent_share" TO company_app;

ALTER TABLE "actor" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "agent" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "agent_version" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "agent_share" ENABLE ROW LEVEL SECURITY;

-- A transaction reads as `scope_user` and signs as `scope_actor`. They differ when a private agent
-- works for someone.
CREATE FUNCTION scope_actor() RETURNS uuid LANGUAGE sql STABLE
  RETURN NULLIF(current_setting('app.actor_id', true), '')::uuid;

DROP POLICY own ON "page";
CREATE POLICY own ON "page" AS RESTRICTIVE FOR INSERT WITH CHECK (created_by = scope_actor());
DROP POLICY own ON "page_revision";
CREATE POLICY own ON "page_revision" AS RESTRICTIVE FOR INSERT WITH CHECK (author_id = scope_actor());
DROP POLICY own_later ON "page_revision";
CREATE POLICY own_later ON "page_revision" AS RESTRICTIVE FOR DELETE USING (author_id = scope_actor() AND "number" > 1);
DROP POLICY record ON "workspace_event";
CREATE POLICY record ON "workspace_event" FOR INSERT
  WITH CHECK (workspace_id = scope_workspace() AND actor_id = scope_actor());

-- Both read past the policies on agent and agent_share, which call them.
-- Whether the acting person made this private agent or has it from someone.
CREATE FUNCTION can_use_agent(target uuid) RETURNS boolean
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
  RETURN EXISTS (
    SELECT 1 FROM public."agent" a
    WHERE a.workspace_id = public.scope_workspace() AND a.id = target AND a.kind = 'private'
      AND (a.created_by = public.scope_user() OR EXISTS (
        SELECT 1 FROM public."agent_share" s
        WHERE s.workspace_id = a.workspace_id AND s.agent_id = a.id AND s.user_id = public.scope_user()
      ))
  );
-- Whether the acting person is the owner, an admin, or a member who made this private agent.
CREATE FUNCTION can_edit_agent(target uuid) RETURNS boolean
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
  RETURN EXISTS (
    SELECT 1 FROM public."agent" a
    JOIN public."workspace" w ON w.id = a.workspace_id
    JOIN public."membership" m ON m.workspace_id = a.workspace_id AND m.user_id = public.scope_user()
    WHERE a.workspace_id = public.scope_workspace() AND a.id = target
      AND (w.owner_id = m.user_id OR m.role = 'admin' OR (a.kind = 'private' AND a.created_by = m.user_id))
  );
REVOKE EXECUTE ON FUNCTION can_use_agent(uuid), can_edit_agent(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION can_use_agent(uuid), can_edit_agent(uuid) TO company_app;

CREATE POLICY visible ON "actor" FOR SELECT USING (workspace_id = scope_workspace());
CREATE POLICY add ON "actor" FOR INSERT WITH CHECK (workspace_id = scope_workspace());
CREATE POLICY rename ON "actor" FOR UPDATE USING (workspace_id = scope_workspace() AND can_edit_agent(id));

CREATE POLICY visible ON "agent" FOR SELECT
  USING (workspace_id = scope_workspace() AND (can_use_agent(id) OR can_edit_agent(id)));
CREATE POLICY add ON "agent" FOR INSERT
  WITH CHECK (workspace_id = scope_workspace() AND created_by = scope_user());
CREATE POLICY change ON "agent" FOR UPDATE USING (workspace_id = scope_workspace() AND can_edit_agent(id));
CREATE POLICY remove ON "agent" FOR DELETE USING (workspace_id = scope_workspace() AND can_edit_agent(id));

CREATE POLICY visible ON "agent_version" FOR SELECT
  USING (workspace_id = scope_workspace() AND (can_use_agent(agent_id) OR can_edit_agent(agent_id)));
CREATE POLICY add ON "agent_version" FOR INSERT
  WITH CHECK (workspace_id = scope_workspace() AND created_by = scope_actor() AND can_edit_agent(agent_id));

-- Admins can edit an agent of someone else. They still cannot let themselves in.
CREATE POLICY visible ON "agent_share" FOR SELECT
  USING (workspace_id = scope_workspace() AND (user_id = scope_user() OR can_edit_agent(agent_id)));
CREATE POLICY add ON "agent_share" FOR INSERT
  WITH CHECK (workspace_id = scope_workspace() AND user_id <> scope_user() AND can_edit_agent(agent_id));
CREATE POLICY change ON "agent_share" FOR UPDATE
  USING (workspace_id = scope_workspace() AND user_id = scope_user());
CREATE POLICY remove ON "agent_share" FOR DELETE
  USING (workspace_id = scope_workspace() AND (user_id = scope_user() OR can_edit_agent(agent_id)));

-- Losing an agent hides its threads, with their runs and events.
CREATE POLICY visible ON "conversation" USING (
  workspace_id = scope_workspace() AND private_to = scope_user()
  AND (agent_id IS NULL OR can_use_agent(agent_id))
);
CREATE POLICY own ON "conversation" AS RESTRICTIVE FOR INSERT WITH CHECK (started_by = scope_actor());
