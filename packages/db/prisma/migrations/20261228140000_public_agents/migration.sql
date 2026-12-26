CREATE TYPE "agent_grant" AS ENUM ('reads', 'edits');

ALTER TABLE "read_role" ADD COLUMN "unrestricted" BOOLEAN NOT NULL DEFAULT false;

CREATE TABLE "agent_role" (
    "workspace_id" UUID NOT NULL,
    "agent_id" UUID NOT NULL,
    "agent_kind" "agent_kind" NOT NULL DEFAULT 'public',
    "role_id" UUID NOT NULL,
    "grants" "agent_grant" NOT NULL,

    CONSTRAINT "agent_role_pkey" PRIMARY KEY ("workspace_id","agent_id","role_id","grants"),
    CONSTRAINT "agent_role_is_public" CHECK ("agent_kind" = 'public')
);
CREATE INDEX "agent_role_workspace_id_role_id_idx" ON "agent_role"("workspace_id", "role_id");
ALTER TABLE "agent_role" ADD CONSTRAINT "agent_role_workspace_id_agent_id_agent_kind_fkey" FOREIGN KEY ("workspace_id", "agent_id", "agent_kind") REFERENCES "agent"("workspace_id", "id", "kind") ON DELETE CASCADE ON UPDATE NO ACTION;
-- Deferrable, because deleting a workspace deletes both ends in one statement. Deleting only the
-- role fails while an agent has it.
ALTER TABLE "agent_role" ADD CONSTRAINT "agent_role_workspace_id_role_id_fkey" FOREIGN KEY ("workspace_id", "role_id") REFERENCES "read_role"("workspace_id", "id") ON DELETE NO ACTION ON UPDATE NO ACTION DEFERRABLE INITIALLY DEFERRED;

-- Everything below is maintained by hand. Prisma does not model it.

GRANT UPDATE ("unrestricted") ON "read_role" TO company_app;
GRANT SELECT, INSERT, DELETE ON "agent_role" TO company_app;
ALTER TABLE "agent_role" ENABLE ROW LEVEL SECURITY;

-- A transaction reads as a person or as a public agent, never as both. `scope_user` is null for an
-- agent, so everything that compares with it stays closed to agents: models, the budget, and
-- changes to roles and agents.
CREATE FUNCTION scope_agent() RETURNS uuid LANGUAGE sql STABLE
  RETURN NULLIF(current_setting('app.agent_id', true), '')::uuid;
-- The person whose Only me thread a public agent works in. Null in a shared thread.
CREATE FUNCTION scope_private_to() RETURNS uuid LANGUAGE sql STABLE
  RETURN NULLIF(current_setting('app.private_to', true), '')::uuid;

-- The roles of whoever reads: those a person is in, or those a public agent reads with.
CREATE FUNCTION scope_roles() RETURNS SETOF uuid LANGUAGE sql STABLE
  BEGIN ATOMIC
    SELECT m.role_id FROM "read_role_member" m
    WHERE m.workspace_id = scope_workspace() AND m.user_id = scope_user()
    UNION ALL
    SELECT r.role_id FROM "agent_role" r
    WHERE r.workspace_id = scope_workspace() AND r.agent_id = scope_agent() AND r.grants = 'reads';
  END;

-- One rule for people and agents: the owner, or a role that reads every page.
CREATE FUNCTION is_scope_unrestricted() RETURNS boolean LANGUAGE sql STABLE
  RETURN is_scope_owner() OR EXISTS (
    SELECT 1 FROM "read_role" r
    WHERE r.workspace_id = scope_workspace() AND r.unrestricted AND r.id IN (SELECT scope_roles())
  );

-- People chosen by name stay people. Roles count for whoever reads.
CREATE OR REPLACE FUNCTION is_page_reader(page uuid) RETURNS boolean
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
  RETURN EXISTS (
    SELECT 1 FROM public."page_reader" r
    WHERE r.workspace_id = public.scope_workspace() AND r.page_id = page AND r.user_id = public.scope_user()
  ) OR EXISTS (
    SELECT 1 FROM public."page_read_role" r
    WHERE r.workspace_id = public.scope_workspace() AND r.page_id = page
      AND r.role_id IN (SELECT public.scope_roles())
  );

DROP POLICY visible ON "page";
CREATE POLICY visible ON "page" USING (
  workspace_id = scope_workspace()
  AND (trashed_at IS NULL OR trashed_at > now() - interval '30 days')
  AND (access = 'everyone' OR is_scope_unrestricted() OR is_page_reader(id))
);

-- A private agent: whoever made it or has it from someone. A public agent: whoever reads every page
-- or holds every role it reads with, so one without a role is for everyone. Another public agent
-- counts like a person. A transaction of nobody uses nothing.
CREATE OR REPLACE FUNCTION can_use_agent(target uuid) RETURNS boolean
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
  RETURN EXISTS (
    SELECT 1 FROM public."agent" a
    WHERE a.workspace_id = public.scope_workspace() AND a.id = target AND CASE a.kind
      WHEN 'private' THEN a.created_by = public.scope_user() OR EXISTS (
        SELECT 1 FROM public."agent_share" s
        WHERE s.workspace_id = a.workspace_id AND s.agent_id = a.id AND s.user_id = public.scope_user()
      )
      ELSE (
        public.scope_agent() IS NOT NULL OR EXISTS (
          SELECT 1 FROM public."membership" m
          WHERE m.workspace_id = a.workspace_id AND m.user_id = public.scope_user()
        )
      ) AND (
        public.is_scope_unrestricted() OR NOT EXISTS (
          SELECT 1 FROM public."agent_role" r
          WHERE r.workspace_id = a.workspace_id AND r.agent_id = a.id AND r.grants = 'reads'
            AND r.role_id NOT IN (SELECT public.scope_roles())
        )
      )
    END
  );

-- The owner and admins, whoever made a private agent, and whoever holds a role that edits a public
-- one. Whoever made a public agent has no say as such. Never an agent.
CREATE OR REPLACE FUNCTION can_edit_agent(target uuid) RETURNS boolean
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
  RETURN public.scope_agent() IS NULL AND EXISTS (
    SELECT 1 FROM public."agent" a
    JOIN public."workspace" w ON w.id = a.workspace_id
    JOIN public."membership" m ON m.workspace_id = a.workspace_id AND m.user_id = public.scope_user()
    WHERE a.workspace_id = public.scope_workspace() AND a.id = target AND (
      w.owner_id = m.user_id OR m.role = 'admin'
      OR CASE a.kind
        WHEN 'private' THEN a.created_by = m.user_id
        ELSE EXISTS (
          SELECT 1 FROM public."agent_role" r
          WHERE r.workspace_id = a.workspace_id AND r.agent_id = a.id AND r.grants = 'edits'
            AND r.role_id IN (SELECT public.scope_roles())
        )
      END
    )
  );

-- Whether the acting person is creating this agent right now. An agent cannot be saved without a
-- version, and versions are never deleted, so one without any exists only inside that transaction.
CREATE FUNCTION is_creating_agent(target uuid) RETURNS boolean
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
  RETURN EXISTS (
    SELECT 1 FROM public."agent" a
    WHERE a.workspace_id = public.scope_workspace() AND a.id = target AND a.created_by = public.scope_user()
      AND NOT EXISTS (
        SELECT 1 FROM public."agent_version" v WHERE v.workspace_id = a.workspace_id AND v.agent_id = a.id
      )
  );
REVOKE EXECUTE ON FUNCTION is_creating_agent(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION is_creating_agent(uuid) TO company_app;

-- Whoever makes a public agent gives it its roles and its first version, also when they will not be
-- able to edit it afterwards.
DROP POLICY add ON "agent_version";
CREATE POLICY add ON "agent_version" FOR INSERT WITH CHECK (
  workspace_id = scope_workspace() AND created_by = scope_actor()
  AND (can_edit_agent(agent_id) OR is_creating_agent(agent_id))
);

-- Roles are names that everyone in the workspace sees, and `scope_roles` reads them for an agent.
CREATE POLICY visible ON "agent_role" FOR SELECT USING (workspace_id = scope_workspace());
CREATE POLICY add ON "agent_role" FOR INSERT WITH CHECK (
  workspace_id = scope_workspace() AND (can_edit_agent(agent_id) OR is_creating_agent(agent_id))
);
CREATE POLICY remove ON "agent_role" FOR DELETE
  USING (workspace_id = scope_workspace() AND can_edit_agent(agent_id));

-- Shared: everyone who can use the agent. Only me: its person while they can use the agent, and an
-- agent that works in an Only me thread of that person. It sees its own threads with them, and
-- those it opened for them with another public agent it can use, to hand work over. It sees no
-- other thread of that person, also none they can no longer open themselves. A public agent never
-- sees a thread with Ask or with a private agent, which holds the access of a person.
DROP POLICY visible ON "conversation";
CREATE POLICY visible ON "conversation" USING (
  workspace_id = scope_workspace() AND CASE
    WHEN private_to IS NULL THEN can_use_agent(agent_id)
    WHEN scope_agent() IS NULL THEN private_to = scope_user() AND (agent_id IS NULL OR can_use_agent(agent_id))
    ELSE private_to = scope_private_to() AND agent_kind = 'public'
      AND (agent_id = scope_agent() OR (started_by = scope_agent() AND can_use_agent(agent_id)))
  END
);

-- A job names a run and its thread. The worker asks this who reads in that thread, and then works
-- with exactly that access. It tells nothing of what the thread says.
CREATE FUNCTION thread_reader(thread uuid)
  RETURNS TABLE ("agentId" uuid, "agentKind" text, "privateTo" uuid)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
  BEGIN ATOMIC
    SELECT c.agent_id, c.agent_kind::text, c.private_to FROM public."conversation" c
    WHERE c.workspace_id = public.scope_workspace() AND c.id = thread;
  END;
REVOKE EXECUTE ON FUNCTION thread_reader(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION thread_reader(uuid) TO company_app;

-- Several people write in a shared thread, so what a person says names them. So far every thread
-- had one person.
UPDATE "event" e SET "content" = e."content" || jsonb_build_object('by', c."private_to")
FROM "conversation" c
WHERE c."workspace_id" = e."workspace_id" AND c."id" = e."conversation_id"
  AND e."kind" IN ('question', 'message', 'continued');

-- A job named the person to work as. Now it names the thread, which decides that.
UPDATE pgboss.job j SET data = (j.data - 'userId') || jsonb_build_object('conversationId', r."conversation_id")
FROM "run" r
WHERE j.name = 'ask' AND r."workspace_id" = (j.data->>'workspaceId')::uuid AND r."id" = (j.data->>'runId')::uuid;
