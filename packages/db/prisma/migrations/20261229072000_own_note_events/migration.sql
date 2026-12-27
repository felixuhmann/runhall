-- What agents did for whoever acts, where it can hold words of the notes about them. `agent` null means
-- every agent. Losing a role hides a thread from its person, but clearing a note still has to reach it.
-- So these two go past the access to threads. The person comes from the scope, never from the caller.
REVOKE UPDATE ("content") ON "event" FROM company_app;
DROP POLICY work ON "event";

CREATE FUNCTION own_note_events(agent uuid)
  RETURNS TABLE (conversation_id uuid, "position" integer, kind text, content jsonb)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
  BEGIN ATOMIC
    SELECT e.conversation_id, e."position", e.kind, e.content
    FROM public."event" e
    JOIN public."run" r ON r.workspace_id = e.workspace_id AND r.id = e.run_id
    JOIN public."conversation" c ON c.workspace_id = e.workspace_id AND c.id = e.conversation_id
    WHERE e.workspace_id = public.scope_workspace() AND r.for_id = public.scope_user()
      AND c.agent_id IS NOT NULL AND (agent IS NULL OR c.agent_id = agent)
      AND CASE e.kind
        WHEN 'result' THEN e.content->>'tool' = 'remember'
        WHEN 'step' THEN e.content->'note' <> 'null'
          OR e.content->'messages' @> '[{"content": [{"type": "tool-call", "toolName": "remember"}]}]'
        ELSE false END;
  END;
REVOKE EXECUTE ON FUNCTION own_note_events(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION own_note_events(uuid) TO company_app;

-- The only way to change an event. `cleared` holds the new content of some of them.
CREATE FUNCTION clear_own_note_events(agent uuid, cleared jsonb) RETURNS void
  LANGUAGE sql SECURITY DEFINER SET search_path = ''
  BEGIN ATOMIC
    UPDATE public."event" e SET content = it.content
    FROM public.own_note_events(agent) own
    JOIN jsonb_to_recordset(cleared) AS it("conversationId" uuid, "position" integer, "content" jsonb)
      ON it."conversationId" = own.conversation_id AND it."position" = own."position"
    WHERE e.workspace_id = public.scope_workspace()
      AND e.conversation_id = own.conversation_id AND e."position" = own."position";
  END;
REVOKE EXECUTE ON FUNCTION clear_own_note_events(uuid, jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION clear_own_note_events(uuid, jsonb) TO company_app;
