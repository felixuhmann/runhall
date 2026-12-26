ALTER TABLE agent_version ADD COLUMN tools jsonb;
UPDATE agent_version SET tools = '[]';
ALTER TABLE agent_version ALTER COLUMN tools SET NOT NULL;

CREATE TABLE tool_server (
  workspace_id uuid NOT NULL REFERENCES workspace(id) ON DELETE CASCADE ON UPDATE CASCADE,
  id uuid NOT NULL,
  revision uuid NOT NULL,
  name text NOT NULL,
  address text NOT NULL,
  PRIMARY KEY (workspace_id, id)
);

CREATE TABLE connection (
  workspace_id uuid NOT NULL,
  id uuid NOT NULL,
  server_id uuid NOT NULL,
  agent_id uuid,
  agent_kind agent_kind NOT NULL DEFAULT 'public' CHECK (agent_kind = 'public'),
  user_id uuid,
  revision uuid NOT NULL,
  label text NOT NULL,
  sealed text,
  scopes text[] NOT NULL,
  catalog jsonb NOT NULL,
  checked_at timestamptz(3) NOT NULL,
  refreshing uuid,
  started_at timestamptz(3),
  PRIMARY KEY (workspace_id, id),
  UNIQUE NULLS NOT DISTINCT (workspace_id, server_id, agent_id, user_id),
  CHECK (agent_id IS NULL OR user_id IS NULL),
  CHECK ((refreshing IS NULL) = (started_at IS NULL)),
  FOREIGN KEY (workspace_id, server_id) REFERENCES tool_server(workspace_id, id) ON DELETE CASCADE,
  FOREIGN KEY (workspace_id, user_id) REFERENCES membership(workspace_id, user_id) ON DELETE CASCADE,
  FOREIGN KEY (workspace_id, agent_id, agent_kind) REFERENCES agent(workspace_id, id, kind) ON DELETE CASCADE
);

CREATE TABLE oauth_attempt (
  workspace_id uuid NOT NULL,
  digest text NOT NULL,
  server_id uuid NOT NULL,
  user_id uuid NOT NULL,
  agent_id uuid,
  sealed text NOT NULL,
  expires_at timestamptz(3) NOT NULL,
  PRIMARY KEY (workspace_id, digest),
  FOREIGN KEY (workspace_id, server_id) REFERENCES tool_server(workspace_id, id) ON DELETE CASCADE,
  FOREIGN KEY (workspace_id, user_id) REFERENCES membership(workspace_id, user_id) ON DELETE CASCADE,
  FOREIGN KEY (workspace_id, agent_id) REFERENCES agent(workspace_id, id) ON DELETE CASCADE
);

CREATE FUNCTION manages_servers() RETURNS boolean LANGUAGE sql STABLE
  RETURN is_scope_owner() OR EXISTS (
    SELECT 1 FROM membership WHERE workspace_id = scope_workspace()
    AND user_id = scope_user() AND role = 'admin'
  );
REVOKE EXECUTE ON FUNCTION manages_servers() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION manages_servers() TO company_app;

GRANT SELECT, INSERT, DELETE ON tool_server, oauth_attempt, connection TO company_app;
GRANT UPDATE (revision, label, sealed, scopes, catalog, checked_at, refreshing, started_at) ON connection TO company_app;

ALTER TABLE tool_server ENABLE ROW LEVEL SECURITY;
ALTER TABLE connection ENABLE ROW LEVEL SECURITY;
ALTER TABLE oauth_attempt ENABLE ROW LEVEL SECURITY;
CREATE POLICY visible ON tool_server FOR SELECT USING (workspace_id = scope_workspace());
CREATE POLICY manage ON tool_server USING (workspace_id = scope_workspace() AND manages_servers());
CREATE POLICY own ON oauth_attempt USING (workspace_id = scope_workspace() AND user_id = scope_user());

CREATE POLICY manage ON connection USING (
  workspace_id = scope_workspace() AND CASE
    WHEN user_id IS NOT NULL THEN user_id = scope_user()
    WHEN agent_id IS NOT NULL THEN can_edit_agent(agent_id)
    ELSE manages_servers()
  END
);
-- Public work may rotate its own credentials or the inherited default, never remove an override.
CREATE POLICY use_account ON connection FOR SELECT USING (
  workspace_id = scope_workspace() AND scope_agent() IS NOT NULL
  AND user_id IS NULL AND (agent_id IS NULL OR agent_id = scope_agent())
);
CREATE POLICY refresh ON connection FOR UPDATE USING (
  workspace_id = scope_workspace() AND scope_agent() IS NOT NULL
  AND user_id IS NULL AND (agent_id IS NULL OR agent_id = scope_agent())
);
