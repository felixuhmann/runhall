-- CreateEnum
CREATE TYPE "sales_kind" AS ENUM ('company', 'contact', 'deal');

-- CreateEnum
CREATE TYPE "sales_field_type" AS ENUM ('text', 'number', 'date', 'choice');

-- CreateTable
CREATE TABLE "sales_field" (
    "workspace_id" UUID NOT NULL,
    "id" UUID NOT NULL,
    "kind" "sales_kind" NOT NULL,
    "name" TEXT NOT NULL,
    "type" "sales_field_type" NOT NULL,
    "position" INTEGER NOT NULL,

    CONSTRAINT "sales_field_pkey" PRIMARY KEY ("workspace_id","id")
);

-- CreateTable
CREATE TABLE "sales_field_choice" (
    "workspace_id" UUID NOT NULL,
    "id" UUID NOT NULL,
    "field_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "position" INTEGER NOT NULL,

    CONSTRAINT "sales_field_choice_pkey" PRIMARY KEY ("workspace_id","id")
);

-- CreateTable
CREATE TABLE "sales_field_value" (
    "workspace_id" UUID NOT NULL,
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "field_id" UUID NOT NULL,
    "company_id" UUID,
    "contact_id" UUID,
    "deal_id" UUID,
    "text" TEXT,
    "number" DOUBLE PRECISION,
    "day" DATE,
    "choice_id" UUID,

    CONSTRAINT "sales_field_value_pkey" PRIMARY KEY ("workspace_id","id")
);

-- CreateIndex
CREATE UNIQUE INDEX "sales_field_choice_workspace_id_field_id_id_key" ON "sales_field_choice"("workspace_id", "field_id", "id");

-- CreateIndex
CREATE INDEX "sales_field_value_workspace_id_field_id_choice_id_idx" ON "sales_field_value"("workspace_id", "field_id", "choice_id");

-- CreateIndex
CREATE UNIQUE INDEX "sales_field_value_workspace_id_company_id_field_id_key" ON "sales_field_value"("workspace_id", "company_id", "field_id");

-- CreateIndex
CREATE UNIQUE INDEX "sales_field_value_workspace_id_contact_id_field_id_key" ON "sales_field_value"("workspace_id", "contact_id", "field_id");

-- CreateIndex
CREATE UNIQUE INDEX "sales_field_value_workspace_id_deal_id_field_id_key" ON "sales_field_value"("workspace_id", "deal_id", "field_id");

-- AddForeignKey
ALTER TABLE "sales_field" ADD CONSTRAINT "sales_field_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_field_choice" ADD CONSTRAINT "sales_field_choice_workspace_id_field_id_fkey" FOREIGN KEY ("workspace_id", "field_id") REFERENCES "sales_field"("workspace_id", "id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "sales_field_value" ADD CONSTRAINT "sales_field_value_workspace_id_field_id_fkey" FOREIGN KEY ("workspace_id", "field_id") REFERENCES "sales_field"("workspace_id", "id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "sales_field_value" ADD CONSTRAINT "sales_field_value_workspace_id_field_id_choice_id_fkey" FOREIGN KEY ("workspace_id", "field_id", "choice_id") REFERENCES "sales_field_choice"("workspace_id", "field_id", "id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "sales_field_value" ADD CONSTRAINT "sales_field_value_workspace_id_company_id_fkey" FOREIGN KEY ("workspace_id", "company_id") REFERENCES "company"("workspace_id", "id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "sales_field_value" ADD CONSTRAINT "sales_field_value_workspace_id_contact_id_fkey" FOREIGN KEY ("workspace_id", "contact_id") REFERENCES "contact"("workspace_id", "id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "sales_field_value" ADD CONSTRAINT "sales_field_value_workspace_id_deal_id_fkey" FOREIGN KEY ("workspace_id", "deal_id") REFERENCES "deal"("workspace_id", "id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- Everything below is maintained by hand. Prisma does not model it.

CREATE UNIQUE INDEX "sales_field_name" ON "sales_field" ("workspace_id", "kind", lower("name"));
CREATE UNIQUE INDEX "sales_field_choice_name" ON "sales_field_choice" ("workspace_id", "field_id", lower("name"));
ALTER TABLE "sales_field_value" ADD CONSTRAINT "sales_field_value_of_one" CHECK (num_nonnulls("company_id", "contact_id", "deal_id") = 1);
ALTER TABLE "sales_field_value" ADD CONSTRAINT "sales_field_value_is_one" CHECK (num_nonnulls("text", "number", "day", "choice_id") = 1);

GRANT SELECT, INSERT, UPDATE ("name", "position"), DELETE ON "sales_field" TO company_app;
GRANT SELECT, INSERT, UPDATE ("name", "position"), DELETE ON "sales_field_choice" TO company_app;
GRANT SELECT, INSERT, DELETE ON "sales_field_value" TO company_app;

ALTER TABLE "sales_field" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "sales_field_choice" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "sales_field_value" ENABLE ROW LEVEL SECURITY;

CREATE POLICY visible ON "sales_field" USING (workspace_id = scope_workspace());
CREATE POLICY visible ON "sales_field_choice" USING (workspace_id = scope_workspace());
CREATE POLICY visible ON "sales_field_value" USING (
  workspace_id = scope_workspace()
  AND CASE
    WHEN company_id IS NOT NULL
      THEN EXISTS (SELECT 1 FROM "company" c WHERE c.workspace_id = "sales_field_value".workspace_id AND c.id = company_id)
    WHEN contact_id IS NOT NULL
      THEN EXISTS (SELECT 1 FROM "contact" c WHERE c.workspace_id = "sales_field_value".workspace_id AND c.id = contact_id)
    ELSE EXISTS (SELECT 1 FROM "deal" d WHERE d.workspace_id = "sales_field_value".workspace_id AND d.id = deal_id)
  END
);
