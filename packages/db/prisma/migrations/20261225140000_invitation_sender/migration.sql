-- An invitation lasts only as long as its sender's membership. Earlier rows did not store a sender, so
-- they pass to the workspace owner.
ALTER TABLE "invitation" ADD COLUMN "invited_by" UUID;
UPDATE "invitation" i SET "invited_by" = w."owner_id" FROM "workspace" w WHERE w."id" = i."workspace_id";
ALTER TABLE "invitation" ALTER COLUMN "invited_by" SET NOT NULL;

ALTER TABLE "invitation" ADD CONSTRAINT "invitation_workspace_id_invited_by_fkey" FOREIGN KEY ("workspace_id", "invited_by") REFERENCES "membership"("workspace_id", "user_id") ON DELETE CASCADE ON UPDATE CASCADE;

GRANT UPDATE ("invited_by") ON "invitation" TO company_app;
