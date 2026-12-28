-- CreateEnum
CREATE TYPE "project_kind" AS ENUM ('project', 'objective');

-- CreateEnum
CREATE TYPE "work_health" AS ENUM ('on_track', 'at_risk', 'off_track');

-- AlterTable
ALTER TABLE "project" ADD COLUMN     "kind" "project_kind" NOT NULL;

-- CreateTable
CREATE TABLE "objective_project" (
    "workspace_id" UUID NOT NULL,
    "objective_id" UUID NOT NULL,
    "project_id" UUID NOT NULL,

    CONSTRAINT "objective_project_pkey" PRIMARY KEY ("workspace_id","objective_id","project_id")
);

-- CreateTable
CREATE TABLE "work_update" (
    "workspace_id" UUID NOT NULL,
    "project_id" UUID NOT NULL,
    "id" UUID NOT NULL,
    "health" "work_health" NOT NULL,
    "body" TEXT NOT NULL,
    "author_id" UUID NOT NULL,
    "run_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT clock_timestamp(),

    CONSTRAINT "work_update_pkey" PRIMARY KEY ("workspace_id","project_id","id")
);

-- CreateIndex
CREATE INDEX "objective_project_workspace_id_project_id_idx" ON "objective_project"("workspace_id", "project_id");

-- CreateIndex
CREATE INDEX "work_update_workspace_id_project_id_created_at_id_idx" ON "work_update"("workspace_id", "project_id", "created_at", "id");

-- CreateIndex
CREATE INDEX "work_update_workspace_id_run_id_idx" ON "work_update"("workspace_id", "run_id");

-- AddForeignKey
ALTER TABLE "objective_project" ADD CONSTRAINT "objective_project_workspace_id_objective_id_fkey" FOREIGN KEY ("workspace_id", "objective_id") REFERENCES "project"("workspace_id", "id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "objective_project" ADD CONSTRAINT "objective_project_workspace_id_project_id_fkey" FOREIGN KEY ("workspace_id", "project_id") REFERENCES "project"("workspace_id", "id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "work_update" ADD CONSTRAINT "work_update_workspace_id_project_id_fkey" FOREIGN KEY ("workspace_id", "project_id") REFERENCES "project"("workspace_id", "id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "work_update" ADD CONSTRAINT "work_update_workspace_id_author_id_fkey" FOREIGN KEY ("workspace_id", "author_id") REFERENCES "actor"("workspace_id", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- What an agent posted outlives the thread in which it did.
ALTER TABLE "work_update" ADD CONSTRAINT "work_update_workspace_id_run_id_fkey" FOREIGN KEY ("workspace_id", "run_id") REFERENCES "run"("workspace_id", "id") ON DELETE SET NULL ("run_id") ON UPDATE NO ACTION;

-- Everything below is maintained by hand. Prisma does not model it.

-- A workspace goes in one statement.
ALTER TABLE "work_update" ALTER CONSTRAINT "work_update_workspace_id_author_id_fkey" DEFERRABLE INITIALLY DEFERRED;

GRANT SELECT, INSERT, DELETE ON "objective_project" TO company_app;
GRANT SELECT, INSERT ON "work_update" TO company_app;

ALTER TABLE "objective_project" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "work_update" ENABLE ROW LEVEL SECURITY;

CREATE POLICY visible ON "objective_project" USING (
  workspace_id = scope_workspace()
  AND EXISTS (
    SELECT 1 FROM "project" p
    WHERE p.workspace_id = "objective_project".workspace_id AND p.id = objective_id AND p.kind = 'objective'
  )
  AND EXISTS (
    SELECT 1 FROM "project" p
    WHERE p.workspace_id = "objective_project".workspace_id AND p.id = project_id AND p.kind = 'project'
  )
);
CREATE POLICY visible ON "work_update" USING (
  workspace_id = scope_workspace()
  AND EXISTS (SELECT 1 FROM "project" p WHERE p.workspace_id = "work_update".workspace_id AND p.id = project_id)
);
CREATE POLICY own ON "work_update" AS RESTRICTIVE FOR INSERT WITH CHECK (author_id = scope_actor());

-- An objective has a home, and no milestones or other links.
DROP POLICY visible ON "milestone";
CREATE POLICY visible ON "milestone" USING (
  workspace_id = scope_workspace()
  AND EXISTS (
    SELECT 1 FROM "project" p
    WHERE p.workspace_id = "milestone".workspace_id AND p.id = project_id AND p.kind = 'project'
  )
);
DROP POLICY visible ON "project_link";
CREATE POLICY visible ON "project_link" USING (
  workspace_id = scope_workspace()
  AND EXISTS (
    SELECT 1 FROM "project" p
    WHERE p.workspace_id = "project_link".workspace_id AND p.id = project_id AND (is_home OR p.kind = 'project')
  )
  AND (page_id IS NULL OR EXISTS (
    SELECT 1 FROM "page" p
    WHERE p.workspace_id = "project_link".workspace_id AND p.id = page_id AND p.trashed_at IS NULL
  ))
);
