-- CreateEnum
CREATE TYPE "deal_source" AS ENUM ('referral', 'existing_customer', 'inbound', 'outreach', 'event', 'other');

-- AlterTable
ALTER TABLE "sales_link" ADD COLUMN     "deal_id" UUID,
ALTER COLUMN "company_id" DROP NOT NULL;

-- AlterTable
ALTER TABLE "work_event" ADD COLUMN     "deal_id" UUID;

-- AlterTable
ALTER TABLE "workspace" ADD COLUMN     "currency" TEXT NOT NULL DEFAULT 'EUR';

-- CreateTable
CREATE TABLE "deal_stage" (
    "workspace_id" UUID NOT NULL,
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "position" INTEGER NOT NULL,

    CONSTRAINT "deal_stage_pkey" PRIMARY KEY ("workspace_id","id")
);

-- CreateTable
CREATE TABLE "deal" (
    "workspace_id" UUID NOT NULL,
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "company_id" UUID NOT NULL,
    "stage_id" UUID NOT NULL,
    "owner_id" UUID,
    "once" BIGINT,
    "monthly" BIGINT,
    "closes_on" DATE,
    "source" "deal_source",
    "sent_by_id" UUID,
    "main_contact_id" UUID,
    "trashed_at" TIMESTAMPTZ(3),
    "trashed_with_company" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "deal_pkey" PRIMARY KEY ("workspace_id","id")
);

-- CreateTable
CREATE TABLE "deal_contact" (
    "workspace_id" UUID NOT NULL,
    "deal_id" UUID NOT NULL,
    "contact_id" UUID NOT NULL,

    CONSTRAINT "deal_contact_pkey" PRIMARY KEY ("workspace_id","deal_id","contact_id")
);

-- CreateTable
CREATE TABLE "deal_label" (
    "workspace_id" UUID NOT NULL,
    "deal_id" UUID NOT NULL,
    "label_id" UUID NOT NULL,

    CONSTRAINT "deal_label_pkey" PRIMARY KEY ("workspace_id","deal_id","label_id")
);

-- CreateIndex
CREATE INDEX "deal_workspace_id_company_id_idx" ON "deal"("workspace_id", "company_id");

-- CreateIndex
CREATE INDEX "deal_workspace_id_stage_id_idx" ON "deal"("workspace_id", "stage_id");

-- CreateIndex
CREATE INDEX "deal_workspace_id_owner_id_idx" ON "deal"("workspace_id", "owner_id");

-- CreateIndex
CREATE INDEX "deal_workspace_id_sent_by_id_idx" ON "deal"("workspace_id", "sent_by_id");

-- CreateIndex
CREATE INDEX "deal_contact_workspace_id_contact_id_idx" ON "deal_contact"("workspace_id", "contact_id");

-- CreateIndex
CREATE INDEX "deal_label_workspace_id_label_id_idx" ON "deal_label"("workspace_id", "label_id");

-- CreateIndex
CREATE UNIQUE INDEX "sales_link_workspace_id_deal_id_page_id_key" ON "sales_link"("workspace_id", "deal_id", "page_id");

-- CreateIndex
CREATE UNIQUE INDEX "sales_link_workspace_id_deal_id_url_key" ON "sales_link"("workspace_id", "deal_id", "url");

-- AddForeignKey
ALTER TABLE "work_event" ADD CONSTRAINT "work_event_workspace_id_deal_id_fkey" FOREIGN KEY ("workspace_id", "deal_id") REFERENCES "deal"("workspace_id", "id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "deal_stage" ADD CONSTRAINT "deal_stage_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "deal" ADD CONSTRAINT "deal_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "deal" ADD CONSTRAINT "deal_workspace_id_company_id_fkey" FOREIGN KEY ("workspace_id", "company_id") REFERENCES "company"("workspace_id", "id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "deal" ADD CONSTRAINT "deal_workspace_id_stage_id_fkey" FOREIGN KEY ("workspace_id", "stage_id") REFERENCES "deal_stage"("workspace_id", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "deal" ADD CONSTRAINT "deal_workspace_id_owner_id_fkey" FOREIGN KEY ("workspace_id", "owner_id") REFERENCES "actor"("workspace_id", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- A deal outlives whoever sent it.
ALTER TABLE "deal" ADD CONSTRAINT "deal_workspace_id_sent_by_id_fkey" FOREIGN KEY ("workspace_id", "sent_by_id") REFERENCES "contact"("workspace_id", "id") ON DELETE SET NULL ("sent_by_id") ON UPDATE NO ACTION;

-- And its main contact.
ALTER TABLE "deal" ADD CONSTRAINT "deal_workspace_id_id_main_contact_id_fkey" FOREIGN KEY ("workspace_id", "id", "main_contact_id") REFERENCES "deal_contact"("workspace_id", "deal_id", "contact_id") ON DELETE SET NULL ("main_contact_id") ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "deal_contact" ADD CONSTRAINT "deal_contact_workspace_id_deal_id_fkey" FOREIGN KEY ("workspace_id", "deal_id") REFERENCES "deal"("workspace_id", "id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "deal_contact" ADD CONSTRAINT "deal_contact_workspace_id_contact_id_fkey" FOREIGN KEY ("workspace_id", "contact_id") REFERENCES "contact"("workspace_id", "id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "deal_label" ADD CONSTRAINT "deal_label_workspace_id_deal_id_fkey" FOREIGN KEY ("workspace_id", "deal_id") REFERENCES "deal"("workspace_id", "id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "deal_label" ADD CONSTRAINT "deal_label_workspace_id_label_id_fkey" FOREIGN KEY ("workspace_id", "label_id") REFERENCES "label"("workspace_id", "id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "sales_link" ADD CONSTRAINT "sales_link_workspace_id_deal_id_fkey" FOREIGN KEY ("workspace_id", "deal_id") REFERENCES "deal"("workspace_id", "id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- Everything below is maintained by hand. Prisma does not model it.

-- A workspace goes in one statement.
ALTER TABLE "deal" ALTER CONSTRAINT "deal_workspace_id_stage_id_fkey" DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE "deal" ALTER CONSTRAINT "deal_workspace_id_owner_id_fkey" DEFERRABLE INITIALLY DEFERRED;

CREATE UNIQUE INDEX "deal_stage_name" ON "deal_stage" ("workspace_id", lower("name"));
ALTER TABLE "deal" ADD CONSTRAINT "deal_trashed_with" CHECK (NOT "trashed_with_company" OR "trashed_at" IS NOT NULL);
ALTER TABLE "deal" ADD CONSTRAINT "deal_value" CHECK ("once" > 0 AND "monthly" > 0);
ALTER TABLE "sales_link" ADD CONSTRAINT "sales_link_of_one" CHECK (num_nonnulls("company_id", "deal_id") = 1);
ALTER TABLE "work_event" DROP CONSTRAINT "work_event_of_one", ADD CONSTRAINT "work_event_of_one" CHECK (
  num_nonnulls("issue_id", "project_id", "company_id", "contact_id", "deal_id") = 1
);
CREATE INDEX "work_event_workspace_id_deal_id_created_at_idx" ON "work_event" ("workspace_id", "deal_id", "created_at") WHERE "deal_id" IS NOT NULL;

-- A new workspace gets the same from the API.
INSERT INTO "deal_stage" ("workspace_id", "id", "name", "position")
SELECT w.id, gen_random_uuid(), s.name, s.position
FROM "workspace" w, (VALUES ('Lead', 0), ('Qualified', 1), ('Proposal', 2), ('Negotiation', 3)) AS s (name, position);

GRANT UPDATE ("currency") ON "workspace" TO company_app;
GRANT SELECT, INSERT, UPDATE ("name", "position"), DELETE ON "deal_stage" TO company_app;
GRANT SELECT, INSERT, UPDATE ("name", "description", "company_id", "stage_id", "owner_id", "once", "monthly", "closes_on", "source", "sent_by_id", "main_contact_id", "trashed_at", "trashed_with_company") ON "deal" TO company_app;
GRANT SELECT, INSERT, DELETE ON "deal_contact" TO company_app;
GRANT SELECT, INSERT, DELETE ON "deal_label" TO company_app;

ALTER TABLE "deal_stage" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "deal" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "deal_contact" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "deal_label" ENABLE ROW LEVEL SECURITY;

CREATE POLICY visible ON "deal_stage" USING (workspace_id = scope_workspace());
CREATE POLICY visible ON "deal" USING (
  workspace_id = scope_workspace()
  AND (trashed_at IS NULL OR trashed_at > now() - interval '30 days')
);
CREATE POLICY visible ON "deal_contact" USING (
  workspace_id = scope_workspace()
  AND EXISTS (SELECT 1 FROM "deal" d WHERE d.workspace_id = "deal_contact".workspace_id AND d.id = deal_id)
);
CREATE POLICY visible ON "deal_label" USING (
  workspace_id = scope_workspace()
  AND EXISTS (SELECT 1 FROM "deal" d WHERE d.workspace_id = "deal_label".workspace_id AND d.id = deal_id)
);
DROP POLICY visible ON "sales_link";
CREATE POLICY visible ON "sales_link" USING (
  workspace_id = scope_workspace()
  AND CASE
    WHEN company_id IS NOT NULL
      THEN EXISTS (SELECT 1 FROM "company" c WHERE c.workspace_id = "sales_link".workspace_id AND c.id = company_id)
    ELSE EXISTS (SELECT 1 FROM "deal" d WHERE d.workspace_id = "sales_link".workspace_id AND d.id = deal_id)
  END
  AND (page_id IS NULL OR EXISTS (
    SELECT 1 FROM "page" p
    WHERE p.workspace_id = "sales_link".workspace_id AND p.id = page_id AND p.trashed_at IS NULL
  ))
);
DROP POLICY visible ON "work_event";
CREATE POLICY visible ON "work_event" USING (
  workspace_id = scope_workspace() AND CASE
    WHEN issue_id IS NOT NULL
      THEN EXISTS (SELECT 1 FROM "issue" i WHERE i.workspace_id = "work_event".workspace_id AND i.id = issue_id)
    WHEN project_id IS NOT NULL
      THEN EXISTS (SELECT 1 FROM "project" p WHERE p.workspace_id = "work_event".workspace_id AND p.id = project_id)
    WHEN company_id IS NOT NULL
      THEN EXISTS (SELECT 1 FROM "company" c WHERE c.workspace_id = "work_event".workspace_id AND c.id = company_id)
    WHEN contact_id IS NOT NULL
      THEN EXISTS (SELECT 1 FROM "contact" c WHERE c.workspace_id = "work_event".workspace_id AND c.id = contact_id)
    ELSE EXISTS (SELECT 1 FROM "deal" d WHERE d.workspace_id = "work_event".workspace_id AND d.id = deal_id)
  END
);

-- As before, and also the only way to delete a deal.
CREATE OR REPLACE FUNCTION purge_expired_customers(one uuid DEFAULT NULL) RETURNS void
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
  DECLARE held uuid;
  BEGIN
    FOR held IN SELECT w.id FROM public."workspace" w WHERE (one IS NULL OR w.id = one) AND (
      EXISTS (
        SELECT 1 FROM public."company" c
        WHERE c.workspace_id = w.id AND c.trashed_at <= now() - interval '30 days'
      ) OR EXISTS (
        SELECT 1 FROM public."contact" c
        WHERE c.workspace_id = w.id AND c.trashed_at <= now() - interval '30 days'
      ) OR EXISTS (
        SELECT 1 FROM public."deal" d
        WHERE d.workspace_id = w.id AND d.trashed_at <= now() - interval '30 days'
      )
    ) ORDER BY w.id FOR UPDATE OF w SKIP LOCKED LOOP
      DELETE FROM public."deal" WHERE workspace_id = held AND trashed_at <= now() - interval '30 days';
      DELETE FROM public."contact" WHERE workspace_id = held AND trashed_at <= now() - interval '30 days';
      DELETE FROM public."company" WHERE workspace_id = held AND trashed_at <= now() - interval '30 days';
    END LOOP;
  END
$$;
