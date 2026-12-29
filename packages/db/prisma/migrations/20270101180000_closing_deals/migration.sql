-- CreateEnum
CREATE TYPE "deal_state" AS ENUM ('open', 'won', 'lost');

-- CreateEnum
CREATE TYPE "lost_reason" AS ENUM ('price', 'timing', 'competitor', 'no_need', 'no_answer', 'other');

-- Nobody wrote down when the deals of before were added.
ALTER TABLE "deal" ADD COLUMN     "added_on" DATE NOT NULL DEFAULT CURRENT_DATE,
ADD COLUMN     "closed_on" DATE,
ADD COLUMN     "ends_on" DATE,
ADD COLUMN     "lost_note" TEXT,
ADD COLUMN     "lost_reason" "lost_reason",
ADD COLUMN     "project_id" UUID,
ADD COLUMN     "renews_id" UUID,
ADD COLUMN     "starts_on" DATE,
ADD COLUMN     "state" "deal_state" NOT NULL DEFAULT 'open',
ADD COLUMN     "will_renew" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "deal" ALTER COLUMN "added_on" DROP DEFAULT;

-- CreateIndex
CREATE INDEX "deal_workspace_id_project_id_idx" ON "deal"("workspace_id", "project_id");

-- CreateIndex
CREATE UNIQUE INDEX "deal_workspace_id_renews_id_key" ON "deal"("workspace_id", "renews_id");

-- A deal outlives its project.
ALTER TABLE "deal" ADD CONSTRAINT "deal_workspace_id_project_id_fkey" FOREIGN KEY ("workspace_id", "project_id") REFERENCES "project"("workspace_id", "id") ON DELETE SET NULL ("project_id") ON UPDATE NO ACTION;

-- And the deal that it renews.
ALTER TABLE "deal" ADD CONSTRAINT "deal_workspace_id_renews_id_fkey" FOREIGN KEY ("workspace_id", "renews_id") REFERENCES "deal"("workspace_id", "id") ON DELETE SET NULL ("renews_id") ON UPDATE NO ACTION;

-- Everything below is maintained by hand. Prisma does not model it.

ALTER TABLE "deal" ADD CONSTRAINT "deal_closed" CHECK (("state" = 'open') = ("closed_on" IS NULL));
ALTER TABLE "deal" ADD CONSTRAINT "deal_lost" CHECK (
  ("state" = 'lost') = ("lost_reason" IS NOT NULL) AND ("state" = 'lost' OR "lost_note" IS NULL)
);
ALTER TABLE "deal" ADD CONSTRAINT "deal_runs" CHECK ("ends_on" >= "starts_on");
ALTER TABLE "deal" ADD CONSTRAINT "deal_renews" CHECK ("renews_id" <> "id");

GRANT UPDATE ("state", "closed_on", "lost_reason", "lost_note", "starts_on", "ends_on", "project_id", "renews_id", "will_renew") ON "deal" TO company_app;
