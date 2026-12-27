-- No call waited for a person so far.
UPDATE "event" SET "content" = "content" || '{"waitsFor": null}' WHERE "kind" = 'result';

CREATE TYPE "request_kind" AS ENUM ('question', 'approval');
CREATE TYPE "request_state" AS ENUM ('open', 'answered', 'allowed', 'declined', 'closed');
CREATE TYPE "allowance" AS ENUM ('once', 'thread', 'always');
CREATE TYPE "tool_rule" AS ENUM ('on', 'off', 'ask');

CREATE TABLE "request" (
    "workspace_id" UUID NOT NULL,
    "id" UUID NOT NULL,
    "conversation_id" UUID NOT NULL,
    "agent_id" UUID NOT NULL,
    "run_id" UUID NOT NULL,
    "step" INTEGER NOT NULL,
    "tool_call_id" TEXT NOT NULL,
    "call" INTEGER NOT NULL,
    "tool" TEXT NOT NULL,
    "kind" "request_kind" NOT NULL,
    "input" JSONB NOT NULL,
    "title" TEXT NOT NULL,
    "content" JSONB NOT NULL,
    "plan" JSONB,
    "asked_id" UUID,
    "state" "request_state" NOT NULL DEFAULT 'open',
    "allowance" "allowance",
    "answers" JSONB,
    "reason" TEXT,
    "decided_by" UUID,
    "decided_at" TIMESTAMPTZ(3),
    "result" JSONB,
    "is_done" BOOLEAN,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "request_pkey" PRIMARY KEY ("workspace_id","id"),
    CHECK (CASE kind WHEN 'question' THEN state IN ('open', 'answered', 'closed') ELSE state <> 'answered' END),
    CHECK ((state = 'allowed') = (allowance IS NOT NULL)),
    CHECK ((state = 'answered') = (answers IS NOT NULL)),
    CHECK ((state IN ('open', 'closed')) = (decided_by IS NULL)),
    CHECK ((state = 'open') = (decided_at IS NULL)),
    CHECK (reason IS NULL OR state = 'declined'),
    CHECK (result IS NULL OR state = 'allowed'),
    CHECK ((result IS NULL) = (is_done IS NULL))
);
CREATE UNIQUE INDEX "request_workspace_id_conversation_id_step_tool_call_id_key" ON "request"("workspace_id", "conversation_id", "step", "tool_call_id");
ALTER TABLE "request" ADD CONSTRAINT "request_workspace_id_conversation_id_run_id_fkey" FOREIGN KEY ("workspace_id", "conversation_id", "run_id") REFERENCES "run"("workspace_id", "conversation_id", "id") ON DELETE CASCADE ON UPDATE NO ACTION;
ALTER TABLE "request" ADD CONSTRAINT "request_workspace_id_agent_id_fkey" FOREIGN KEY ("workspace_id", "agent_id") REFERENCES "actor"("workspace_id", "id") ON DELETE NO ACTION ON UPDATE NO ACTION DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE "request" ADD CONSTRAINT "request_workspace_id_asked_id_fkey" FOREIGN KEY ("workspace_id", "asked_id") REFERENCES "actor"("workspace_id", "id") ON DELETE NO ACTION ON UPDATE NO ACTION DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE "request" ADD CONSTRAINT "request_workspace_id_decided_by_fkey" FOREIGN KEY ("workspace_id", "decided_by") REFERENCES "actor"("workspace_id", "id") ON DELETE NO ACTION ON UPDATE NO ACTION DEFERRABLE INITIALLY DEFERRED;

CREATE TABLE "request_thread" (
    "workspace_id" UUID NOT NULL,
    "request_id" UUID NOT NULL,
    "conversation_id" UUID NOT NULL,
    "step" INTEGER NOT NULL,

    CONSTRAINT "request_thread_pkey" PRIMARY KEY ("workspace_id","request_id","conversation_id")
);
CREATE INDEX "request_thread_workspace_id_conversation_id_idx" ON "request_thread"("workspace_id", "conversation_id");
ALTER TABLE "request_thread" ADD CONSTRAINT "request_thread_workspace_id_request_id_fkey" FOREIGN KEY ("workspace_id", "request_id") REFERENCES "request"("workspace_id", "id") ON DELETE CASCADE ON UPDATE NO ACTION;
ALTER TABLE "request_thread" ADD CONSTRAINT "request_thread_workspace_id_conversation_id_fkey" FOREIGN KEY ("workspace_id", "conversation_id") REFERENCES "conversation"("workspace_id", "id") ON DELETE CASCADE ON UPDATE NO ACTION;

CREATE TABLE "agent_tool_rule" (
    "workspace_id" UUID NOT NULL,
    "agent_id" UUID NOT NULL,
    "tool" TEXT NOT NULL,
    "rule" "tool_rule" NOT NULL,
    "set_by" UUID NOT NULL,
    "set_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "agent_tool_rule_pkey" PRIMARY KEY ("workspace_id","agent_id","tool")
);
ALTER TABLE "agent_tool_rule" ADD CONSTRAINT "agent_tool_rule_workspace_id_agent_id_fkey" FOREIGN KEY ("workspace_id", "agent_id") REFERENCES "agent"("workspace_id", "id") ON DELETE CASCADE ON UPDATE NO ACTION;
ALTER TABLE "agent_tool_rule" ADD CONSTRAINT "agent_tool_rule_workspace_id_set_by_fkey" FOREIGN KEY ("workspace_id", "set_by") REFERENCES "actor"("workspace_id", "id") ON DELETE NO ACTION ON UPDATE NO ACTION DEFERRABLE INITIALLY DEFERRED;

CREATE TABLE "tool_grant" (
    "workspace_id" UUID NOT NULL,
    "request_id" UUID NOT NULL,
    "agent_id" UUID NOT NULL,
    "tool" TEXT NOT NULL,
    "user_id" UUID,
    "conversation_id" UUID,
    "granted_by" UUID NOT NULL,
    "granted_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "tool_grant_pkey" PRIMARY KEY ("workspace_id","request_id"),
    CHECK (user_id IS NULL OR conversation_id IS NULL)
);
CREATE INDEX "tool_grant_workspace_id_agent_id_tool_idx" ON "tool_grant"("workspace_id", "agent_id", "tool");
ALTER TABLE "tool_grant" ADD CONSTRAINT "tool_grant_workspace_id_request_id_fkey" FOREIGN KEY ("workspace_id", "request_id") REFERENCES "request"("workspace_id", "id") ON DELETE CASCADE ON UPDATE NO ACTION;
ALTER TABLE "tool_grant" ADD CONSTRAINT "tool_grant_workspace_id_agent_id_fkey" FOREIGN KEY ("workspace_id", "agent_id") REFERENCES "agent"("workspace_id", "id") ON DELETE CASCADE ON UPDATE NO ACTION;
ALTER TABLE "tool_grant" ADD CONSTRAINT "tool_grant_workspace_id_user_id_fkey" FOREIGN KEY ("workspace_id", "user_id") REFERENCES "membership"("workspace_id", "user_id") ON DELETE CASCADE ON UPDATE NO ACTION;
ALTER TABLE "tool_grant" ADD CONSTRAINT "tool_grant_workspace_id_conversation_id_fkey" FOREIGN KEY ("workspace_id", "conversation_id") REFERENCES "conversation"("workspace_id", "id") ON DELETE CASCADE ON UPDATE NO ACTION;
ALTER TABLE "tool_grant" ADD CONSTRAINT "tool_grant_workspace_id_granted_by_fkey" FOREIGN KEY ("workspace_id", "granted_by") REFERENCES "actor"("workspace_id", "id") ON DELETE NO ACTION ON UPDATE NO ACTION DEFERRABLE INITIALLY DEFERRED;

-- Everything below is maintained by hand. Prisma does not model it.

GRANT SELECT, INSERT, UPDATE ("state", "allowance", "answers", "reason", "decided_by", "decided_at", "result", "is_done") ON "request" TO company_app;
GRANT SELECT ON "request_thread" TO company_app;
GRANT SELECT, INSERT, UPDATE ("rule", "set_by", "set_at") ON "agent_tool_rule" TO company_app;
GRANT SELECT, INSERT, DELETE ON "tool_grant" TO company_app;
ALTER TABLE "request" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "request_thread" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "agent_tool_rule" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "tool_grant" ENABLE ROW LEVEL SECURITY;

-- The threads that this one works for, nearest first, and the step in each that handed the work
-- over. An agent further down cannot open them, and learns only this.
CREATE FUNCTION threads_above(thread uuid) RETURNS TABLE(id uuid, step integer)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
  BEGIN ATOMIC
    WITH RECURSIVE above(id, step, distance) AS (
      SELECT t.caller_conversation_id, t.step, 1 FROM public."task" t
      WHERE t.workspace_id = public.scope_workspace() AND t.conversation_id = thread AND t.ended_at IS NULL
      UNION ALL
      SELECT t.caller_conversation_id, t.step, above.distance + 1 FROM above
      JOIN public."task" t ON t.workspace_id = public.scope_workspace()
        AND t.conversation_id = above.id AND t.ended_at IS NULL
    )
    SELECT above.id, above.step FROM above ORDER BY above.distance;
  END;
REVOKE EXECUTE ON FUNCTION threads_above(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION threads_above(uuid) TO company_app;

-- A card shows in the thread whose agent asked and in every thread that this one works for. Its
-- agent cannot open those, so the database writes these rows.
CREATE FUNCTION show_request() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  INSERT INTO public."request_thread" (workspace_id, request_id, conversation_id, step)
    SELECT NEW.workspace_id, NEW.id, NEW.conversation_id, NEW.step
    UNION ALL SELECT NEW.workspace_id, NEW.id, above.id, above.step FROM public.threads_above(NEW.conversation_id) above;
  RETURN NULL;
END $$;
REVOKE EXECUTE ON FUNCTION show_request() FROM PUBLIC;
CREATE TRIGGER show AFTER INSERT ON "request" FOR EACH ROW EXECUTE FUNCTION show_request();

CREATE POLICY visible ON "request_thread" FOR SELECT USING (workspace_id = scope_workspace() AND EXISTS (
  SELECT 1 FROM "conversation" c
  WHERE c.workspace_id = request_thread.workspace_id AND c.id = request_thread.conversation_id
));

-- Only whoever reads in the thread whose agent asked can write a card, so a decision from another
-- thread enters as that reader.
CREATE POLICY visible ON "request" FOR SELECT USING (workspace_id = scope_workspace() AND EXISTS (
  SELECT 1 FROM "request_thread" t WHERE t.workspace_id = request.workspace_id AND t.request_id = request.id
));
CREATE POLICY open ON "request" FOR INSERT WITH CHECK (
  workspace_id = scope_workspace() AND agent_id = scope_actor() AND EXISTS (
    SELECT 1 FROM "conversation" c WHERE c.workspace_id = request.workspace_id
      AND c.id = request.conversation_id AND c.agent_id = request.agent_id
  )
);
CREATE POLICY change ON "request" FOR UPDATE USING (workspace_id = scope_workspace() AND EXISTS (
  SELECT 1 FROM "conversation" c WHERE c.workspace_id = request.workspace_id AND c.id = request.conversation_id
));

CREATE POLICY visible ON "agent_tool_rule" FOR SELECT USING (
  workspace_id = scope_workspace()
  AND (agent_id = scope_agent() OR can_use_agent(agent_id) OR can_edit_agent(agent_id))
);
CREATE POLICY add ON "agent_tool_rule" FOR INSERT WITH CHECK (
  workspace_id = scope_workspace() AND set_by = scope_user() AND can_edit_agent(agent_id)
);
CREATE POLICY change ON "agent_tool_rule" FOR UPDATE
  USING (workspace_id = scope_workspace() AND can_edit_agent(agent_id))
  WITH CHECK (workspace_id = scope_workspace() AND set_by = scope_user() AND can_edit_agent(agent_id));

CREATE POLICY visible ON "tool_grant" FOR SELECT USING (
  workspace_id = scope_workspace() AND (
    agent_id = scope_agent() OR can_use_agent(agent_id) OR can_edit_agent(agent_id) OR EXISTS (
      SELECT 1 FROM "conversation" c
      WHERE c.workspace_id = tool_grant.workspace_id AND c.id = tool_grant.conversation_id
    )
  )
);
-- Whether the acting person may allow something for this place. "Always allow" on a public agent
-- holds for everyone, and everyone who uses it may choose it. Never an agent.
CREATE FUNCTION can_grant(agent uuid, person uuid, thread uuid) RETURNS boolean LANGUAGE sql STABLE
  RETURN scope_user() IS NOT NULL AND CASE
    WHEN thread IS NOT NULL THEN EXISTS (
      SELECT 1 FROM "conversation" c WHERE c.workspace_id = scope_workspace() AND c.id = thread
    )
    WHEN person IS NOT NULL THEN person = scope_user() AND can_use_agent(agent)
    ELSE can_use_agent(agent) AND EXISTS (
      SELECT 1 FROM "agent" a WHERE a.workspace_id = scope_workspace() AND a.id = agent AND a.kind = 'public'
    )
  END;
CREATE POLICY add ON "tool_grant" FOR INSERT WITH CHECK (
  workspace_id = scope_workspace() AND granted_by = scope_user()
  AND can_grant(agent_id, user_id, conversation_id) AND EXISTS (
    SELECT 1 FROM "request" r WHERE r.workspace_id = tool_grant.workspace_id
      AND r.id = tool_grant.request_id AND r.agent_id = tool_grant.agent_id AND r.decided_by = scope_user()
  )
);
-- An editor who changes the rule also ends what others allowed, and whoever uses the agent can end
-- what holds for a thread.
CREATE POLICY remove ON "tool_grant" FOR DELETE USING (
  workspace_id = scope_workspace() AND (
    can_edit_agent(agent_id) OR can_grant(agent_id, user_id, conversation_id)
    OR (conversation_id IS NOT NULL AND can_use_agent(agent_id))
  )
);
