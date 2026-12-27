-- A skill can belong to a private agent too, and a plugin to an agent. Both go with it.
ALTER TABLE skill DROP COLUMN agent_kind,
  ADD FOREIGN KEY (workspace_id, agent_id) REFERENCES agent(workspace_id, id) ON DELETE CASCADE;
ALTER TABLE plugin ADD COLUMN agent_id uuid,
  ADD FOREIGN KEY (workspace_id, agent_id) REFERENCES agent(workspace_id, id) ON DELETE CASCADE,
  ADD CONSTRAINT plugin_has_one_owner CHECK (num_nonnulls(user_id, agent_id) <= 1),
  DROP CONSTRAINT plugin_workspace_id_user_id_name_key,
  ADD UNIQUE NULLS NOT DISTINCT (workspace_id, user_id, agent_id, name);

-- What an agent learned can repeat pages that it reads, so whoever only edits the agent does not see it.
ALTER POLICY visible ON skill USING (
  workspace_id = scope_workspace() AND (user_id IS NULL OR user_id = scope_user()) AND sees_parts_of(agent_id)
  AND (agent_id IS DISTINCT FROM created_by OR agent_id = scope_actor() OR can_use_agent(agent_id))
);
ALTER POLICY visible ON plugin USING (
  workspace_id = scope_workspace() AND (user_id IS NULL OR user_id = scope_user()) AND sees_parts_of(agent_id)
);

-- Whoever uses an agent corrects what it learned itself. What someone added for it, only those change
-- who can edit it. A private agent makes no skill of its own, because what it learns is its person's.
CREATE FUNCTION changes_skill(person uuid, owner uuid, maker uuid) RETURNS boolean LANGUAGE sql STABLE
  RETURN CASE WHEN owner IS NULL
    THEN scope_user() IS NOT NULL AND (person IS NULL OR person = scope_user())
    ELSE manages_parts_of(owner) OR (maker = owner AND sees_parts_of(owner))
  END;
REVOKE EXECUTE ON FUNCTION changes_skill(uuid, uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION changes_skill(uuid, uuid, uuid) TO company_app;

ALTER POLICY add ON skill WITH CHECK (
  workspace_id = scope_workspace() AND created_by = scope_actor() AND CASE WHEN agent_id IS NULL
    THEN changes_skill(user_id, NULL, created_by)
    ELSE manages_parts_of(agent_id) OR agent_id = scope_agent()
  END
);
ALTER POLICY change ON skill USING (
  workspace_id = scope_workspace() AND changes_skill(user_id, agent_id, created_by)
);
ALTER POLICY add ON skill_version WITH CHECK (
  workspace_id = scope_workspace() AND created_by = scope_actor() AND EXISTS (
    SELECT 1 FROM skill s WHERE s.workspace_id = skill_version.workspace_id AND s.id = skill_id
      AND changes_skill(s.user_id, s.agent_id, s.created_by)
  )
);
ALTER POLICY add ON skill_file WITH CHECK (
  workspace_id = scope_workspace() AND EXISTS (
    SELECT 1 FROM skill s WHERE s.workspace_id = skill_file.workspace_id AND s.id = skill_id
      AND changes_skill(s.user_id, s.agent_id, s.created_by)
  )
);
ALTER POLICY manage ON plugin USING (
  workspace_id = scope_workspace() AND CASE WHEN agent_id IS NULL
    THEN scope_user() IS NOT NULL AND (user_id IS NULL OR user_id = scope_user())
    ELSE manages_parts_of(agent_id)
  END
);
