ALTER TABLE "issue_comment" ADD COLUMN "run_id" UUID;
CREATE INDEX "issue_comment_workspace_id_run_id_idx" ON "issue_comment"("workspace_id", "run_id");
ALTER TABLE "issue_comment" ADD CONSTRAINT "issue_comment_workspace_id_run_id_fkey" FOREIGN KEY ("workspace_id", "run_id") REFERENCES "run"("workspace_id", "id") ON DELETE SET NULL ("run_id") ON UPDATE NO ACTION;

ALTER TABLE "passage" ADD COLUMN "comment_id" UUID;
ALTER TABLE "passage" ADD CONSTRAINT "passage_workspace_id_issue_id_comment_id_fkey" FOREIGN KEY ("workspace_id", "issue_id", "comment_id") REFERENCES "issue_comment"("workspace_id", "issue_id", "id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- Everything below is maintained by hand. Prisma does not model it.

ALTER TABLE "passage" ADD CONSTRAINT "passage_of_comment" CHECK ("comment_id" IS NULL OR "issue_id" IS NOT NULL);

-- As before, and it leaves the passages of the comments alone.
CREATE OR REPLACE FUNCTION index_issue() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  DELETE FROM public."passage" p
    WHERE p.workspace_id = NEW.workspace_id AND p.issue_id = NEW.issue_id AND p.comment_id IS NULL
      AND (p.heading <> NEW.title OR p.text NOT IN (SELECT public.passages_in(NEW.body)));
  INSERT INTO public."passage" (workspace_id, issue_id, heading, text)
    SELECT DISTINCT NEW.workspace_id, NEW.issue_id, NEW.title, part FROM public.passages_in(NEW.body) part
    WHERE NOT EXISTS (
      SELECT 1 FROM public."passage" p
      WHERE p.workspace_id = NEW.workspace_id AND p.issue_id = NEW.issue_id AND p.comment_id IS NULL AND p.text = part
    );
  RETURN NULL;
END $$;

-- A comment has no heading, so that a new title of its issue does not make the worker read it again.
-- One that was deleted has no words and so no passages.
CREATE FUNCTION index_comment() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  DELETE FROM public."passage" p
    WHERE p.workspace_id = NEW.workspace_id AND p.issue_id = NEW.issue_id AND p.comment_id = NEW.id
      AND p.text NOT IN (SELECT public.passages_in(coalesce(NEW.body, '')));
  INSERT INTO public."passage" (workspace_id, issue_id, comment_id, heading, text)
    SELECT DISTINCT NEW.workspace_id, NEW.issue_id, NEW.id, '', part
    FROM public.passages_in(coalesce(NEW.body, '')) part
    WHERE part <> '' AND NOT EXISTS (
      SELECT 1 FROM public."passage" p
      WHERE p.workspace_id = NEW.workspace_id AND p.issue_id = NEW.issue_id AND p.comment_id = NEW.id AND p.text = part
    );
  RETURN NULL;
END $$;
CREATE TRIGGER index_comment AFTER INSERT OR UPDATE OF "body" ON "issue_comment" FOR EACH ROW EXECUTE FUNCTION index_comment();
REVOKE EXECUTE ON FUNCTION index_comment() FROM PUBLIC;
