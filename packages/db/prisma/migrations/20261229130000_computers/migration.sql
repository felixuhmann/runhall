-- Marks the containers, volumes and networks of this installation in Docker, which it can share with
-- others.
ALTER TABLE "installation" ADD COLUMN "docker_label" UUID NOT NULL DEFAULT gen_random_uuid();

CREATE TYPE "computer_problem" AS ENUM ('docker_away', 'docker_slow', 'no_image', 'too_many_awake', 'failed', 'lost');

CREATE TABLE "computer" (
    "workspace_id" UUID NOT NULL,
    "id" UUID NOT NULL,
    "agent_id" UUID NOT NULL,
    "agent_kind" "agent_kind" NOT NULL,
    "user_id" UUID,
    "home_created_at" TIMESTAMPTZ(3),
    "port" INTEGER,
    "asked_at" TIMESTAMPTZ(3),
    "problem" "computer_problem",

    CONSTRAINT "computer_pkey" PRIMARY KEY ("workspace_id","id"),
    CONSTRAINT "computer_person" CHECK (("agent_kind" = 'private') = ("user_id" IS NOT NULL))
);
ALTER TABLE "computer" ADD CONSTRAINT "computer_workspace_id_agent_id_agent_kind_fkey" FOREIGN KEY ("workspace_id", "agent_id", "agent_kind") REFERENCES "agent"("workspace_id", "id", "kind") ON DELETE CASCADE ON UPDATE NO ACTION;
ALTER TABLE "computer" ADD CONSTRAINT "computer_workspace_id_user_id_fkey" FOREIGN KEY ("workspace_id", "user_id") REFERENCES "membership"("workspace_id", "user_id") ON DELETE CASCADE ON UPDATE NO ACTION;

CREATE TABLE "file" (
    "workspace_id" UUID NOT NULL,
    "id" UUID NOT NULL,
    "conversation_id" UUID,
    "name" TEXT NOT NULL,
    "size" INTEGER NOT NULL,
    "content" BYTEA NOT NULL,
    "by" UUID NOT NULL,
    "copied_to" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "file_pkey" PRIMARY KEY ("workspace_id","id"),
    CONSTRAINT "file_size" CHECK ("size" = octet_length("content"))
);
CREATE UNIQUE INDEX "file_workspace_id_conversation_id_name_key" ON "file"("workspace_id", "conversation_id", "name");
ALTER TABLE "file" ADD CONSTRAINT "file_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspace"("id") ON DELETE CASCADE ON UPDATE NO ACTION;
ALTER TABLE "file" ADD CONSTRAINT "file_workspace_id_conversation_id_fkey" FOREIGN KEY ("workspace_id", "conversation_id") REFERENCES "conversation"("workspace_id", "id") ON DELETE CASCADE ON UPDATE NO ACTION;
ALTER TABLE "file" ADD CONSTRAINT "file_workspace_id_by_fkey" FOREIGN KEY ("workspace_id", "by") REFERENCES "actor"("workspace_id", "id") ON DELETE NO ACTION ON UPDATE NO ACTION DEFERRABLE INITIALLY DEFERRED;

-- Everything below is maintained by hand. Prisma does not model it.

-- One for a public agent, and one for each person with a private agent.
CREATE UNIQUE INDEX "computer_of" ON "computer"("workspace_id", "agent_id", "user_id") NULLS NOT DISTINCT;

GRANT SELECT, INSERT, DELETE ON "computer" TO company_app;
GRANT UPDATE ("home_created_at", "port", "asked_at", "problem") ON "computer" TO company_app;
GRANT SELECT, INSERT ON "file" TO company_app;
-- A sent file never changes. It gets its thread once, and a free name there.
GRANT UPDATE ("conversation_id", "name", "copied_to") ON "file" TO company_app;

ALTER TABLE "computer" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "file" ENABLE ROW LEVEL SECURITY;

-- That of a public agent for whoever can use it and for the agent itself. That of a private agent
-- for its person only, while they have the agent.
CREATE POLICY visible ON "computer" USING (
  workspace_id = scope_workspace() AND CASE
    WHEN scope_agent() IS NOT NULL THEN agent_id = scope_agent() AND user_id IS NULL
    ELSE can_use_agent(agent_id) AND (user_id IS NULL OR user_id = scope_user())
  END
);

-- Everyone who sees the thread sees its files. Before that, only whoever added them, which can be an
-- agent.
CREATE POLICY visible ON "file" USING (
  workspace_id = scope_workspace() AND CASE
    WHEN conversation_id IS NULL THEN "by" = scope_actor()
    ELSE EXISTS (
      SELECT 1 FROM "conversation" c
      WHERE c.workspace_id = "file".workspace_id AND c.id = "file".conversation_id
    )
  END
);
CREATE POLICY own ON "file" AS RESTRICTIVE FOR INSERT WITH CHECK ("by" = scope_actor());

-- Which of these computers still exist, in any workspace. The worker removes the containers and
-- volumes of all others. It tells nothing else about them.
CREATE FUNCTION existing_computers(ids uuid[]) RETURNS SETOF uuid
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
  BEGIN ATOMIC
    SELECT c.id FROM public."computer" c WHERE c.id = ANY(ids);
  END;
REVOKE EXECUTE ON FUNCTION existing_computers(uuid[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION existing_computers(uuid[]) TO company_app;

-- The only way to delete a file on its own: one that no message ever named.
CREATE FUNCTION purge_unsent_files() RETURNS void
  LANGUAGE sql SECURITY DEFINER SET search_path = ''
  BEGIN ATOMIC
    DELETE FROM public."file" WHERE conversation_id IS NULL AND created_at <= now() - interval '1 day';
  END;
REVOKE EXECUTE ON FUNCTION purge_unsent_files() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION purge_unsent_files() TO company_app;

-- What someone says can come with files.
UPDATE "event" SET "content" = "content" || '{"files": []}'
WHERE "kind" IN ('question', 'message', 'note', 'continued');

-- Waking a computer that a person asked for. A job holds only IDs. A lost worker is noticed when its
-- heartbeats stop, and the next one goes on, because waking can be repeated.
SELECT pgboss.create_queue('wake', '{
  "policy": "standard",
  "heartbeatSeconds": 10,
  "retryLimit": 1000000,
  "retryDelay": 0,
  "expireInSeconds": 86400,
  "retentionSeconds": 86400,
  "deleteAfterSeconds": 3600,
  "notify": true
}');

-- Ending the commands of runs that were stopped. A computer that does not answer is asked again.
SELECT pgboss.create_queue('end_commands', '{
  "policy": "standard",
  "heartbeatSeconds": 10,
  "retryLimit": 20,
  "retryDelay": 5,
  "expireInSeconds": 86400,
  "retentionSeconds": 86400,
  "deleteAfterSeconds": 3600,
  "notify": true
}');
