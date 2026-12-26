ALTER TABLE "page_revision" ADD COLUMN "run_id" UUID;
CREATE INDEX "page_revision_workspace_id_run_id_idx" ON "page_revision"("workspace_id", "run_id");
-- The page outlives the thread in which an agent wrote it.
ALTER TABLE "page_revision" ADD CONSTRAINT "page_revision_workspace_id_run_id_fkey" FOREIGN KEY ("workspace_id", "run_id") REFERENCES "run"("workspace_id", "id") ON DELETE SET NULL ("run_id") ON UPDATE NO ACTION;

ALTER TABLE "run" ADD COLUMN "note_revision" INTEGER;

-- A step says which note its request had. No run had one so far.
UPDATE "event" SET "content" = "content" || '{"note": null}' WHERE "kind" = 'step';

CREATE TABLE "person_note" (
    "workspace_id" UUID NOT NULL,
    "agent_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "revision" INTEGER GENERATED ALWAYS AS IDENTITY,
    "text" TEXT NOT NULL,
    "author_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "person_note_pkey" PRIMARY KEY ("workspace_id","agent_id","user_id","revision"),
    CONSTRAINT "person_note_is_short" CHECK (length("text") <= 2000)
);
CREATE INDEX "person_note_workspace_id_user_id_idx" ON "person_note"("workspace_id", "user_id");
ALTER TABLE "person_note" ADD CONSTRAINT "person_note_workspace_id_agent_id_fkey" FOREIGN KEY ("workspace_id", "agent_id") REFERENCES "agent"("workspace_id", "id") ON DELETE CASCADE ON UPDATE NO ACTION;
ALTER TABLE "person_note" ADD CONSTRAINT "person_note_workspace_id_user_id_fkey" FOREIGN KEY ("workspace_id", "user_id") REFERENCES "membership"("workspace_id", "user_id") ON DELETE CASCADE ON UPDATE NO ACTION;
ALTER TABLE "person_note" ADD CONSTRAINT "person_note_workspace_id_author_id_fkey" FOREIGN KEY ("workspace_id", "author_id") REFERENCES "actor"("workspace_id", "id") ON DELETE NO ACTION ON UPDATE NO ACTION DEFERRABLE INITIALLY DEFERRED;

-- Everything below is maintained by hand. Prisma does not model it.

GRANT UPDATE ("note_revision") ON "run" TO company_app;
GRANT SELECT, INSERT, DELETE ON "person_note" TO company_app;
ALTER TABLE "person_note" ENABLE ROW LEVEL SECURITY;

-- The person it is about, also while a private agent works for them, and the public agent it
-- belongs to. Nobody else, not even the owner or whoever edits the agent.
CREATE POLICY visible ON "person_note" USING (
  workspace_id = scope_workspace() AND (user_id = scope_user() OR agent_id = scope_agent())
);
CREATE POLICY own ON "person_note" AS RESTRICTIVE FOR INSERT WITH CHECK (author_id = scope_actor());
