CREATE TABLE plugin (
  workspace_id uuid NOT NULL REFERENCES workspace(id) ON DELETE CASCADE ON UPDATE CASCADE,
  id uuid NOT NULL,
  user_id uuid,
  name text NOT NULL,
  source jsonb NOT NULL,
  PRIMARY KEY (workspace_id, id),
  UNIQUE NULLS NOT DISTINCT (workspace_id, user_id, name),
  FOREIGN KEY (workspace_id, user_id) REFERENCES membership(workspace_id, user_id) ON DELETE CASCADE
);

ALTER TABLE mcp_server ADD COLUMN plugin_id uuid;
ALTER TABLE skill ADD COLUMN plugin_id uuid, ADD COLUMN plugin_folder text,
  ADD CONSTRAINT skill_plugin_has_folder CHECK (num_nulls(plugin_id, plugin_folder) <> 1);

-- An origin was the owner, the repository and maybe a folder. Its branch was not kept.
INSERT INTO plugin (workspace_id, id, name, source)
SELECT DISTINCT ON (workspace_id, plugin) workspace_id, gen_random_uuid(), plugin,
  CASE WHEN origin LIKE '%/%' THEN jsonb_build_object(
    'kind', 'github', 'owner', split_part(origin, '/', 1), 'repo', split_part(origin, '/', 2), 'ref', 'HEAD',
    'path', array_to_string((string_to_array(origin, '/'))[3:], '/')
  ) ELSE '{"kind": "uploaded"}' END
FROM mcp_server WHERE plugin IS NOT NULL ORDER BY workspace_id, plugin, id;
UPDATE mcp_server s SET plugin_id = p.id FROM plugin p WHERE p.workspace_id = s.workspace_id AND p.name = s.plugin;

INSERT INTO plugin (workspace_id, id, user_id, name, source)
SELECT DISTINCT ON (workspace_id, user_id, source->'plugin'->>'name')
  workspace_id, gen_random_uuid(), user_id, source->'plugin'->>'name', '{"kind": "uploaded"}'
FROM skill WHERE agent_id IS NULL AND source->'plugin'->>'name' IS NOT NULL
ON CONFLICT DO NOTHING;
-- One folder of a plugin is one skill. Of two, the one in use counts, and the other stands alone.
UPDATE skill s SET plugin_id = part.plugin_id, plugin_folder = part.folder
FROM (
  SELECT DISTINCT ON (p.workspace_id, p.id, folder) k.workspace_id, k.id, p.id AS plugin_id, folder
  FROM skill k
  JOIN plugin p ON p.workspace_id = k.workspace_id AND p.name = k.source->'plugin'->>'name'
    AND p.user_id IS NOT DISTINCT FROM k.user_id
  CROSS JOIN LATERAL regexp_replace(k.source->'plugin'->>'path', '^.*/', '') AS folder
  WHERE k.agent_id IS NULL
  ORDER BY p.workspace_id, p.id, folder, k.archived_at DESC NULLS FIRST
) part
WHERE s.workspace_id = part.workspace_id AND s.id = part.id;
UPDATE skill SET source = jsonb_build_object('kind', 'uploaded', 'hash', source->'plugin'->'hash')
WHERE source->>'kind' = 'uploaded';
-- A row changed twice waits for its deferred keys, and its table cannot change before that.
SET CONSTRAINTS ALL IMMEDIATE;

ALTER TABLE mcp_server DROP COLUMN plugin, DROP COLUMN origin;
-- Checked at commit, because a workspace or a person takes a plugin and its parts along in any order.
ALTER TABLE mcp_server ADD FOREIGN KEY (workspace_id, plugin_id) REFERENCES plugin(workspace_id, id) DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE skill ADD FOREIGN KEY (workspace_id, plugin_id) REFERENCES plugin(workspace_id, id) DEFERRABLE INITIALLY DEFERRED;
CREATE UNIQUE INDEX mcp_server_workspace_id_plugin_id_name_key ON mcp_server(workspace_id, plugin_id, name);
CREATE UNIQUE INDEX skill_workspace_id_plugin_id_plugin_folder_key ON skill(workspace_id, plugin_id, plugin_folder);

GRANT SELECT, INSERT, DELETE, UPDATE (source) ON plugin TO company_app;
GRANT UPDATE (plugin_id) ON mcp_server TO company_app;
GRANT UPDATE (plugin_id, plugin_folder) ON skill TO company_app;

-- For everyone, or for one person, as its skills are. An agent only reads.
ALTER TABLE plugin ENABLE ROW LEVEL SECURITY;
CREATE POLICY visible ON plugin FOR SELECT USING (
  workspace_id = scope_workspace() AND (user_id IS NULL OR user_id = scope_user())
);
CREATE POLICY manage ON plugin USING (
  workspace_id = scope_workspace() AND scope_user() IS NOT NULL AND (user_id IS NULL OR user_id = scope_user())
);
