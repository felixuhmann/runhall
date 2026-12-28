-- CreateEnum
CREATE TYPE "device_platform" AS ENUM ('macos', 'linux');

-- CreateTable
CREATE TABLE "device_request" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "name" TEXT NOT NULL,
    "platform" "device_platform" NOT NULL,
    "key_hash" TEXT NOT NULL,
    "code_hash" TEXT NOT NULL,
    "wrong_tries" INTEGER NOT NULL DEFAULT 0,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "device_request_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "device" (
    "workspace_id" UUID NOT NULL,
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "platform" "device_platform" NOT NULL,
    "key_hash" TEXT NOT NULL,
    "connection" UUID,
    "seen_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "device_pkey" PRIMARY KEY ("workspace_id","id")
);

-- CreateIndex
CREATE UNIQUE INDEX "device_request_key_hash_key" ON "device_request"("key_hash");

-- CreateIndex
CREATE INDEX "device_request_expires_at_idx" ON "device_request"("expires_at");

-- CreateIndex
CREATE UNIQUE INDEX "device_key_hash_key" ON "device"("key_hash");

-- CreateIndex
CREATE INDEX "device_workspace_id_user_id_idx" ON "device"("workspace_id", "user_id");

-- AddForeignKey
ALTER TABLE "device" ADD CONSTRAINT "device_workspace_id_user_id_fkey" FOREIGN KEY ("workspace_id", "user_id") REFERENCES "membership"("workspace_id", "user_id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- Everything below is maintained by hand. Prisma does not model it.

-- Nobody can list these, and nothing in them belongs to a workspace or a person.
GRANT SELECT, INSERT, DELETE ON "device_request" TO company_app;
GRANT UPDATE ("wrong_tries") ON "device_request" TO company_app;
GRANT SELECT, INSERT, DELETE ON "device" TO company_app;
GRANT UPDATE ("connection", "seen_at") ON "device" TO company_app;

ALTER TABLE "device" ENABLE ROW LEVEL SECURITY;

-- Whoever connected it. No agent, not even their own.
CREATE POLICY own ON "device" USING (
  workspace_id = scope_workspace() AND user_id = scope_user() AND user_id = scope_actor()
);

-- An API that was killed cannot say that its connections are gone, so each of them has to be renewed.
CREATE FUNCTION is_recent(seen_at timestamptz) RETURNS boolean
  LANGUAGE sql STABLE SET search_path = ''
  BEGIN ATOMIC
    SELECT coalesce(seen_at > now() - interval '30 seconds', false);
  END;
REVOKE EXECUTE ON FUNCTION is_recent(timestamptz) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION is_recent(timestamptz) TO company_app;

-- A key names its device before anyone is in scope.
CREATE FUNCTION device_of_key(hash text)
  RETURNS TABLE (workspace_id uuid, id uuid, user_id uuid, workspace text, person text)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
  BEGIN ATOMIC
    SELECT d.workspace_id, d.id, d.user_id, w.name, u.name FROM public."device" d
    JOIN public."workspace" w ON w.id = d.workspace_id
    JOIN public."user" u ON u.id = d.user_id
    WHERE d.key_hash = hash;
  END;
REVOKE EXECUTE ON FUNCTION device_of_key(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION device_of_key(text) TO company_app;

-- What became of these connections, in every workspace, and renews those that have answered. One
-- without a row in the answer has lost its device. One that ran out stays that way.
CREATE FUNCTION hold_devices(ids uuid[], connections uuid[], answered boolean[])
  RETURNS TABLE (connection uuid, state text)
  LANGUAGE sql SECURITY DEFINER SET search_path = ''
  BEGIN ATOMIC
    WITH mine AS (
      SELECT * FROM unnest(ids, connections, answered) AS m(id, connection, has_answered)
    ), renewed AS (
      UPDATE public."device" d SET seen_at = now() FROM mine
      WHERE mine.has_answered AND d.id = mine.id AND d.connection = mine.connection
        AND public.is_recent(d.seen_at)
    )
    SELECT mine.connection, CASE
      WHEN d.connection IS DISTINCT FROM mine.connection THEN 'replaced'
      WHEN public.is_recent(d.seen_at) THEN 'held'
      ELSE 'expired'
    END
    FROM mine JOIN public."device" d ON d.id = mine.id;
  END;
REVOKE EXECUTE ON FUNCTION hold_devices(uuid[], uuid[], boolean[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION hold_devices(uuid[], uuid[], boolean[]) TO company_app;

CREATE FUNCTION purge_device_requests() RETURNS void
  LANGUAGE sql SECURITY DEFINER SET search_path = ''
  BEGIN ATOMIC
    DELETE FROM public."device_request" WHERE expires_at <= now();
  END;
REVOKE EXECUTE ON FUNCTION purge_device_requests() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION purge_device_requests() TO company_app;
