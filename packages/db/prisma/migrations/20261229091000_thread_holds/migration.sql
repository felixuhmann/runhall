-- Few runs work and few tasks are open at a time, among all that ever were.
CREATE INDEX "run_working" ON "run"("workspace_id") WHERE "status" IN ('queued', 'running');
CREATE INDEX "task_open" ON "task"("workspace_id") WHERE "reported_at" IS NULL;

-- Everything that keeps a thread of the workspace from being settled right now: its own run, work in
-- a task at any depth below it, a result on its way back, and a card that waits for a person. Asked
-- from the live runs upwards, because what a task noted about those below it can be older. The
-- acting person may not see every thread in between, and learns only which agent works.
CREATE FUNCTION thread_holds() RETURNS TABLE (thread uuid, kind text, agent uuid)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
  BEGIN ATOMIC
    WITH RECURSIVE works(thread, kind, agent) AS (
      (
        SELECT r.conversation_id, 'run', c.agent_id FROM public."run" r
        JOIN public."conversation" c ON c.workspace_id = r.workspace_id AND c.id = r.conversation_id
        WHERE r.workspace_id = public.scope_workspace() AND r.status IN ('queued', 'running')
        UNION
        SELECT t.caller_conversation_id, 'task', t.agent_id FROM public."task" t
        WHERE t.workspace_id = public.scope_workspace() AND t.reported_at IS NULL AND t.ended_at IS NOT NULL
      )
      UNION
      SELECT t.caller_conversation_id, 'task', works.agent FROM works
      JOIN public."task" t ON t.workspace_id = public.scope_workspace()
        AND t.conversation_id = works.thread AND t.reported_at IS NULL
    )
    SELECT works.thread, works.kind, works.agent FROM works
    UNION ALL
    SELECT shown.conversation_id, 'card', q.agent_id FROM public."request" q
    JOIN public."request_thread" shown ON shown.workspace_id = q.workspace_id AND shown.request_id = q.id
    WHERE q.workspace_id = public.scope_workspace() AND q.state = 'open';
  END;
REVOKE EXECUTE ON FUNCTION thread_holds() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION thread_holds() TO company_app;

-- Brings back every thread that this one works for, from the lowest to the highest, so that two that
-- meet take turns. An agent further down cannot open them, and can only do this.
CREATE FUNCTION wake_above(target uuid) RETURNS void
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE upper_thread uuid;
BEGIN
  FOR upper_thread IN SELECT above.id FROM public.threads_above(target) above LOOP
    UPDATE public."conversation" SET active_at = date_trunc('milliseconds', clock_timestamp()),
      put_aside_at = NULL, put_aside_by = NULL, snoozed_until = NULL, revision = revision + 1
    WHERE workspace_id = public.scope_workspace() AND id = upper_thread;
  END LOOP;
END $$;
REVOKE EXECUTE ON FUNCTION wake_above(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION wake_above(uuid) TO company_app;
