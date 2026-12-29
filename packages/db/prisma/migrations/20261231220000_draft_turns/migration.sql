-- A computer also writes the draft of a skill from what someone showed in a thread on it. No run is at
-- work for that, or another one is, so such a turn belongs to the recording.
ALTER TABLE "turn" ALTER COLUMN "run_id" DROP NOT NULL,
ADD COLUMN "recording_id" UUID,
ADD CONSTRAINT "turn_of_one" CHECK (("run_id" IS NULL) <> ("recording_id" IS NULL));

-- CreateIndex
CREATE UNIQUE INDEX "turn_workspace_id_recording_id_key" ON "turn"("workspace_id", "recording_id");

-- AddForeignKey
ALTER TABLE "turn" ADD CONSTRAINT "turn_workspace_id_recording_id_fkey" FOREIGN KEY ("workspace_id", "recording_id") REFERENCES "recording"("workspace_id", "id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- The one place that says whether a turn goes on, in place of the one that knew only runs. A draft ends
-- it when it is saved, fails or is discarded.
CREATE FUNCTION is_turn_open(its "turn") RETURNS boolean
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
  BEGIN ATOMIC
    SELECT EXISTS (
      SELECT 1 FROM public."run" r WHERE r.workspace_id = its.workspace_id AND r.id = its.run_id
        AND CASE WHEN its.claim < 0 THEN r.look_back = -its.claim AND r.status = 'complete'
          ELSE r.claim = its.claim AND r.status = 'running' END
    ) OR EXISTS (
      SELECT 1 FROM public."recording" d WHERE d.workspace_id = its.workspace_id AND d.id = its.recording_id
        AND d.drafting IS NOT NULL
    );
  END;
REVOKE EXECUTE ON FUNCTION is_turn_open("turn") FROM PUBLIC;

-- As before.
CREATE OR REPLACE FUNCTION turn_news(held jsonb)
  RETURNS TABLE (connection uuid, turn_id uuid, kind text, number integer, content jsonb)
  LANGUAGE sql SECURITY DEFINER SET search_path = ''
  BEGIN ATOMIC
    WITH mine AS (
      SELECT d.workspace_id, d.id AS device_id, d.connection, CASE WHEN d.reported_by = d.connection THEN d.harnesses END AS harnesses, h.turns
      FROM jsonb_to_recordset(held) AS h("workspaceId" uuid, "deviceId" uuid, connection uuid, turns jsonb)
      JOIN public."device" d ON d.workspace_id = h."workspaceId" AND d.id = h."deviceId"
        AND d.connection = h.connection
    ), known AS (
      SELECT mine.workspace_id, mine.device_id, mine.connection, k."turnId" AS id, k.heard,
        t.id IS NOT NULL AS is_open
      FROM mine CROSS JOIN LATERAL jsonb_to_recordset(mine.turns) AS k("turnId" uuid, heard integer)
      LEFT JOIN public."turn" t ON t.workspace_id = mine.workspace_id AND t.id = k."turnId"
        AND t.device_id = mine.device_id AND public.is_turn_open(t)
    ), other AS (
      SELECT mine.connection, mine.harnesses, t.workspace_id, t.id, t.begin, last.number, last.content
      FROM mine JOIN public."turn" t ON t.workspace_id = mine.workspace_id AND t.device_id = mine.device_id
        AND public.is_turn_open(t)
      LEFT JOIN LATERAL (
        SELECT p.number, p.content FROM public."turn_part" p WHERE p.workspace_id = t.workspace_id
          AND p.turn_id = t.id AND p.direction = 'up' ORDER BY p.number DESC LIMIT 1
      ) last ON true
      WHERE NOT EXISTS (SELECT 1 FROM known WHERE known.id = t.id)
      -- Its worker can end it at this moment.
      FOR KEY SHARE OF t
    ), lost AS (
      INSERT INTO public."turn_part" (workspace_id, turn_id, direction, number, content)
      SELECT other.workspace_id, other.id, 'up', other.number + 1, '{"kind":"failed","reason":"retry"}'
      FROM other WHERE other.content->>'kind' <> 'failed' AND NOT other.content @> '{"isLast":true}'
      ON CONFLICT DO NOTHING
    )
    SELECT known.connection, known.id, 'stop', NULL::integer, NULL::jsonb FROM known WHERE NOT known.is_open
    UNION ALL
    SELECT other.connection, other.id, 'begin', NULL, other.begin FROM other
      WHERE other.number IS NULL AND public.offers_model(other.harnesses, other.begin)
    UNION ALL
    SELECT known.connection, known.id, 'result', p.number, p.content
      FROM known JOIN public."turn_part" p ON p.workspace_id = known.workspace_id AND p.turn_id = known.id
        AND p.direction = 'down' AND p.number > known.heard
      WHERE known.is_open
    ORDER BY 3 DESC, 4;
  END;

-- Why a thread pauses, from the part of a turn that refused.
CREATE FUNCTION plan_pause(refused jsonb, begin jsonb, device text) RETURNS jsonb
  LANGUAGE sql IMMUTABLE SET search_path = ''
  RETURN jsonb_build_object('kind', 'plan_failed', 'because', refused->'reason', 'harness', begin->'harness',
    'device', device, 'resetsAt', refused->'resetsAt');
REVOKE EXECUTE ON FUNCTION plan_pause(jsonb, jsonb, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION plan_pause(jsonb, jsonb, text) TO company_app;

-- As before, also for a draft. What it notes about extra costs is the whole reason to pause.
CREATE OR REPLACE FUNCTION add_turn_part(via uuid, turn uuid, number integer, content jsonb) RETURNS boolean
  LANGUAGE sql SECURITY DEFINER SET search_path = ''
  BEGIN ATOMIC
    SELECT pg_advisory_xact_lock_shared(hashtextextended(t.workspace_id::text, 0)) FROM public."turn" t
      WHERE t.id = add_turn_part.turn AND add_turn_part.content->>'reason' = 'extra_usage';
    SELECT pg_advisory_xact_lock(hashtextextended(
        public.top_thread(t.workspace_id, coalesce(r.conversation_id, d.conversation_id))::text, 0))
      FROM public."turn" t
      LEFT JOIN public."run" r ON r.workspace_id = t.workspace_id AND r.id = t.run_id
      LEFT JOIN public."recording" d ON d.workspace_id = t.workspace_id AND d.id = t.recording_id
      WHERE t.id = add_turn_part.turn AND add_turn_part.content->>'reason' = 'extra_usage';
    SELECT 1 FROM public."run" r JOIN public."turn" t ON t.workspace_id = r.workspace_id AND t.run_id = r.id
      JOIN public."device" d ON d.workspace_id = t.workspace_id AND d.id = t.device_id
      WHERE t.id = add_turn_part.turn AND d.connection = add_turn_part.via FOR SHARE OF r;
    SELECT 1 FROM public."recording" r JOIN public."turn" t ON t.workspace_id = r.workspace_id AND t.recording_id = r.id
      JOIN public."device" d ON d.workspace_id = t.workspace_id AND d.id = t.device_id
      WHERE t.id = add_turn_part.turn AND d.connection = add_turn_part.via FOR SHARE OF r;
    SELECT 1 FROM public."turn" t WHERE t.id = add_turn_part.turn FOR KEY SHARE;
    WITH mine AS (
      SELECT t.workspace_id, t.id, coalesce(r.conversation_id, s.conversation_id) AS conversation_id,
        public.plan_pause(add_turn_part.content, t.begin, d.name) AS pause
      FROM public."turn" t
      LEFT JOIN public."run" r ON r.workspace_id = t.workspace_id AND r.id = t.run_id
      LEFT JOIN public."recording" s ON s.workspace_id = t.workspace_id AND s.id = t.recording_id
      JOIN public."device" d ON d.workspace_id = t.workspace_id AND d.id = t.device_id
        AND d.connection = add_turn_part.via
      WHERE t.id = add_turn_part.turn AND public.is_turn_open(t)
    ), added AS (
      INSERT INTO public."turn_part" (workspace_id, turn_id, direction, number, content)
      SELECT mine.workspace_id, mine.id, 'up', add_turn_part.number, add_turn_part.content FROM mine
      ON CONFLICT DO NOTHING RETURNING 1
    ), noted AS (
      UPDATE public."conversation" c SET refused = mine.pause FROM mine, added
      WHERE add_turn_part.content->>'reason' = 'extra_usage'
        AND c.workspace_id = mine.workspace_id AND c.id = public.top_thread(mine.workspace_id, mine.conversation_id)
        AND NOT EXISTS (SELECT 1 FROM public."turn_part" p WHERE p.workspace_id = mine.workspace_id
          AND p.turn_id = mine.id AND p.direction = 'up' AND p.content->>'reason' = 'extra_usage')
    )
    SELECT EXISTS (SELECT 1 FROM mine);
  END;

DROP FUNCTION is_turn_open(uuid, uuid, integer);
