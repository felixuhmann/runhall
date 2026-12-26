-- EXISTS can build a hash of every visible thread just to read one run. The primary key gives
-- one row or none, so a scalar lookup checks the same access on just that thread.
ALTER POLICY own ON "run" USING (
  workspace_id = scope_workspace() AND (
    SELECT true FROM "conversation" c
    WHERE c.workspace_id = "run".workspace_id AND c.id = "run".conversation_id
  )
);
ALTER POLICY own ON "event" USING (
  workspace_id = scope_workspace() AND (
    SELECT true FROM "conversation" c
    WHERE c.workspace_id = "event".workspace_id AND c.id = "event".conversation_id
  )
);

-- A public agent already has all its own read roles. Its own shared threads need no role lookup.
ALTER POLICY visible ON "conversation" USING (
  workspace_id = scope_workspace() AND CASE
    WHEN private_to IS NULL THEN agent_id = scope_agent() OR can_use_agent(agent_id)
    WHEN scope_agent() IS NULL THEN private_to = scope_user() AND (agent_id IS NULL OR can_use_agent(agent_id))
    ELSE private_to = scope_private_to() AND agent_kind = 'public'
      AND (agent_id = scope_agent() OR (started_by = scope_agent() AND can_use_agent(agent_id)))
  END
);
