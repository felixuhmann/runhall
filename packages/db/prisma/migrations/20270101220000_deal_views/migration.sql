-- CreateEnum
CREATE TYPE "view_kind" AS ENUM ('issue', 'deal');

-- All views of before are of issues. Nobody can change the kind, because no grant allows it.
ALTER TABLE "saved_view" ADD COLUMN     "kind" "view_kind" NOT NULL DEFAULT 'issue';
ALTER TABLE "saved_view" ALTER COLUMN "kind" DROP DEFAULT;

-- As before, and a view of deals follows its company too.
CREATE OR REPLACE FUNCTION merge_companies(stays uuid, other uuid, taken uuid[], lost_domain text) RETURNS void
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
    UPDATE public."saved_view" v SET revision = v.revision + 1, settings = jsonb_set(v.settings, '{company}', (
        SELECT jsonb_agg(DISTINCT CASE WHEN c = other::text THEN stays::text ELSE c END)
        FROM jsonb_array_elements_text(v.settings->'company') c
      )) WHERE v.workspace_id = held AND v.settings->'company' ? other::text;
    UPDATE public."former_customer" SET company_id = stays WHERE workspace_id = held AND company_id = other;
    DELETE FROM public."company" WHERE workspace_id = held AND id = other;
    -- It may have lost this domain once before and taken it back.
    UPDATE public."former_customer" SET domain = NULL WHERE workspace_id = held AND domain = lost_domain;
    INSERT INTO public."former_customer" (workspace_id, id, company_id, domain) VALUES (held, other, stays, lost_domain);
  END
$$;
