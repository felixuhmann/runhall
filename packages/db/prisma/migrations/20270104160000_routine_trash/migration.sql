-- AlterTable
ALTER TABLE "passage" ADD COLUMN     "routine_id" UUID;

-- AlterTable
ALTER TABLE "routine" ADD COLUMN     "trashed_at" TIMESTAMPTZ(3);

-- AddForeignKey
ALTER TABLE "passage" ADD CONSTRAINT "passage_workspace_id_routine_id_fkey" FOREIGN KEY ("workspace_id", "routine_id") REFERENCES "routine"("workspace_id", "id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- Everything below is maintained by hand. Prisma does not model it.

-- Only one that is on ever begins, so nothing in Trash does.
ALTER TABLE "routine" ADD CONSTRAINT "routine_in_trash_is_off" CHECK ("trashed_at" IS NULL OR "state" <> 'on');
GRANT UPDATE ("trashed_at") ON "routine" TO company_app;

-- As before, and for one in Trash too, which is paused there. So whoever restores it reads what is gone.
CREATE OR REPLACE FUNCTION pause_routines_without() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  gone jsonb := to_jsonb(OLD);
BEGIN
  UPDATE public."routine" r SET state = 'paused', state_at = now(), next_at = NULL, paused_by = NULL,
    paused_because = jsonb_build_object('kind', 'start_gone',
      'what', CASE TG_TABLE_NAME WHEN 'deal_stage' THEN 'stage' WHEN 'membership' THEN 'person' ELSE TG_TABLE_NAME END,
      'name', coalesce(gone->>'name', (SELECT u.name FROM public."user" u WHERE u.id = (gone->>'user_id')::uuid)))
  WHERE r.workspace_id = OLD.workspace_id AND (r.state = 'on' OR (r.state = 'paused' AND r.trashed_at IS NOT NULL)) AND EXISTS (
    SELECT 1 FROM jsonb_array_elements(r."when") one, jsonb_each(one->'only') wanted
    WHERE one->>'on' = 'event' AND wanted.value->>'id' = coalesce(gone->>'id', gone->>'user_id')
  );
  RETURN NULL;
END $$;

-- As before, and like everything in Trash for 30 days.
DROP POLICY visible ON "routine";
CREATE POLICY visible ON "routine" USING (
  workspace_id = scope_workspace()
  AND (trashed_at IS NULL OR trashed_at > now() - interval '30 days')
  AND CASE
    WHEN private_to IS NULL THEN agent_id = scope_agent() OR agent_id IN (SELECT usable_agents())
    WHEN scope_agent() IS NULL THEN private_to = scope_user() AND agent_id IN (SELECT usable_agents())
    ELSE private_to = scope_private_to() AND agent_kind = 'public' AND agent_id = scope_agent()
  END
);
CREATE FUNCTION purge_expired_routines() RETURNS void
  LANGUAGE sql SECURITY DEFINER SET search_path = ''
  BEGIN ATOMIC
    DELETE FROM public."routine" WHERE trashed_at <= now() - interval '30 days';
  END;

-- What someone allowed for it counts for nothing meanwhile. An agent that does a part of its work may
-- not see the routine, so this says it.
CREATE FUNCTION routine_is_trashed(routine uuid) RETURNS boolean
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
  BEGIN ATOMIC
    SELECT EXISTS (
      SELECT 1 FROM public."routine" r
      WHERE r.workspace_id = public.scope_workspace() AND r.id = routine AND r.trashed_at IS NOT NULL
    );
  END;
REVOKE EXECUTE ON FUNCTION purge_expired_routines(), routine_is_trashed(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION purge_expired_routines(), routine_is_trashed(uuid) TO company_app;

ALTER TABLE "passage" DROP CONSTRAINT "passage_of_one", ADD CONSTRAINT "passage_of_one" CHECK (
  num_nonnulls("page_id", "conversation_id", "issue_id", "project_id", "company_id", "contact_id", "deal_id", "routine_id") = 1
  AND ("conversation_id" IS NULL) = ("position" IS NULL)
);
DROP POLICY visible ON "passage";
CREATE POLICY visible ON "passage" FOR SELECT USING (
  workspace_id = scope_workspace() AND CASE
    WHEN page_id IS NOT NULL THEN page_id IN (SELECT p.id FROM "page" p WHERE p.workspace_id = scope_workspace())
    WHEN issue_id IS NOT NULL THEN issue_id IN (SELECT i.id FROM "issue" i WHERE i.workspace_id = scope_workspace())
    WHEN project_id IS NOT NULL THEN project_id IN (SELECT p.id FROM "project" p WHERE p.workspace_id = scope_workspace())
    WHEN company_id IS NOT NULL THEN company_id IN (SELECT c.id FROM "company" c WHERE c.workspace_id = scope_workspace())
    WHEN contact_id IS NOT NULL THEN contact_id IN (SELECT c.id FROM "contact" c WHERE c.workspace_id = scope_workspace())
    WHEN deal_id IS NOT NULL THEN deal_id IN (SELECT d.id FROM "deal" d WHERE d.workspace_id = scope_workspace())
    WHEN routine_id IS NOT NULL THEN routine_id IN (SELECT r.id FROM "routine" r WHERE r.workspace_id = scope_workspace())
    ELSE conversation_id IN (SELECT c.id FROM "conversation" c WHERE c.workspace_id = scope_workspace())
  END
);

-- As for the other kinds.
CREATE INDEX "passage_workspace_id_routine_id_idx" ON "passage" ("workspace_id", "routine_id") WHERE "routine_id" IS NOT NULL;
CREATE INDEX "passage_words_of_routine_idx" ON "passage" USING gin ("words") WHERE "routine_id" IS NOT NULL;

CREATE FUNCTION index_routine() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  DELETE FROM public."passage" p WHERE p.workspace_id = NEW.workspace_id AND p.routine_id = NEW.id;
  INSERT INTO public."passage" (workspace_id, routine_id, heading, text)
    SELECT DISTINCT NEW.workspace_id, NEW.id, NEW.name, part FROM public.passages_in(NEW.instruction) part;
  RETURN NULL;
END $$;
CREATE TRIGGER index_routine AFTER INSERT ON "routine"
  FOR EACH ROW EXECUTE FUNCTION index_routine();
-- Every save writes both, and a worker reads the meaning of new passages again.
CREATE TRIGGER index_changed_routine AFTER UPDATE OF "name", "instruction" ON "routine"
  FOR EACH ROW WHEN (NEW.name <> OLD.name OR NEW.instruction <> OLD.instruction) EXECUTE FUNCTION index_routine();
REVOKE EXECUTE ON FUNCTION index_routine() FROM PUBLIC;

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
        AND p.workspace_id = public.scope_workspace() AND p.words @@ wanted
    UNION ALL SELECT p.id, ts_rank(weights, p.words, wanted) FROM public."passage" p
      WHERE owner = 'company_id' AND p.company_id IS NOT NULL
        AND p.workspace_id = public.scope_workspace() AND p.words @@ wanted
    UNION ALL SELECT p.id, ts_rank(weights, p.words, wanted) FROM public."passage" p
      WHERE owner = 'contact_id' AND p.contact_id IS NOT NULL
        AND p.workspace_id = public.scope_workspace() AND p.words @@ wanted
    UNION ALL SELECT p.id, ts_rank(weights, p.words, wanted) FROM public."passage" p
      WHERE owner = 'deal_id' AND p.deal_id IS NOT NULL
        AND p.workspace_id = public.scope_workspace() AND p.words @@ wanted
    UNION ALL SELECT p.id, ts_rank(weights, p.words, wanted) FROM public."passage" p
      WHERE owner = 'routine_id' AND p.routine_id IS NOT NULL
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
        UNION ALL SELECT workspace_id, words FROM public."passage" WHERE company_id IS NOT NULL
        UNION ALL SELECT workspace_id, words FROM public."passage" WHERE contact_id IS NOT NULL
        UNION ALL SELECT workspace_id, words FROM public."passage" WHERE deal_id IS NOT NULL
        UNION ALL SELECT workspace_id, words FROM public."passage" WHERE routine_id IS NOT NULL
      ) p WHERE p.workspace_id = w.workspace_id AND p.words @@ (w.word || ':AC')::tsquery LIMIT 1
    ) IS NULL;
  END;

-- What is there already is found too.
INSERT INTO "passage" (workspace_id, routine_id, heading, text)
  SELECT DISTINCT r.workspace_id, r.id, r.name, part FROM "routine" r CROSS JOIN LATERAL passages_in(r.instruction) part;
