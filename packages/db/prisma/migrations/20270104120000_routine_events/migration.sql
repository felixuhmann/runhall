-- AlterEnum
ALTER TYPE "routine_start" ADD VALUE 'event';

-- DropIndex
DROP INDEX "routine_run_workspace_id_routine_id_due_at_key";

-- AlterTable
ALTER TABLE "routine_run" ADD COLUMN     "event" TEXT,
ADD COLUMN     "event_id" UUID;

-- CreateIndex
CREATE INDEX "routine_run_workspace_id_routine_id_due_at_idx" ON "routine_run"("workspace_id", "routine_id", "due_at");

-- CreateIndex
CREATE UNIQUE INDEX "routine_run_workspace_id_routine_id_event_id_key" ON "routine_run"("workspace_id", "routine_id", "event_id");

-- Everything below is maintained by hand. Prisma does not model it.

-- A time has one run. Two events of one moment are two.
CREATE UNIQUE INDEX "routine_run_time" ON "routine_run" ("workspace_id", "routine_id", "due_at") WHERE "event_id" IS NULL;
CREATE INDEX "routine_run_waits" ON "routine_run" ("due_at") WHERE "conversation_id" IS NULL AND "outcome" IS NULL;
CREATE INDEX "routine_with_events" ON "routine" ("workspace_id") WHERE "state" = 'on' AND "when" @> '[{"on": "event"}]';

ALTER TABLE "routine_run"
  -- As text, because the transaction that adds a value to an enum cannot use it.
  ADD CONSTRAINT "routine_run_event" CHECK (
    ("started_by"::text = 'event') = ("event_id" IS NOT NULL) AND ("event" IS NULL) = ("event_id" IS NULL)
  ),
  -- A start by an event waits here until a worker begins it.
  DROP CONSTRAINT "routine_run_thread",
  ADD CONSTRAINT "routine_run_thread" CHECK (num_nonnulls("conversation_id", "outcome", "event_id") > 0);
ALTER TABLE "routine"
  DROP CONSTRAINT "routine_only_on_has_next",
  ADD CONSTRAINT "routine_only_on_has_next" CHECK (
    CASE "state" WHEN 'on' THEN "next_at" IS NOT NULL OR "when" @> '[{"on": "event"}]' ELSE "next_at" IS NULL END
  );

GRANT UPDATE ("conversation_id") ON "routine_run" TO company_app;

-- The only place that turns what happened into starts of routines. It saves them with the change itself,
-- so that none is lost and none comes twice. It runs at the end of the transaction, when all labels are
-- there. What a routine changes starts none, and `app.starts_no_routine` says so.
CREATE FUNCTION start_routines() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  held uuid := NEW.workspace_id;
  added jsonb := to_jsonb(NEW);
  issue uuid := added->>'issue_id';
  deal uuid := added->>'deal_id';
  contact uuid := added->>'contact_id';
  source uuid := coalesce(added->>'id', added->>'issue_id');
  happened text;
  facts jsonb;
BEGIN
  IF current_setting('app.starts_no_routine', true) = 'on' OR NOT EXISTS (
    SELECT 1 FROM public."routine" r
    WHERE r.workspace_id = held AND r.state = 'on' AND r."when" @> '[{"on": "event"}]'
  ) THEN
    RETURN NULL;
  END IF;

  happened := CASE
    WHEN TG_TABLE_NAME = 'issue_revision' THEN 'issue_added'
    WHEN TG_TABLE_NAME <> 'work_event' THEN 'comment_added'
    WHEN issue IS NOT NULL THEN CASE added->>'kind' WHEN 'status' THEN 'issue_moved' ELSE 'issue_labeled' END
    WHEN contact IS NOT NULL THEN 'contact_added'
    ELSE CASE added->>'kind' WHEN 'stage' THEN 'deal_moved' WHEN 'won' THEN 'deal_won' WHEN 'lost' THEN 'deal_lost' ELSE 'deal_added' END
  END;
  -- An import also says so for what was there before.
  IF added->>'kind' = 'imported' AND NOT EXISTS (
    SELECT 1 FROM public."sales_import_record" i
    WHERE i.workspace_id = held AND i.import_id = (added->'detail'->>'importId')::uuid AND i.is_new
      AND (i.contact_id = contact OR i.deal_id = deal)
  ) THEN
    RETURN NULL;
  END IF;

  facts := CASE
    WHEN issue IS NOT NULL THEN (
      SELECT jsonb_build_object('about', 'issue', 'status', i.status, 'project', i.project_id, 'assignee', i.assignee_id, 'label', (
        SELECT jsonb_agg(l.label_id) FROM public."issue_label" l WHERE l.workspace_id = held AND l.issue_id = i.id
      )) FROM public."issue" i WHERE i.workspace_id = held AND i.id = issue
    )
    WHEN deal IS NOT NULL THEN (
      SELECT jsonb_build_object('about', 'deal', 'stage', d.stage_id, 'owner', d.owner_id, 'label', (
        SELECT jsonb_agg(l.label_id) FROM public."deal_label" l WHERE l.workspace_id = held AND l.deal_id = d.id
      )) FROM public."deal" d WHERE d.workspace_id = held AND d.id = deal
    )
    WHEN contact IS NOT NULL THEN (
      SELECT jsonb_build_object('owner', c.owner_id) FROM public."contact" c WHERE c.workspace_id = held AND c.id = contact
    )
    ELSE '{"about": "company"}'
  END || CASE happened
    WHEN 'issue_moved' THEN jsonb_build_object('status', added->'detail'->'to')
    WHEN 'issue_labeled' THEN jsonb_build_object('label', added->'detail'->'label'->'id')
    ELSE '{}'
  END;

  INSERT INTO public."routine_run" (workspace_id, id, routine_id, due_at, started_by, event, event_id, outcome, ended_at)
  SELECT held, gen_random_uuid(), r.id, NEW.created_at, 'event', happened, source,
    CASE WHEN recent.started >= 20 THEN '{"kind": "missed", "because": "limit"}'::jsonb END,
    CASE WHEN recent.started >= 20 THEN now() END
  FROM public."routine" r CROSS JOIN LATERAL (
    SELECT count(*) FILTER (WHERE s.outcome->>'because' IS DISTINCT FROM 'limit') AS started,
      count(*) FILTER (WHERE s.outcome->>'because' = 'limit') AS told,
      count(*) FILTER (WHERE s.conversation_id IS NULL AND s.outcome IS NULL) AS waiting
    FROM public."routine_run" s
    WHERE s.workspace_id = held AND s.routine_id = r.id AND s.event_id IS NOT NULL
      AND s.created_at > now() - interval '1 hour'
  ) recent
  WHERE r.workspace_id = held AND r.state = 'on' AND r."when" @> '[{"on": "event"}]'
    AND (r.runs_left IS NULL OR r.runs_left > recent.waiting)
    -- Beyond the limit, one line an hour says so.
    AND (recent.started < 20 OR recent.told = 0)
    AND EXISTS (
      SELECT 1 FROM jsonb_array_elements(r."when") one
      WHERE (
        one->>'event' = happened
        -- An issue also gets the labels that it is added with.
        OR (happened = 'issue_added' AND one->>'event' = 'issue_labeled' AND facts->'label' <> 'null')
      ) AND NOT EXISTS (
        SELECT 1 FROM jsonb_each(one->'only') wanted
        WHERE (facts->wanted.key @> coalesce(wanted.value->'id', wanted.value)) IS NOT TRUE
      )
    )
  ON CONFLICT DO NOTHING;
  RETURN NULL;
END $$;

CREATE CONSTRAINT TRIGGER start_routines AFTER INSERT ON "work_event" DEFERRABLE INITIALLY DEFERRED FOR EACH ROW
  WHEN (
    (NEW.issue_id IS NOT NULL AND (NEW.kind = 'status' OR (NEW.kind = 'label' AND NEW.detail @> '{"added": true}')))
    OR (NEW.contact_id IS NOT NULL AND NEW.kind IN ('created', 'imported'))
    OR (NEW.deal_id IS NOT NULL AND NEW.kind IN ('created', 'imported', 'stage', 'won', 'lost'))
  ) EXECUTE FUNCTION start_routines();
CREATE CONSTRAINT TRIGGER start_routines AFTER INSERT ON "issue_revision" DEFERRABLE INITIALLY DEFERRED FOR EACH ROW
  WHEN (NEW.number = 1) EXECUTE FUNCTION start_routines();
CREATE CONSTRAINT TRIGGER start_routines AFTER INSERT ON "issue_comment" DEFERRABLE INITIALLY DEFERRED FOR EACH ROW
  EXECUTE FUNCTION start_routines();
CREATE CONSTRAINT TRIGGER start_routines AFTER INSERT ON "sales_activity" DEFERRABLE INITIALLY DEFERRED FOR EACH ROW
  WHEN (NEW.kind = 'comment') EXECUTE FUNCTION start_routines();

-- The starts by events that no worker began yet, the oldest first.
CREATE FUNCTION waiting_routine_runs() RETURNS TABLE ("workspaceId" uuid, "routineId" uuid, "id" uuid)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
  BEGIN ATOMIC
    SELECT s.workspace_id, s.routine_id, s.id FROM public."routine_run" s
    WHERE s.conversation_id IS NULL AND s.outcome IS NULL ORDER BY s.due_at, s.id;
  END;
REVOKE ALL ON FUNCTION waiting_routine_runs(), start_routines() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION waiting_routine_runs() TO company_app;

-- A start that names something which is gone can never come again, so its routine stops and says why.
CREATE FUNCTION pause_routines_without() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  gone jsonb := to_jsonb(OLD);
BEGIN
  UPDATE public."routine" r SET state = 'paused', state_at = now(), next_at = NULL,
    paused_because = jsonb_build_object('kind', 'start_gone',
      'what', CASE TG_TABLE_NAME WHEN 'deal_stage' THEN 'stage' WHEN 'membership' THEN 'person' ELSE TG_TABLE_NAME END,
      'name', coalesce(gone->>'name', (SELECT u.name FROM public."user" u WHERE u.id = (gone->>'user_id')::uuid)))
  WHERE r.workspace_id = OLD.workspace_id AND r.state = 'on' AND EXISTS (
    SELECT 1 FROM jsonb_array_elements(r."when") one, jsonb_each(one->'only') wanted
    WHERE one->>'on' = 'event' AND wanted.value->>'id' = coalesce(gone->>'id', gone->>'user_id')
  );
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION pause_routines_without() FROM PUBLIC;
CREATE TRIGGER pause_routines_without AFTER DELETE ON "label" FOR EACH ROW EXECUTE FUNCTION pause_routines_without();
CREATE TRIGGER pause_routines_without AFTER DELETE ON "deal_stage" FOR EACH ROW EXECUTE FUNCTION pause_routines_without();
CREATE TRIGGER pause_routines_without AFTER DELETE ON "project" FOR EACH ROW EXECUTE FUNCTION pause_routines_without();
CREATE TRIGGER pause_routines_without AFTER DELETE ON "membership" FOR EACH ROW EXECUTE FUNCTION pause_routines_without();
