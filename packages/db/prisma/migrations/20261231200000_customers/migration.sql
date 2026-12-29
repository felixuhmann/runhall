-- CreateEnum
CREATE TYPE "relationship" AS ENUM ('prospect', 'customer', 'former_customer', 'partner', 'other');

-- AlterTable
ALTER TABLE "work_event" ADD COLUMN     "company_id" UUID,
ADD COLUMN     "contact_id" UUID;

-- CreateTable
CREATE TABLE "company" (
    "workspace_id" UUID NOT NULL,
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "website" TEXT,
    "domain" TEXT,
    "about" TEXT,
    "relationship" "relationship" NOT NULL,
    "owner_id" UUID,
    "main_contact_id" UUID,
    "trashed_at" TIMESTAMPTZ(3),

    CONSTRAINT "company_pkey" PRIMARY KEY ("workspace_id","id")
);

-- CreateTable
CREATE TABLE "contact" (
    "workspace_id" UUID NOT NULL,
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "role" TEXT,
    "company_id" UUID,
    "phone" TEXT,
    "link" TEXT,
    "owner_id" UUID,
    "do_not_contact" BOOLEAN NOT NULL,
    "trashed_at" TIMESTAMPTZ(3),
    "trashed_with_company" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "contact_pkey" PRIMARY KEY ("workspace_id","id")
);

-- CreateTable
CREATE TABLE "contact_email" (
    "workspace_id" UUID NOT NULL,
    "address" TEXT NOT NULL,
    "contact_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT clock_timestamp(),

    CONSTRAINT "contact_email_pkey" PRIMARY KEY ("workspace_id","address")
);

-- CreateTable
CREATE TABLE "company_label" (
    "workspace_id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "label_id" UUID NOT NULL,

    CONSTRAINT "company_label_pkey" PRIMARY KEY ("workspace_id","company_id","label_id")
);

-- CreateTable
CREATE TABLE "sales_link" (
    "workspace_id" UUID NOT NULL,
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "company_id" UUID NOT NULL,
    "page_id" UUID,
    "url" TEXT,
    "title" TEXT,

    CONSTRAINT "sales_link_pkey" PRIMARY KEY ("workspace_id","id")
);

-- CreateIndex
CREATE INDEX "company_workspace_id_owner_id_idx" ON "company"("workspace_id", "owner_id");

-- CreateIndex
CREATE UNIQUE INDEX "company_workspace_id_domain_key" ON "company"("workspace_id", "domain");

-- CreateIndex
CREATE INDEX "contact_workspace_id_owner_id_idx" ON "contact"("workspace_id", "owner_id");

-- CreateIndex
CREATE UNIQUE INDEX "contact_workspace_id_company_id_id_key" ON "contact"("workspace_id", "company_id", "id");

-- CreateIndex
CREATE INDEX "contact_email_workspace_id_contact_id_created_at_idx" ON "contact_email"("workspace_id", "contact_id", "created_at");

-- CreateIndex
CREATE INDEX "company_label_workspace_id_label_id_idx" ON "company_label"("workspace_id", "label_id");

-- CreateIndex
CREATE INDEX "sales_link_workspace_id_page_id_idx" ON "sales_link"("workspace_id", "page_id");

-- CreateIndex
CREATE UNIQUE INDEX "sales_link_workspace_id_company_id_page_id_key" ON "sales_link"("workspace_id", "company_id", "page_id");

-- CreateIndex
CREATE UNIQUE INDEX "sales_link_workspace_id_company_id_url_key" ON "sales_link"("workspace_id", "company_id", "url");

-- AddForeignKey
ALTER TABLE "work_event" ADD CONSTRAINT "work_event_workspace_id_company_id_fkey" FOREIGN KEY ("workspace_id", "company_id") REFERENCES "company"("workspace_id", "id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "work_event" ADD CONSTRAINT "work_event_workspace_id_contact_id_fkey" FOREIGN KEY ("workspace_id", "contact_id") REFERENCES "contact"("workspace_id", "id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "company" ADD CONSTRAINT "company_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "company" ADD CONSTRAINT "company_workspace_id_owner_id_fkey" FOREIGN KEY ("workspace_id", "owner_id") REFERENCES "actor"("workspace_id", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- A company outlives its main contact.
ALTER TABLE "company" ADD CONSTRAINT "company_workspace_id_id_main_contact_id_fkey" FOREIGN KEY ("workspace_id", "id", "main_contact_id") REFERENCES "contact"("workspace_id", "company_id", "id") ON DELETE SET NULL ("main_contact_id") ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "contact" ADD CONSTRAINT "contact_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Someone who was restored alone outlives the company.
ALTER TABLE "contact" ADD CONSTRAINT "contact_workspace_id_company_id_fkey" FOREIGN KEY ("workspace_id", "company_id") REFERENCES "company"("workspace_id", "id") ON DELETE SET NULL ("company_id") ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "contact" ADD CONSTRAINT "contact_workspace_id_owner_id_fkey" FOREIGN KEY ("workspace_id", "owner_id") REFERENCES "actor"("workspace_id", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "contact_email" ADD CONSTRAINT "contact_email_workspace_id_contact_id_fkey" FOREIGN KEY ("workspace_id", "contact_id") REFERENCES "contact"("workspace_id", "id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "company_label" ADD CONSTRAINT "company_label_workspace_id_company_id_fkey" FOREIGN KEY ("workspace_id", "company_id") REFERENCES "company"("workspace_id", "id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "company_label" ADD CONSTRAINT "company_label_workspace_id_label_id_fkey" FOREIGN KEY ("workspace_id", "label_id") REFERENCES "label"("workspace_id", "id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "sales_link" ADD CONSTRAINT "sales_link_workspace_id_company_id_fkey" FOREIGN KEY ("workspace_id", "company_id") REFERENCES "company"("workspace_id", "id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "sales_link" ADD CONSTRAINT "sales_link_workspace_id_page_id_fkey" FOREIGN KEY ("workspace_id", "page_id") REFERENCES "page"("workspace_id", "id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- Everything below is maintained by hand. Prisma does not model it.

-- A workspace goes in one statement.
ALTER TABLE "company" ALTER CONSTRAINT "company_workspace_id_owner_id_fkey" DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE "contact" ALTER CONSTRAINT "contact_workspace_id_owner_id_fkey" DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE "contact" ADD CONSTRAINT "contact_trashed_with" CHECK (NOT "trashed_with_company" OR ("trashed_at" IS NOT NULL AND "company_id" IS NOT NULL));
ALTER TABLE "contact_email" ADD CONSTRAINT "contact_email_lower_case" CHECK ("address" = lower("address"));
ALTER TABLE "sales_link" ADD CONSTRAINT "sales_link_target" CHECK (
  ("page_id" IS NOT NULL AND "url" IS NULL AND "title" IS NULL)
  OR ("page_id" IS NULL AND "url" IS NOT NULL AND "title" IS NOT NULL)
);
ALTER TABLE "work_event" DROP CONSTRAINT "work_event_of_one", ADD CONSTRAINT "work_event_of_one" CHECK (
  num_nonnulls("issue_id", "project_id", "company_id", "contact_id") = 1
);
CREATE INDEX "work_event_workspace_id_company_id_created_at_idx" ON "work_event" ("workspace_id", "company_id", "created_at") WHERE "company_id" IS NOT NULL;
CREATE INDEX "work_event_workspace_id_contact_id_created_at_idx" ON "work_event" ("workspace_id", "contact_id", "created_at") WHERE "contact_id" IS NOT NULL;

GRANT SELECT, INSERT, UPDATE ("name", "website", "domain", "about", "relationship", "owner_id", "main_contact_id", "trashed_at") ON "company" TO company_app;
-- A contact can be deleted at once, for someone who asks for it.
GRANT SELECT, INSERT, UPDATE ("name", "role", "company_id", "phone", "link", "owner_id", "do_not_contact", "trashed_at", "trashed_with_company"), DELETE ON "contact" TO company_app;
GRANT SELECT, INSERT, DELETE ON "contact_email" TO company_app;
GRANT SELECT, INSERT, DELETE ON "company_label" TO company_app;
GRANT SELECT, INSERT, DELETE ON "sales_link" TO company_app;

ALTER TABLE "company" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "contact" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "contact_email" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "company_label" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "sales_link" ENABLE ROW LEVEL SECURITY;

CREATE POLICY visible ON "company" USING (
  workspace_id = scope_workspace()
  AND (trashed_at IS NULL OR trashed_at > now() - interval '30 days')
);
CREATE POLICY visible ON "contact" USING (
  workspace_id = scope_workspace()
  AND (trashed_at IS NULL OR trashed_at > now() - interval '30 days')
);
CREATE POLICY visible ON "contact_email" USING (
  workspace_id = scope_workspace()
  AND EXISTS (SELECT 1 FROM "contact" c WHERE c.workspace_id = "contact_email".workspace_id AND c.id = contact_id)
);
CREATE POLICY visible ON "company_label" USING (
  workspace_id = scope_workspace()
  AND EXISTS (SELECT 1 FROM "company" c WHERE c.workspace_id = "company_label".workspace_id AND c.id = company_id)
);
-- As for the links of a project.
CREATE POLICY visible ON "sales_link" USING (
  workspace_id = scope_workspace()
  AND EXISTS (SELECT 1 FROM "company" c WHERE c.workspace_id = "sales_link".workspace_id AND c.id = company_id)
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
    ELSE EXISTS (SELECT 1 FROM "contact" c WHERE c.workspace_id = "work_event".workspace_id AND c.id = contact_id)
  END
);

-- The only way to delete a company, and that of every contact that nobody deleted at once. It holds
-- the workspace first, as for projects. With one workspace it takes only that one, whose domains and
-- addresses are then free at once.
CREATE FUNCTION purge_expired_customers(one uuid DEFAULT NULL) RETURNS void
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
      )
    ) ORDER BY w.id FOR UPDATE OF w SKIP LOCKED LOOP
      DELETE FROM public."contact" WHERE workspace_id = held AND trashed_at <= now() - interval '30 days';
      DELETE FROM public."company" WHERE workspace_id = held AND trashed_at <= now() - interval '30 days';
    END LOOP;
  END
$$;
REVOKE EXECUTE ON FUNCTION purge_expired_customers(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION purge_expired_customers(uuid) TO company_app;
