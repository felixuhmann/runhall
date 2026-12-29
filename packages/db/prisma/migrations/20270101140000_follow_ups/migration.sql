-- AlterTable
ALTER TABLE "issue" ADD COLUMN     "deal_id" UUID;

-- CreateIndex
CREATE INDEX "issue_workspace_id_deal_id_idx" ON "issue"("workspace_id", "deal_id");

-- An issue outlives its deal.
ALTER TABLE "issue" ADD CONSTRAINT "issue_workspace_id_deal_id_fkey" FOREIGN KEY ("workspace_id", "deal_id") REFERENCES "deal"("workspace_id", "id") ON DELETE SET NULL ("deal_id") ON UPDATE NO ACTION;

-- Everything below is maintained by hand. Prisma does not model it.

GRANT UPDATE ("deal_id") ON "issue" TO company_app;

-- A view that someone saved before filters by no deal.
UPDATE "saved_view" SET "settings" = "settings" || '{"deal": []}';
