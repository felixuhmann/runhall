CREATE TABLE "thread_read" (
    "workspace_id" UUID NOT NULL,
    "conversation_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "read_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "thread_read_pkey" PRIMARY KEY ("workspace_id","conversation_id","user_id")
);
ALTER TABLE "thread_read" ADD CONSTRAINT "thread_read_workspace_id_conversation_id_fkey" FOREIGN KEY ("workspace_id", "conversation_id") REFERENCES "conversation"("workspace_id", "id") ON DELETE CASCADE ON UPDATE NO ACTION;
ALTER TABLE "thread_read" ADD CONSTRAINT "thread_read_workspace_id_user_id_fkey" FOREIGN KEY ("workspace_id", "user_id") REFERENCES "membership"("workspace_id", "user_id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- The work began in the thread that hands over to all others in which the card shows.
ALTER TABLE "request_thread" ADD COLUMN "is_origin" BOOLEAN;
UPDATE "request_thread" shown SET "is_origin" = NOT EXISTS (
  SELECT 1 FROM "task" t
  JOIN "request_thread" above ON above."workspace_id" = t."workspace_id" AND above."conversation_id" = t."caller_conversation_id"
  WHERE t."workspace_id" = shown."workspace_id" AND t."conversation_id" = shown."conversation_id"
    AND above."request_id" = shown."request_id"
);
ALTER TABLE "request_thread" ALTER COLUMN "is_origin" SET NOT NULL;

-- Everything below is maintained by hand. Prisma does not model it.

CREATE OR REPLACE FUNCTION show_request() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  INSERT INTO public."request_thread" (workspace_id, request_id, conversation_id, step, is_origin)
    SELECT NEW.workspace_id, NEW.id, shown.id, shown.step, shown.distance = max(shown.distance) OVER ()
    FROM (
      SELECT NEW.conversation_id, NEW.step, 0
      UNION ALL SELECT * FROM public.threads_above(NEW.conversation_id) WITH ORDINALITY
    ) shown(id, step, distance);
  RETURN NULL;
END $$;

-- What is news: work that waits for a person, and results that an agent flagged.
CREATE INDEX "run_paused" ON "run"("workspace_id") WHERE "status" = 'paused';
CREATE INDEX "task_waiting" ON "task"("workspace_id") WHERE "state" = 'waiting' AND "reported_at" IS NULL;
CREATE INDEX "event_flagged" ON "event"("workspace_id", "conversation_id")
  WHERE "kind" = 'result' AND "content"->>'tool' = 'flag_result';

-- The rule of the step before, for many threads at once. Asking for each thread again who can use its
-- agent took seconds for an inbox. Each part is worked out once, whatever the database last counted.
CREATE FUNCTION owners_of(threads uuid[]) RETURNS TABLE(conversation_id uuid, user_id uuid)
  LANGUAGE sql STABLE
  BEGIN ATOMIC
    WITH thread AS MATERIALIZED (
      SELECT c.id, c.private_to, c.agent_id, a.created_by, w.owner_id FROM "conversation" c
      JOIN "workspace" w ON w.id = c.workspace_id
      LEFT JOIN "agent" a ON a.workspace_id = c.workspace_id AND a.id = c.agent_id
      WHERE c.workspace_id = scope_workspace() AND c.id = ANY (threads)
    ), able AS MATERIALIZED (
      SELECT shared.agent_id, p.user_id
      FROM (SELECT DISTINCT t.agent_id FROM thread t WHERE t.private_to IS NULL) shared,
        agent_people(shared.agent_id) AS p(user_id)
    ), chosen AS MATERIALIZED (
      -- Without the offset, this became a join that compared every thread with every owner.
      SELECT t.id, o.user_id FROM thread t CROSS JOIN LATERAL (
        SELECT here.user_id FROM "thread_owner" here
        WHERE here.workspace_id = scope_workspace() AND here.conversation_id = t.id OFFSET 0
      ) o
      WHERE t.private_to IS NULL AND (t.agent_id, o.user_id) IN (SELECT able.agent_id, able.user_id FROM able)
    )
    SELECT chosen.id, chosen.user_id FROM chosen
    UNION ALL
    SELECT t.id, CASE
      WHEN t.private_to IS NOT NULL THEN t.private_to
      WHEN (t.agent_id, t.created_by) IN (SELECT able.agent_id, able.user_id FROM able) THEN t.created_by
      ELSE t.owner_id
    END
    FROM thread t WHERE t.id NOT IN (SELECT chosen.id FROM chosen);
  END;
CREATE OR REPLACE FUNCTION thread_owners(thread uuid) RETURNS SETOF uuid LANGUAGE sql STABLE
  BEGIN ATOMIC
    SELECT o.user_id FROM owners_of(ARRAY[thread]) o;
  END;

GRANT SELECT, INSERT, UPDATE ("read_at") ON "thread_read" TO company_app;
ALTER TABLE "thread_read" ENABLE ROW LEVEL SECURITY;
-- What someone has read is only theirs.
CREATE POLICY own ON "thread_read" USING (
  workspace_id = scope_workspace() AND user_id = scope_user() AND EXISTS (
    SELECT 1 FROM "conversation" c
    WHERE c.workspace_id = "thread_read".workspace_id AND c.id = "thread_read".conversation_id
  )
);
