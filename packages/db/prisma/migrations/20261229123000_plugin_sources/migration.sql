ALTER TABLE tool_server ADD COLUMN origin text;
CREATE UNIQUE INDEX tool_server_workspace_id_plugin_name_key ON tool_server(workspace_id, plugin, name);
GRANT UPDATE (plugin, origin) ON tool_server TO company_app;
