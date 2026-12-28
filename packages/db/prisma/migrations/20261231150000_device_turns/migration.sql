-- CreateEnum
CREATE TYPE "turn_direction" AS ENUM ('up', 'down');

-- DropIndex
DROP INDEX "device_workspace_id_user_id_idx";

-- AlterTable
ALTER TABLE "device" ADD COLUMN "harnesses" JSONB NOT NULL DEFAULT '[]',
ADD COLUMN "reported_by" UUID;

-- AlterTable
ALTER TABLE "conversation" ADD COLUMN "device_id" UUID,
ADD COLUMN "harness" TEXT,
ADD COLUMN "picked_at" TIMESTAMPTZ(3);

-- CreateTable
CREATE TABLE "turn" (
    "workspace_id" UUID NOT NULL,
    "id" UUID NOT NULL,
    "run_id" UUID NOT NULL,
    "claim" INTEGER NOT NULL,
    "device_id" UUID NOT NULL,
    "begin" JSONB NOT NULL,
    "draft" JSONB,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "turn_pkey" PRIMARY KEY ("workspace_id","id")
);

-- CreateTable
CREATE TABLE "turn_part" (
    "workspace_id" UUID NOT NULL,
    "turn_id" UUID NOT NULL,
    "direction" "turn_direction" NOT NULL,
    "number" INTEGER NOT NULL,
    "content" JSONB NOT NULL,

    CONSTRAINT "turn_part_pkey" PRIMARY KEY ("workspace_id","turn_id","direction","number")
);

-- CreateIndex
CREATE UNIQUE INDEX "device_workspace_id_user_id_id_key" ON "device"("workspace_id", "user_id", "id");

-- CreateIndex
CREATE INDEX "turn_workspace_id_device_id_idx" ON "turn"("workspace_id", "device_id");

-- CreateIndex
CREATE UNIQUE INDEX "turn_workspace_id_run_id_key" ON "turn"("workspace_id", "run_id");

-- AddForeignKey
ALTER TABLE "turn" ADD CONSTRAINT "turn_workspace_id_run_id_fkey" FOREIGN KEY ("workspace_id", "run_id") REFERENCES "run"("workspace_id", "id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "turn" ADD CONSTRAINT "turn_workspace_id_device_id_fkey" FOREIGN KEY ("workspace_id", "device_id") REFERENCES "device"("workspace_id", "id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "turn_part" ADD CONSTRAINT "turn_part_workspace_id_turn_id_fkey" FOREIGN KEY ("workspace_id", "turn_id") REFERENCES "turn"("workspace_id", "id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- Everything below is maintained by hand. Prisma does not model it.

-- A thread has no model, one of a provider, or one on a device of its person. The key does not look at
-- rows without `private_to`, so a shared thread is refused here.
ALTER TABLE "conversation" DROP CONSTRAINT "conversation_model_check",
  ADD CONSTRAINT "conversation_model" CHECK (CASE
    WHEN "device_id" IS NULL THEN "harness" IS NULL AND ("connection_id" IS NULL) = ("model" IS NULL)
    ELSE "connection_id" IS NULL AND "harness" IS NOT NULL AND "model" IS NOT NULL
      AND "private_to" IS NOT NULL
  END),
  ADD CONSTRAINT "conversation_workspace_id_private_to_device_id_fkey"
    FOREIGN KEY ("workspace_id", "private_to", "device_id") REFERENCES "device"("workspace_id", "user_id", "id")
    ON DELETE SET NULL ("device_id") ON UPDATE NO ACTION;

-- Its person may no longer be able to open every thread on a device they disconnect, and a key can
-- only clear its own columns.
CREATE FUNCTION forget_harness() RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
  BEGIN
    NEW.harness := NULL;
    NEW.model := NULL;
    RETURN NEW;
  END;
$$;
CREATE TRIGGER forget_harness BEFORE UPDATE OF "device_id" ON "conversation" FOR EACH ROW
  WHEN (OLD."device_id" IS NOT NULL AND NEW."device_id" IS NULL AND NEW."connection_id" IS NULL)
  EXECUTE FUNCTION forget_harness();

GRANT UPDATE ("device_id", "harness", "picked_at") ON "conversation" TO company_app;
GRANT UPDATE ("harnesses", "reported_by") ON "device" TO company_app;
GRANT SELECT, INSERT, DELETE ON "turn", "turn_part" TO company_app;

ALTER TABLE "turn" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "turn_part" ENABLE ROW LEVEL SECURITY;

-- Whoever sees the device.
CREATE POLICY own ON "turn" USING (
  workspace_id = scope_workspace() AND (
    SELECT true FROM "device" d WHERE d.workspace_id = "turn".workspace_id AND d.id = "turn".device_id
  )
);
CREATE POLICY own ON "turn_part" USING (
  workspace_id = scope_workspace() AND (
    SELECT true FROM "turn" t WHERE t.workspace_id = "turn_part".workspace_id AND t.id = "turn_part".turn_id
  )
);

-- The one place that says whether a turn goes on. Stop, a pause, another worker and the end of the run
-- all end it here.
CREATE FUNCTION is_turn_open(workspace uuid, run uuid, claim integer) RETURNS boolean
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
  BEGIN ATOMIC
    SELECT EXISTS (
      SELECT 1 FROM public."run" r WHERE r.workspace_id = is_turn_open.workspace
        AND r.id = is_turn_open.run AND r.claim = is_turn_open.claim AND r.status = 'running'
    );
  END;
REVOKE EXECUTE ON FUNCTION is_turn_open(uuid, uuid, integer) FROM PUBLIC;

-- Whether a computer that reported these harnesses has the model that a turn begins on.
CREATE FUNCTION offers_model(harnesses jsonb, begin jsonb) RETURNS boolean
  LANGUAGE sql IMMUTABLE SET search_path = ''
  RETURN harnesses @> jsonb_build_array(jsonb_build_object(
    'harness', begin->'harness', 'models', jsonb_build_array(jsonb_build_object('name', begin->'model'))));

-- What the computers behind these connections have to hear, for an API that acts for nobody. `held` has
-- the workspace, the device and the connection of each, and its `turns` with the number of the last
-- result that went down. A turn that the computer has forgotten after it began is lost. Its worker reads
-- so after everything that the computer sent, unless that was the end anyway.
CREATE FUNCTION turn_news(held jsonb)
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
        AND t.device_id = mine.device_id AND public.is_turn_open(t.workspace_id, t.run_id, t.claim)
    ), other AS (
      SELECT mine.connection, mine.harnesses, t.workspace_id, t.id, t.begin, last.number, last.content
      FROM mine JOIN public."turn" t ON t.workspace_id = mine.workspace_id AND t.device_id = mine.device_id
        AND public.is_turn_open(t.workspace_id, t.run_id, t.claim)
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
REVOKE EXECUTE ON FUNCTION turn_news(jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION turn_news(jsonb) TO company_app;

-- Returns whether the turn goes on, also when it had this part already. The locks come first, so that
-- the check sees what another worker or Stop did meanwhile.
CREATE FUNCTION add_turn_part(via uuid, turn uuid, number integer, content jsonb) RETURNS boolean
  LANGUAGE sql SECURITY DEFINER SET search_path = ''
  BEGIN ATOMIC
    SELECT 1 FROM public."run" r JOIN public."turn" t ON t.workspace_id = r.workspace_id AND t.run_id = r.id
      JOIN public."device" d ON d.workspace_id = t.workspace_id AND d.id = t.device_id
      WHERE t.id = add_turn_part.turn AND d.connection = add_turn_part.via FOR SHARE OF r;
    SELECT 1 FROM public."turn" t WHERE t.id = add_turn_part.turn FOR KEY SHARE;
    WITH mine AS (
      SELECT t.workspace_id, t.id FROM public."turn" t
      JOIN public."device" d ON d.workspace_id = t.workspace_id AND d.id = t.device_id
        AND d.connection = add_turn_part.via
      WHERE t.id = add_turn_part.turn AND public.is_turn_open(t.workspace_id, t.run_id, t.claim)
    ), added AS (
      INSERT INTO public."turn_part" (workspace_id, turn_id, direction, number, content)
      SELECT mine.workspace_id, mine.id, 'up', add_turn_part.number, add_turn_part.content FROM mine
      ON CONFLICT DO NOTHING
    )
    SELECT EXISTS (SELECT 1 FROM mine);
  END;
REVOKE EXECUTE ON FUNCTION add_turn_part(uuid, uuid, integer, jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION add_turn_part(uuid, uuid, integer, jsonb) TO company_app;

CREATE FUNCTION draft_turn(via uuid, turn uuid, draft jsonb) RETURNS void
  LANGUAGE sql SECURITY DEFINER SET search_path = ''
  BEGIN ATOMIC
    UPDATE public."turn" t SET draft = draft_turn.draft FROM public."device" d
    WHERE t.id = draft_turn.turn AND d.workspace_id = t.workspace_id AND d.id = t.device_id
      AND d.connection = draft_turn.via;
  END;
REVOKE EXECUTE ON FUNCTION draft_turn(uuid, uuid, jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION draft_turn(uuid, uuid, jsonb) TO company_app;

-- Those that a worker left behind when it died.
CREATE FUNCTION purge_turns() RETURNS void
  LANGUAGE sql SECURITY DEFINER SET search_path = ''
  BEGIN ATOMIC
    DELETE FROM public."turn" t WHERE NOT public.is_turn_open(t.workspace_id, t.run_id, t.claim);
  END;
REVOKE EXECUTE ON FUNCTION purge_turns() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION purge_turns() TO company_app;
