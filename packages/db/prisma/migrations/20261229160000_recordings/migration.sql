CREATE TABLE "recording" (
    "workspace_id" UUID NOT NULL,
    "id" UUID NOT NULL,
    "conversation_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "actions" JSONB NOT NULL,
    "page" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "recording_pkey" PRIMARY KEY ("workspace_id","id")
);
CREATE INDEX "recording_workspace_id_conversation_id_idx" ON "recording"("workspace_id", "conversation_id");
CREATE INDEX "recording_workspace_id_user_id_idx" ON "recording"("workspace_id", "user_id");
ALTER TABLE "recording" ADD CONSTRAINT "recording_workspace_id_conversation_id_fkey" FOREIGN KEY ("workspace_id", "conversation_id") REFERENCES "conversation"("workspace_id", "id") ON DELETE CASCADE ON UPDATE NO ACTION;
ALTER TABLE "recording" ADD CONSTRAINT "recording_workspace_id_user_id_fkey" FOREIGN KEY ("workspace_id", "user_id") REFERENCES "membership"("workspace_id", "user_id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- Everything below is maintained by hand. Prisma does not model it.

GRANT SELECT, INSERT, DELETE ON "recording" TO company_app;
ALTER TABLE "recording" ENABLE ROW LEVEL SECURITY;

-- Whoever recorded it, for a day, while they see its thread. No agent, not even their own.
CREATE POLICY own ON "recording" USING (
  workspace_id = scope_workspace() AND user_id = scope_user() AND user_id = scope_actor()
    AND created_at > now() - interval '1 day' AND EXISTS (
      SELECT 1 FROM "conversation" c
      WHERE c.workspace_id = "recording".workspace_id AND c.id = "recording".conversation_id
    )
);

CREATE FUNCTION purge_recordings() RETURNS void
  LANGUAGE sql SECURITY DEFINER SET search_path = ''
  BEGIN ATOMIC
    DELETE FROM public."recording" WHERE created_at <= now() - interval '1 day';
  END;
REVOKE EXECUTE ON FUNCTION purge_recordings() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION purge_recordings() TO company_app;
