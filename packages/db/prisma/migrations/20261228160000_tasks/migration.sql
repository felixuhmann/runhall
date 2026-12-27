UPDATE "event" SET content = content || '{"delegateTo":null}'::jsonb
WHERE kind IN ('question', 'message', 'continued');

ALTER TABLE "run" ADD COLUMN "request_id" UUID, ADD COLUMN "job_id" UUID,
  ADD COLUMN "hand_offs" INTEGER NOT NULL DEFAULT 0;
UPDATE "run" SET request_id = id;
UPDATE "run" r SET job_id = j.id FROM pgboss.job j
WHERE j.name = 'ask' AND j.state <= 'active' AND r.workspace_id = (j.data->>'workspaceId')::uuid
  AND r.id = (j.data->>'runId')::uuid;
ALTER TABLE "run" ALTER COLUMN "request_id" SET NOT NULL;
GRANT UPDATE ("job_id", "hand_offs") ON "run" TO company_app;

CREATE TYPE "task_state" AS ENUM ('working', 'waiting', 'complete', 'stopped');
CREATE TABLE "task" (
    "workspace_id" UUID NOT NULL,
    "id" UUID NOT NULL,
    "caller_conversation_id" UUID NOT NULL,
    "caller_run_id" UUID NOT NULL,
    "step" INTEGER NOT NULL,
    "conversation_id" UUID,
    "agent_id" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "state" "task_state" NOT NULL DEFAULT 'working',
    "waiting_for" TEXT,
    "waiting_agent_id" UUID,
    "hand_offs" INTEGER NOT NULL,
    "result_position" INTEGER,
    "reported_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "ended_at" TIMESTAMPTZ(3),

    CONSTRAINT "task_pkey" PRIMARY KEY ("workspace_id","id"),
    CHECK ((waiting_for IS NULL) = (waiting_agent_id IS NULL)),
    CHECK ((state = 'waiting') = (waiting_for IS NOT NULL)),
    CHECK ((state IN ('complete', 'stopped')) = (ended_at IS NOT NULL)),
    CHECK (state <> 'complete' OR result_position IS NOT NULL),
    CHECK (reported_at IS NULL OR ended_at IS NOT NULL)
);
CREATE UNIQUE INDEX "task_workspace_id_conversation_id_key" ON "task"("workspace_id", "conversation_id");
CREATE INDEX "task_workspace_id_caller_conversation_id_reported_at_idx" ON "task"("workspace_id", "caller_conversation_id", "reported_at");
ALTER TABLE "task" ADD CONSTRAINT "task_workspace_id_caller_conversation_id_caller_run_id_fkey" FOREIGN KEY ("workspace_id", "caller_conversation_id", "caller_run_id") REFERENCES "run"("workspace_id", "conversation_id", "id") ON DELETE CASCADE ON UPDATE NO ACTION;
ALTER TABLE "task" ADD CONSTRAINT "task_workspace_id_conversation_id_fkey" FOREIGN KEY ("workspace_id", "conversation_id") REFERENCES "conversation"("workspace_id", "id") ON DELETE SET NULL ("conversation_id") ON UPDATE NO ACTION;
ALTER TABLE "task" ADD CONSTRAINT "task_workspace_id_agent_id_fkey" FOREIGN KEY ("workspace_id", "agent_id") REFERENCES "actor"("workspace_id", "id") ON DELETE NO ACTION ON UPDATE NO ACTION DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE "task" ADD CONSTRAINT "task_workspace_id_waiting_agent_id_fkey" FOREIGN KEY ("workspace_id", "waiting_agent_id") REFERENCES "actor"("workspace_id", "id") ON DELETE NO ACTION ON UPDATE NO ACTION DEFERRABLE INITIALLY DEFERRED;

GRANT SELECT, INSERT, UPDATE ("state", "waiting_for", "waiting_agent_id", "hand_offs", "result_position", "reported_at", "ended_at") ON "task" TO company_app;
ALTER TABLE "task" ENABLE ROW LEVEL SECURITY;
-- Either side sees the hand-off. Reading its answer still needs access to the task thread.
CREATE POLICY visible ON "task" USING (workspace_id = scope_workspace() AND EXISTS (
  SELECT 1 FROM "conversation" c WHERE c.workspace_id = task.workspace_id
    AND c.id IN (task.caller_conversation_id, task.conversation_id)
));
CREATE POLICY opened ON "task" AS RESTRICTIVE FOR INSERT WITH CHECK (
  EXISTS (SELECT 1 FROM "conversation" c WHERE c.workspace_id = task.workspace_id
    AND c.id = task.caller_conversation_id AND c.agent_id = scope_actor())
  AND EXISTS (SELECT 1 FROM "conversation" c WHERE c.workspace_id = task.workspace_id
    AND c.id = task.conversation_id AND c.started_by = scope_actor() AND c.agent_id = task.agent_id)
);

-- An editor deleting an agent needs to end its tasks even in threads they cannot open.
CREATE FUNCTION task_threads_of(target uuid) RETURNS SETOF uuid
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
  BEGIN ATOMIC
    SELECT c.id FROM public."conversation" c
    WHERE c.workspace_id = public.scope_workspace() AND c.agent_id = target AND public.can_edit_agent(target)
      AND EXISTS (SELECT 1 FROM public.task t WHERE t.workspace_id = c.workspace_id
        AND t.reported_at IS NULL AND c.id IN (t.caller_conversation_id, t.conversation_id));
  END;
REVOKE EXECUTE ON FUNCTION task_threads_of(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION task_threads_of(uuid) TO company_app;

-- A delivery must be able to reach a caller that is still running.
SELECT pgboss.create_queue('threads', '{
  "policy": "standard",
  "heartbeatSeconds": 10,
  "retryLimit": 1000000,
  "retryDelay": 0,
  "expireInSeconds": 86400,
  "retentionSeconds": 31536000,
  "deleteAfterSeconds": 3600,
  "notify": true
}');
