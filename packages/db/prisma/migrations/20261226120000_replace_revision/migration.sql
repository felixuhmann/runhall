-- The editor saves as a person writes. A save soon after their last one takes its place in the history.
GRANT DELETE ON "page_revision" TO company_app;
CREATE POLICY own_later ON "page_revision" AS RESTRICTIVE FOR DELETE USING (author_id = scope_user() AND "number" > 1);
