-- AlterTable
ALTER TABLE "routine" ADD COLUMN     "paused_by" UUID;

-- Everything below is maintained by hand. Prisma does not model it.

ALTER TABLE "routine"
  ADD CONSTRAINT "routine_workspace_id_paused_by_fkey" FOREIGN KEY ("workspace_id", "paused_by") REFERENCES "actor"("workspace_id", "id") ON DELETE NO ACTION ON UPDATE NO ACTION DEFERRABLE INITIALLY DEFERRED,
  -- Either a person paused it or Runhall did.
  ADD CONSTRAINT "routine_paused_by" CHECK ("paused_by" IS NULL OR ("state" = 'paused' AND "paused_because" IS NULL));
GRANT UPDATE ("paused_by") ON "routine" TO company_app;

-- A missed time stays news however many runs follow. Without this, the lists read all of them to find it.
CREATE INDEX "routine_run_missed" ON "routine_run"("workspace_id", "routine_id", "ended_at" DESC, "id")
  WHERE "outcome"->>'kind' = 'missed';
