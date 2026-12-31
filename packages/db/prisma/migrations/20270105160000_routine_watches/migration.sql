-- AlterEnum
ALTER TYPE "routine_start" ADD VALUE 'change';

-- CreateTable
CREATE TABLE "routine_watch" (
    "workspace_id" UUID NOT NULL,
    "routine_id" UUID NOT NULL,
    "start" TEXT NOT NULL,
    "server" UUID NOT NULL,
    "seen" JSONB NOT NULL,
    "seen_at" TIMESTAMPTZ(3) NOT NULL,
    "next_at" TIMESTAMPTZ(3) NOT NULL,
    "failures" INTEGER NOT NULL DEFAULT 0,
    "problem" JSONB,

    CONSTRAINT "routine_watch_pkey" PRIMARY KEY ("workspace_id","routine_id","start")
);

-- CreateIndex
CREATE INDEX "routine_watch_next_at_idx" ON "routine_watch"("next_at");

-- AddForeignKey
ALTER TABLE "routine_watch" ADD CONSTRAINT "routine_watch_workspace_id_routine_id_fkey" FOREIGN KEY ("workspace_id", "routine_id") REFERENCES "routine"("workspace_id", "id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- Everything below is maintained by hand. Prisma does not model it.

ALTER TABLE "routine"
  DROP CONSTRAINT "routine_only_on_has_next",
  ADD CONSTRAINT "routine_only_on_has_next" CHECK (
    CASE "state"
      WHEN 'on' THEN "next_at" IS NOT NULL OR "when" @> '[{"on": "event"}]' OR "when" @> '[{"on": "change"}]'
      ELSE "next_at" IS NULL
    END
  );

GRANT SELECT, INSERT, DELETE, UPDATE ("seen", "seen_at", "next_at", "failures", "problem")
  ON "routine_watch" TO company_app;
ALTER TABLE "routine_watch" ENABLE ROW LEVEL SECURITY;
CREATE POLICY visible ON "routine_watch" USING (
  workspace_id = scope_workspace() AND EXISTS (
    SELECT 1 FROM "routine" r WHERE r.workspace_id = routine_watch.workspace_id AND r.id = routine_watch.routine_id
  )
);

-- The worker looks for all workspaces, and gets only where to look: for each server that it does not ask
-- already, the look that waits longest.
CREATE FUNCTION due_looks(at timestamptz, busy uuid[])
  RETURNS TABLE ("workspaceId" uuid, "routineId" uuid, "start" text, "server" uuid)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
  BEGIN ATOMIC
    SELECT due.workspace_id, due.routine_id, due.start, due.server FROM (
      SELECT DISTINCT ON (w.server) w.* FROM public."routine_watch" w
      JOIN public."routine" r ON r.workspace_id = w.workspace_id AND r.id = w.routine_id
      WHERE w.next_at <= at AND r.state = 'on' AND w.server <> ALL (busy)
      ORDER BY w.server, w.next_at
    ) due ORDER BY due.next_at;
  END;

-- Which of these IDs runs of routines wrote since then, in threads that whoever asks may not open. It says
-- nothing else about them. An ID that only the answer has is that of something new, because whoever
-- changes something names it. `reads` are the tools of Runhall that only read.
CREATE FUNCTION written_by_routines(ids text[], since timestamptz, reads text[])
  RETURNS TABLE ("id" text, "isMade" boolean)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
  BEGIN ATOMIC
    WITH wrote AS MATERIALIZED (
      SELECT (e.content->'output')::text AS answer, coalesce(jsonb_path_query_first(
        step.content, '$.messages[*].content[*] ? (@.type == "tool-call" && @.toolCallId == $call).input',
        jsonb_build_object('call', e.content->'toolCallId')
      )::text, '') AS asked
      FROM public."run" r
      JOIN public."event" e ON e.workspace_id = r.workspace_id AND e.conversation_id = r.conversation_id AND e.run_id = r.id
      LEFT JOIN public."event" step ON step.workspace_id = e.workspace_id
        AND step.conversation_id = e.conversation_id AND step.position = (e.content->>'step')::int
      -- A run is short, and one that waited for a person goes on as another one.
      WHERE r.workspace_id = public.scope_workspace() AND r.created_at > since - interval '1 day'
        AND e.created_at > since AND e.kind IN ('result', 'made') AND e.content->>'tool' <> ALL (reads)
        AND (r.routine_run_id IS NOT NULL OR EXISTS (
          SELECT 1 FROM public."event" given WHERE given.workspace_id = r.workspace_id
            AND given.conversation_id = r.conversation_id AND given.run_id = r.id
            AND given.content->>'routineId' IS NOT NULL
        ))
        AND NOT coalesce(r.connected->'tools', '[]') @>
          jsonb_build_array(jsonb_build_object('alias', e.content->'tool', 'readOnly', true))
    )
    SELECT word.id, bool_or(wrote.asked !~ word.whole) FROM (
      SELECT one, '(?<![[:alnum:]_-])' || regexp_replace(one, '([^[:alnum:]])', '\\\1', 'g') || '(?![[:alnum:]_-])'
      FROM unnest(ids) one
    ) word(id, whole)
    JOIN wrote ON wrote.asked ~ word.whole OR wrote.answer ~ word.whole
    GROUP BY word.id;
  END;
REVOKE ALL ON FUNCTION due_looks(timestamptz, uuid[]), written_by_routines(text[], timestamptz, text[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION due_looks(timestamptz, uuid[]), written_by_routines(text[], timestamptz, text[]) TO company_app;
