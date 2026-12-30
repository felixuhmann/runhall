-- AlterEnum
ALTER TYPE "request_state" ADD VALUE 'expired';

-- AlterEnum
ALTER TYPE "allowance" ADD VALUE 'routine';

-- AlterTable
ALTER TABLE "routine" ADD COLUMN     "device_id" UUID,
ADD COLUMN     "harness" TEXT,
ADD COLUMN     "model" TEXT,
ADD COLUMN     "paused_because" JSONB,
ADD COLUMN     "state_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN     "unavailable" JSONB;

-- AlterTable
ALTER TABLE "routine_run" ADD COLUMN     "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN     "ended_at" TIMESTAMPTZ(3),
ADD COLUMN     "outcome" JSONB,
ALTER COLUMN "conversation_id" DROP NOT NULL;

-- AlterTable
ALTER TABLE "tool_grant" ADD COLUMN     "routine_id" UUID;

-- CreateTable
CREATE TABLE "routine_read" (
    "workspace_id" UUID NOT NULL,
    "routine_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "read_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "routine_read_pkey" PRIMARY KEY ("workspace_id","routine_id","user_id")
);

-- AddForeignKey
ALTER TABLE "routine_read" ADD CONSTRAINT "routine_read_workspace_id_routine_id_fkey" FOREIGN KEY ("workspace_id", "routine_id") REFERENCES "routine"("workspace_id", "id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "routine_read" ADD CONSTRAINT "routine_read_workspace_id_user_id_fkey" FOREIGN KEY ("workspace_id", "user_id") REFERENCES "membership"("workspace_id", "user_id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "tool_grant" ADD CONSTRAINT "tool_grant_workspace_id_routine_id_fkey" FOREIGN KEY ("workspace_id", "routine_id") REFERENCES "routine"("workspace_id", "id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- Everything below is maintained by hand. Prisma does not model it.

-- A computer that was removed leaves its harness, so that a run says what is missing instead of using
-- what the workspace pays.
ALTER TABLE "routine"
  ADD CONSTRAINT "routine_workspace_id_private_to_device_id_fkey"
    FOREIGN KEY ("workspace_id", "private_to", "device_id") REFERENCES "device"("workspace_id", "user_id", "id")
    ON DELETE SET NULL ("device_id") ON UPDATE NO ACTION,
  ADD CONSTRAINT "routine_computer" CHECK (
    ("harness" IS NULL) = ("model" IS NULL)
    AND ("device_id" IS NULL OR "harness" IS NOT NULL)
    AND ("harness" IS NULL OR "private_to" IS NOT NULL)
  ),
  ADD CONSTRAINT "routine_paused_because" CHECK ("paused_because" IS NULL OR "state" = 'paused');
ALTER TABLE "routine_run"
  ADD CONSTRAINT "routine_run_outcome" CHECK (("outcome" IS NULL) = ("ended_at" IS NULL)),
  -- A time without a thread says why there is none.
  ADD CONSTRAINT "routine_run_thread" CHECK ("conversation_id" IS NOT NULL OR "outcome" IS NOT NULL);
-- As text, because the transaction that adds a value to an enum cannot use it.
ALTER TABLE "request"
  DROP CONSTRAINT "request_check",
  DROP CONSTRAINT "request_check3",
  ADD CONSTRAINT "request_check" CHECK (
    CASE kind WHEN 'approval' THEN state <> 'answered'
      ELSE state::text IN ('open', 'answered', 'closed', 'expired') END
  ),
  ADD CONSTRAINT "request_check3" CHECK ((state::text IN ('open', 'closed', 'expired')) = (decided_by IS NULL));
ALTER TABLE "tool_grant" DROP CONSTRAINT "tool_grant_check",
  ADD CONSTRAINT "tool_grant_check" CHECK (num_nonnulls(user_id, conversation_id, routine_id) <= 1);

GRANT UPDATE ("device_id", "harness", "model", "paused_because", "state_at", "unavailable") ON "routine" TO company_app;
GRANT UPDATE ("outcome", "ended_at") ON "routine_run" TO company_app;
GRANT SELECT, INSERT, UPDATE ("read_at") ON "routine_read" TO company_app;

-- Whoever sees the routine sees the times that brought no thread.
DROP POLICY visible ON "routine_run";
CREATE POLICY visible ON "routine_run" USING (
  workspace_id = scope_workspace()
  AND EXISTS (SELECT 1 FROM "routine" r WHERE r.workspace_id = routine_run.workspace_id AND r.id = routine_run.routine_id)
  AND (conversation_id IS NULL OR EXISTS (
    SELECT 1 FROM "conversation" c WHERE c.workspace_id = routine_run.workspace_id AND c.id = routine_run.conversation_id
  ))
);

-- What someone has read is only theirs.
ALTER TABLE "routine_read" ENABLE ROW LEVEL SECURITY;
CREATE POLICY own ON "routine_read" USING (
  workspace_id = scope_workspace() AND user_id = scope_user() AND EXISTS (
    SELECT 1 FROM "routine" r WHERE r.workspace_id = routine_read.workspace_id AND r.id = routine_read.routine_id
  )
);

-- As before, and for one routine too. Whoever sees it may allow something for it, also for another
-- agent that does a part of its work.
DROP POLICY visible ON "tool_grant";
CREATE POLICY visible ON "tool_grant" FOR SELECT USING (
  workspace_id = scope_workspace() AND (
    agent_id = scope_agent() OR can_use_agent(agent_id) OR can_edit_agent(agent_id) OR EXISTS (
      SELECT 1 FROM "conversation" c
      WHERE c.workspace_id = tool_grant.workspace_id AND c.id = tool_grant.conversation_id
    ) OR EXISTS (
      SELECT 1 FROM "routine" r WHERE r.workspace_id = tool_grant.workspace_id AND r.id = tool_grant.routine_id
    )
  )
);
DROP POLICY add ON "tool_grant";
DROP POLICY remove ON "tool_grant";
DROP FUNCTION can_grant(uuid, uuid, uuid);
CREATE FUNCTION can_grant(agent uuid, person uuid, thread uuid, routine uuid) RETURNS boolean LANGUAGE sql STABLE
  RETURN scope_user() IS NOT NULL AND CASE
    WHEN thread IS NOT NULL THEN EXISTS (
      SELECT 1 FROM "conversation" c WHERE c.workspace_id = scope_workspace() AND c.id = thread
    )
    WHEN routine IS NOT NULL THEN EXISTS (
      SELECT 1 FROM "routine" r WHERE r.workspace_id = scope_workspace() AND r.id = routine
    )
    WHEN person IS NOT NULL THEN person = scope_user() AND can_use_agent(agent)
    ELSE can_use_agent(agent) AND EXISTS (
      SELECT 1 FROM "agent" a WHERE a.workspace_id = scope_workspace() AND a.id = agent AND a.kind = 'public'
    )
  END;
-- Nobody decided about a card that expired, and it still offers this for the next run.
CREATE POLICY add ON "tool_grant" FOR INSERT WITH CHECK (
  workspace_id = scope_workspace() AND granted_by = scope_user()
  AND can_grant(agent_id, user_id, conversation_id, routine_id) AND EXISTS (
    SELECT 1 FROM "request" r WHERE r.workspace_id = tool_grant.workspace_id
      AND r.id = tool_grant.request_id AND r.agent_id = tool_grant.agent_id
      AND (r.decided_by = scope_user() OR (tool_grant.routine_id IS NOT NULL AND r.state::text = 'expired'))
  )
);
CREATE POLICY remove ON "tool_grant" FOR DELETE USING (
  workspace_id = scope_workspace() AND (
    can_edit_agent(agent_id) OR can_grant(agent_id, user_id, conversation_id, routine_id)
    OR (conversation_id IS NOT NULL AND can_use_agent(agent_id))
  )
);

-- The times of the last run that the clock began and of the last one that came at all, because a time
-- that brought no run holds back no other one.
DROP FUNCTION routine_last(uuid);
CREATE FUNCTION routine_last(routine uuid) RETURNS TABLE ("ran" timestamptz, "came" timestamptz)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
  BEGIN ATOMIC
    SELECT max(s.due_at) FILTER (WHERE s.conversation_id IS NOT NULL), max(s.due_at) FROM public."routine_run" s
    WHERE s.workspace_id = public.scope_workspace() AND s.routine_id = routine AND s.started_by = 'time';
  END;

-- The runs that are not over: they work, or they wait for a person, a budget or a computer. A task whose
-- own computer is away waits as well.
DROP FUNCTION routine_work(uuid);
CREATE FUNCTION routine_open(routine uuid) RETURNS TABLE ("id" uuid, "conversationId" uuid, "isWorking" boolean)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
  BEGIN ATOMIC
    SELECT s.id, s.conversation_id, bool_or(held.works) FROM (
      SELECT r.conversation_id, r.status <> 'paused' AND NOT (r.status = 'queued' AND r.job_id IS NULL)
      FROM public."run" r
      WHERE r.workspace_id = public.scope_workspace() AND r.routine_id = routine
        AND r.status IN ('queued', 'running', 'paused')
      UNION ALL
      SELECT q.conversation_id, false FROM public."request" q
      JOIN public."run" r ON r.workspace_id = q.workspace_id AND r.id = q.run_id
      WHERE q.workspace_id = public.scope_workspace() AND r.routine_id = routine AND q.state = 'open'
      UNION ALL
      SELECT t.caller_conversation_id, t.state <> 'waiting' AND NOT EXISTS (
        SELECT 1 FROM public."run" away WHERE away.workspace_id = t.workspace_id
          AND away.conversation_id = t.conversation_id AND away.status = 'queued' AND away.job_id IS NULL
      )
      FROM public."task" t
      JOIN public."run" r ON r.workspace_id = t.workspace_id AND r.id = t.caller_run_id
      WHERE t.workspace_id = public.scope_workspace() AND r.routine_id = routine AND t.reported_at IS NULL
    ) held(thread, works)
    JOIN public."routine_run" s ON s.workspace_id = public.scope_workspace()
      AND s.conversation_id = held.thread AND s.routine_id = routine AND s.outcome IS NULL
    GROUP BY s.id, s.conversation_id ORDER BY s.conversation_id;
  END;

-- Who hears of a routine, by the rule of `owners_of` for the threads of its runs.
CREATE FUNCTION routine_owner(routine uuid) RETURNS uuid
  LANGUAGE sql STABLE
  BEGIN ATOMIC
    SELECT CASE
      WHEN r.private_to IS NOT NULL THEN r.private_to
      WHEN r.owner_id IN (SELECT agent_people(r.agent_id)) THEN r.owner_id
      WHEN a.created_by IN (SELECT agent_people(r.agent_id)) THEN a.created_by
      ELSE w.owner_id
    END
    FROM "routine" r
    JOIN "workspace" w ON w.id = r.workspace_id
    LEFT JOIN "agent" a ON a.workspace_id = r.workspace_id AND a.id = r.agent_id
    WHERE r.workspace_id = scope_workspace() AND r.id = routine;
  END;

-- As before, with the routine that caused the work which is paused.
DROP FUNCTION waits_for_person();
CREATE FUNCTION waits_for_person()
  RETURNS TABLE (thread uuid, request uuid, agent uuid, reason jsonb, since timestamptz, snoozed_until timestamptz, routine uuid)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
  BEGIN ATOMIC
    SELECT top.id, work.request, work.agent, work.reason, work.since, top.snoozed_until, work.routine FROM (
      SELECT shown.conversation_id, q.id, q.agent_id, NULL::jsonb, q.created_at, NULL::uuid FROM public."request" q
      JOIN public."request_thread" shown
        ON shown.workspace_id = q.workspace_id AND shown.request_id = q.id AND shown.is_origin
      WHERE q.workspace_id = public.scope_workspace() AND q.state = 'open'
      UNION ALL
      SELECT coalesce((
          SELECT above.id FROM public.threads_above(r.conversation_id) WITH ORDINALITY above(id, step, distance)
          ORDER BY above.distance DESC LIMIT 1
        ), r.conversation_id), NULL, own.agent_id, r.reason, r.paused_at, r.routine_id
      FROM public."run" r
      JOIN public."conversation" own ON own.workspace_id = r.workspace_id AND own.id = r.conversation_id
      WHERE r.workspace_id = public.scope_workspace() AND r.status = 'paused'
    ) work(thread, request, agent, reason, since, routine)
    JOIN public."conversation" top ON top.workspace_id = public.scope_workspace() AND top.id = work.thread;
  END;

REVOKE ALL ON FUNCTION routine_last(uuid), routine_open(uuid), waits_for_person() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION routine_last(uuid), routine_open(uuid), waits_for_person() TO company_app;
