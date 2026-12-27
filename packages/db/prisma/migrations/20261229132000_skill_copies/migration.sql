-- Which skills a run loaded, and which home folder has the files of that version since. Until now the
-- model was told that scripts cannot run, so an older thread loads a skill again before it uses them.
ALTER TABLE "run_skill" ADD COLUMN "loaded" BOOLEAN NOT NULL DEFAULT false, ADD COLUMN "copied_to" TIMESTAMPTZ(3);

GRANT UPDATE ("loaded", "copied_to") ON "run_skill" TO company_app;
CREATE POLICY change ON "run_skill" FOR UPDATE USING (
  workspace_id = scope_workspace()
  AND EXISTS (SELECT 1 FROM "run" r WHERE r.workspace_id = "run_skill".workspace_id AND r.id = run_id)
);
