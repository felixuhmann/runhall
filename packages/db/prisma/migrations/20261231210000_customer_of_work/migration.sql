-- AlterTable
ALTER TABLE "issue" ADD COLUMN     "company_id" UUID;

-- AlterTable
ALTER TABLE "project" ADD COLUMN     "company_id" UUID;

-- CreateIndex
CREATE INDEX "issue_workspace_id_company_id_idx" ON "issue"("workspace_id", "company_id");

-- CreateIndex
CREATE INDEX "project_workspace_id_company_id_idx" ON "project"("workspace_id", "company_id");

-- Work outlives its customer.
ALTER TABLE "issue" ADD CONSTRAINT "issue_workspace_id_company_id_fkey" FOREIGN KEY ("workspace_id", "company_id") REFERENCES "company"("workspace_id", "id") ON DELETE SET NULL ("company_id") ON UPDATE NO ACTION;
ALTER TABLE "project" ADD CONSTRAINT "project_workspace_id_company_id_fkey" FOREIGN KEY ("workspace_id", "company_id") REFERENCES "company"("workspace_id", "id") ON DELETE SET NULL ("company_id") ON UPDATE NO ACTION;

-- Everything below is maintained by hand. Prisma does not model it.

ALTER TABLE "project" ADD CONSTRAINT "project_customer" CHECK ("company_id" IS NULL OR "kind" = 'project');
GRANT UPDATE ("company_id") ON "issue" TO company_app;
GRANT UPDATE ("company_id") ON "project" TO company_app;

-- A view that someone saved before filters by no customer.
UPDATE "saved_view" SET "settings" = "settings" || '{"customer": []}';
