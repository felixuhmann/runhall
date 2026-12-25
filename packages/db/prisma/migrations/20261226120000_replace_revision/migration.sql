-- The editor saves as a person writes. For ten minutes, each save takes the place of their last one.
ALTER TABLE "page_revision" ADD COLUMN "started_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;
UPDATE "page_revision" SET "started_at" = "created_at";

GRANT DELETE ON "page_revision" TO company_app;
CREATE POLICY own_later ON "page_revision" AS RESTRICTIVE FOR DELETE USING (author_id = scope_user() AND "number" > 1);
