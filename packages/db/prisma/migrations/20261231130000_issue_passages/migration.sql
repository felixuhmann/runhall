ALTER TABLE "passage" ADD COLUMN "issue_id" UUID;
CREATE INDEX "passage_workspace_id_issue_id_idx" ON "passage"("workspace_id", "issue_id");
ALTER TABLE "passage" ADD CONSTRAINT "passage_workspace_id_issue_id_fkey" FOREIGN KEY ("workspace_id", "issue_id") REFERENCES "issue"("workspace_id", "id") ON DELETE CASCADE ON UPDATE NO ACTION;

ALTER TABLE "issue_revision" ADD COLUMN "run_id" UUID;
CREATE INDEX "issue_revision_workspace_id_run_id_idx" ON "issue_revision"("workspace_id", "run_id");
ALTER TABLE "work_event" ADD COLUMN "run_id" UUID;
CREATE INDEX "work_event_workspace_id_run_id_idx" ON "work_event"("workspace_id", "run_id");
-- What an agent did to an issue outlives the thread in which it did it.
ALTER TABLE "issue_revision" ADD CONSTRAINT "issue_revision_workspace_id_run_id_fkey" FOREIGN KEY ("workspace_id", "run_id") REFERENCES "run"("workspace_id", "id") ON DELETE SET NULL ("run_id") ON UPDATE NO ACTION;
ALTER TABLE "work_event" ADD CONSTRAINT "work_event_workspace_id_run_id_fkey" FOREIGN KEY ("workspace_id", "run_id") REFERENCES "run"("workspace_id", "id") ON DELETE SET NULL ("run_id") ON UPDATE NO ACTION;

-- Everything below is maintained by hand. Prisma does not model it.

ALTER TABLE "passage" DROP CONSTRAINT "passage_of_one", ADD CONSTRAINT "passage_of_one" CHECK (
  num_nonnulls("page_id", "conversation_id", "issue_id") = 1 AND ("conversation_id" IS NULL) = ("position" IS NULL)
);
DROP POLICY visible ON "passage";
CREATE POLICY visible ON "passage" FOR SELECT USING (
  workspace_id = scope_workspace() AND CASE
    WHEN page_id IS NOT NULL THEN page_id IN (SELECT p.id FROM "page" p WHERE p.workspace_id = scope_workspace())
    WHEN issue_id IS NOT NULL THEN issue_id IN (SELECT i.id FROM "issue" i WHERE i.workspace_id = scope_workspace())
    ELSE conversation_id IN (SELECT c.id FROM "conversation" c WHERE c.workspace_id = scope_workspace())
  END
);

-- As index_page does for a page.
CREATE FUNCTION index_issue() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  DELETE FROM public."passage" p WHERE p.workspace_id = NEW.workspace_id AND p.issue_id = NEW.issue_id
    AND (p.heading <> NEW.title OR p.text NOT IN (SELECT public.passages_in(NEW.body)));
  INSERT INTO public."passage" (workspace_id, issue_id, heading, text)
    SELECT DISTINCT NEW.workspace_id, NEW.issue_id, NEW.title, part FROM public.passages_in(NEW.body) part
    WHERE NOT EXISTS (
      SELECT 1 FROM public."passage" p
      WHERE p.workspace_id = NEW.workspace_id AND p.issue_id = NEW.issue_id AND p.text = part
    );
  RETURN NULL;
END $$;
CREATE TRIGGER index_issue AFTER INSERT ON "issue_revision" FOR EACH ROW EXECUTE FUNCTION index_issue();
REVOKE EXECUTE ON FUNCTION index_issue() FROM PUBLIC;

-- One search looks only at pages, threads or issues, so each kind has an index for its words.
DROP INDEX "passage_words_idx";
CREATE INDEX "passage_words_of_page_idx" ON "passage" USING gin ("words") WHERE "page_id" IS NOT NULL;
CREATE INDEX "passage_words_of_thread_idx" ON "passage" USING gin ("words") WHERE "conversation_id" IS NOT NULL;
CREATE INDEX "passage_words_of_issue_idx" ON "passage" USING gin ("words") WHERE "issue_id" IS NOT NULL;

-- As before, among the passages that have this column. A part for another column reads nothing.
DROP FUNCTION passages_with(real[], tsquery);
CREATE FUNCTION passages_with(owner text, weights real[], wanted tsquery) RETURNS TABLE (id uuid, rank real)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
  BEGIN ATOMIC
    SELECT p.id, ts_rank(weights, p.words, wanted) FROM public."passage" p
      WHERE owner = 'page_id' AND p.page_id IS NOT NULL
        AND p.workspace_id = public.scope_workspace() AND p.words @@ wanted
    UNION ALL SELECT p.id, ts_rank(weights, p.words, wanted) FROM public."passage" p
      WHERE owner = 'conversation_id' AND p.conversation_id IS NOT NULL
        AND p.workspace_id = public.scope_workspace() AND p.words @@ wanted
    UNION ALL SELECT p.id, ts_rank(weights, p.words, wanted) FROM public."passage" p
      WHERE owner = 'issue_id' AND p.issue_id IS NOT NULL
        AND p.workspace_id = public.scope_workspace() AND p.words @@ wanted;
  END;
-- Looks up each word and stops at the first passage. As a join, or with a scan of the table, it would
-- compare every word with every passage.
CREATE OR REPLACE FUNCTION purge_words() RETURNS void
  LANGUAGE sql SECURITY DEFINER SET search_path = '' SET enable_seqscan = off
  BEGIN ATOMIC
    DELETE FROM public."word" w WHERE (
      SELECT true FROM (
        SELECT workspace_id, words FROM public."passage" WHERE page_id IS NOT NULL
        UNION ALL SELECT workspace_id, words FROM public."passage" WHERE conversation_id IS NOT NULL
        UNION ALL SELECT workspace_id, words FROM public."passage" WHERE issue_id IS NOT NULL
      ) p WHERE p.workspace_id = w.workspace_id AND p.words @@ (w.word || ':AC')::tsquery LIMIT 1
    ) IS NULL;
  END;
REVOKE EXECUTE ON FUNCTION passages_with(text, real[], tsquery) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION passages_with(text, real[], tsquery) TO company_app;
