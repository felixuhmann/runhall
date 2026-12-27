-- An agent can answer a question of its task. Then `for` is the person it works for.
UPDATE "event" SET "content" = "content" || '{"for":null}'::jsonb WHERE "kind" = 'decided';

-- A result says which questions of the tasks that still wait it brought along.
UPDATE "event" SET "content" = jsonb_set("content", '{waiting}', (
  SELECT coalesce(jsonb_agg(task || '{"questions":[]}'::jsonb ORDER BY n), '[]')
  FROM jsonb_array_elements("content"->'waiting') WITH ORDINALITY w(task, n)
)) WHERE "kind" = 'results';
