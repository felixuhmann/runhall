-- CreateTable
CREATE TABLE "plan_usage" (
    "workspace_id" UUID NOT NULL,
    "turn_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "harness" TEXT NOT NULL,
    "at" TIMESTAMPTZ(3) NOT NULL,
    "models" JSONB NOT NULL,
    "total" BIGINT NOT NULL,

    CONSTRAINT "plan_usage_pkey" PRIMARY KEY ("workspace_id","turn_id")
);

-- CreateIndex
CREATE INDEX "plan_usage_workspace_id_user_id_at_idx" ON "plan_usage"("workspace_id", "user_id", "at");

-- AddForeignKey
ALTER TABLE "plan_usage" ADD CONSTRAINT "plan_usage_workspace_id_user_id_fkey" FOREIGN KEY ("workspace_id", "user_id") REFERENCES "membership"("workspace_id", "user_id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- Everything below is maintained by hand. Prisma does not model it.

GRANT SELECT, INSERT ON "plan_usage" TO company_app;
GRANT UPDATE ("models", "total") ON "plan_usage" TO company_app;

ALTER TABLE "plan_usage" ENABLE ROW LEVEL SECURITY;

-- Whoever has the plan. No agent, not even their own.
CREATE POLICY own ON "plan_usage" USING (
  workspace_id = scope_workspace() AND user_id = scope_user() AND user_id = scope_actor()
);

-- The longest view shows 90 days.
CREATE FUNCTION purge_plan_usage() RETURNS void
  LANGUAGE sql SECURITY DEFINER SET search_path = ''
  BEGIN ATOMIC
    DELETE FROM public."plan_usage" WHERE at < now() - interval '92 days';
  END;
REVOKE EXECUTE ON FUNCTION purge_plan_usage() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION purge_plan_usage() TO company_app;

-- What a computer reports has a new shape. Each one says it again when it connects.
UPDATE "device" SET "harnesses" = '[]', "reported_by" = NULL;
