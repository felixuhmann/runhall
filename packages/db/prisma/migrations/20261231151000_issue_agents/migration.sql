-- AlterTable
ALTER TABLE "issue" ADD COLUMN "agent_id" UUID;

-- AlterTable
ALTER TABLE "conversation" ADD COLUMN "issue_number" INTEGER;

-- CreateIndex
CREATE INDEX "issue_workspace_id_agent_id_idx" ON "issue"("workspace_id", "agent_id");

-- Everything below is maintained by hand. Prisma does not model it.

-- Without the columns, both keys would take the workspace away too.
ALTER TABLE "issue" ADD CONSTRAINT "issue_workspace_id_agent_id_fkey"
  FOREIGN KEY ("workspace_id", "agent_id") REFERENCES "agent"("workspace_id", "id")
  ON DELETE SET NULL ("agent_id") ON UPDATE NO ACTION;
ALTER TABLE "conversation" ADD CONSTRAINT "conversation_workspace_id_issue_number_fkey"
  FOREIGN KEY ("workspace_id", "issue_number") REFERENCES "issue"("workspace_id", "number")
  ON DELETE SET NULL ("issue_number") ON UPDATE NO ACTION;

-- One thread for each issue and agent, which is shared with a public agent, and with a private one
-- it is one for each person.
ALTER TABLE "conversation" ADD CONSTRAINT "conversation_issue_audience"
  CHECK ("issue_number" IS NULL OR ("agent_kind" = 'public') = ("private_to" IS NULL));
CREATE UNIQUE INDEX "conversation_one_for_issue"
  ON "conversation"("issue_number", "workspace_id", "agent_id", "private_to")
  NULLS NOT DISTINCT WHERE "issue_number" IS NOT NULL;

GRANT UPDATE ("agent_id") ON "issue" TO company_app;
