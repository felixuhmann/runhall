-- It ends with the membership, so someone who comes back has none.
CREATE TABLE "person_budget" (
    "workspace_id" UUID NOT NULL,
    "person_id" UUID NOT NULL,
    "unit" "budget_unit" NOT NULL,
    "amount" DOUBLE PRECISION NOT NULL,

    CONSTRAINT "person_budget_pkey" PRIMARY KEY ("workspace_id","person_id")
);
ALTER TABLE "person_budget" ADD CONSTRAINT "person_budget_workspace_id_person_id_fkey" FOREIGN KEY ("workspace_id", "person_id") REFERENCES "membership"("workspace_id", "user_id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- Everything below is maintained by hand. Prisma does not model it.

GRANT SELECT, INSERT, UPDATE ("unit", "amount"), DELETE ON "person_budget" TO company_app;
ALTER TABLE "person_budget" ENABLE ROW LEVEL SECURITY;
-- The owner and admins set it for everyone, and each person reads their own. A public agent sees none.
-- `openModel` checks it with the view of the owner.
CREATE POLICY read ON "person_budget" FOR SELECT
  USING (workspace_id = scope_workspace() AND person_id = scope_user());
CREATE POLICY manage ON "person_budget"
  USING (workspace_id = scope_workspace() AND (SELECT manages_servers()));
