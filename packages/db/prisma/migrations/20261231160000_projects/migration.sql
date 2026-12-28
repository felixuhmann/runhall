-- CreateEnum
CREATE TYPE "project_status" AS ENUM ('backlog', 'planned', 'in_progress', 'completed', 'canceled');

-- AlterTable
ALTER TABLE "passage" ADD COLUMN     "project_id" UUID;

-- AlterTable
ALTER TABLE "issue" ADD COLUMN     "milestone_id" UUID,
ADD COLUMN     "project_id" UUID;

-- AlterTable
ALTER TABLE "work_event" ADD COLUMN     "project_id" UUID,
ALTER COLUMN "issue_id" DROP NOT NULL;

-- CreateTable
CREATE TABLE "project" (
    "workspace_id" UUID NOT NULL,
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "summary" TEXT,
    "lead_id" UUID,
    "status" "project_status" NOT NULL,
    "start_on" DATE,
    "target_on" DATE,
    "trashed_at" TIMESTAMPTZ(3),

    CONSTRAINT "project_pkey" PRIMARY KEY ("workspace_id","id")
);

-- CreateTable
CREATE TABLE "milestone" (
    "workspace_id" UUID NOT NULL,
    "project_id" UUID NOT NULL,
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "due_on" DATE NOT NULL,

    CONSTRAINT "milestone_pkey" PRIMARY KEY ("workspace_id","project_id","id")
);

-- CreateTable
CREATE TABLE "project_link" (
    "workspace_id" UUID NOT NULL,
    "project_id" UUID NOT NULL,
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "is_home" BOOLEAN NOT NULL,
    "page_id" UUID,
    "url" TEXT,
    "title" TEXT,

    CONSTRAINT "project_link_pkey" PRIMARY KEY ("workspace_id","project_id","id")
);

-- CreateIndex
CREATE INDEX "project_workspace_id_lead_id_idx" ON "project"("workspace_id", "lead_id");

-- CreateIndex
CREATE INDEX "project_link_workspace_id_page_id_idx" ON "project_link"("workspace_id", "page_id");

-- CreateIndex
CREATE UNIQUE INDEX "project_link_workspace_id_project_id_page_id_key" ON "project_link"("workspace_id", "project_id", "page_id");

-- CreateIndex
CREATE UNIQUE INDEX "project_link_workspace_id_project_id_url_key" ON "project_link"("workspace_id", "project_id", "url");

-- CreateIndex
CREATE INDEX "issue_workspace_id_project_id_milestone_id_idx" ON "issue"("workspace_id", "project_id", "milestone_id");

-- AddForeignKey
ALTER TABLE "passage" ADD CONSTRAINT "passage_workspace_id_project_id_fkey" FOREIGN KEY ("workspace_id", "project_id") REFERENCES "project"("workspace_id", "id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "issue" ADD CONSTRAINT "issue_workspace_id_project_id_fkey" FOREIGN KEY ("workspace_id", "project_id") REFERENCES "project"("workspace_id", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- An issue outlives its milestone and keeps its project.
ALTER TABLE "issue" ADD CONSTRAINT "issue_workspace_id_project_id_milestone_id_fkey" FOREIGN KEY ("workspace_id", "project_id", "milestone_id") REFERENCES "milestone"("workspace_id", "project_id", "id") ON DELETE SET NULL ("milestone_id") ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "work_event" ADD CONSTRAINT "work_event_workspace_id_project_id_fkey" FOREIGN KEY ("workspace_id", "project_id") REFERENCES "project"("workspace_id", "id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "project" ADD CONSTRAINT "project_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "project" ADD CONSTRAINT "project_workspace_id_lead_id_fkey" FOREIGN KEY ("workspace_id", "lead_id") REFERENCES "actor"("workspace_id", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "milestone" ADD CONSTRAINT "milestone_workspace_id_project_id_fkey" FOREIGN KEY ("workspace_id", "project_id") REFERENCES "project"("workspace_id", "id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "project_link" ADD CONSTRAINT "project_link_workspace_id_project_id_fkey" FOREIGN KEY ("workspace_id", "project_id") REFERENCES "project"("workspace_id", "id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "project_link" ADD CONSTRAINT "project_link_workspace_id_page_id_fkey" FOREIGN KEY ("workspace_id", "page_id") REFERENCES "page"("workspace_id", "id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- Everything below is maintained by hand. Prisma does not model it.

-- A workspace goes in one statement.
ALTER TABLE "issue" ALTER CONSTRAINT "issue_workspace_id_project_id_fkey" DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE "project" ALTER CONSTRAINT "project_workspace_id_lead_id_fkey" DEFERRABLE INITIALLY DEFERRED;

-- The key to the milestone is not checked at all while the project is null.
ALTER TABLE "issue" ADD CONSTRAINT "issue_milestone" CHECK ("milestone_id" IS NULL OR "project_id" IS NOT NULL);
ALTER TABLE "work_event" ADD CONSTRAINT "work_event_of_one" CHECK (num_nonnulls("issue_id", "project_id") = 1);
ALTER TABLE "project_link" ADD CONSTRAINT "project_link_target" CHECK (
  ("page_id" IS NOT NULL AND "url" IS NULL AND "title" IS NULL)
  OR ("page_id" IS NULL AND "url" IS NOT NULL AND "title" IS NOT NULL AND NOT "is_home")
);
CREATE UNIQUE INDEX "project_home" ON "project_link" ("workspace_id", "project_id") WHERE "is_home";
CREATE UNIQUE INDEX "project_of_home" ON "project_link" ("workspace_id", "page_id") WHERE "is_home";

-- Of the rows about projects alone, which are few beside those about everything else.
CREATE UNIQUE INDEX "passage_workspace_id_project_id_key" ON "passage" ("workspace_id", "project_id") WHERE "project_id" IS NOT NULL;
CREATE INDEX "work_event_workspace_id_project_id_created_at_idx" ON "work_event" ("workspace_id", "project_id", "created_at") WHERE "project_id" IS NOT NULL;

GRANT UPDATE ("project_id", "milestone_id") ON "issue" TO company_app;
GRANT SELECT, INSERT, UPDATE ("name", "summary", "lead_id", "status", "start_on", "target_on", "trashed_at") ON "project" TO company_app;
GRANT SELECT, INSERT, UPDATE ("name", "due_on"), DELETE ON "milestone" TO company_app;
GRANT SELECT, INSERT, DELETE ON "project_link" TO company_app;

ALTER TABLE "project" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "milestone" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "project_link" ENABLE ROW LEVEL SECURITY;

CREATE POLICY visible ON "project" USING (
  workspace_id = scope_workspace()
  AND (trashed_at IS NULL OR trashed_at > now() - interval '30 days')
);
CREATE POLICY visible ON "milestone" USING (
  workspace_id = scope_workspace()
  AND EXISTS (SELECT 1 FROM "project" p WHERE p.workspace_id = "milestone".workspace_id AND p.id = project_id)
);
-- A page that someone cannot open is not even counted for them, and one in Trash for nobody.
CREATE POLICY visible ON "project_link" USING (
  workspace_id = scope_workspace()
  AND EXISTS (SELECT 1 FROM "project" p WHERE p.workspace_id = "project_link".workspace_id AND p.id = project_id)
  AND (page_id IS NULL OR EXISTS (
    SELECT 1 FROM "page" p
    WHERE p.workspace_id = "project_link".workspace_id AND p.id = page_id AND p.trashed_at IS NULL
  ))
);
DROP POLICY visible ON "work_event";
CREATE POLICY visible ON "work_event" USING (
  workspace_id = scope_workspace() AND CASE
    WHEN issue_id IS NOT NULL
      THEN EXISTS (SELECT 1 FROM "issue" i WHERE i.workspace_id = "work_event".workspace_id AND i.id = issue_id)
    ELSE EXISTS (SELECT 1 FROM "project" p WHERE p.workspace_id = "work_event".workspace_id AND p.id = project_id)
  END
);

-- The only way to delete a project. Its issues lose it and are not deleted, and neither is its page.
-- Whoever writes holds the workspace first and an issue after it, and so does this. It leaves out a
-- workspace that someone holds, and the next hour takes it. Until then the policy hides the project.
CREATE FUNCTION purge_expired_projects() RETURNS void
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
  DECLARE held uuid;
  BEGIN
    FOR held IN SELECT w.id FROM public."workspace" w WHERE EXISTS (
      SELECT 1 FROM public."project" p
      WHERE p.workspace_id = w.id AND p.trashed_at <= now() - interval '30 days'
    ) ORDER BY w.id FOR UPDATE OF w SKIP LOCKED LOOP
      UPDATE public."issue" i SET project_id = NULL, milestone_id = NULL FROM public."project" p
        WHERE i.workspace_id = held AND p.workspace_id = held AND p.id = i.project_id
          AND p.trashed_at <= now() - interval '30 days';
      DELETE FROM public."project" WHERE workspace_id = held AND trashed_at <= now() - interval '30 days';
    END LOOP;
  END
$$;
REVOKE EXECUTE ON FUNCTION purge_expired_projects() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION purge_expired_projects() TO company_app;

ALTER TABLE "passage" DROP CONSTRAINT "passage_of_one", ADD CONSTRAINT "passage_of_one" CHECK (
  num_nonnulls("page_id", "conversation_id", "issue_id", "project_id") = 1
  AND ("conversation_id" IS NULL) = ("position" IS NULL)
);
DROP POLICY visible ON "passage";
CREATE POLICY visible ON "passage" FOR SELECT USING (
  workspace_id = scope_workspace() AND CASE
    WHEN page_id IS NOT NULL THEN page_id IN (SELECT p.id FROM "page" p WHERE p.workspace_id = scope_workspace())
    WHEN issue_id IS NOT NULL THEN issue_id IN (SELECT i.id FROM "issue" i WHERE i.workspace_id = scope_workspace())
    WHEN project_id IS NOT NULL THEN project_id IN (SELECT p.id FROM "project" p WHERE p.workspace_id = scope_workspace())
    ELSE conversation_id IN (SELECT c.id FROM "conversation" c WHERE c.workspace_id = scope_workspace())
  END
);

-- One passage with the name and the summary. A new one, so that a worker reads its meaning again.
CREATE FUNCTION index_project() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  DELETE FROM public."passage" p WHERE p.workspace_id = NEW.workspace_id AND p.project_id = NEW.id;
  INSERT INTO public."passage" (workspace_id, project_id, heading, text)
    VALUES (NEW.workspace_id, NEW.id, NEW.name, coalesce(NEW.summary, ''));
  RETURN NULL;
END $$;
CREATE TRIGGER index_project AFTER INSERT OR UPDATE OF "name", "summary" ON "project"
  FOR EACH ROW EXECUTE FUNCTION index_project();
REVOKE EXECUTE ON FUNCTION index_project() FROM PUBLIC;

-- As for the other kinds.
CREATE INDEX "passage_words_of_project_idx" ON "passage" USING gin ("words") WHERE "project_id" IS NOT NULL;
CREATE OR REPLACE FUNCTION passages_with(owner text, weights real[], wanted tsquery) RETURNS TABLE (id uuid, rank real)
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
        AND p.workspace_id = public.scope_workspace() AND p.words @@ wanted
    UNION ALL SELECT p.id, ts_rank(weights, p.words, wanted) FROM public."passage" p
      WHERE owner = 'project_id' AND p.project_id IS NOT NULL
        AND p.workspace_id = public.scope_workspace() AND p.words @@ wanted;
  END;
CREATE OR REPLACE FUNCTION purge_words() RETURNS void
  LANGUAGE sql SECURITY DEFINER SET search_path = '' SET enable_seqscan = off
  BEGIN ATOMIC
    DELETE FROM public."word" w WHERE (
      SELECT true FROM (
        SELECT workspace_id, words FROM public."passage" WHERE page_id IS NOT NULL
        UNION ALL SELECT workspace_id, words FROM public."passage" WHERE conversation_id IS NOT NULL
        UNION ALL SELECT workspace_id, words FROM public."passage" WHERE issue_id IS NOT NULL
        UNION ALL SELECT workspace_id, words FROM public."passage" WHERE project_id IS NOT NULL
      ) p WHERE p.workspace_id = w.workspace_id AND p.words @@ (w.word || ':AC')::tsquery LIMIT 1
    ) IS NULL;
  END;
