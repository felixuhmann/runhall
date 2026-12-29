-- CreateEnum
CREATE TYPE "sales_activity_kind" AS ENUM ('comment', 'call', 'meeting', 'email');

-- AlterTable
ALTER TABLE "company" ADD COLUMN     "news" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "deal" ADD COLUMN     "news" INTEGER NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "sales_activity" (
    "workspace_id" UUID NOT NULL,
    "id" UUID NOT NULL,
    "company_id" UUID,
    "deal_id" UUID,
    "kind" "sales_activity_kind" NOT NULL,
    "parent_id" UUID,
    "author_id" UUID NOT NULL,
    "body" TEXT,
    "named" UUID[],
    "day" DATE,
    "message_id" TEXT,
    "position" INTEGER NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT clock_timestamp(),
    "edited_at" TIMESTAMPTZ(3),
    "run_id" UUID,

    CONSTRAINT "sales_activity_pkey" PRIMARY KEY ("workspace_id","id")
);

-- CreateTable
CREATE TABLE "sales_activity_contact" (
    "workspace_id" UUID NOT NULL,
    "activity_id" UUID NOT NULL,
    "contact_id" UUID NOT NULL,

    CONSTRAINT "sales_activity_contact_pkey" PRIMARY KEY ("workspace_id","activity_id","contact_id")
);

-- CreateTable
CREATE TABLE "sales_follower" (
    "workspace_id" UUID NOT NULL,
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "company_id" UUID,
    "deal_id" UUID,
    "user_id" UUID NOT NULL,
    "following" BOOLEAN NOT NULL,
    "seen" INTEGER NOT NULL,

    CONSTRAINT "sales_follower_pkey" PRIMARY KEY ("workspace_id","id")
);

-- CreateIndex
CREATE INDEX "sales_activity_workspace_id_company_id_position_idx" ON "sales_activity"("workspace_id", "company_id", "position");

-- CreateIndex
CREATE INDEX "sales_activity_workspace_id_deal_id_position_idx" ON "sales_activity"("workspace_id", "deal_id", "position");

-- CreateIndex
CREATE INDEX "sales_activity_workspace_id_run_id_idx" ON "sales_activity"("workspace_id", "run_id");

-- CreateIndex
CREATE UNIQUE INDEX "sales_activity_workspace_id_message_id_key" ON "sales_activity"("workspace_id", "message_id");

-- CreateIndex
CREATE INDEX "sales_activity_contact_workspace_id_contact_id_idx" ON "sales_activity_contact"("workspace_id", "contact_id");

-- CreateIndex
CREATE INDEX "sales_follower_workspace_id_user_id_idx" ON "sales_follower"("workspace_id", "user_id");

-- CreateIndex
CREATE UNIQUE INDEX "sales_follower_workspace_id_company_id_user_id_key" ON "sales_follower"("workspace_id", "company_id", "user_id");

-- CreateIndex
CREATE UNIQUE INDEX "sales_follower_workspace_id_deal_id_user_id_key" ON "sales_follower"("workspace_id", "deal_id", "user_id");

-- AddForeignKey
ALTER TABLE "sales_activity" ADD CONSTRAINT "sales_activity_workspace_id_company_id_fkey" FOREIGN KEY ("workspace_id", "company_id") REFERENCES "company"("workspace_id", "id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "sales_activity" ADD CONSTRAINT "sales_activity_workspace_id_deal_id_fkey" FOREIGN KEY ("workspace_id", "deal_id") REFERENCES "deal"("workspace_id", "id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "sales_activity" ADD CONSTRAINT "sales_activity_workspace_id_author_id_fkey" FOREIGN KEY ("workspace_id", "author_id") REFERENCES "actor"("workspace_id", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "sales_activity" ADD CONSTRAINT "sales_activity_workspace_id_parent_id_fkey" FOREIGN KEY ("workspace_id", "parent_id") REFERENCES "sales_activity"("workspace_id", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- What an agent wrote outlives its thread.
ALTER TABLE "sales_activity" ADD CONSTRAINT "sales_activity_workspace_id_run_id_fkey" FOREIGN KEY ("workspace_id", "run_id") REFERENCES "run"("workspace_id", "id") ON DELETE SET NULL ("run_id") ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "sales_activity_contact" ADD CONSTRAINT "sales_activity_contact_workspace_id_activity_id_fkey" FOREIGN KEY ("workspace_id", "activity_id") REFERENCES "sales_activity"("workspace_id", "id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "sales_activity_contact" ADD CONSTRAINT "sales_activity_contact_workspace_id_contact_id_fkey" FOREIGN KEY ("workspace_id", "contact_id") REFERENCES "contact"("workspace_id", "id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "sales_follower" ADD CONSTRAINT "sales_follower_workspace_id_company_id_fkey" FOREIGN KEY ("workspace_id", "company_id") REFERENCES "company"("workspace_id", "id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "sales_follower" ADD CONSTRAINT "sales_follower_workspace_id_deal_id_fkey" FOREIGN KEY ("workspace_id", "deal_id") REFERENCES "deal"("workspace_id", "id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "sales_follower" ADD CONSTRAINT "sales_follower_workspace_id_user_id_fkey" FOREIGN KEY ("workspace_id", "user_id") REFERENCES "membership"("workspace_id", "user_id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- Everything below is maintained by hand. Prisma does not model it.

-- A workspace goes in one statement.
ALTER TABLE "sales_activity" ALTER CONSTRAINT "sales_activity_workspace_id_author_id_fkey" DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE "sales_activity" ADD CONSTRAINT "sales_activity_of_one" CHECK (num_nonnulls("company_id", "deal_id") = 1);
ALTER TABLE "sales_activity" ADD CONSTRAINT "sales_activity_by_kind" CHECK (
  ("kind" = 'comment') = ("day" IS NULL)
  AND ("kind" = 'comment' OR "parent_id" IS NULL)
  AND ("kind" = 'email' OR "message_id" IS NULL)
);
ALTER TABLE "sales_follower" ADD CONSTRAINT "sales_follower_of_one" CHECK (num_nonnulls("company_id", "deal_id") = 1);

GRANT UPDATE ("news") ON "company" TO company_app;
GRANT UPDATE ("news") ON "deal" TO company_app;
GRANT SELECT, INSERT, UPDATE ("body", "day", "message_id", "edited_at") ON "sales_activity" TO company_app;
GRANT SELECT, INSERT, DELETE ON "sales_activity_contact" TO company_app;
GRANT SELECT, INSERT, UPDATE ("following", "seen") ON "sales_follower" TO company_app;

ALTER TABLE "sales_activity" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "sales_activity_contact" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "sales_follower" ENABLE ROW LEVEL SECURITY;

CREATE POLICY visible ON "sales_activity" USING (
  workspace_id = scope_workspace() AND CASE
    WHEN company_id IS NOT NULL
      THEN EXISTS (SELECT 1 FROM "company" c WHERE c.workspace_id = "sales_activity".workspace_id AND c.id = company_id)
    ELSE EXISTS (SELECT 1 FROM "deal" d WHERE d.workspace_id = "sales_activity".workspace_id AND d.id = deal_id)
  END
);
CREATE POLICY own ON "sales_activity" AS RESTRICTIVE FOR INSERT WITH CHECK (author_id = scope_actor());
-- Only the author changes what they wrote, and nothing brings back what was deleted.
CREATE POLICY own_change ON "sales_activity" AS RESTRICTIVE FOR UPDATE
  USING (author_id = scope_actor() AND body IS NOT NULL) WITH CHECK (author_id = scope_actor());

CREATE POLICY visible ON "sales_activity_contact" USING (
  workspace_id = scope_workspace()
  AND EXISTS (SELECT 1 FROM "sales_activity" a WHERE a.workspace_id = "sales_activity_contact".workspace_id AND a.id = activity_id)
);
CREATE POLICY own ON "sales_activity_contact" AS RESTRICTIVE FOR INSERT WITH CHECK (
  EXISTS (
    SELECT 1 FROM "sales_activity" a
    WHERE a.workspace_id = "sales_activity_contact".workspace_id AND a.id = activity_id AND a.author_id = scope_actor()
  )
);
CREATE POLICY own_removal ON "sales_activity_contact" AS RESTRICTIVE FOR DELETE USING (
  EXISTS (
    SELECT 1 FROM "sales_activity" a
    WHERE a.workspace_id = "sales_activity_contact".workspace_id AND a.id = activity_id AND a.author_id = scope_actor()
  )
);

-- Whoever mentions someone or makes them the owner makes them follow. Stopping and reading are their own.
CREATE POLICY visible ON "sales_follower" USING (
  workspace_id = scope_workspace() AND CASE
    WHEN company_id IS NOT NULL
      THEN EXISTS (SELECT 1 FROM "company" c WHERE c.workspace_id = "sales_follower".workspace_id AND c.id = company_id)
    ELSE EXISTS (SELECT 1 FROM "deal" d WHERE d.workspace_id = "sales_follower".workspace_id AND d.id = deal_id)
  END
);
CREATE POLICY own_change ON "sales_follower" AS RESTRICTIVE FOR UPDATE USING (user_id = scope_user());
