-- DropIndex
DROP INDEX "routine_run_workspace_id_conversation_id_key";

-- AlterTable
ALTER TABLE "routine" ADD COLUMN     "answers_in" UUID,
ADD COLUMN     "runs_left" INTEGER;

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

-- As before, and several runs of a routine can be in one thread.
CREATE OR REPLACE FUNCTION routine_work(routine uuid) RETURNS TABLE ("conversationId" uuid)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
  BEGIN ATOMIC
    SELECT works.thread FROM (
      SELECT r.conversation_id FROM public."run" r
      WHERE r.workspace_id = public.scope_workspace() AND r.routine_id = routine
        AND r.status IN ('queued', 'running')
      UNION
      SELECT t.caller_conversation_id FROM public."task" t
      JOIN public."run" r ON r.workspace_id = t.workspace_id AND r.id = t.caller_run_id
      WHERE t.workspace_id = public.scope_workspace() AND r.routine_id = routine
        AND t.reported_at IS NULL AND t.state <> 'waiting'
    ) works(thread)
    WHERE EXISTS (
      SELECT 1 FROM public."routine_run" s WHERE s.workspace_id = public.scope_workspace()
        AND s.conversation_id = works.thread AND s.routine_id = routine
    )
    ORDER BY works.thread;
  END;
