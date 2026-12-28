-- AlterTable
ALTER TABLE "issue" ADD COLUMN     "position" TEXT;

-- CreateTable
CREATE TABLE "label" (
    "workspace_id" UUID NOT NULL,
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,

    CONSTRAINT "label_pkey" PRIMARY KEY ("workspace_id","id")
);

-- CreateTable
CREATE TABLE "issue_label" (
    "workspace_id" UUID NOT NULL,
    "issue_id" UUID NOT NULL,
    "label_id" UUID NOT NULL,

    CONSTRAINT "issue_label_pkey" PRIMARY KEY ("workspace_id","issue_id","label_id")
);

-- CreateIndex
CREATE INDEX "issue_label_workspace_id_label_id_idx" ON "issue_label"("workspace_id", "label_id");

-- AddForeignKey
ALTER TABLE "label" ADD CONSTRAINT "label_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "issue_label" ADD CONSTRAINT "issue_label_workspace_id_issue_id_fkey" FOREIGN KEY ("workspace_id", "issue_id") REFERENCES "issue"("workspace_id", "id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "issue_label" ADD CONSTRAINT "issue_label_workspace_id_label_id_fkey" FOREIGN KEY ("workspace_id", "label_id") REFERENCES "label"("workspace_id", "id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- Everything below is maintained by hand. Prisma does not model it.

ALTER TABLE "issue" ADD CONSTRAINT "issue_position" CHECK ("position" ~ '^[0-9]+$');
CREATE UNIQUE INDEX "label_name" ON "label" ("workspace_id", lower("name"));

GRANT UPDATE ("position") ON "issue" TO company_app;
GRANT SELECT, INSERT, UPDATE ("name"), DELETE ON "label" TO company_app;
GRANT SELECT, INSERT, DELETE ON "issue_label" TO company_app;

ALTER TABLE "label" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "issue_label" ENABLE ROW LEVEL SECURITY;

CREATE POLICY visible ON "label" USING (workspace_id = scope_workspace());
CREATE POLICY visible ON "issue_label" USING (
  workspace_id = scope_workspace()
  AND EXISTS (SELECT 1 FROM "issue" i WHERE i.workspace_id = "issue_label".workspace_id AND i.id = issue_id)
);
