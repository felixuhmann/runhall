-- A computer also takes the turn in which an agent looks back at its work. The run is over by then, so
-- such a turn has the negative number of the look back in place of the claim of a worker.

CREATE OR REPLACE FUNCTION is_turn_open(workspace uuid, run uuid, claim integer) RETURNS boolean
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
  BEGIN ATOMIC
    SELECT EXISTS (
      SELECT 1 FROM public."run" r WHERE r.workspace_id = is_turn_open.workspace
        AND r.id = is_turn_open.run
        AND CASE WHEN is_turn_open.claim < 0 THEN r.look_back = -is_turn_open.claim AND r.status = 'complete'
          ELSE r.claim = is_turn_open.claim AND r.status = 'running' END
    );
  END;
REVOKE EXECUTE ON FUNCTION is_turn_open(uuid, uuid, integer) FROM PUBLIC;

-- As before. A look back lasts an hour at most, like its job.
CREATE OR REPLACE FUNCTION purge_turns() RETURNS void
  LANGUAGE sql SECURITY DEFINER SET search_path = ''
  BEGIN ATOMIC
    DELETE FROM public."turn" t WHERE NOT EXISTS (
      SELECT 1 FROM public."run" r WHERE r.workspace_id = t.workspace_id AND r.id = t.run_id
        AND r.status IN ('queued', 'running', 'paused')
    ) AND (t.claim > 0 OR t.created_at < now() - interval '1 hour');
  END;
