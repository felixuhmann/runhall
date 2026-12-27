ALTER TABLE "user" ADD COLUMN "time_zone" TEXT;

ALTER TABLE "conversation"
  ADD COLUMN "title" TEXT,
  ADD COLUMN "put_aside_at" TIMESTAMPTZ(3),
  ADD COLUMN "put_aside_by" UUID,
  ADD COLUMN "snoozed_until" TIMESTAMPTZ(3),
  ADD COLUMN "active_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  ADD COLUMN "revision" INTEGER NOT NULL DEFAULT 1,
  ADD CONSTRAINT "conversation_put_aside_by_someone" CHECK (("put_aside_at" IS NULL) = ("put_aside_by" IS NULL)),
  ADD CONSTRAINT "conversation_snoozed_is_put_aside" CHECK ("snoozed_until" IS NULL OR "put_aside_at" IS NOT NULL);
ALTER TABLE "conversation" ADD CONSTRAINT "conversation_workspace_id_put_aside_by_fkey" FOREIGN KEY ("workspace_id", "put_aside_by") REFERENCES "actor"("workspace_id", "id") ON DELETE NO ACTION ON UPDATE NO ACTION DEFERRABLE INITIALLY DEFERRED;

DROP INDEX "conversation_workspace_id_private_to_idx";
DROP INDEX "conversation_workspace_id_agent_id_idx";
CREATE INDEX "conversation_private_to_workspace_id_idx" ON "conversation"("private_to", "workspace_id");
CREATE INDEX "conversation_agent_id_workspace_id_idx" ON "conversation"("agent_id", "workspace_id");

CREATE TABLE "thread_owner" (
    "workspace_id" UUID NOT NULL,
    "conversation_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,

    CONSTRAINT "thread_owner_pkey" PRIMARY KEY ("workspace_id","conversation_id","user_id")
);
CREATE INDEX "thread_owner_workspace_id_user_id_idx" ON "thread_owner"("workspace_id", "user_id");
ALTER TABLE "thread_owner" ADD CONSTRAINT "thread_owner_workspace_id_conversation_id_fkey" FOREIGN KEY ("workspace_id", "conversation_id") REFERENCES "conversation"("workspace_id", "id") ON DELETE CASCADE ON UPDATE NO ACTION;
ALTER TABLE "thread_owner" ADD CONSTRAINT "thread_owner_workspace_id_user_id_fkey" FOREIGN KEY ("workspace_id", "user_id") REFERENCES "membership"("workspace_id", "user_id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- Everything below is maintained by hand. Prisma does not model it.

-- Quiet time so far counts, and whoever started a shared thread owns it if they are still here.
UPDATE "conversation" c SET "active_at" = last."at"
FROM (
  SELECT "workspace_id", "conversation_id", max("created_at") AS "at" FROM "event" GROUP BY 1, 2
) last
WHERE last."workspace_id" = c."workspace_id" AND last."conversation_id" = c."id";
INSERT INTO "thread_owner" ("workspace_id", "conversation_id", "user_id")
SELECT c."workspace_id", c."id", m."user_id" FROM "conversation" c
JOIN "membership" m ON m."workspace_id" = c."workspace_id" AND m."user_id" = c."started_by"
WHERE c."private_to" IS NULL;

GRANT UPDATE ("title", "put_aside_at", "put_aside_by", "snoozed_until", "active_at", "revision") ON "conversation" TO company_app;
GRANT SELECT, INSERT, DELETE ON "thread_owner" TO company_app;
ALTER TABLE "thread_owner" ENABLE ROW LEVEL SECURITY;
-- Whoever can open the thread sees and changes who owns it.
CREATE POLICY visible ON "thread_owner" USING (
  workspace_id = scope_workspace() AND EXISTS (
    SELECT 1 FROM "conversation" c
    WHERE c.workspace_id = "thread_owner".workspace_id AND c.id = "thread_owner".conversation_id
  )
);

-- The lists look for all threads where a person has to decide something.
CREATE INDEX "request_open" ON "request"("workspace_id") WHERE "state" = 'open';

-- Nobody waits for someone who left. Their open cards stay for everyone else in the thread.
CREATE FUNCTION ask_everyone() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  UPDATE public."request" SET asked_id = NULL
    WHERE workspace_id = OLD.workspace_id AND asked_id = OLD.user_id AND state = 'open';
  RETURN NULL;
END $$;
REVOKE EXECUTE ON FUNCTION ask_everyone() FROM PUBLIC;
CREATE TRIGGER ask_everyone AFTER DELETE ON "membership" FOR EACH ROW EXECUTE FUNCTION ask_everyone();

-- The people who can use a public agent, and so open its shared threads. `can_use_agent` answers
-- the same for whoever acts, and a test compares the two.
CREATE FUNCTION agent_people(target uuid) RETURNS SETOF uuid LANGUAGE sql STABLE
  BEGIN ATOMIC
    SELECT m.user_id FROM "membership" m
    JOIN "workspace" w ON w.id = m.workspace_id
    WHERE m.workspace_id = scope_workspace() AND (
      w.owner_id = m.user_id
      OR EXISTS (
        SELECT 1 FROM "read_role_member" h
        JOIN "read_role" r ON r.workspace_id = h.workspace_id AND r.id = h.role_id
        WHERE h.workspace_id = m.workspace_id AND h.user_id = m.user_id AND r.unrestricted
      )
      OR NOT EXISTS (
        SELECT 1 FROM "agent_role" a
        WHERE a.workspace_id = m.workspace_id AND a.agent_id = target AND a.grants = 'reads'
          AND NOT EXISTS (
            SELECT 1 FROM "read_role_member" h
            WHERE h.workspace_id = m.workspace_id AND h.user_id = m.user_id AND h.role_id = a.role_id
          )
      )
    );
  END;

-- Who is responsible for a thread right now, at least one person. In a shared thread those are its
-- owners who can still open it. Without any, it is whoever made the agent if they can, and
-- otherwise the owner of the workspace. So nothing has to be passed on when someone leaves.
CREATE FUNCTION thread_owners(thread uuid) RETURNS SETOF uuid LANGUAGE sql STABLE
  BEGIN ATOMIC
    WITH able AS (
      SELECT p.user_id FROM "conversation" c, agent_people(c.agent_id) AS p(user_id)
      WHERE c.workspace_id = scope_workspace() AND c.id = thread AND c.private_to IS NULL
    ), chosen AS (
      SELECT o.user_id FROM "thread_owner" o JOIN able ON able.user_id = o.user_id
      WHERE o.workspace_id = scope_workspace() AND o.conversation_id = thread
    )
    SELECT user_id FROM chosen
    UNION ALL
    SELECT CASE
      WHEN c.private_to IS NOT NULL THEN c.private_to
      WHEN a.created_by IN (SELECT user_id FROM able) THEN a.created_by
      ELSE w.owner_id
    END
    FROM "conversation" c
    JOIN "workspace" w ON w.id = c.workspace_id
    LEFT JOIN "agent" a ON a.workspace_id = c.workspace_id AND a.id = c.agent_id
    WHERE c.workspace_id = scope_workspace() AND c.id = thread AND NOT EXISTS (SELECT 1 FROM chosen);
  END;

-- The policy of a thread asked `can_use_agent` again for every thread, run and event, which took
-- seconds for someone with thousands of threads. The same rule for all agents at once lets a query
-- ask only once. A private agent: whoever made it or has it from someone. A public agent: whoever
-- reads every page or holds every role it reads with, so one without a role is for everyone.
-- Another public agent counts like a person. A transaction of nobody uses nothing.
CREATE FUNCTION usable_agents() RETURNS SETOF uuid
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
  BEGIN ATOMIC
    SELECT a.id FROM public."agent" a
    WHERE a.workspace_id = public.scope_workspace() AND CASE a.kind
      WHEN 'private' THEN a.created_by = public.scope_user() OR a.id IN (
        SELECT s.agent_id FROM public."agent_share" s
        WHERE s.workspace_id = public.scope_workspace() AND s.user_id = public.scope_user()
      )
      ELSE (
        public.scope_agent() IS NOT NULL OR EXISTS (
          SELECT 1 FROM public."membership" m
          WHERE m.workspace_id = public.scope_workspace() AND m.user_id = public.scope_user()
        )
      ) AND (
        (SELECT public.is_scope_unrestricted()) OR a.id NOT IN (
          SELECT r.agent_id FROM public."agent_role" r
          WHERE r.workspace_id = public.scope_workspace() AND r.grants = 'reads'
            AND r.role_id NOT IN (SELECT public.scope_roles())
        )
      )
    END;
  END;
REVOKE EXECUTE ON FUNCTION usable_agents() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION usable_agents() TO company_app;
-- For one agent. A policy that looks at many rows uses the set.
CREATE OR REPLACE FUNCTION can_use_agent(target uuid) RETURNS boolean
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
  RETURN target IN (SELECT public.usable_agents());

ALTER POLICY visible ON "agent"
  USING (workspace_id = scope_workspace() AND (id IN (SELECT usable_agents()) OR can_edit_agent(id)));
ALTER POLICY visible ON "agent_version"
  USING (workspace_id = scope_workspace() AND (agent_id IN (SELECT usable_agents()) OR can_edit_agent(agent_id)));
-- The rule of the step before, word for word but for the set.
ALTER POLICY visible ON "conversation" USING (
  workspace_id = scope_workspace() AND CASE
    WHEN private_to IS NULL THEN agent_id = scope_agent() OR agent_id IN (SELECT usable_agents())
    WHEN scope_agent() IS NULL THEN private_to = scope_user()
      AND (agent_id IS NULL OR agent_id IN (SELECT usable_agents()))
    ELSE private_to = scope_private_to() AND agent_kind = 'public'
      AND (agent_id = scope_agent() OR (started_by = scope_agent() AND agent_id IN (SELECT usable_agents())))
  END
);
