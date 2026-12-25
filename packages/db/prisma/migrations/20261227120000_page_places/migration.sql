-- Where a page stands among those beside it. A new page goes last, because its time is the latest.
-- Halving a numeric is exact, so there is always room between two pages.
ALTER TABLE "page" ADD COLUMN "position" numeric NOT NULL DEFAULT extract(epoch FROM clock_timestamp());

-- The list was sorted by title so far.
UPDATE "page" p SET "position" = sorted."place" FROM (
  SELECT r."workspace_id", r."page_id", row_number() OVER (PARTITION BY r."workspace_id" ORDER BY r."title", r."page_id") AS "place"
  FROM "page_revision" r
  JOIN "page" current ON current."workspace_id" = r."workspace_id" AND current."id" = r."page_id" AND current."revision" = r."number"
) sorted
WHERE sorted."workspace_id" = p."workspace_id" AND sorted."page_id" = p."id";

-- Pages went below Home without anyone asking for that. They stand beside it now.
UPDATE "page" SET "parent_id" = NULL WHERE "parent_id" = "workspace_id";

GRANT UPDATE ("parent_id", "position") ON "page" TO company_app;

-- Whether a page is another one or somewhere below it. It reads past the policy on page, because a
-- page between the two can be hidden from the acting person.
CREATE FUNCTION is_page_within(page uuid, top uuid) RETURNS boolean
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
  RETURN EXISTS (
    WITH RECURSIVE above AS (
      SELECT p.id, p.parent_id FROM public."page" p
      WHERE p.workspace_id = public.scope_workspace() AND p.id = page
      UNION
      SELECT p.id, p.parent_id FROM public."page" p JOIN above ON p.id = above.parent_id
      WHERE p.workspace_id = public.scope_workspace()
    )
    SELECT 1 FROM above WHERE above.id = top
  );
REVOKE EXECUTE ON FUNCTION is_page_within(uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION is_page_within(uuid, uuid) TO company_app;
