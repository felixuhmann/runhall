-- AlterTable
ALTER TABLE "issue" ADD COLUMN     "news" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "work_event" ADD COLUMN     "position" INTEGER;

-- CreateTable
CREATE TABLE "issue_comment" (
    "workspace_id" UUID NOT NULL,
    "issue_id" UUID NOT NULL,
    "id" UUID NOT NULL,
    "parent_id" UUID,
    "author_id" UUID NOT NULL,
    "body" TEXT,
    "named" UUID[] NOT NULL,
    "position" INTEGER NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT clock_timestamp(),
    "edited_at" TIMESTAMPTZ(3),

    CONSTRAINT "issue_comment_pkey" PRIMARY KEY ("workspace_id","issue_id","id")
);

-- CreateTable
CREATE TABLE "issue_follower" (
    "workspace_id" UUID NOT NULL,
    "issue_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "following" BOOLEAN NOT NULL,
    "seen" INTEGER NOT NULL,

    CONSTRAINT "issue_follower_pkey" PRIMARY KEY ("workspace_id","issue_id","user_id")
);

-- CreateIndex
CREATE INDEX "issue_follower_workspace_id_user_id_idx" ON "issue_follower"("workspace_id", "user_id");

-- AddForeignKey
ALTER TABLE "issue_comment" ADD CONSTRAINT "issue_comment_workspace_id_issue_id_fkey" FOREIGN KEY ("workspace_id", "issue_id") REFERENCES "issue"("workspace_id", "id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "issue_comment" ADD CONSTRAINT "issue_comment_workspace_id_author_id_fkey" FOREIGN KEY ("workspace_id", "author_id") REFERENCES "actor"("workspace_id", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "issue_comment" ADD CONSTRAINT "issue_comment_workspace_id_issue_id_parent_id_fkey" FOREIGN KEY ("workspace_id", "issue_id", "parent_id") REFERENCES "issue_comment"("workspace_id", "issue_id", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "issue_follower" ADD CONSTRAINT "issue_follower_workspace_id_issue_id_fkey" FOREIGN KEY ("workspace_id", "issue_id") REFERENCES "issue"("workspace_id", "id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "issue_follower" ADD CONSTRAINT "issue_follower_workspace_id_user_id_fkey" FOREIGN KEY ("workspace_id", "user_id") REFERENCES "membership"("workspace_id", "user_id") ON DELETE CASCADE ON UPDATE NO ACTION;


-- Everything below is maintained by hand. Prisma does not model it.

ALTER TABLE "issue_comment" ALTER CONSTRAINT "issue_comment_workspace_id_author_id_fkey" DEFERRABLE INITIALLY DEFERRED;

GRANT UPDATE ("news") ON "issue" TO company_app;
GRANT SELECT, INSERT, UPDATE ("body", "edited_at") ON "issue_comment" TO company_app;
GRANT SELECT, INSERT, UPDATE ("following", "seen") ON "issue_follower" TO company_app;

ALTER TABLE "issue_comment" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "issue_follower" ENABLE ROW LEVEL SECURITY;

CREATE POLICY visible ON "issue_comment" USING (
  workspace_id = scope_workspace()
  AND EXISTS (SELECT 1 FROM "issue" i WHERE i.workspace_id = "issue_comment".workspace_id AND i.id = issue_id)
);
CREATE POLICY own ON "issue_comment" AS RESTRICTIVE FOR INSERT WITH CHECK (author_id = scope_actor());
-- Only the author changes a comment, and nothing brings a deleted one back.
CREATE POLICY own_change ON "issue_comment" AS RESTRICTIVE FOR UPDATE
  USING (author_id = scope_actor() AND body IS NOT NULL) WITH CHECK (author_id = scope_actor());

-- Whoever assigns or mentions someone makes them follow. Stopping and reading are their own.
CREATE POLICY visible ON "issue_follower" USING (
  workspace_id = scope_workspace()
  AND EXISTS (SELECT 1 FROM "issue" i WHERE i.workspace_id = "issue_follower".workspace_id AND i.id = issue_id)
);
CREATE POLICY own_change ON "issue_follower" AS RESTRICTIVE FOR UPDATE USING (user_id = scope_user());
