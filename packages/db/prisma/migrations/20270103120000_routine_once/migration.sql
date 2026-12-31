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

GRANT UPDATE ("answers_in", "runs_left") ON "routine" TO company_app;

-- As before, by the start that a run belongs to, because one thread can have several.
CREATE OR REPLACE FUNCTION routine_work(routine uuid) RETURNS TABLE ("conversationId" uuid)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
  BEGIN ATOMIC
    SELECT DISTINCT s.conversation_id FROM (
      SELECT r.routine_run_id FROM public."run" r
      WHERE r.workspace_id = public.scope_workspace() AND r.status IN ('queued', 'running')
      UNION
      SELECT r.routine_run_id FROM public."task" t
      JOIN public."run" r ON r.workspace_id = t.workspace_id AND r.id = t.caller_run_id
      WHERE t.workspace_id = public.scope_workspace() AND t.reported_at IS NULL AND t.state <> 'waiting'
    ) works(start)
    JOIN public."routine_run" s ON s.workspace_id = public.scope_workspace() AND s.id = works.start
    WHERE s.routine_id = routine
    ORDER BY s.conversation_id;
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
REVOKE EXECUTE ON FUNCTION thread_holds() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION thread_holds() TO company_app;
