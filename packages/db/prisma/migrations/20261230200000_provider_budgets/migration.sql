-- A provider has a budget instead of the workspace. Nothing carries over: no budget, no usage and no
-- reason of a pause. Make a database from before anew.
DROP TABLE "budget";
DROP TABLE "model_usage";

ALTER TABLE "model_connection"
  ADD COLUMN "budget_unit" "budget_unit",
  ADD COLUMN "budget_amount" DOUBLE PRECISION;

CREATE TABLE "model_usage" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "workspace_id" UUID NOT NULL,
    "day" DATE NOT NULL,
    "person_id" UUID NOT NULL,
    "agent_id" UUID,
    "connection_id" UUID NOT NULL,
    "connection_name" TEXT NOT NULL,
    "model" TEXT NOT NULL,
    "cost" DOUBLE PRECISION NOT NULL,
    "tokens_in" DOUBLE PRECISION NOT NULL,
    "tokens_out" DOUBLE PRECISION NOT NULL,
    "tokens_without_price" DOUBLE PRECISION NOT NULL,

    CONSTRAINT "model_usage_pkey" PRIMARY KEY ("id")
);

ALTER TABLE "model_usage" ADD CONSTRAINT "model_usage_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;
-- Deferrable, like every key to an actor, because a workspace is deleted in one statement.
ALTER TABLE "model_usage" ADD CONSTRAINT "model_usage_workspace_id_person_id_fkey" FOREIGN KEY ("workspace_id", "person_id") REFERENCES "actor"("workspace_id", "id") ON DELETE NO ACTION ON UPDATE NO ACTION DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE "model_usage" ADD CONSTRAINT "model_usage_workspace_id_agent_id_fkey" FOREIGN KEY ("workspace_id", "agent_id") REFERENCES "actor"("workspace_id", "id") ON DELETE NO ACTION ON UPDATE NO ACTION DEFERRABLE INITIALLY DEFERRED;

-- Everything below is maintained by hand. Prisma does not model it.

ALTER TABLE "model_connection" ADD CONSTRAINT "model_connection_budget"
  CHECK (("budget_unit" IS NULL) = ("budget_amount" IS NULL));
GRANT UPDATE ("budget_unit", "budget_amount") ON "model_connection" TO company_app;

-- Begins with the day, so a week or a month of a workspace is one range of it.
CREATE UNIQUE INDEX "model_usage_of" ON "model_usage"
  ("workspace_id", "day", "person_id", "agent_id", "connection_id", "model") NULLS NOT DISTINCT;

GRANT SELECT, INSERT, UPDATE ("connection_name", "cost", "tokens_in", "tokens_out", "tokens_without_price")
  ON "model_usage" TO company_app;
ALTER TABLE "model_usage" ENABLE ROW LEVEL SECURITY;
-- The owner and admins see all of it, and each person what counts for them. A public agent works as
-- itself and adds to its own rows. `manages_servers` asks for an owner or admin, once for each query.
CREATE POLICY own ON "model_usage" USING (workspace_id = scope_workspace() AND (
  person_id = scope_user() OR agent_id = scope_agent() OR (SELECT manages_servers())
));

-- Why work waits is now a value of its own, because a used up budget names its provider.
DROP FUNCTION waits_for_person();
DROP FUNCTION end_draft_attempt(uuid, uuid, uuid);
ALTER TABLE "run" ALTER COLUMN "reason" TYPE JSONB USING to_jsonb("reason");
ALTER TABLE "task" ALTER COLUMN "waiting_for" TYPE JSONB USING to_jsonb("waiting_for");
ALTER TABLE "recording" ALTER COLUMN "problem" TYPE JSONB USING to_jsonb("problem");
DROP TYPE "draft_problem";

-- As before, with the new kind of reason.
CREATE FUNCTION waits_for_person()
  RETURNS TABLE (thread uuid, request uuid, agent uuid, reason jsonb, since timestamptz, snoozed_until timestamptz)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
  BEGIN ATOMIC
    SELECT top.id, work.request, work.agent, work.reason, work.since, top.snoozed_until FROM (
      SELECT shown.conversation_id, q.id, q.agent_id, NULL::jsonb, q.created_at FROM public."request" q
      JOIN public."request_thread" shown
        ON shown.workspace_id = q.workspace_id AND shown.request_id = q.id AND shown.is_origin
      WHERE q.workspace_id = public.scope_workspace() AND q.state = 'open'
      UNION ALL
      SELECT coalesce((
          SELECT above.id FROM public.threads_above(r.conversation_id) WITH ORDINALITY above(id, step, distance)
          ORDER BY above.distance DESC LIMIT 1
        ), r.conversation_id), NULL, own.agent_id, r.reason, r.paused_at
      FROM public."run" r
      JOIN public."conversation" own ON own.workspace_id = r.workspace_id AND own.id = r.conversation_id
      WHERE r.workspace_id = public.scope_workspace() AND r.status = 'paused'
    ) work(thread, request, agent, reason, since)
    JOIN public."conversation" top ON top.workspace_id = public.scope_workspace() AND top.id = work.thread;
  END;
REVOKE EXECUTE ON FUNCTION waits_for_person() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION waits_for_person() TO company_app;

CREATE FUNCTION end_draft_attempt(workspace uuid, recording uuid, attempt uuid) RETURNS void
  LANGUAGE sql SECURITY DEFINER SET search_path = ''
  BEGIN ATOMIC
    UPDATE public."recording" r SET drafting = NULL, problem = '"model_failed"'
    WHERE r.workspace_id = end_draft_attempt.workspace AND r.id = end_draft_attempt.recording
      AND r.drafting = end_draft_attempt.attempt;
  END;
REVOKE EXECUTE ON FUNCTION end_draft_attempt(uuid, uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION end_draft_attempt(uuid, uuid, uuid) TO company_app;
