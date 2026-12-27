-- When a run last paused. Its other times also move when something else happens.
ALTER TABLE "run" ADD COLUMN "paused_at" TIMESTAMPTZ(3);
UPDATE "run" r SET "paused_at" = c."active_at" FROM "conversation" c
WHERE r."status" = 'paused' AND c."workspace_id" = r."workspace_id" AND c."id" = r."conversation_id";

-- Kept when something wakes a thread that a person had settled.
ALTER TABLE "conversation" ADD COLUMN "news_until" TIMESTAMPTZ(3);

-- Everything below is maintained by hand. Prisma does not model it.
ALTER TABLE "run" ADD CONSTRAINT "paused_since" CHECK ("status" <> 'paused' OR "paused_at" IS NOT NULL);
DROP INDEX "task_waiting";
GRANT UPDATE ("paused_at") ON "run" TO company_app;
GRANT UPDATE ("news_until") ON "conversation" TO company_app;

-- Until when the news of a thread are done for everyone, because a person settled it. An agent that
-- settles its own thread is not done with them.
CREATE FUNCTION news_done(thread "conversation") RETURNS timestamptz LANGUAGE sql STABLE
  RETURN greatest(thread.news_until, CASE
    WHEN thread.snoozed_until IS NULL AND thread.put_aside_by IS DISTINCT FROM thread.agent_id
    THEN thread.put_aside_at
  END);

-- As before, and it keeps until when the news are done.
CREATE OR REPLACE FUNCTION wake_above(target uuid) RETURNS void
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE upper_thread uuid;
BEGIN
  FOR upper_thread IN SELECT above.id FROM public.threads_above(target) above LOOP
    UPDATE public."conversation" c SET news_until = public.news_done(c),
      active_at = date_trunc('milliseconds', clock_timestamp()),
      put_aside_at = NULL, put_aside_by = NULL, snoozed_until = NULL, revision = revision + 1
    WHERE workspace_id = public.scope_workspace() AND id = upper_thread;
  END LOOP;
END $$;

-- Everything in the workspace that only a person can continue: open cards and paused runs, each with
-- the thread where a person asked for the work, and until when that one is snoozed. Asked from the
-- live work upwards, because what a task noted about those below it can be older. The acting person
-- may not see every thread in between, so this reads past the policies.
CREATE FUNCTION waits_for_person()
  RETURNS TABLE (thread uuid, request uuid, agent uuid, reason text, since timestamptz, snoozed_until timestamptz)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
  BEGIN ATOMIC
    SELECT top.id, work.request, work.agent, work.reason, work.since, top.snoozed_until FROM (
      SELECT shown.conversation_id, q.id, q.agent_id, NULL::text, q.created_at FROM public."request" q
      JOIN public."request_thread" shown
        ON shown.workspace_id = q.workspace_id AND shown.request_id = q.id AND shown.is_origin
      WHERE q.workspace_id = public.scope_workspace() AND q.state = 'open'
      UNION ALL
      SELECT coalesce((
          SELECT above.id FROM public.threads_above(r.conversation_id) WITH ORDINALITY above(id, step, distance)
          ORDER BY above.distance DESC LIMIT 1
        ), r.conversation_id), NULL, own.agent_id, r.reason, r.paused_at
      FROM public."run" r
      JOIN public."conversation" own ON own.workspace_id = r.workspace_id AND own.id = r.conversation_id
      WHERE r.workspace_id = public.scope_workspace() AND r.status = 'paused'
    ) work(thread, request, agent, reason, since)
    JOIN public."conversation" top ON top.workspace_id = public.scope_workspace() AND top.id = work.thread;
  END;
REVOKE EXECUTE ON FUNCTION waits_for_person() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION waits_for_person() TO company_app;
