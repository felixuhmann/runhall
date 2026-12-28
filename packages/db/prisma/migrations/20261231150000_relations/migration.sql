-- CreateEnum
CREATE TYPE "issue_relation_kind" AS ENUM ('parent', 'blocks', 'related', 'duplicate');

-- CreateTable
CREATE TABLE "issue_relation" (
    "workspace_id" UUID NOT NULL,
    "source" INTEGER NOT NULL,
    "kind" "issue_relation_kind" NOT NULL,
    "target" INTEGER NOT NULL,

    CONSTRAINT "issue_relation_pkey" PRIMARY KEY ("workspace_id","source","kind","target")
);

-- CreateIndex
CREATE INDEX "issue_relation_workspace_id_target_idx" ON "issue_relation"("workspace_id", "target");

-- AddForeignKey
ALTER TABLE "issue_relation" ADD CONSTRAINT "issue_relation_workspace_id_source_fkey" FOREIGN KEY ("workspace_id", "source") REFERENCES "issue"("workspace_id", "number") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "issue_relation" ADD CONSTRAINT "issue_relation_workspace_id_target_fkey" FOREIGN KEY ("workspace_id", "target") REFERENCES "issue"("workspace_id", "number") ON DELETE CASCADE ON UPDATE NO ACTION;

-- Everything below is maintained by hand. Prisma does not model it.

ALTER TABLE "issue_relation" ADD CONSTRAINT "issue_relation_ends"
  CHECK ("source" <> "target" AND ("kind" <> 'related' OR "source" < "target"));
-- An issue has one parent and one original.
CREATE UNIQUE INDEX "issue_relation_one" ON "issue_relation" ("workspace_id", "source", "kind")
  WHERE "kind" IN ('parent', 'duplicate');

GRANT SELECT, INSERT, DELETE ON "issue_relation" TO company_app;
ALTER TABLE "issue_relation" ENABLE ROW LEVEL SECURITY;
CREATE POLICY visible ON "issue_relation" USING (workspace_id = scope_workspace());
