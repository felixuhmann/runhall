-- CreateEnum
CREATE TYPE "routine_state" AS ENUM ('on', 'paused', 'finished');

-- CreateEnum
CREATE TYPE "routine_start" AS ENUM ('time', 'hand');

-- AlterTable
ALTER TABLE "installation" ADD COLUMN     "clock_at" TIMESTAMPTZ(3);

-- In steps, because PostgreSQL adds no column with a default while `news_done` takes a whole row.
ALTER TABLE "conversation" ADD COLUMN "is_quiet" BOOLEAN;
UPDATE "conversation" SET "is_quiet" = false;
ALTER TABLE "conversation" ALTER COLUMN "is_quiet" SET DEFAULT false, ALTER COLUMN "is_quiet" SET NOT NULL;

-- AlterTable
ALTER TABLE "run" ADD COLUMN     "routine_id" UUID;

-- CreateTable
CREATE TABLE "routine" (
    "workspace_id" UUID NOT NULL,
    "id" UUID NOT NULL,
    "agent_id" UUID NOT NULL,
    "agent_kind" "agent_kind" NOT NULL,
    "private_to" UUID,
    "owner_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "instruction" TEXT NOT NULL,
    "when" JSONB NOT NULL,
    "state" "routine_state" NOT NULL DEFAULT 'on',
    "next_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "routine_pkey" PRIMARY KEY ("workspace_id","id")
);

-- CreateTable
CREATE TABLE "routine_run" (
    "workspace_id" UUID NOT NULL,
    "id" UUID NOT NULL,
    "routine_id" UUID NOT NULL,
    "conversation_id" UUID NOT NULL,
    "due_at" TIMESTAMPTZ(3) NOT NULL,
    "started_by" "routine_start" NOT NULL,

    CONSTRAINT "routine_run_pkey" PRIMARY KEY ("workspace_id","id")
);

-- CreateIndex
CREATE INDEX "routine_agent_id_workspace_id_idx" ON "routine"("agent_id", "workspace_id");

-- CreateIndex
CREATE INDEX "routine_next_at_idx" ON "routine"("next_at");

-- CreateIndex
CREATE UNIQUE INDEX "routine_run_workspace_id_routine_id_due_at_key" ON "routine_run"("workspace_id", "routine_id", "due_at");

-- CreateIndex
CREATE UNIQUE INDEX "routine_run_workspace_id_conversation_id_key" ON "routine_run"("workspace_id", "conversation_id");

-- AddForeignKey
ALTER TABLE "routine" ADD CONSTRAINT "routine_workspace_id_agent_id_agent_kind_fkey" FOREIGN KEY ("workspace_id", "agent_id", "agent_kind") REFERENCES "agent"("workspace_id", "id", "kind") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "routine" ADD CONSTRAINT "routine_workspace_id_private_to_fkey" FOREIGN KEY ("workspace_id", "private_to") REFERENCES "membership"("workspace_id", "user_id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "routine_run" ADD CONSTRAINT "routine_run_workspace_id_routine_id_fkey" FOREIGN KEY ("workspace_id", "routine_id") REFERENCES "routine"("workspace_id", "id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "routine_run" ADD CONSTRAINT "routine_run_workspace_id_conversation_id_fkey" FOREIGN KEY ("workspace_id", "conversation_id") REFERENCES "conversation"("workspace_id", "id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- Everything below is maintained by hand. Prisma does not model it.

ALTER TABLE "routine" ADD CONSTRAINT "routine_workspace_id_owner_id_fkey" FOREIGN KEY ("workspace_id", "owner_id") REFERENCES "actor"("workspace_id", "id") ON DELETE NO ACTION ON UPDATE NO ACTION DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE "routine"
  ADD CONSTRAINT "routine_shared_is_public" CHECK ("private_to" IS NOT NULL OR "agent_kind" = 'public'),
  ADD CONSTRAINT "routine_only_on_has_next" CHECK (("state" = 'on') = ("next_at" IS NOT NULL));

GRANT UPDATE ("clock_at") ON "installation" TO company_app;
GRANT UPDATE ("is_quiet") ON "conversation" TO company_app;
GRANT SELECT, INSERT, DELETE, UPDATE ("private_to", "owner_id", "name", "instruction", "when", "state", "next_at")
  ON "routine" TO company_app;
GRANT SELECT, INSERT ON "routine_run" TO company_app;

-- As for the threads that its runs open.
ALTER TABLE "routine" ENABLE ROW LEVEL SECURITY;
CREATE POLICY visible ON "routine" USING (
  workspace_id = scope_workspace() AND CASE
    WHEN private_to IS NULL THEN agent_id = scope_agent() OR agent_id IN (SELECT usable_agents())
    WHEN scope_agent() IS NULL THEN private_to = scope_user() AND agent_id IN (SELECT usable_agents())
    ELSE private_to = scope_private_to() AND agent_kind = 'public' AND agent_id = scope_agent()
  END
);

-- A routine can become shared after a run whose thread stays private.
ALTER TABLE "routine_run" ENABLE ROW LEVEL SECURITY;
CREATE POLICY visible ON "routine_run" USING (
  workspace_id = scope_workspace()
  AND EXISTS (SELECT 1 FROM "routine" r WHERE r.workspace_id = routine_run.workspace_id AND r.id = routine_run.routine_id)
  AND EXISTS (SELECT 1 FROM "conversation" c WHERE c.workspace_id = routine_run.workspace_id AND c.id = routine_run.conversation_id)
);

-- The clock works for all workspaces, and gets only where to look.
CREATE FUNCTION due_routines(at timestamptz) RETURNS TABLE ("workspaceId" uuid, "id" uuid)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
  BEGIN ATOMIC
    SELECT r.workspace_id, r.id FROM public."routine" r WHERE r.next_at <= at ORDER BY r.next_at, r.id;
  END;

-- With whose access it runs, as `thread_reader` says for a thread.
CREATE FUNCTION routine_reader(routine uuid)
  RETURNS TABLE ("agentId" uuid, "agentKind" text, "privateTo" uuid)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
  BEGIN ATOMIC
    SELECT r.agent_id, r.agent_kind::text, r.private_to FROM public."routine" r
    WHERE r.workspace_id = public.scope_workspace() AND r.id = routine;
  END;

-- Whether a routine ran for this time, and the threads in which its runs work now, with their tasks.
-- The runs that it had for one person count for both, also when it is for everyone since.
CREATE FUNCTION routine_ran(routine uuid, due timestamptz) RETURNS boolean
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
  BEGIN ATOMIC
    SELECT EXISTS (
      SELECT 1 FROM public."routine_run" s
      WHERE s.workspace_id = public.scope_workspace() AND s.routine_id = routine AND s.due_at = due
    );
  END;
CREATE FUNCTION routine_work(routine uuid) RETURNS TABLE ("conversationId" uuid)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
  BEGIN ATOMIC
    SELECT s.conversation_id FROM (
      SELECT r.conversation_id FROM public."run" r
      WHERE r.workspace_id = public.scope_workspace() AND r.routine_id = routine
        AND r.status IN ('queued', 'running')
      UNION
      SELECT t.caller_conversation_id FROM public."task" t
      JOIN public."run" r ON r.workspace_id = t.workspace_id AND r.id = t.caller_run_id
      WHERE t.workspace_id = public.scope_workspace() AND r.routine_id = routine
        AND t.reported_at IS NULL AND t.state <> 'waiting'
    ) works(thread)
    JOIN public."routine_run" s ON s.workspace_id = public.scope_workspace()
      AND s.conversation_id = works.thread AND s.routine_id = routine
    ORDER BY s.conversation_id;
  END;

-- As before, and work that waits below a run of a routine brings the thread of that run into the lists.
CREATE OR REPLACE FUNCTION wake_above(target uuid) RETURNS void
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE upper_thread uuid;
BEGIN
  FOR upper_thread IN SELECT above.id FROM public.threads_above(target) above LOOP
    UPDATE public."conversation" c SET news_until = public.news_done(c),
      active_at = date_trunc('milliseconds', clock_timestamp()),
      put_aside_at = NULL, put_aside_by = NULL, snoozed_until = NULL, is_quiet = false,
      revision = revision + 1
    WHERE workspace_id = public.scope_workspace() AND id = upper_thread;
  END LOOP;
END $$;

REVOKE ALL ON FUNCTION due_routines(timestamptz), routine_reader(uuid), routine_ran(uuid, timestamptz), routine_work(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION due_routines(timestamptz), routine_reader(uuid), routine_ran(uuid, timestamptz), routine_work(uuid) TO company_app;
