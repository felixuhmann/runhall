-- CreateEnum
CREATE TYPE "budget_unit" AS ENUM ('usd', 'tokens');

-- AlterTable
ALTER TABLE "model" ADD COLUMN     "reports_cost" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "run" ADD COLUMN     "cut_off" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "budget" (
    "workspace_id" UUID NOT NULL,
    "unit" "budget_unit" NOT NULL,
    "amount" DOUBLE PRECISION NOT NULL,

    CONSTRAINT "budget_pkey" PRIMARY KEY ("workspace_id")
);

-- CreateTable
CREATE TABLE "model_usage" (
    "workspace_id" UUID NOT NULL,
    "month" DATE NOT NULL,
    "cost" DOUBLE PRECISION NOT NULL,
    "tokens" DOUBLE PRECISION NOT NULL,

    CONSTRAINT "model_usage_pkey" PRIMARY KEY ("workspace_id","month")
);

-- AddForeignKey
ALTER TABLE "budget" ADD CONSTRAINT "budget_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "model_usage" ADD CONSTRAINT "model_usage_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Everything below is maintained by hand. Prisma does not model it.

GRANT UPDATE ("reports_cost") ON "model" TO company_app;
GRANT UPDATE ("cut_off") ON "run" TO company_app;
GRANT SELECT, INSERT, UPDATE ("unit", "amount"), DELETE ON "budget" TO company_app;
GRANT SELECT, INSERT, UPDATE ("cost", "tokens") ON "model_usage" TO company_app;

ALTER TABLE "budget" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "model_usage" ENABLE ROW LEVEL SECURITY;

CREATE POLICY owner ON "budget" USING (scope_user_owns(workspace_id));
-- Everyone's runs add to it. The API shows it to the owner only.
CREATE POLICY own ON "model_usage" USING (workspace_id = scope_workspace());
