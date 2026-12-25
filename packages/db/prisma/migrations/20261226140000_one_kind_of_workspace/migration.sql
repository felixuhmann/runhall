-- Every workspace can have members, so nothing depends on its kind.
DROP POLICY admit ON "membership";
CREATE POLICY admit ON "membership" FOR INSERT WITH CHECK (workspace_id = scope_workspace());
DROP POLICY invite ON "invitation";
CREATE POLICY invite ON "invitation" FOR INSERT WITH CHECK (workspace_id = scope_workspace());

ALTER TABLE "workspace" DROP COLUMN "kind";
DROP TYPE "workspace_kind";
