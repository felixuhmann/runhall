CREATE EXTENSION IF NOT EXISTS "vector";
CREATE EXTENSION IF NOT EXISTS "pg_trgm";

CREATE TABLE "passage" (
    "workspace_id" UUID NOT NULL,
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "page_id" UUID,
    "conversation_id" UUID,
    "position" INTEGER,
    "heading" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    "meaning" halfvec(384),

    CONSTRAINT "passage_pkey" PRIMARY KEY ("workspace_id","id")
);
CREATE INDEX "passage_workspace_id_page_id_idx" ON "passage"("workspace_id", "page_id");
CREATE INDEX "passage_workspace_id_conversation_id_position_idx" ON "passage"("workspace_id", "conversation_id", "position");

CREATE TABLE "word" (
    "workspace_id" UUID NOT NULL,
    "word" TEXT NOT NULL,

    CONSTRAINT "word_pkey" PRIMARY KEY ("workspace_id","word")
);

ALTER TABLE "passage" ADD CONSTRAINT "passage_workspace_id_page_id_fkey" FOREIGN KEY ("workspace_id", "page_id") REFERENCES "page"("workspace_id", "id") ON DELETE CASCADE ON UPDATE NO ACTION;
ALTER TABLE "passage" ADD CONSTRAINT "passage_workspace_id_conversation_id_position_fkey" FOREIGN KEY ("workspace_id", "conversation_id", "position") REFERENCES "event"("workspace_id", "conversation_id", "position") ON DELETE CASCADE ON UPDATE NO ACTION;
ALTER TABLE "word" ADD CONSTRAINT "word_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspace"("id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- Everything below is maintained by hand. Prisma does not model it.

-- "simple" keeps codes and names as written, with one label, and the others match word forms, with
-- another. The gaps keep the end of one from standing next to the start of the next. PostgreSQL
-- reads `/weekly-report` and `and/or` as paths, whose words nobody would find.
CREATE FUNCTION words_in(written text, exact "char", inflected "char") RETURNS tsvector LANGUAGE sql IMMUTABLE PARALLEL SAFE
  RETURN setweight(to_tsvector('pg_catalog.simple', translate(written, '/', ' ')), exact) || $$' ':2$$::tsvector
    || setweight(to_tsvector('pg_catalog.english', translate(written, '/', ' ')) || $$' ':2$$::tsvector
      || to_tsvector('pg_catalog.german', translate(written, '/', ' ')), inflected) || $$' ':2$$::tsvector;
-- These words together, only as they are written.
CREATE FUNCTION as_written(written text) RETURNS tsquery LANGUAGE sql IMMUTABLE PARALLEL SAFE
  RETURN regexp_replace(phraseto_tsquery('pg_catalog.simple', translate(written, '/', ' '))::text,
    $$'(?:[^']|'')*'$$, '\&:AC', 'g')::tsquery;
-- The different forms of one word, or of several that stand together. Null when there is no word.
CREATE FUNCTION forms_of(written text) RETURNS tsquery[] LANGUAGE sql IMMUTABLE PARALLEL SAFE
  RETURN (
    SELECT array_agg(DISTINCT form) FROM unnest(ARRAY[
      phraseto_tsquery('pg_catalog.simple', translate(written, '/', ' ')),
      phraseto_tsquery('pg_catalog.english', translate(written, '/', ' ')),
      phraseto_tsquery('pg_catalog.german', translate(written, '/', ' '))
    ]) form WHERE numnode(form) > 0
  );

ALTER TABLE "passage"
  ADD CONSTRAINT "passage_of_one" CHECK (num_nonnulls("page_id", "conversation_id") = 1 AND ("conversation_id" IS NULL) = ("position" IS NULL)),
  ADD COLUMN "words" tsvector NOT NULL GENERATED ALWAYS AS (words_in("heading", 'A', 'B') || words_in("text", 'C', 'D')) STORED;
CREATE INDEX "passage_words_idx" ON "passage" USING gin ("words");
-- What the worker still has to read.
CREATE INDEX "passage_unread_idx" ON "passage" ("workspace_id") WHERE "meaning" IS NULL;
CREATE INDEX "word_similar_idx" ON "word" USING gin ("word" gin_trgm_ops);

GRANT SELECT ON "passage", "word" TO company_app;
ALTER TABLE "passage" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "word" ENABLE ROW LEVEL SECURITY;
-- Follows the page or the thread. Each list is read once for a query, not once for a passage.
CREATE POLICY visible ON "passage" FOR SELECT USING (
  workspace_id = scope_workspace() AND CASE WHEN page_id IS NOT NULL
    THEN page_id IN (SELECT p.id FROM "page" p WHERE p.workspace_id = scope_workspace())
    ELSE conversation_id IN (SELECT c.id FROM "conversation" c WHERE c.workspace_id = scope_workspace())
  END
);
-- Every word of the workspace, also those of pages that the reader cannot open. So nothing may say
-- that a word is here, unless the reader can see a passage with it.
CREATE POLICY visible ON "word" FOR SELECT USING (workspace_id = scope_workspace());

-- Parts of at most 900 characters, each up to the last line or sentence that fits.
CREATE FUNCTION passages_in(written text) RETURNS SETOF text LANGUAGE plpgsql IMMUTABLE AS $$
DECLARE
  part text;
  start integer := 1;
BEGIN
  LOOP
    part := substr(written, start, 900);
    IF start + 900 <= length(written) THEN
      part := coalesce(substring(part from '^.*(?:\n|[.!?…] )'), substring(part from '^.* '), part);
    END IF;
    RETURN NEXT part;
    start := start + length(part);
    EXIT WHEN start > length(written);
  END LOOP;
END $$;

-- What people see as the name of a thread.
CREATE FUNCTION thread_heading(workspace uuid, thread uuid) RETURNS text LANGUAGE sql STABLE
  RETURN (
    SELECT coalesce(c.title, CASE e.kind WHEN 'task' THEN e.content->>'title' END, left(e.words, 200))
    FROM "conversation" c JOIN "event" e
      ON e.workspace_id = c.workspace_id AND e.conversation_id = c.id AND e.position = 1
    WHERE c.workspace_id = workspace AND c.id = thread
  );

-- The passages change with what they come from, in the same transaction. Nobody else writes them.
-- Those that stay the same keep their meaning, and a change gives them another ID.
CREATE FUNCTION index_page() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  DELETE FROM public."passage" p WHERE p.workspace_id = NEW.workspace_id AND p.page_id = NEW.page_id
    AND (p.heading <> NEW.title OR p.text NOT IN (SELECT public.passages_in(NEW.body)));
  INSERT INTO public."passage" (workspace_id, page_id, heading, text)
    SELECT DISTINCT NEW.workspace_id, NEW.page_id, NEW.title, part FROM public.passages_in(NEW.body) part
    WHERE NOT EXISTS (
      SELECT 1 FROM public."passage" p
      WHERE p.workspace_id = NEW.workspace_id AND p.page_id = NEW.page_id AND p.text = part
    );
  RETURN NULL;
END $$;
-- A new revision is always the current one.
CREATE TRIGGER index_page AFTER INSERT ON "page_revision" FOR EACH ROW EXECUTE FUNCTION index_page();

-- The first event always has a passage, so that a thread without words is found by its title.
CREATE FUNCTION index_event() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  DELETE FROM public."passage" p WHERE p.workspace_id = NEW.workspace_id
    AND p.conversation_id = NEW.conversation_id AND p.position = NEW.position;
  INSERT INTO public."passage" (workspace_id, conversation_id, position, heading, text)
    SELECT DISTINCT NEW.workspace_id, NEW.conversation_id, NEW.position,
      public.thread_heading(NEW.workspace_id, NEW.conversation_id), part
    FROM public.passages_in(left(NEW.words, 100000)) part;
  RETURN NULL;
END $$;
CREATE TRIGGER index_event AFTER INSERT OR UPDATE OF "words" ON "event" FOR EACH ROW
  WHEN (NEW.words <> '' OR NEW.position = 1) EXECUTE FUNCTION index_event();

-- A long thread has thousands of passages. Only the first message is read again with the new title.
CREATE FUNCTION index_title() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  UPDATE public."passage" SET heading = public.thread_heading(NEW.workspace_id, NEW.id),
    id = CASE position WHEN 1 THEN gen_random_uuid() ELSE id END,
    meaning = CASE WHEN position > 1 THEN meaning END
    WHERE workspace_id = NEW.workspace_id AND conversation_id = NEW.id;
  RETURN NULL;
END $$;
CREATE TRIGGER index_title AFTER UPDATE OF "title" ON "conversation" FOR EACH ROW
  WHEN (OLD.title IS DISTINCT FROM NEW.title) EXECUTE FUNCTION index_title();

INSERT INTO "passage" (workspace_id, page_id, heading, text)
  SELECT DISTINCT p.workspace_id, p.id, r.title, part
  FROM "page" p JOIN "page_revision" r ON r.workspace_id = p.workspace_id AND r.page_id = p.id AND r.number = p.revision,
    passages_in(r.body) part;
INSERT INTO "passage" (workspace_id, conversation_id, position, heading, text)
  SELECT DISTINCT e.workspace_id, e.conversation_id, e.position, thread_heading(e.workspace_id, e.conversation_id), part
  FROM "event" e, passages_in(left(e.words, 100000)) part WHERE e.words <> '' OR e.position = 1;

DROP FUNCTION events_with(tsquery);
ALTER TABLE "event" DROP COLUMN "search";
ALTER TABLE "page_revision" DROP COLUMN "search";

-- Behind row-level security PostgreSQL reads every passage instead of using the index, because it
-- asks who may see a row first. This says only which ones have the words, and how often. Whoever
-- calls it has to join them to the table, where row-level security decides.
CREATE FUNCTION passages_with(weights real[], wanted tsquery) RETURNS TABLE (id uuid, rank real)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
  BEGIN ATOMIC
    SELECT p.id, ts_rank(weights, p.words, wanted) FROM public."passage" p
    WHERE p.workspace_id = public.scope_workspace() AND p.words @@ wanted;
  END;
-- The same for the words that look like this one, the most similar first.
CREATE FUNCTION words_like(wanted text) RETURNS TABLE (word text, alike real)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' SET pg_trgm.similarity_threshold = 0.4 AS $$
    SELECT w.word, public.similarity(w.word, wanted) AS alike FROM public."word" w
    WHERE w.workspace_id = public.scope_workspace() AND w.word OPERATOR(public.%) wanted
    ORDER BY alike DESC, w.word LIMIT 20
  $$;

-- For the worker, which reads for everyone. It works in no workspace.
CREATE FUNCTION unread_passages(most integer) RETURNS TABLE (id uuid, written text)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
  BEGIN ATOMIC
    SELECT p.id, p.heading || E'\n' || p.text FROM public."passage" p WHERE p.meaning IS NULL LIMIT most;
  END;
-- What changed since then has another ID and waits for its own turn. So does what someone changes at
-- this moment. The words come first, because they wait for whoever has locked the workspace, and that
-- one may need these passages. So this never waits with the lock of a passage.
CREATE FUNCTION keep_meanings(ids uuid[], meanings public.halfvec[]) RETURNS void
  LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$
    INSERT INTO public."word" (workspace_id, word)
      SELECT DISTINCT p.workspace_id, l.lexeme
      FROM public."passage" p, unnest(to_tsvector('pg_catalog.simple', translate(p.heading || ' ' || p.text, '/', ' '))) l
      WHERE p.id = ANY(ids) AND p.meaning IS NULL AND l.lexeme ~ '^[[:alpha:]]{4,40}$'
      ON CONFLICT DO NOTHING;
    WITH free AS MATERIALIZED (
      SELECT p.workspace_id, p.id, m.meaning FROM public."passage" p JOIN unnest(ids, meanings) m(id, meaning) ON p.id = m.id
      WHERE p.meaning IS NULL FOR UPDATE OF p SKIP LOCKED
    )
    UPDATE public."passage" p SET meaning = free.meaning FROM free
      WHERE p.workspace_id = free.workspace_id AND p.id = free.id;
  $$;
-- Forgets the words that no passage has any more.
CREATE FUNCTION purge_words() RETURNS void
  LANGUAGE sql SECURITY DEFINER SET search_path = ''
  BEGIN ATOMIC
    DELETE FROM public."word" w WHERE NOT EXISTS (
      SELECT 1 FROM public."passage" p
      WHERE p.workspace_id = w.workspace_id AND p.words @@ (w.word || ':AC')::tsquery
    );
  END;
REVOKE EXECUTE ON FUNCTION index_page(), index_event(), index_title(), passages_with(real[], tsquery), words_like(text), unread_passages(integer), keep_meanings(uuid[], public.halfvec[]), purge_words() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION passages_with(real[], tsquery), words_like(text), unread_passages(integer), keep_meanings(uuid[], public.halfvec[]), purge_words() TO company_app;
