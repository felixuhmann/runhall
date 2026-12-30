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

-- The routine that a request belongs to. The agent of a task below it cannot always see that routine.
CREATE FUNCTION routine_of(request uuid) RETURNS uuid
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
  BEGIN ATOMIC
    SELECT r.routine_id FROM public."routine_run" r
    WHERE r.workspace_id = public.scope_workspace() AND r.id = request;
  END;

REVOKE ALL ON FUNCTION due_routines(timestamptz), routine_reader(uuid), routine_of(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION due_routines(timestamptz), routine_reader(uuid), routine_of(uuid) TO company_app;
