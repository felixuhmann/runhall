-- CreateTable
CREATE TABLE "sales_import" (
    "workspace_id" UUID NOT NULL,
    "id" UUID NOT NULL,
    "kind" "sales_kind" NOT NULL,
    "file" TEXT NOT NULL,
    "actor_id" UUID NOT NULL,
    "new_count" INTEGER NOT NULL,
    "known_count" INTEGER NOT NULL,
    "left_out_count" INTEGER NOT NULL,
    "company_count" INTEGER NOT NULL,
    "field_ids" UUID[],
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT clock_timestamp(),
    "undone_at" TIMESTAMPTZ(3),

    CONSTRAINT "sales_import_pkey" PRIMARY KEY ("workspace_id","id")
);

-- CreateTable
CREATE TABLE "sales_import_record" (
    "workspace_id" UUID NOT NULL,
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "import_id" UUID NOT NULL,
    "company_id" UUID,
    "contact_id" UUID,
    "deal_id" UUID,
    "is_new" BOOLEAN NOT NULL,
    "filled" JSONB NOT NULL,

    CONSTRAINT "sales_import_record_pkey" PRIMARY KEY ("workspace_id","id")
);

-- CreateTable
CREATE TABLE "former_customer" (
    "workspace_id" UUID NOT NULL,
    "id" UUID NOT NULL,
    "company_id" UUID,
    "contact_id" UUID,
    "domain" TEXT,

    CONSTRAINT "former_customer_pkey" PRIMARY KEY ("workspace_id","id")
);

-- CreateIndex
CREATE INDEX "sales_import_record_workspace_id_company_id_idx" ON "sales_import_record"("workspace_id", "company_id");

-- CreateIndex
CREATE INDEX "sales_import_record_workspace_id_contact_id_idx" ON "sales_import_record"("workspace_id", "contact_id");

-- CreateIndex
CREATE INDEX "sales_import_record_workspace_id_deal_id_idx" ON "sales_import_record"("workspace_id", "deal_id");

-- CreateIndex
CREATE UNIQUE INDEX "sales_import_record_workspace_id_import_id_company_id_key" ON "sales_import_record"("workspace_id", "import_id", "company_id");

-- CreateIndex
CREATE UNIQUE INDEX "sales_import_record_workspace_id_import_id_contact_id_key" ON "sales_import_record"("workspace_id", "import_id", "contact_id");

-- CreateIndex
CREATE UNIQUE INDEX "sales_import_record_workspace_id_import_id_deal_id_key" ON "sales_import_record"("workspace_id", "import_id", "deal_id");

-- CreateIndex
CREATE INDEX "former_customer_workspace_id_company_id_idx" ON "former_customer"("workspace_id", "company_id");

-- CreateIndex
CREATE INDEX "former_customer_workspace_id_contact_id_idx" ON "former_customer"("workspace_id", "contact_id");

-- CreateIndex
CREATE UNIQUE INDEX "former_customer_workspace_id_domain_key" ON "former_customer"("workspace_id", "domain");

-- AddForeignKey
ALTER TABLE "sales_import" ADD CONSTRAINT "sales_import_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_import" ADD CONSTRAINT "sales_import_workspace_id_actor_id_fkey" FOREIGN KEY ("workspace_id", "actor_id") REFERENCES "actor"("workspace_id", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "sales_import_record" ADD CONSTRAINT "sales_import_record_workspace_id_import_id_fkey" FOREIGN KEY ("workspace_id", "import_id") REFERENCES "sales_import"("workspace_id", "id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "sales_import_record" ADD CONSTRAINT "sales_import_record_workspace_id_company_id_fkey" FOREIGN KEY ("workspace_id", "company_id") REFERENCES "company"("workspace_id", "id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "sales_import_record" ADD CONSTRAINT "sales_import_record_workspace_id_contact_id_fkey" FOREIGN KEY ("workspace_id", "contact_id") REFERENCES "contact"("workspace_id", "id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "sales_import_record" ADD CONSTRAINT "sales_import_record_workspace_id_deal_id_fkey" FOREIGN KEY ("workspace_id", "deal_id") REFERENCES "deal"("workspace_id", "id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "former_customer" ADD CONSTRAINT "former_customer_workspace_id_company_id_fkey" FOREIGN KEY ("workspace_id", "company_id") REFERENCES "company"("workspace_id", "id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "former_customer" ADD CONSTRAINT "former_customer_workspace_id_contact_id_fkey" FOREIGN KEY ("workspace_id", "contact_id") REFERENCES "contact"("workspace_id", "id") ON DELETE CASCADE ON UPDATE NO ACTION;


-- Everything below is maintained by hand. Prisma does not model it.

-- A workspace goes in one statement.
ALTER TABLE "sales_import" ALTER CONSTRAINT "sales_import_workspace_id_actor_id_fkey" DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE "sales_import_record" ADD CONSTRAINT "sales_import_record_of_one" CHECK (num_nonnulls("company_id", "contact_id", "deal_id") = 1);
ALTER TABLE "former_customer" ADD CONSTRAINT "former_customer_of_one" CHECK (
  num_nonnulls("company_id", "contact_id") = 1 AND ("domain" IS NULL OR "company_id" IS NOT NULL)
);

GRANT SELECT, INSERT ON "sales_import" TO company_app;
GRANT SELECT, INSERT ON "sales_import_record" TO company_app;
GRANT SELECT ON "former_customer" TO company_app;

ALTER TABLE "sales_import" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "sales_import_record" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "former_customer" ENABLE ROW LEVEL SECURITY;

CREATE POLICY visible ON "sales_import" USING (
  workspace_id = scope_workspace() AND created_at > now() - interval '30 days'
);
CREATE POLICY own ON "sales_import" AS RESTRICTIVE FOR INSERT WITH CHECK (actor_id = scope_actor());
CREATE POLICY visible ON "sales_import_record" USING (
  workspace_id = scope_workspace()
  AND EXISTS (SELECT 1 FROM "sales_import" i WHERE i.workspace_id = "sales_import_record".workspace_id AND i.id = import_id)
);
CREATE POLICY visible ON "former_customer" USING (workspace_id = scope_workspace());

CREATE FUNCTION purge_sales_imports() RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = ''
  BEGIN ATOMIC
    DELETE FROM public."sales_import" WHERE created_at <= now() - interval '30 days';
  END;

-- Tells PostgreSQL how much there is after an import. It would find out by itself within a minute, and
-- until then plan for few rows and take seconds to add one contact.
CREATE FUNCTION count_sales() RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
  BEGIN
    ANALYZE public."company", public."contact", public."contact_email", public."deal",
      public."sales_field_value", public."sales_import_record", public."work_event";
  END
$$;

-- The records of an import that somebody changed since, which undoing it leaves alone. One that it
-- made also counts when something was added to it. It sees what the acting person cannot, such as a
-- link to a page that is hidden from them.
CREATE FUNCTION changed_since_import(one uuid) RETURNS TABLE (id uuid)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' SET enable_nestloop = off AS $$
  WITH record AS MATERIALIZED (
    SELECT r.*, i.created_at AS since
    FROM public."sales_import" i
    JOIN public."sales_import_record" r ON r.workspace_id = i.workspace_id AND r.import_id = i.id
    WHERE i.workspace_id = public.scope_workspace() AND i.id = one
  ), changed AS MATERIALIZED (
    SELECT r.id FROM record r
    JOIN public."work_event" e ON e.workspace_id = r.workspace_id AND e.company_id = r.company_id AND e.created_at > r.since
    UNION
    SELECT r.id FROM record r
    JOIN public."work_event" e ON e.workspace_id = r.workspace_id AND e.contact_id = r.contact_id AND e.created_at > r.since
    UNION
    SELECT r.id FROM record r
    JOIN public."work_event" e ON e.workspace_id = r.workspace_id AND e.deal_id = r.deal_id AND e.created_at > r.since
    UNION
    SELECT r.id FROM record r WHERE r.is_new AND r.deal_id IS NOT NULL AND (
      EXISTS (SELECT 1 FROM public."sales_activity" a WHERE a.workspace_id = r.workspace_id AND a.deal_id = r.deal_id)
      OR EXISTS (SELECT 1 FROM public."sales_link" l WHERE l.workspace_id = r.workspace_id AND l.deal_id = r.deal_id)
      OR EXISTS (SELECT 1 FROM public."issue" i WHERE i.workspace_id = r.workspace_id AND i.deal_id = r.deal_id)
      OR EXISTS (SELECT 1 FROM public."conversation" c WHERE c.workspace_id = r.workspace_id AND c.deal_id = r.deal_id)
    )
    UNION
    SELECT r.id FROM record r WHERE r.is_new AND r.contact_id IS NOT NULL AND (
      EXISTS (SELECT 1 FROM public."sales_activity_contact" a WHERE a.workspace_id = r.workspace_id AND a.contact_id = r.contact_id)
      OR EXISTS (SELECT 1 FROM public."deal_contact" d WHERE d.workspace_id = r.workspace_id AND d.contact_id = r.contact_id)
      OR EXISTS (SELECT 1 FROM public."deal" d WHERE d.workspace_id = r.workspace_id AND d.sent_by_id = r.contact_id)
      OR EXISTS (SELECT 1 FROM public."company" c WHERE c.workspace_id = r.workspace_id AND c.main_contact_id = r.contact_id)
    )
  ), undone AS MATERIALIZED (
    SELECT r.contact_id, r.deal_id FROM record r
    WHERE (r.is_new OR r.filled->'values' ? 'companyId') AND r.id NOT IN (SELECT c.id FROM changed c)
  )
  SELECT c.id FROM changed c
  UNION
  SELECT r.id FROM record r WHERE r.is_new AND r.company_id IS NOT NULL AND (
    EXISTS (
      SELECT 1 FROM public."contact" c WHERE c.workspace_id = r.workspace_id AND c.company_id = r.company_id
        AND c.id NOT IN (SELECT u.contact_id FROM undone u WHERE u.contact_id IS NOT NULL)
    ) OR EXISTS (
      SELECT 1 FROM public."deal" d WHERE d.workspace_id = r.workspace_id AND d.company_id = r.company_id
        AND d.id NOT IN (SELECT u.deal_id FROM undone u WHERE u.deal_id IS NOT NULL)
    )
    OR EXISTS (SELECT 1 FROM public."sales_activity" a WHERE a.workspace_id = r.workspace_id AND a.company_id = r.company_id)
    OR EXISTS (SELECT 1 FROM public."sales_link" l WHERE l.workspace_id = r.workspace_id AND l.company_id = r.company_id)
    OR EXISTS (SELECT 1 FROM public."project" p WHERE p.workspace_id = r.workspace_id AND p.company_id = r.company_id)
    OR EXISTS (SELECT 1 FROM public."issue" i WHERE i.workspace_id = r.workspace_id AND i.company_id = r.company_id)
    OR EXISTS (SELECT 1 FROM public."conversation" c WHERE c.workspace_id = r.workspace_id AND c.company_id = r.company_id)
  )
$$;

-- Brings back what was before an import, except for what somebody changed since, whose records are
-- left. All that it added to was empty. Needs the workspace alone.
-- Where PostgreSQL expects few rows, it would compare every record with every other one, which takes
-- longer than a request may.
CREATE FUNCTION undo_sales_import(one uuid) RETURNS void
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' SET enable_nestloop = off AS $$
  DECLARE
    held uuid := public.scope_workspace();
    undone uuid[];
  BEGIN
    PERFORM FROM public."sales_import" i WHERE i.workspace_id = held AND i.id = one AND i.undone_at IS NULL;
    IF NOT FOUND THEN
      RETURN;
    END IF;
    undone := ARRAY(
      SELECT r.id FROM public."sales_import_record" r
      WHERE r.workspace_id = held AND r.import_id = one
        AND r.id NOT IN (SELECT c.id FROM public.changed_since_import(one) c)
    );
    DELETE FROM public."work_event" e USING public."sales_import_record" r
      WHERE r.id = ANY(undone) AND NOT r.is_new AND e.workspace_id = held AND r.workspace_id = held
        AND e.kind = 'imported' AND e.detail->>'importId' = one::text
        AND coalesce(e.company_id, e.contact_id, e.deal_id) = coalesce(r.company_id, r.contact_id, r.deal_id);
    DELETE FROM public."sales_field_value" v USING public."sales_import_record" r
      WHERE r.id = ANY(undone) AND v.workspace_id = held AND r.workspace_id = held
        AND r.filled->'fieldIds' ? v.field_id::text
        AND coalesce(v.company_id, v.contact_id, v.deal_id) = coalesce(r.company_id, r.contact_id, r.deal_id);
    DELETE FROM public."company_label" l USING public."sales_import_record" r
      WHERE r.id = ANY(undone) AND l.workspace_id = held AND r.workspace_id = held
        AND l.company_id = r.company_id AND r.filled->'labelIds' ? l.label_id::text;
    DELETE FROM public."deal_label" l USING public."sales_import_record" r
      WHERE r.id = ANY(undone) AND l.workspace_id = held AND r.workspace_id = held
        AND l.deal_id = r.deal_id AND r.filled->'labelIds' ? l.label_id::text;
    DELETE FROM public."deal_contact" c USING public."sales_import_record" r
      WHERE r.id = ANY(undone) AND c.workspace_id = held AND r.workspace_id = held
        AND c.deal_id = r.deal_id AND r.filled->'contactIds' ? c.contact_id::text;
    DELETE FROM public."contact_email" e USING public."sales_import_record" r
      WHERE r.id = ANY(undone) AND e.workspace_id = held AND r.workspace_id = held
        AND e.contact_id = r.contact_id AND r.filled->'emails' ? e.address;
    UPDATE public."company" c SET
      website = CASE WHEN r.filled->'values' ? 'website' THEN NULL ELSE c.website END,
      domain = CASE WHEN r.filled->'values' ? 'domain' THEN NULL ELSE c.domain END,
      about = CASE WHEN r.filled->'values' ? 'about' THEN NULL ELSE c.about END,
      owner_id = CASE WHEN r.filled->'values' ? 'ownerId' THEN NULL ELSE c.owner_id END
      FROM public."sales_import_record" r
      WHERE r.id = ANY(undone) AND NOT r.is_new AND r.workspace_id = held AND c.workspace_id = held AND c.id = r.company_id;
    UPDATE public."contact" c SET
      role = CASE WHEN r.filled->'values' ? 'role' THEN NULL ELSE c.role END,
      company_id = CASE WHEN r.filled->'values' ? 'companyId' THEN NULL ELSE c.company_id END,
      phone = CASE WHEN r.filled->'values' ? 'phone' THEN NULL ELSE c.phone END,
      link = CASE WHEN r.filled->'values' ? 'link' THEN NULL ELSE c.link END,
      owner_id = CASE WHEN r.filled->'values' ? 'ownerId' THEN NULL ELSE c.owner_id END,
      do_not_contact = c.do_not_contact AND NOT r.filled->'values' ? 'doNotContact'
      FROM public."sales_import_record" r
      WHERE r.id = ANY(undone) AND NOT r.is_new AND r.workspace_id = held AND c.workspace_id = held AND c.id = r.contact_id;
    UPDATE public."deal" d SET
      description = CASE WHEN r.filled->'values' ? 'description' THEN '' ELSE d.description END,
      once = CASE WHEN r.filled->'values' ? 'once' THEN NULL ELSE d.once END,
      monthly = CASE WHEN r.filled->'values' ? 'monthly' THEN NULL ELSE d.monthly END,
      closes_on = CASE WHEN r.filled->'values' ? 'closesOn' THEN NULL ELSE d.closes_on END,
      source = CASE WHEN r.filled->'values' ? 'source' THEN NULL ELSE d.source END,
      sent_by_id = CASE WHEN r.filled->'values' ? 'sentById' THEN NULL ELSE d.sent_by_id END,
      main_contact_id = CASE WHEN r.filled->'values' ? 'mainContactId' THEN NULL ELSE d.main_contact_id END,
      owner_id = CASE WHEN r.filled->'values' ? 'ownerId' THEN NULL ELSE d.owner_id END
      FROM public."sales_import_record" r
      WHERE r.id = ANY(undone) AND NOT r.is_new AND r.workspace_id = held AND d.workspace_id = held AND d.id = r.deal_id;
    DELETE FROM public."deal" d USING public."sales_import_record" r
      WHERE r.id = ANY(undone) AND r.is_new AND r.workspace_id = held AND d.workspace_id = held AND d.id = r.deal_id;
    DELETE FROM public."contact" c USING public."sales_import_record" r
      WHERE r.id = ANY(undone) AND r.is_new AND r.workspace_id = held AND c.workspace_id = held AND c.id = r.contact_id;
    DELETE FROM public."company" c USING public."sales_import_record" r
      WHERE r.id = ANY(undone) AND r.is_new AND r.workspace_id = held AND c.workspace_id = held AND c.id = r.company_id;
    DELETE FROM public."sales_import_record" r WHERE r.workspace_id = held AND r.id = ANY(undone);
    DELETE FROM public."sales_field" f USING public."sales_import" i
      WHERE i.workspace_id = held AND i.id = one AND f.workspace_id = held AND f.id = ANY(i.field_ids)
        AND NOT EXISTS (SELECT 1 FROM public."sales_field_value" v WHERE v.workspace_id = held AND v.field_id = f.id);
    UPDATE public."sales_import" i SET undone_at = now() WHERE i.workspace_id = held AND i.id = one;
  END
$$;

-- What moves when a company or contact becomes another one, for both kinds. `taken` are the fields
-- whose value comes from the other one. Needs the workspace alone.
CREATE FUNCTION merge_companies(stays uuid, other uuid, taken uuid[], lost_domain text) RETURNS void
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
  DECLARE held uuid := public.scope_workspace();
  BEGIN
    UPDATE public."company" SET main_contact_id = NULL WHERE workspace_id = held AND id = other;
    UPDATE public."contact" SET company_id = stays WHERE workspace_id = held AND company_id = other;
    UPDATE public."deal" SET company_id = stays WHERE workspace_id = held AND company_id = other;
    UPDATE public."project" SET company_id = stays WHERE workspace_id = held AND company_id = other;
    UPDATE public."issue" SET company_id = stays WHERE workspace_id = held AND company_id = other;
    INSERT INTO public."company_label" (workspace_id, company_id, label_id)
      SELECT held, stays, l.label_id FROM public."company_label" l
      WHERE l.workspace_id = held AND l.company_id = other ON CONFLICT DO NOTHING;
    UPDATE public."sales_link" l SET company_id = stays WHERE l.workspace_id = held AND l.company_id = other
      AND NOT EXISTS (
        SELECT 1 FROM public."sales_link" s WHERE s.workspace_id = held AND s.company_id = stays
          AND (s.page_id = l.page_id OR s.url = l.url)
      );
    DELETE FROM public."sales_field_value" v WHERE v.workspace_id = held AND v.company_id = stays
      AND v.field_id = ANY(taken) AND EXISTS (
        SELECT 1 FROM public."sales_field_value" o
        WHERE o.workspace_id = held AND o.company_id = other AND o.field_id = v.field_id
      );
    UPDATE public."sales_field_value" v SET company_id = stays WHERE v.workspace_id = held AND v.company_id = other
      AND NOT EXISTS (
        SELECT 1 FROM public."sales_field_value" s
        WHERE s.workspace_id = held AND s.company_id = stays AND s.field_id = v.field_id
      );
    -- An agent has one thread for a company. That of the other one becomes an ordinary thread.
    UPDATE public."conversation" c SET company_id = CASE WHEN EXISTS (
        SELECT 1 FROM public."conversation" s WHERE s.workspace_id = held AND s.company_id = stays
          AND s.agent_id = c.agent_id AND s.private_to IS NOT DISTINCT FROM c.private_to
      ) THEN NULL ELSE stays END
      WHERE c.workspace_id = held AND c.company_id = other;
    -- The news of both get new numbers by time. Everyone keeps what they have not seen as news.
    WITH news AS MATERIALIZED (
      SELECT n.*, row_number() OVER (ORDER BY n.created_at, n.id)::int AS number FROM (
        SELECT a.id, a.company_id, a.position, a.created_at, a.author_id AS by FROM public."sales_activity" a
          WHERE a.workspace_id = held AND a.company_id IN (stays, other)
        UNION ALL
        SELECT e.id, e.company_id, e.position, e.created_at, e.actor_id FROM public."work_event" e
          WHERE e.workspace_id = held AND e.company_id IN (stays, other) AND e.position IS NOT NULL
      ) n
    ), activity AS (
      UPDATE public."sales_activity" a SET position = n.number, company_id = stays
      FROM news n WHERE a.workspace_id = held AND a.id = n.id
    ), event AS (
      UPDATE public."work_event" e SET position = n.number FROM news n WHERE e.workspace_id = held AND e.id = n.id
    ), total AS (
      UPDATE public."company" SET news = (SELECT count(*) FROM news) WHERE workspace_id = held AND id = stays
    )
    INSERT INTO public."sales_follower" AS f (workspace_id, company_id, user_id, following, seen)
      SELECT held, stays, both_of.user_id, bool_or(both_of.following), coalesce((
        SELECT min(n.number) - 1 FROM news n JOIN public."sales_follower" own
          ON own.workspace_id = held AND own.company_id = n.company_id AND own.user_id = both_of.user_id
        WHERE n.position > own.seen AND n.by <> both_of.user_id
      ), (SELECT count(*) FROM news))
      FROM public."sales_follower" both_of
      WHERE both_of.workspace_id = held AND both_of.company_id IN (stays, other)
      GROUP BY both_of.user_id
      ON CONFLICT (workspace_id, company_id, user_id) DO UPDATE SET following = excluded.following, seen = excluded.seen;
    UPDATE public."work_event" SET company_id = stays WHERE workspace_id = held AND company_id = other;
    UPDATE public."sales_import_record" r SET company_id = stays WHERE r.workspace_id = held AND r.company_id = other
      AND NOT EXISTS (
        SELECT 1 FROM public."sales_import_record" s
        WHERE s.workspace_id = held AND s.import_id = r.import_id AND s.company_id = stays
      );
    UPDATE public."saved_view" v SET revision = v.revision + 1, settings = jsonb_set(v.settings, '{customer}', (
        SELECT jsonb_agg(DISTINCT CASE WHEN c = other::text THEN stays::text ELSE c END)
        FROM jsonb_array_elements_text(v.settings->'customer') c
      )) WHERE v.workspace_id = held AND v.settings->'customer' ? other::text;
    UPDATE public."former_customer" SET company_id = stays WHERE workspace_id = held AND company_id = other;
    DELETE FROM public."company" WHERE workspace_id = held AND id = other;
    -- It may have lost this domain once before and taken it back.
    UPDATE public."former_customer" SET domain = NULL WHERE workspace_id = held AND domain = lost_domain;
    INSERT INTO public."former_customer" (workspace_id, id, company_id, domain) VALUES (held, other, stays, lost_domain);
  END
$$;
CREATE FUNCTION merge_contacts(stays uuid, other uuid, taken uuid[], first_address text) RETURNS void
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
  DECLARE held uuid := public.scope_workspace();
  BEGIN
    INSERT INTO public."deal_contact" (workspace_id, deal_id, contact_id)
      SELECT held, d.deal_id, stays FROM public."deal_contact" d
      WHERE d.workspace_id = held AND d.contact_id = other ON CONFLICT DO NOTHING;
    UPDATE public."deal" SET main_contact_id = stays WHERE workspace_id = held AND main_contact_id = other;
    UPDATE public."deal" SET sent_by_id = stays WHERE workspace_id = held AND sent_by_id = other;
    UPDATE public."company" c SET main_contact_id = stays WHERE c.workspace_id = held AND c.main_contact_id = other
      AND EXISTS (
        SELECT 1 FROM public."contact" k WHERE k.workspace_id = held AND k.id = stays AND k.company_id = c.id
      );
    INSERT INTO public."sales_activity_contact" (workspace_id, activity_id, contact_id)
      SELECT held, a.activity_id, stays FROM public."sales_activity_contact" a
      WHERE a.workspace_id = held AND a.contact_id = other ON CONFLICT DO NOTHING;
    -- Those of the one that stays come first, and before them the one to write to.
    UPDATE public."contact_email" e SET contact_id = stays, created_at = clock_timestamp()
      WHERE e.workspace_id = held AND e.contact_id = other;
    UPDATE public."contact_email" e SET created_at = (
        SELECT min(o.created_at) - interval '1 millisecond' FROM public."contact_email" o
        WHERE o.workspace_id = held AND o.contact_id = stays
      ) WHERE e.workspace_id = held AND e.contact_id = stays AND e.address = first_address;
    DELETE FROM public."sales_field_value" v WHERE v.workspace_id = held AND v.contact_id = stays
      AND v.field_id = ANY(taken) AND EXISTS (
        SELECT 1 FROM public."sales_field_value" o
        WHERE o.workspace_id = held AND o.contact_id = other AND o.field_id = v.field_id
      );
    UPDATE public."sales_field_value" v SET contact_id = stays WHERE v.workspace_id = held AND v.contact_id = other
      AND NOT EXISTS (
        SELECT 1 FROM public."sales_field_value" s
        WHERE s.workspace_id = held AND s.contact_id = stays AND s.field_id = v.field_id
      );
    UPDATE public."work_event" SET contact_id = stays WHERE workspace_id = held AND contact_id = other;
    UPDATE public."sales_import_record" r SET contact_id = stays WHERE r.workspace_id = held AND r.contact_id = other
      AND NOT EXISTS (
        SELECT 1 FROM public."sales_import_record" s
        WHERE s.workspace_id = held AND s.import_id = r.import_id AND s.contact_id = stays
      );
    UPDATE public."former_customer" SET contact_id = stays WHERE workspace_id = held AND contact_id = other;
    DELETE FROM public."contact" WHERE workspace_id = held AND id = other;
    INSERT INTO public."former_customer" (workspace_id, id, contact_id) VALUES (held, other, stays);
  END
$$;
REVOKE EXECUTE ON FUNCTION purge_sales_imports(), count_sales(), changed_since_import(uuid), undo_sales_import(uuid),
  merge_companies(uuid, uuid, uuid[], text), merge_contacts(uuid, uuid, uuid[], text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION purge_sales_imports(), count_sales(), changed_since_import(uuid), undo_sales_import(uuid),
  merge_companies(uuid, uuid, uuid[], text), merge_contacts(uuid, uuid, uuid[], text) TO company_app;

-- The words of a comment go with it when its company is merged into another one.
DROP TRIGGER index_sales_activity ON "sales_activity";
CREATE TRIGGER index_sales_activity AFTER INSERT OR UPDATE OF "body", "company_id" ON "sales_activity"
  FOR EACH ROW EXECUTE FUNCTION index_sales_activity();

-- An import writes thousands at once, so what is new or changed is read once for each statement and not
-- for each row. So are addresses that go, because they go with their contacts.
CREATE FUNCTION index_new_customers() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  CASE TG_TABLE_NAME
    WHEN 'company' THEN PERFORM public.index_companies(n.workspace_id, array_agg(n.id)) FROM changed n GROUP BY n.workspace_id;
    WHEN 'contact' THEN PERFORM public.index_contacts(n.workspace_id, array_agg(n.id)) FROM changed n GROUP BY n.workspace_id;
    ELSE PERFORM public.index_deals(n.workspace_id, array_agg(n.id)) FROM changed n GROUP BY n.workspace_id;
  END CASE;
  RETURN NULL;
END $$;
CREATE FUNCTION index_changed_customers() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  CASE TG_TABLE_NAME
    WHEN 'company' THEN
      PERFORM public.index_companies(n.workspace_id, array_agg(n.id))
        FROM changed n JOIN before o ON o.workspace_id = n.workspace_id AND o.id = n.id
        WHERE (n.name, n.domain, n.about) IS DISTINCT FROM (o.name, o.domain, o.about) GROUP BY n.workspace_id;
      PERFORM public.index_contacts(c.workspace_id, array_agg(c.id))
        FROM changed n JOIN before o ON o.workspace_id = n.workspace_id AND o.id = n.id
        JOIN public."contact" c ON c.workspace_id = n.workspace_id AND c.company_id = n.id
        WHERE n.name <> o.name GROUP BY c.workspace_id;
      PERFORM public.index_deals(d.workspace_id, array_agg(d.id))
        FROM changed n JOIN before o ON o.workspace_id = n.workspace_id AND o.id = n.id
        JOIN public."deal" d ON d.workspace_id = n.workspace_id AND d.company_id = n.id
        WHERE n.name <> o.name GROUP BY d.workspace_id;
    WHEN 'contact' THEN
      PERFORM public.index_contacts(n.workspace_id, array_agg(n.id))
        FROM changed n JOIN before o ON o.workspace_id = n.workspace_id AND o.id = n.id
        WHERE (n.name, n.role, n.company_id, n.phone, n.link)
          IS DISTINCT FROM (o.name, o.role, o.company_id, o.phone, o.link) GROUP BY n.workspace_id;
    ELSE
      PERFORM public.index_deals(n.workspace_id, array_agg(n.id))
        FROM changed n JOIN before o ON o.workspace_id = n.workspace_id AND o.id = n.id
        WHERE (n.name, n.description, n.company_id) IS DISTINCT FROM (o.name, o.description, o.company_id)
        GROUP BY n.workspace_id;
  END CASE;
  RETURN NULL;
END $$;
CREATE FUNCTION index_contact_emails() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  PERFORM public.index_contacts(c.workspace_id, array_agg(DISTINCT c.contact_id)) FROM changed c GROUP BY c.workspace_id;
  RETURN NULL;
END $$;
REVOKE EXECUTE ON FUNCTION index_new_customers(), index_changed_customers(), index_contact_emails() FROM PUBLIC;
DROP TRIGGER index_company ON "company";
DROP FUNCTION index_company();
CREATE TRIGGER index_changed_companies AFTER UPDATE ON "company"
  REFERENCING OLD TABLE AS before NEW TABLE AS changed FOR EACH STATEMENT EXECUTE FUNCTION index_changed_customers();
CREATE TRIGGER index_new_companies AFTER INSERT ON "company"
  REFERENCING NEW TABLE AS changed FOR EACH STATEMENT EXECUTE FUNCTION index_new_customers();
DROP TRIGGER index_contact ON "contact";
DROP FUNCTION index_contact();
CREATE TRIGGER index_changed_contacts AFTER UPDATE ON "contact"
  REFERENCING OLD TABLE AS before NEW TABLE AS changed FOR EACH STATEMENT EXECUTE FUNCTION index_changed_customers();
CREATE TRIGGER index_new_contacts AFTER INSERT ON "contact"
  REFERENCING NEW TABLE AS changed FOR EACH STATEMENT EXECUTE FUNCTION index_new_customers();
DROP TRIGGER index_deal ON "deal";
DROP FUNCTION index_deal();
CREATE TRIGGER index_changed_deals AFTER UPDATE ON "deal"
  REFERENCING OLD TABLE AS before NEW TABLE AS changed FOR EACH STATEMENT EXECUTE FUNCTION index_changed_customers();
CREATE TRIGGER index_new_deals AFTER INSERT ON "deal"
  REFERENCING NEW TABLE AS changed FOR EACH STATEMENT EXECUTE FUNCTION index_new_customers();
DROP TRIGGER index_contact_email ON "contact_email";
CREATE TRIGGER index_contact_email AFTER UPDATE ON "contact_email"
  FOR EACH ROW EXECUTE FUNCTION index_contact_email();
CREATE TRIGGER index_new_contact_emails AFTER INSERT ON "contact_email"
  REFERENCING NEW TABLE AS changed FOR EACH STATEMENT EXECUTE FUNCTION index_contact_emails();
CREATE TRIGGER index_old_contact_emails AFTER DELETE ON "contact_email"
  REFERENCING OLD TABLE AS changed FOR EACH STATEMENT EXECUTE FUNCTION index_contact_emails();
