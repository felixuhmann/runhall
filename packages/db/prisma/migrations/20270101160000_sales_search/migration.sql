-- AlterTable
ALTER TABLE "conversation" ADD COLUMN     "company_id" UUID,
ADD COLUMN     "deal_id" UUID;

-- AlterTable
ALTER TABLE "passage" ADD COLUMN     "activity_id" UUID,
ADD COLUMN     "company_id" UUID,
ADD COLUMN     "contact_id" UUID,
ADD COLUMN     "deal_id" UUID;

-- AddForeignKey
ALTER TABLE "passage" ADD CONSTRAINT "passage_workspace_id_company_id_fkey" FOREIGN KEY ("workspace_id", "company_id") REFERENCES "company"("workspace_id", "id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "passage" ADD CONSTRAINT "passage_workspace_id_contact_id_fkey" FOREIGN KEY ("workspace_id", "contact_id") REFERENCES "contact"("workspace_id", "id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "passage" ADD CONSTRAINT "passage_workspace_id_deal_id_fkey" FOREIGN KEY ("workspace_id", "deal_id") REFERENCES "deal"("workspace_id", "id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "passage" ADD CONSTRAINT "passage_workspace_id_activity_id_fkey" FOREIGN KEY ("workspace_id", "activity_id") REFERENCES "sales_activity"("workspace_id", "id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- Everything below is maintained by hand. Prisma does not model it.

-- Without the column, both keys would take the workspace away too.
ALTER TABLE "conversation" ADD CONSTRAINT "conversation_workspace_id_company_id_fkey"
  FOREIGN KEY ("workspace_id", "company_id") REFERENCES "company"("workspace_id", "id")
  ON DELETE SET NULL ("company_id") ON UPDATE NO ACTION;
ALTER TABLE "conversation" ADD CONSTRAINT "conversation_workspace_id_deal_id_fkey"
  FOREIGN KEY ("workspace_id", "deal_id") REFERENCES "deal"("workspace_id", "id")
  ON DELETE SET NULL ("deal_id") ON UPDATE NO ACTION;

-- One thread for each deal or company and agent, by the rule of issues.
ALTER TABLE "conversation" DROP CONSTRAINT "conversation_issue_audience",
  ADD CONSTRAINT "conversation_work_audience" CHECK (
    num_nonnulls("issue_number", "company_id", "deal_id") = 0
    OR ("agent_kind" = 'public') = ("private_to" IS NULL)
  ),
  ADD CONSTRAINT "conversation_work_on_one" CHECK (num_nonnulls("issue_number", "company_id", "deal_id") <= 1);
CREATE UNIQUE INDEX "conversation_one_for_company"
  ON "conversation"("company_id", "workspace_id", "agent_id", "private_to")
  NULLS NOT DISTINCT WHERE "company_id" IS NOT NULL;
CREATE UNIQUE INDEX "conversation_one_for_deal"
  ON "conversation"("deal_id", "workspace_id", "agent_id", "private_to")
  NULLS NOT DISTINCT WHERE "deal_id" IS NOT NULL;

ALTER TABLE "passage" DROP CONSTRAINT "passage_of_one", ADD CONSTRAINT "passage_of_one" CHECK (
  num_nonnulls("page_id", "conversation_id", "issue_id", "project_id", "company_id", "contact_id", "deal_id") = 1
  AND ("conversation_id" IS NULL) = ("position" IS NULL)
);
ALTER TABLE "passage" ADD CONSTRAINT "passage_of_activity"
  CHECK ("activity_id" IS NULL OR num_nonnulls("company_id", "deal_id") = 1);
DROP POLICY visible ON "passage";
CREATE POLICY visible ON "passage" FOR SELECT USING (
  workspace_id = scope_workspace() AND CASE
    WHEN page_id IS NOT NULL THEN page_id IN (SELECT p.id FROM "page" p WHERE p.workspace_id = scope_workspace())
    WHEN issue_id IS NOT NULL THEN issue_id IN (SELECT i.id FROM "issue" i WHERE i.workspace_id = scope_workspace())
    WHEN project_id IS NOT NULL THEN project_id IN (SELECT p.id FROM "project" p WHERE p.workspace_id = scope_workspace())
    WHEN company_id IS NOT NULL THEN company_id IN (SELECT c.id FROM "company" c WHERE c.workspace_id = scope_workspace())
    WHEN contact_id IS NOT NULL THEN contact_id IN (SELECT c.id FROM "contact" c WHERE c.workspace_id = scope_workspace())
    WHEN deal_id IS NOT NULL THEN deal_id IN (SELECT d.id FROM "deal" d WHERE d.workspace_id = scope_workspace())
    ELSE conversation_id IN (SELECT c.id FROM "conversation" c WHERE c.workspace_id = scope_workspace())
  END
);

-- As for the other kinds.
CREATE INDEX "passage_workspace_id_company_id_idx" ON "passage" ("workspace_id", "company_id") WHERE "company_id" IS NOT NULL;
CREATE INDEX "passage_workspace_id_contact_id_idx" ON "passage" ("workspace_id", "contact_id") WHERE "contact_id" IS NOT NULL;
CREATE INDEX "passage_workspace_id_deal_id_idx" ON "passage" ("workspace_id", "deal_id") WHERE "deal_id" IS NOT NULL;
CREATE INDEX "passage_workspace_id_activity_id_idx" ON "passage" ("workspace_id", "activity_id") WHERE "activity_id" IS NOT NULL;
CREATE INDEX "passage_words_of_company_idx" ON "passage" USING gin ("words") WHERE "company_id" IS NOT NULL;
CREATE INDEX "passage_words_of_contact_idx" ON "passage" USING gin ("words") WHERE "contact_id" IS NOT NULL;
CREATE INDEX "passage_words_of_deal_idx" ON "passage" USING gin ("words") WHERE "deal_id" IS NOT NULL;

-- The passages of a contact and of a deal have the name of the company in their heading, so that its
-- name finds them. New ones, so that a worker reads their meaning again.
CREATE FUNCTION index_contacts(within uuid, changed uuid[]) RETURNS void
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  DELETE FROM public."passage" p WHERE p.workspace_id = within AND p.contact_id = ANY(changed);
  INSERT INTO public."passage" (workspace_id, contact_id, heading, text)
    SELECT c.workspace_id, c.id, concat_ws(' · ', c.name, company.name), concat_ws(' · ', c.role, (
      SELECT string_agg(e.address, ' · ' ORDER BY e.created_at, e.address) FROM public."contact_email" e
      WHERE e.workspace_id = c.workspace_id AND e.contact_id = c.id
    ), c.phone, c.link)
    FROM public."contact" c
    LEFT JOIN public."company" company ON company.workspace_id = c.workspace_id AND company.id = c.company_id
    WHERE c.workspace_id = within AND c.id = ANY(changed);
END $$;
CREATE FUNCTION index_deals(within uuid, changed uuid[]) RETURNS void
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  DELETE FROM public."passage" p
    WHERE p.workspace_id = within AND p.deal_id = ANY(changed) AND p.activity_id IS NULL;
  INSERT INTO public."passage" (workspace_id, deal_id, heading, text)
    SELECT DISTINCT d.workspace_id, d.id, concat_ws(' · ', d.name, company.name), part
    FROM public."deal" d
    JOIN public."company" company ON company.workspace_id = d.workspace_id AND company.id = d.company_id
    CROSS JOIN LATERAL public.passages_in(d.description) part
    WHERE d.workspace_id = within AND d.id = ANY(changed);
END $$;
CREATE FUNCTION index_companies(within uuid, changed uuid[]) RETURNS void
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  DELETE FROM public."passage" p
    WHERE p.workspace_id = within AND p.company_id = ANY(changed) AND p.activity_id IS NULL;
  INSERT INTO public."passage" (workspace_id, company_id, heading, text)
    SELECT DISTINCT c.workspace_id, c.id, concat_ws(' · ', c.name, c.domain), part
    FROM public."company" c CROSS JOIN LATERAL public.passages_in(coalesce(c.about, '')) part
    WHERE c.workspace_id = within AND c.id = ANY(changed);
END $$;

CREATE FUNCTION index_company() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  PERFORM public.index_companies(NEW.workspace_id, ARRAY[NEW.id]);
  IF TG_OP = 'UPDATE' AND NEW.name <> OLD.name THEN
    PERFORM public.index_contacts(NEW.workspace_id, ARRAY(
      SELECT c.id FROM public."contact" c WHERE c.workspace_id = NEW.workspace_id AND c.company_id = NEW.id
    ));
    PERFORM public.index_deals(NEW.workspace_id, ARRAY(
      SELECT d.id FROM public."deal" d WHERE d.workspace_id = NEW.workspace_id AND d.company_id = NEW.id
    ));
  END IF;
  RETURN NULL;
END $$;
CREATE TRIGGER index_company AFTER INSERT OR UPDATE OF "name", "domain", "about" ON "company"
  FOR EACH ROW EXECUTE FUNCTION index_company();
CREATE FUNCTION index_contact() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  PERFORM public.index_contacts(NEW.workspace_id, ARRAY[NEW.id]);
  RETURN NULL;
END $$;
CREATE TRIGGER index_contact AFTER INSERT OR UPDATE OF "name", "role", "company_id", "phone", "link" ON "contact"
  FOR EACH ROW EXECUTE FUNCTION index_contact();
-- An address also goes with its contact, which has no passages then.
CREATE FUNCTION index_contact_email() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF TG_OP <> 'INSERT' THEN
    PERFORM public.index_contacts(OLD.workspace_id, ARRAY[OLD.contact_id]);
  END IF;
  IF TG_OP <> 'DELETE' THEN
    PERFORM public.index_contacts(NEW.workspace_id, ARRAY[NEW.contact_id]);
  END IF;
  RETURN NULL;
END $$;
CREATE TRIGGER index_contact_email AFTER INSERT OR UPDATE OR DELETE ON "contact_email"
  FOR EACH ROW EXECUTE FUNCTION index_contact_email();
CREATE FUNCTION index_deal() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  PERFORM public.index_deals(NEW.workspace_id, ARRAY[NEW.id]);
  RETURN NULL;
END $$;
CREATE TRIGGER index_deal AFTER INSERT OR UPDATE OF "name", "description", "company_id" ON "deal"
  FOR EACH ROW EXECUTE FUNCTION index_deal();
-- As for a comment on an issue. One that was deleted has no words and so no passages.
CREATE FUNCTION index_sales_activity() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  DELETE FROM public."passage" p WHERE p.workspace_id = NEW.workspace_id AND p.activity_id = NEW.id;
  INSERT INTO public."passage" (workspace_id, company_id, deal_id, activity_id, heading, text)
    SELECT DISTINCT NEW.workspace_id, NEW.company_id, NEW.deal_id, NEW.id, '', part
    FROM public.passages_in(coalesce(NEW.body, '')) part WHERE part <> '';
  RETURN NULL;
END $$;
CREATE TRIGGER index_sales_activity AFTER INSERT OR UPDATE OF "body" ON "sales_activity"
  FOR EACH ROW EXECUTE FUNCTION index_sales_activity();
REVOKE EXECUTE ON FUNCTION index_companies(uuid, uuid[]), index_contacts(uuid, uuid[]), index_deals(uuid, uuid[]),
  index_company(), index_contact(), index_contact_email(), index_deal(), index_sales_activity() FROM PUBLIC;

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
      ) p WHERE p.workspace_id = w.workspace_id AND p.words @@ (w.word || ':AC')::tsquery LIMIT 1
    ) IS NULL;
  END;

-- What is there already is found too.
SELECT index_companies(workspace_id, array_agg(id)) FROM "company" GROUP BY workspace_id;
SELECT index_contacts(workspace_id, array_agg(id)) FROM "contact" GROUP BY workspace_id;
SELECT index_deals(workspace_id, array_agg(id)) FROM "deal" GROUP BY workspace_id;
INSERT INTO "passage" (workspace_id, company_id, deal_id, activity_id, heading, text)
  SELECT DISTINCT a.workspace_id, a.company_id, a.deal_id, a.id, '', part
  FROM "sales_activity" a CROSS JOIN LATERAL passages_in(a.body) part WHERE a.body IS NOT NULL AND part <> '';
