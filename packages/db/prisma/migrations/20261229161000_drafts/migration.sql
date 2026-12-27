CREATE TYPE "draft_problem" AS ENUM ('model_removed', 'budget_used_up', 'model_failed', 'too_long');

ALTER TABLE "recording"
  ADD COLUMN "drafting" UUID,
  ADD COLUMN "problem" "draft_problem",
  ADD COLUMN "draft" JSONB,
  ADD COLUMN "question" TEXT,
  ADD COLUMN "answer" TEXT;

-- One attempt is under way, or the last one failed, or there is a draft. An earlier draft stays while
-- the answer is worked in.
ALTER TABLE "recording" ADD CONSTRAINT "recording_draft_state" CHECK (
  num_nonnulls("drafting", "problem") <= 1 AND num_nonnulls("drafting", "problem", "draft") >= 1
);

-- Everything below is maintained by hand. Prisma does not model it.

-- What someone did never changes.
GRANT UPDATE ("drafting", "problem", "draft", "question", "answer") ON "recording" TO company_app;

-- Ends an attempt whose job is over. Its person may have lost the thread meanwhile, so that the worker
-- no longer sees the recording, and may get it back. Does nothing after the attempt has saved.
CREATE FUNCTION end_draft_attempt(workspace uuid, recording uuid, attempt uuid) RETURNS void
  LANGUAGE sql SECURITY DEFINER SET search_path = ''
  BEGIN ATOMIC
    UPDATE public."recording" r SET drafting = NULL, problem = 'model_failed'
    WHERE r.workspace_id = end_draft_attempt.workspace AND r.id = end_draft_attempt.recording
      AND r.drafting = end_draft_attempt.attempt;
  END;
REVOKE EXECUTE ON FUNCTION end_draft_attempt(uuid, uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION end_draft_attempt(uuid, uuid, uuid) TO company_app;

-- Writing the draft of a skill from a recording. A job holds only IDs. A lost worker is noticed when
-- its heartbeats stop, and the next one asks the model again.
SELECT pgboss.create_queue('drafts', '{
  "policy": "standard",
  "heartbeatSeconds": 10,
  "retryLimit": 1000000,
  "retryDelay": 0,
  "expireInSeconds": 86400,
  "retentionSeconds": 86400,
  "deleteAfterSeconds": 3600,
  "notify": true
}');
