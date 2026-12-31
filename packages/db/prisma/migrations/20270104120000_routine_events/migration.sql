-- AlterEnum
ALTER TYPE "routine_start" ADD VALUE 'event';

-- DropIndex
DROP INDEX "routine_run_workspace_id_routine_id_due_at_key";

-- AlterTable
ALTER TABLE "routine" ADD COLUMN     "listens_since" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;

-- AlterTable
ALTER TABLE "routine_run" ADD COLUMN     "event_id" UUID;

-- CreateTable
CREATE TABLE "happening" (
    "workspace_id" UUID NOT NULL,
    "source" TEXT NOT NULL,
    "id" UUID NOT NULL,
    "at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "happening_pkey" PRIMARY KEY ("workspace_id","source","id")
);

-- CreateIndex
CREATE INDEX "happening_workspace_id_at_id_idx" ON "happening"("workspace_id", "at", "id");

-- CreateIndex
CREATE INDEX "routine_run_workspace_id_routine_id_due_at_idx" ON "routine_run"("workspace_id", "routine_id", "due_at");

-- CreateIndex
CREATE UNIQUE INDEX "routine_run_workspace_id_routine_id_event_id_key" ON "routine_run"("workspace_id", "routine_id", "event_id");

-- AddForeignKey
ALTER TABLE "happening" ADD CONSTRAINT "happening_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspace"("id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- Everything below is maintained by hand. Prisma does not model it.

-- A time has one run. Two events of one moment are two.
CREATE UNIQUE INDEX "routine_run_time" ON "routine_run" ("workspace_id", "routine_id", "due_at") WHERE "event_id" IS NULL;
CREATE INDEX "routine_with_events" ON "routine" ("workspace_id") WHERE "state" = 'on' AND "when" @> '[{"on": "event"}]';

-- As text, because the transaction that adds a value to an enum cannot use it.
ALTER TABLE "routine_run"
  ADD CONSTRAINT "routine_run_event" CHECK (("started_by"::text = 'event') = ("event_id" IS NOT NULL));
ALTER TABLE "routine"
  DROP CONSTRAINT "routine_only_on_has_next",
  ADD CONSTRAINT "routine_only_on_has_next" CHECK (
    CASE "state" WHEN 'on' THEN "next_at" IS NOT NULL OR "when" @> '[{"on": "event"}]' ELSE "next_at" IS NULL END
  );

GRANT UPDATE ("listens_since") ON "routine" TO company_app;
-- PostgreSQL wants an UPDATE grant from whoever locks a row. Only the trigger below adds one.
GRANT SELECT, DELETE, UPDATE ("at") ON "happening" TO company_app;
ALTER TABLE "happening" ENABLE ROW LEVEL SECURITY;
CREATE POLICY visible ON "happening" USING (workspace_id = scope_workspace());

-- Only notes what happened, in the same transaction, so that nothing is lost. The worker decides what that
-- is and what starts, in `modules/routines/happenings.rules.ts`. What a routine changes is not noted, and
-- `app.starts_no_routine` says so.
CREATE FUNCTION note_happening() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF current_setting('app.starts_no_routine', true) = 'on' OR NOT EXISTS (
    SELECT 1 FROM public."routine" r
    WHERE r.workspace_id IN (SELECT a.workspace_id FROM added a) AND r.state = 'on' AND r."when" @> '[{"on": "event"}]'
  ) THEN
    RETURN NULL;
  END IF;
  IF TG_TABLE_NAME = 'issue_revision' THEN
    INSERT INTO public."happening" (workspace_id, source, id, at)
    SELECT a.workspace_id, TG_TABLE_NAME, a.issue_id, a.created_at FROM added a WHERE a."number" = 1;
  ELSE
    INSERT INTO public."happening" (workspace_id, source, id, at)
    SELECT a.workspace_id, TG_TABLE_NAME, a.id, a.created_at FROM added a;
  END IF;
  RETURN NULL;
END $$;
-- Once for each statement, because an import adds thousands of rows with one.
CREATE TRIGGER note_happening AFTER INSERT ON "work_event" REFERENCING NEW TABLE AS added
  FOR EACH STATEMENT EXECUTE FUNCTION note_happening();
CREATE TRIGGER note_happening AFTER INSERT ON "issue_revision" REFERENCING NEW TABLE AS added
  FOR EACH STATEMENT EXECUTE FUNCTION note_happening();
CREATE TRIGGER note_happening AFTER INSERT ON "issue_comment" REFERENCING NEW TABLE AS added
  FOR EACH STATEMENT EXECUTE FUNCTION note_happening();
CREATE TRIGGER note_happening AFTER INSERT ON "sales_activity" REFERENCING NEW TABLE AS added
  FOR EACH STATEMENT EXECUTE FUNCTION note_happening();

-- The worker looks for all workspaces, and gets only where to look.
CREATE FUNCTION workspaces_with_happenings() RETURNS TABLE ("workspaceId" uuid)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
  BEGIN ATOMIC
    SELECT h.workspace_id FROM public."happening" h GROUP BY h.workspace_id ORDER BY min(h.at);
  END;
-- What the routines of this workspace wait for, whoever they work for. To begin one, the worker takes the
-- access of that routine.
CREATE FUNCTION listening_routines() RETURNS TABLE ("id" uuid, "when" jsonb)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
  BEGIN ATOMIC
    SELECT r.id, r."when" FROM public."routine" r
    WHERE r.workspace_id = public.scope_workspace() AND r.state = 'on' AND r."when" @> '[{"on": "event"}]';
  END;
REVOKE ALL ON FUNCTION note_happening(), workspaces_with_happenings(), listening_routines() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION workspaces_with_happenings(), listening_routines() TO company_app;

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
