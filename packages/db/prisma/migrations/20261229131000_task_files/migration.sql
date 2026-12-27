-- A task and its result can come with files.
UPDATE "event" SET "content" = "content" || '{"files": []}' WHERE "kind" = 'task';
UPDATE "event" SET "content" = jsonb_set("content", '{done}', (
  SELECT COALESCE(jsonb_agg(d || '{"files": []}' ORDER BY n), '[]')
  FROM jsonb_array_elements("content" -> 'done') WITH ORDINALITY AS t(d, n)
))
WHERE "kind" = 'results';
