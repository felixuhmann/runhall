-- DropIndex
DROP INDEX "routine_run_workspace_id_routine_id_due_at_idx";

-- In the order in which every list reads them, so that the newest ones are found without the others.
CREATE INDEX "routine_run_workspace_id_routine_id_due_at_id_idx" ON "routine_run"("workspace_id", "routine_id", "due_at" DESC, "id");
