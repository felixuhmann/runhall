-- A server of one agent goes with it, and its accounts and sign-ins go with the server. The API has no
-- grant to change the column, so a server never moves to another agent.
ALTER TABLE mcp_server ADD COLUMN agent_id uuid,
  ADD FOREIGN KEY (workspace_id, agent_id) REFERENCES agent(workspace_id, id) ON DELETE CASCADE;

-- People reach what belongs to an agent they can use or edit. An agent at work reaches only its own.
-- That includes a private one, which reads as its person and signs as itself.
CREATE FUNCTION sees_parts_of(owner uuid) RETURNS boolean LANGUAGE sql STABLE
  RETURN owner IS NULL OR owner = scope_actor()
    OR (scope_actor() = scope_user() AND (can_use_agent(owner) OR can_edit_agent(owner)));
CREATE FUNCTION manages_parts_of(owner uuid) RETURNS boolean LANGUAGE sql STABLE
  RETURN scope_actor() = scope_user() AND can_edit_agent(owner);
REVOKE EXECUTE ON FUNCTION sees_parts_of(uuid), manages_parts_of(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION sees_parts_of(uuid), manages_parts_of(uuid) TO company_app;

ALTER POLICY visible ON mcp_server USING (workspace_id = scope_workspace() AND sees_parts_of(agent_id));
ALTER POLICY manage ON mcp_server USING (
  workspace_id = scope_workspace()
  AND CASE WHEN agent_id IS NULL THEN manages_servers() ELSE manages_parts_of(agent_id) END
);

-- An account follows its server. The server of one agent takes no account of another agent and has no
-- workspace default, and that of a public agent takes no account of a person either.
ALTER POLICY manage ON connection USING (
  workspace_id = scope_workspace() AND EXISTS (
    SELECT 1 FROM mcp_server s
    WHERE s.workspace_id = connection.workspace_id AND s.id = connection.server_id AND CASE
      WHEN connection.user_id IS NOT NULL THEN connection.user_id = scope_user() AND (
        s.agent_id IS NULL
        OR EXISTS (SELECT 1 FROM agent a WHERE a.workspace_id = s.workspace_id AND a.id = s.agent_id AND a.kind = 'private')
      )
      WHEN connection.agent_id IS NOT NULL
        THEN connection.agent_id = coalesce(s.agent_id, connection.agent_id) AND can_edit_agent(connection.agent_id)
      ELSE s.agent_id IS NULL AND manages_servers()
    END
  )
);
