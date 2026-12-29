-- Whether anybody changed a field or its choices since it was made. Undoing an import leaves such a field.
ALTER TABLE "sales_field" ADD COLUMN     "is_changed" BOOLEAN NOT NULL DEFAULT false;
GRANT UPDATE ("is_changed") ON "sales_field" TO company_app;

-- As before, but an import of more than 30 days ago is over for both, also before the worker purges it.
CREATE OR REPLACE FUNCTION changed_since_import(one uuid) RETURNS TABLE (id uuid)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' SET enable_nestloop = off AS $$
  WITH record AS MATERIALIZED (
    SELECT r.*, i.created_at AS since
    FROM public."sales_import" i
    JOIN public."sales_import_record" r ON r.workspace_id = i.workspace_id AND r.import_id = i.id
    WHERE i.workspace_id = public.scope_workspace() AND i.id = one AND i.created_at > now() - interval '30 days'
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
CREATE OR REPLACE FUNCTION undo_sales_import(one uuid) RETURNS void
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' SET enable_nestloop = off AS $$
  DECLARE
    held uuid := public.scope_workspace();
    undone uuid[];
  BEGIN
    PERFORM FROM public."sales_import" i WHERE i.workspace_id = held AND i.id = one AND i.undone_at IS NULL
      AND i.created_at > now() - interval '30 days';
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
        AND NOT f.is_changed AND NOT EXISTS (SELECT 1 FROM public."sales_field_value" v WHERE v.workspace_id = held AND v.field_id = f.id);
    UPDATE public."sales_import" i SET undone_at = now() WHERE i.workspace_id = held AND i.id = one;
  END
$$;

-- Takes a deleted label, stage, field or choice out of the saved views, which would otherwise hide everything.
CREATE FUNCTION forget_in_views() RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
  BEGIN
    UPDATE public."saved_view" v SET "revision" = v."revision" + 1, "settings" = v."settings" || CASE TG_TABLE_NAME
      WHEN 'label' THEN jsonb_build_object('label', (v."settings"->'label') - OLD."id"::text)
      WHEN 'deal_stage' THEN jsonb_build_object('stage', (v."settings"->'stage') - OLD."id"::text)
      ELSE jsonb_build_object(
        'order', CASE v."settings"->>'order' WHEN OLD."id"::text THEN 'closes' ELSE v."settings"->>'order' END,
        'fields', (
          SELECT coalesce(jsonb_agg(f.kept ORDER BY f.place), '[]') FROM (
            SELECT CASE WHEN e.filter ? 'choices'
              THEN e.filter || jsonb_build_object('choices', (e.filter->'choices') - OLD."id"::text)
              ELSE e.filter END AS kept, e.place
            FROM jsonb_array_elements(v."settings"->'fields') WITH ORDINALITY AS e (filter, place)
            WHERE e.filter->>'fieldId' <> OLD."id"::text
          ) f WHERE f.kept->'choices' IS DISTINCT FROM '[]'::jsonb
        )
      ) END
    WHERE v."workspace_id" = OLD."workspace_id" AND v."settings"::text LIKE '%' || OLD."id"::text || '%';
    RETURN NULL;
  END
$$;
CREATE TRIGGER forget_in_views AFTER DELETE ON "label" FOR EACH ROW EXECUTE FUNCTION forget_in_views();
CREATE TRIGGER forget_in_views AFTER DELETE ON "deal_stage" FOR EACH ROW EXECUTE FUNCTION forget_in_views();
CREATE TRIGGER forget_in_views AFTER DELETE ON "sales_field" FOR EACH ROW EXECUTE FUNCTION forget_in_views();
CREATE TRIGGER forget_in_views AFTER DELETE ON "sales_field_choice" FOR EACH ROW EXECUTE FUNCTION forget_in_views();
