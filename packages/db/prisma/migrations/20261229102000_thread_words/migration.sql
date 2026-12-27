ALTER TABLE "event" ADD COLUMN "words" TEXT NOT NULL DEFAULT '';

-- An agent can write into a thread too. Then `for` is the person it works for.
UPDATE "event" SET "content" = "content" || '{"for":null}'::jsonb
WHERE "kind" IN ('question', 'message', 'note');

-- The same as `wordsIn` in the API.
UPDATE "event" SET "words" = coalesce(CASE "kind"
  WHEN 'task' THEN ("content"->>'title') || E'\n\n' || ("content"->>'text')
  WHEN 'step' THEN (
    SELECT string_agg(part->>'text', '' ORDER BY m.n, p.n)
    FROM jsonb_array_elements("content"->'messages') WITH ORDINALITY m(message, n),
      jsonb_array_elements(CASE jsonb_typeof(message->'content')
        WHEN 'array' THEN message->'content'
        ELSE jsonb_build_array(jsonb_build_object('type', 'text', 'text', message->'content'))
      END) WITH ORDINALITY p(part, n)
    WHERE part->>'type' = 'text'
  )
  WHEN 'decided' THEN CASE "content"->'decision'->>'kind'
    WHEN 'answer' THEN (
      SELECT string_agg((it->>'question') || E'\n' || (it->>'text'), E'\n\n' ORDER BY n)
      FROM jsonb_array_elements("content"->'decision'->'answers') WITH ORDINALITY a(it, n)
    )
    ELSE "content"->'decision'->>'reason'
  END
  ELSE "content"->>'text'
END, '')
WHERE "kind" IN ('question', 'message', 'note', 'continued', 'task', 'step', 'stopped', 'decided');

-- Whoever adds an event says what its words are.
ALTER TABLE "event" ALTER COLUMN "words" DROP DEFAULT;

-- A longer text could pass the size PostgreSQL allows here, and then the step would not save.
ALTER TABLE "event" ADD COLUMN "search" tsvector GENERATED ALWAYS AS (
  to_tsvector('simple', left("words", 100000)) || to_tsvector('english', left("words", 100000))
) STORED;
CREATE INDEX "event_search_idx" ON "event" USING gin ("search");

-- Behind row-level security PostgreSQL reads every event instead of using the index, because it asks
-- who may see a row first. This says only where the words stand. Whoever calls it has to join the
-- threads, which row-level security decides about.
CREATE FUNCTION events_with(wanted tsquery) RETURNS TABLE (thread uuid, place integer)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
  BEGIN ATOMIC
    SELECT e.conversation_id, e.position FROM public."event" e
    WHERE e.workspace_id = public.scope_workspace() AND e.search @@ wanted;
  END;
REVOKE EXECUTE ON FUNCTION events_with(tsquery) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION events_with(tsquery) TO company_app;
