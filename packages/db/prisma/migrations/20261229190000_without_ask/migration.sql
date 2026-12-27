-- A thread always has an agent. Those with Ask have none to belong to, so they go, and by their keys
-- everything in them. The queue has no key to them. What their models used stays counted.
DELETE FROM pgboss.job j USING "conversation" c
  WHERE c."agent_id" IS NULL AND j.data->>'conversationId' = c."id"::text
    AND j.data->>'workspaceId' = c."workspace_id"::text;
DELETE FROM "conversation" WHERE "agent_id" IS NULL;
SELECT purge_words();

ALTER TABLE "conversation"
  DROP CONSTRAINT "conversation_agent",
  DROP CONSTRAINT "conversation_shared_is_public",
  ALTER COLUMN "agent_id" SET NOT NULL,
  ALTER COLUMN "agent_kind" SET NOT NULL,
  ADD CONSTRAINT "conversation_shared_is_public" CHECK ("private_to" IS NOT NULL OR "agent_kind" = 'public');
ALTER TABLE "run" ALTER COLUMN "agent_version" SET NOT NULL;

ALTER POLICY visible ON "conversation" USING (
  workspace_id = scope_workspace() AND CASE
    WHEN private_to IS NULL THEN agent_id = scope_agent() OR agent_id IN (SELECT usable_agents())
    WHEN scope_agent() IS NULL THEN private_to = scope_user() AND agent_id IN (SELECT usable_agents())
    ELSE private_to = scope_private_to() AND agent_kind = 'public'
      AND (agent_id = scope_agent() OR (started_by = scope_agent() AND agent_id IN (SELECT usable_agents())))
  END
);
CREATE OR REPLACE FUNCTION own_note_events(agent uuid)
  RETURNS TABLE (conversation_id uuid, "position" integer, kind text, content jsonb)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
  BEGIN ATOMIC
    SELECT e.conversation_id, e."position", e.kind, e.content
    FROM public."event" e
    JOIN public."run" r ON r.workspace_id = e.workspace_id AND r.id = e.run_id
    JOIN public."conversation" c ON c.workspace_id = e.workspace_id AND c.id = e.conversation_id
    WHERE e.workspace_id = public.scope_workspace() AND r.for_id = public.scope_user()
      AND (agent IS NULL OR c.agent_id = agent)
      AND CASE e.kind
        WHEN 'result' THEN e.content->>'tool' = 'remember'
        WHEN 'step' THEN e.content->'note' <> 'null'
          OR e.content->'messages' @> '[{"content": [{"type": "tool-call", "toolName": "remember"}]}]'
        ELSE false END;
  END;

-- The model that new agents start with and that helps with writing.
ALTER TABLE "ask_model" RENAME TO "default_model";
ALTER TABLE "default_model" RENAME CONSTRAINT "ask_model_pkey" TO "default_model_pkey";
ALTER TABLE "default_model" RENAME CONSTRAINT "ask_model_workspace_id_connection_id_model_fkey"
  TO "default_model_workspace_id_connection_id_model_fkey";
UPDATE "workspace_event" SET "kind" = 'models.default_model_picked' WHERE "kind" = 'models.ask_model_picked';
