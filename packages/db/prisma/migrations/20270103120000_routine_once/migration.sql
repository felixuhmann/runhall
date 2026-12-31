-- DropIndex
DROP INDEX "routine_run_workspace_id_conversation_id_key";

-- AlterTable
ALTER TABLE "routine" ADD COLUMN     "answers_in" UUID,
ADD COLUMN     "runs_left" INTEGER;

-- AlterTable
ALTER TABLE "run" ADD COLUMN     "routine_run_id" UUID,
ADD COLUMN     "work_position" INTEGER;

-- CreateIndex
CREATE INDEX "routine_answers_in_workspace_id_idx" ON "routine"("answers_in", "workspace_id");

-- CreateIndex
CREATE INDEX "routine_run_conversation_id_workspace_id_idx" ON "routine_run"("conversation_id", "workspace_id");

-- AddForeignKey
ALTER TABLE "routine" ADD CONSTRAINT "routine_workspace_id_answers_in_fkey" FOREIGN KEY ("workspace_id", "answers_in") REFERENCES "conversation"("workspace_id", "id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- Everything below is maintained by hand. Prisma does not model it.

ALTER TABLE "routine"
  ADD CONSTRAINT "routine_runs_left" CHECK ("runs_left" >= 0),
  ADD CONSTRAINT "routine_on_has_runs" CHECK ("state" <> 'on' OR "runs_left" IS DISTINCT FROM 0);

GRANT UPDATE ("runs_left") ON "routine" TO company_app;

-- As before, by the start that a run belongs to, because one thread can have several.
CREATE OR REPLACE FUNCTION routine_open(routine uuid) RETURNS TABLE ("id" uuid, "conversationId" uuid, "isWorking" boolean)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
  BEGIN ATOMIC
    SELECT s.id, s.conversation_id, bool_or(held.works) FROM (
      SELECT r.routine_run_id, r.status <> 'paused' AND NOT (r.status = 'queued' AND r.job_id IS NULL)
      FROM public."run" r
      WHERE r.workspace_id = public.scope_workspace() AND r.status IN ('queued', 'running', 'paused')
      UNION ALL
      SELECT r.routine_run_id, false FROM public."request" q
      JOIN public."run" r ON r.workspace_id = q.workspace_id AND r.id = q.run_id
      WHERE q.workspace_id = public.scope_workspace() AND q.state = 'open'
      UNION ALL
      SELECT r.routine_run_id, t.state <> 'waiting' AND NOT EXISTS (
        SELECT 1 FROM public."run" away WHERE away.workspace_id = t.workspace_id
          AND away.conversation_id = t.conversation_id AND away.status = 'queued' AND away.job_id IS NULL
      )
      FROM public."task" t
      JOIN public."run" r ON r.workspace_id = t.workspace_id AND r.id = t.caller_run_id
      WHERE t.workspace_id = public.scope_workspace() AND t.reported_at IS NULL
    ) held(start, works)
    JOIN public."routine_run" s ON s.workspace_id = public.scope_workspace() AND s.id = held.start
    WHERE s.routine_id = routine AND s.outcome IS NULL
    GROUP BY s.id, s.conversation_id ORDER BY s.conversation_id, s.id;
  END;

-- As before, with the start of a routine that the paused work belongs to. A task has that of the run at
-- the top which handed it over.
DROP FUNCTION waits_for_person();
CREATE FUNCTION waits_for_person()
  RETURNS TABLE (thread uuid, request uuid, agent uuid, reason jsonb, since timestamptz, snoozed_until timestamptz, routine_run uuid)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
  BEGIN ATOMIC
    SELECT top.id, work.request, work.agent, work.reason, work.since, top.snoozed_until, work.routine_run FROM (
      SELECT shown.conversation_id, q.id, q.agent_id, NULL::jsonb, q.created_at, NULL::uuid FROM public."request" q
      JOIN public."request_thread" shown
        ON shown.workspace_id = q.workspace_id AND shown.request_id = q.id AND shown.is_origin
      WHERE q.workspace_id = public.scope_workspace() AND q.state = 'open'
      UNION ALL
      SELECT coalesce(origin.id, r.conversation_id), NULL, own.agent_id, r.reason, r.paused_at,
        CASE WHEN origin.id IS NULL THEN r.routine_run_id ELSE (
          SELECT caller.routine_run_id FROM public."event" e
          JOIN public."run" caller ON caller.workspace_id = e.workspace_id AND caller.id = e.run_id
          WHERE e.workspace_id = r.workspace_id AND e.conversation_id = origin.id AND e."position" = origin.step
        ) END
      FROM public."run" r
      JOIN public."conversation" own ON own.workspace_id = r.workspace_id AND own.id = r.conversation_id
      LEFT JOIN LATERAL (
        SELECT above.id, above.step FROM public.threads_above(r.conversation_id) WITH ORDINALITY above(id, step, distance)
        ORDER BY above.distance DESC LIMIT 1
      ) origin ON true
      WHERE r.workspace_id = public.scope_workspace() AND r.status = 'paused'
    ) work(thread, request, agent, reason, since, routine_run)
    JOIN public."conversation" top ON top.workspace_id = public.scope_workspace() AND top.id = work.thread;
  END;

-- DropColumn
ALTER TABLE "run" DROP COLUMN "routine_id";

-- As before, and says what works only for a routine, because that brings no thread back that someone
-- settled.
DROP FUNCTION thread_holds();
CREATE FUNCTION thread_holds() RETURNS TABLE (thread uuid, kind text, agent uuid, is_routine boolean)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
  BEGIN ATOMIC
    WITH RECURSIVE works(thread, kind, agent, is_routine) AS (
      (
        SELECT r.conversation_id, 'run', c.agent_id, r.routine_run_id IS NOT NULL
        FROM public."run" r
        JOIN public."conversation" c ON c.workspace_id = r.workspace_id AND c.id = r.conversation_id
        WHERE r.workspace_id = public.scope_workspace() AND r.status IN ('queued', 'running')
        UNION
        SELECT t.caller_conversation_id, 'task', t.agent_id, r.routine_run_id IS NOT NULL
        FROM public."task" t
        JOIN public."run" r ON r.workspace_id = t.workspace_id AND r.id = t.caller_run_id
        WHERE t.workspace_id = public.scope_workspace() AND t.reported_at IS NULL AND t.ended_at IS NOT NULL
      )
      UNION
      SELECT t.caller_conversation_id, 'task', works.agent, r.routine_run_id IS NOT NULL
      FROM works
      JOIN public."task" t ON t.workspace_id = public.scope_workspace()
        AND t.conversation_id = works.thread AND t.reported_at IS NULL
      JOIN public."run" r ON r.workspace_id = t.workspace_id AND r.id = t.caller_run_id
    )
    SELECT works.thread, works.kind, works.agent, works.is_routine FROM works
    UNION ALL
    SELECT shown.conversation_id, 'card', q.agent_id, false FROM public."request" q
    JOIN public."request_thread" shown ON shown.workspace_id = q.workspace_id AND shown.request_id = q.id
    WHERE q.workspace_id = public.scope_workspace() AND q.state = 'open';
  END;
REVOKE EXECUTE ON FUNCTION thread_holds(), waits_for_person() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION thread_holds(), waits_for_person() TO company_app;
