-- Until plugins, a skill from GitHub had one place, so its commits lead there. What an older upload
-- had when it was installed was not kept, so the next plugin with it is offered as changed.
ALTER TABLE skill_version ADD COLUMN source jsonb;
UPDATE skill_version v SET source = CASE
  WHEN s.source->>'kind' = 'github' AND v.commit IS NOT NULL
    THEN s.source - 'hash' - 'checkedAt' - 'latest' || jsonb_build_object('commit', v.commit)
  WHEN s.source->>'kind' = 'written' THEN s.source
  WHEN v.number = s.version AND s.source->>'kind' = 'uploaded' THEN s.source
  ELSE '{"kind": "uploaded", "hash": null}'
END
FROM skill s WHERE s.workspace_id = v.workspace_id AND s.id = v.skill_id;
ALTER TABLE skill_version ALTER COLUMN source SET NOT NULL, DROP COLUMN commit;

ALTER TABLE skill ADD COLUMN checked_at timestamptz(3), ADD COLUMN latest text;
UPDATE skill SET checked_at = (source->>'checkedAt')::timestamptz, latest = source->>'latest'
WHERE source->>'kind' = 'github';
ALTER TABLE skill DROP COLUMN source;
GRANT UPDATE (checked_at, latest) ON skill TO company_app;
