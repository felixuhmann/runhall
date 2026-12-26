-- Only the owner deletes a workspace, and everything in it goes with it.
GRANT DELETE ON "workspace" TO company_app;
CREATE POLICY remove ON "workspace" FOR DELETE
  USING (id = scope_workspace() AND owner_id = scope_user());
