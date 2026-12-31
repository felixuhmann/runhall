-- AlterEnum
ALTER TYPE "routine_start" ADD VALUE 'change';

-- CreateTable
CREATE TABLE "routine_watch" (
    "workspace_id" UUID NOT NULL,
    "routine_id" UUID NOT NULL,
    "start" TEXT NOT NULL,
    "server" UUID NOT NULL,
    "seen" JSONB NOT NULL,
    "seen_at" TIMESTAMPTZ(3) NOT NULL,
    "next_at" TIMESTAMPTZ(3) NOT NULL,
    "failures" INTEGER NOT NULL DEFAULT 0,
    "problem" JSONB,

    CONSTRAINT "routine_watch_pkey" PRIMARY KEY ("workspace_id","routine_id","start")
);

-- CreateIndex
CREATE INDEX "routine_watch_next_at_idx" ON "routine_watch"("next_at");

-- AddForeignKey
ALTER TABLE "routine_watch" ADD CONSTRAINT "routine_watch_workspace_id_routine_id_fkey" FOREIGN KEY ("workspace_id", "routine_id") REFERENCES "routine"("workspace_id", "id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- CreateTable
CREATE TABLE "routine_write" (
    "workspace_id" UUID NOT NULL,
    "identity" TEXT NOT NULL,
    "is_made" BOOLEAN NOT NULL,
    "at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "routine_write_pkey" PRIMARY KEY ("workspace_id","identity","is_made")
);

-- CreateIndex
CREATE INDEX "routine_write_at_idx" ON "routine_write"("at");

-- AddForeignKey
ALTER TABLE "routine_write" ADD CONSTRAINT "routine_write_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspace"("id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- Everything below is maintained by hand. Prisma does not model it.

ALTER TABLE "routine"
  DROP CONSTRAINT "routine_only_on_has_next",
  ADD CONSTRAINT "routine_only_on_has_next" CHECK (
    CASE "state"
      WHEN 'on' THEN "next_at" IS NOT NULL OR "when" @> '[{"on": "event"}]' OR "when" @> '[{"on": "change"}]'
      ELSE "next_at" IS NULL
    END
  );

GRANT SELECT, INSERT, DELETE, UPDATE ("seen", "seen_at", "next_at", "failures", "problem")
  ON "routine_watch" TO company_app;
ALTER TABLE "routine_watch" ENABLE ROW LEVEL SECURITY;
CREATE POLICY visible ON "routine_watch" USING (
  workspace_id = scope_workspace() AND EXISTS (
    SELECT 1 FROM "routine" r WHERE r.workspace_id = routine_watch.workspace_id AND r.id = routine_watch.routine_id
  )
);

-- A run in a private thread writes what a routine for everyone sees too, so all here know of each other's
-- writes. That is only a hash and when it was.
GRANT SELECT, INSERT, UPDATE ("at") ON "routine_write" TO company_app;
ALTER TABLE "routine_write" ENABLE ROW LEVEL SECURITY;
CREATE POLICY everyone ON "routine_write" USING (workspace_id = scope_workspace());

-- The worker looks for all workspaces, and gets only where to look: for each server that it does not ask
-- already, the look that waits longest.
CREATE FUNCTION due_looks(at timestamptz, busy uuid[])
  RETURNS TABLE ("workspaceId" uuid, "routineId" uuid, "start" text, "server" uuid)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
  BEGIN ATOMIC
    SELECT due.workspace_id, due.routine_id, due.start, due.server FROM (
      SELECT DISTINCT ON (w.server) w.* FROM public."routine_watch" w
      JOIN public."routine" r ON r.workspace_id = w.workspace_id AND r.id = w.routine_id
      WHERE w.next_at <= at AND r.state = 'on' AND w.server <> ALL (busy)
      ORDER BY w.server, w.next_at
    ) due ORDER BY due.next_at;
  END;

-- What nobody looks for any more. A routine that is paused for longer hears of its own work again.
CREATE FUNCTION purge_routine_writes() RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = ''
  BEGIN ATOMIC
    DELETE FROM public."routine_write" WHERE "at" < now() - interval '30 days';
  END;
REVOKE ALL ON FUNCTION due_looks(timestamptz, uuid[]), purge_routine_writes() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION due_looks(timestamptz, uuid[]), purge_routine_writes() TO company_app;
