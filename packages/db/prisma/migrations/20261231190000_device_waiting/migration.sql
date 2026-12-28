-- A run is queued without a job while it waits for the device of its thread.

-- Whether a computer can take a turn: it is online, and has said what it offers since it connected.
CREATE FUNCTION is_ready(device "device") RETURNS boolean
  LANGUAGE sql STABLE SET search_path = ''
  RETURN coalesce(device.reported_by = device.connection, false) AND public.is_recent(device.seen_at);
REVOKE EXECUTE ON FUNCTION is_ready("device") FROM PUBLIC;
GRANT EXECUTE ON FUNCTION is_ready("device") TO company_app;

-- As before, and a run that waits for the device pauses, because nothing would ever bring it back. The
-- thread comes back to its person as after any other pause. This also reaches the threads that they
-- cannot open at the moment.
CREATE OR REPLACE FUNCTION forget_harness() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
  BEGIN
    NEW.harness := NULL;
    NEW.model := NULL;
    UPDATE public."run" r SET status = 'paused', reason = '"model_removed"', paused_at = clock_timestamp()
    WHERE r.workspace_id = NEW.workspace_id AND r.conversation_id = NEW.id
      AND r.status = 'queued' AND r.job_id IS NULL;
    IF FOUND THEN
      NEW.news_until := public.news_done(OLD);
      NEW.active_at := date_trunc('milliseconds', clock_timestamp());
      NEW.put_aside_at := NULL;
      NEW.put_aside_by := NULL;
      NEW.snoozed_until := NULL;
      NEW.revision := OLD.revision + 1;
    END IF;
    RETURN NEW;
  END;
$$;
REVOKE EXECUTE ON FUNCTION forget_harness() FROM PUBLIC;

-- Also where the coding tool is signed out. Its person may have signed in since the last report, and
-- only the tool itself knows. It says so before it asks any model.
CREATE OR REPLACE FUNCTION offers_model(harnesses jsonb, begin jsonb) RETURNS boolean
  LANGUAGE sql IMMUTABLE SET search_path = ''
  RETURN harnesses @> jsonb_build_array(jsonb_build_object(
      'harness', begin->'harness', 'models', jsonb_build_array(jsonb_build_object('name', begin->'model'))))
    OR harnesses @> jsonb_build_array(jsonb_build_object('harness', begin->'harness', 'state', 'signed_out'));

-- Those that a worker left behind when it died. While the run goes on, the next worker still reads what
-- the computer had said.
CREATE OR REPLACE FUNCTION purge_turns() RETURNS void
  LANGUAGE sql SECURITY DEFINER SET search_path = ''
  BEGIN ATOMIC
    DELETE FROM public."turn" t WHERE NOT EXISTS (
      SELECT 1 FROM public."run" r WHERE r.workspace_id = t.workspace_id AND r.id = t.run_id
        AND r.status IN ('queued', 'running', 'paused')
    );
  END;
