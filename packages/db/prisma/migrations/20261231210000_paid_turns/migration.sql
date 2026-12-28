-- What a device said when its plan began to cost extra, for a thread and all tasks below it. It is on
-- the thread at the top. No turn begins in any of them until their person tries again.
ALTER TABLE "conversation" ADD COLUMN "refused" JSONB;

-- Whoever works on a task may not see every thread above it, so these read past the policies.
CREATE FUNCTION top_thread(workspace uuid, thread uuid) RETURNS uuid
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
  BEGIN ATOMIC
    WITH RECURSIVE above AS (
      SELECT top_thread.thread AS id, 0 AS height
      UNION ALL
      SELECT t.caller_conversation_id, above.height + 1 FROM above
      JOIN public."task" t ON t.workspace_id = top_thread.workspace AND t.conversation_id = above.id
    )
    SELECT id FROM above ORDER BY height DESC LIMIT 1;
  END;
REVOKE EXECUTE ON FUNCTION top_thread(uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION top_thread(uuid, uuid) TO company_app;

CREATE FUNCTION paid_refusal(thread uuid) RETURNS jsonb
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
  BEGIN ATOMIC
    SELECT c.refused FROM public."conversation" c WHERE c.workspace_id = public.scope_workspace()
      AND c.id = public.top_thread(public.scope_workspace(), paid_refusal.thread);
  END;
REVOKE EXECUTE ON FUNCTION paid_refusal(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION paid_refusal(uuid) TO company_app;

CREATE FUNCTION may_cost_extra(thread uuid) RETURNS void
  LANGUAGE sql SECURITY DEFINER SET search_path = ''
  BEGIN ATOMIC
    UPDATE public."conversation" c SET refused = NULL WHERE c.workspace_id = public.scope_workspace()
      AND c.id = public.top_thread(public.scope_workspace(), may_cost_extra.thread);
  END;
REVOKE EXECUTE ON FUNCTION may_cost_extra(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION may_cost_extra(uuid) TO company_app;

-- As before, and notes that the plan began to cost extra. Only once for each turn, because its end says
-- it again, perhaps after its person tried again. That changes another thread than the one of the run, so
-- it first takes turns with Stop, which locks a thread and then the runs below it, and with trying again.
CREATE OR REPLACE FUNCTION add_turn_part(via uuid, turn uuid, number integer, content jsonb) RETURNS boolean
  LANGUAGE sql SECURITY DEFINER SET search_path = ''
  BEGIN ATOMIC
    SELECT pg_advisory_xact_lock_shared(hashtextextended(t.workspace_id::text, 0)) FROM public."turn" t
      WHERE t.id = add_turn_part.turn AND add_turn_part.content->>'reason' = 'extra_usage';
    SELECT pg_advisory_xact_lock(hashtextextended(public.top_thread(r.workspace_id, r.conversation_id)::text, 0))
      FROM public."turn" t JOIN public."run" r ON r.workspace_id = t.workspace_id AND r.id = t.run_id
      WHERE t.id = add_turn_part.turn AND add_turn_part.content->>'reason' = 'extra_usage';
    SELECT 1 FROM public."run" r JOIN public."turn" t ON t.workspace_id = r.workspace_id AND t.run_id = r.id
      JOIN public."device" d ON d.workspace_id = t.workspace_id AND d.id = t.device_id
      WHERE t.id = add_turn_part.turn AND d.connection = add_turn_part.via FOR SHARE OF r;
    SELECT 1 FROM public."turn" t WHERE t.id = add_turn_part.turn FOR KEY SHARE;
    WITH mine AS (
      SELECT t.workspace_id, t.id, r.conversation_id FROM public."turn" t
      JOIN public."run" r ON r.workspace_id = t.workspace_id AND r.id = t.run_id
      JOIN public."device" d ON d.workspace_id = t.workspace_id AND d.id = t.device_id
        AND d.connection = add_turn_part.via
      WHERE t.id = add_turn_part.turn AND public.is_turn_open(t.workspace_id, t.run_id, t.claim)
    ), added AS (
      INSERT INTO public."turn_part" (workspace_id, turn_id, direction, number, content)
      SELECT mine.workspace_id, mine.id, 'up', add_turn_part.number, add_turn_part.content FROM mine
      ON CONFLICT DO NOTHING RETURNING 1
    ), noted AS (
      UPDATE public."conversation" c SET refused = add_turn_part.content FROM mine, added
      WHERE add_turn_part.content->>'reason' = 'extra_usage'
        AND c.workspace_id = mine.workspace_id AND c.id = public.top_thread(mine.workspace_id, mine.conversation_id)
        AND NOT EXISTS (SELECT 1 FROM public."turn_part" p WHERE p.workspace_id = mine.workspace_id
          AND p.turn_id = mine.id AND p.direction = 'up' AND p.content->>'reason' = 'extra_usage')
    )
    SELECT EXISTS (SELECT 1 FROM mine);
  END;
REVOKE EXECUTE ON FUNCTION add_turn_part(uuid, uuid, integer, jsonb) FROM PUBLIC;
