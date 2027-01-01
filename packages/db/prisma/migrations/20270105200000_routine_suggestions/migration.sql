-- CreateEnum
CREATE TYPE "suggestion_state" AS ENUM ('open', 'added', 'dismissed');

-- CreateTable
CREATE TABLE "routine_suggestion" (
    "workspace_id" UUID NOT NULL,
    "id" UUID NOT NULL,
    "conversation_id" UUID NOT NULL,
    "content" JSONB NOT NULL,
    "state" "suggestion_state" NOT NULL DEFAULT 'open',
    "settled_by" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "routine_suggestion_pkey" PRIMARY KEY ("workspace_id","id")
);

-- CreateIndex
CREATE INDEX "routine_suggestion_conversation_id_workspace_id_idx" ON "routine_suggestion"("conversation_id", "workspace_id");

-- AddForeignKey
ALTER TABLE "routine_suggestion" ADD CONSTRAINT "routine_suggestion_workspace_id_conversation_id_fkey" FOREIGN KEY ("workspace_id", "conversation_id") REFERENCES "conversation"("workspace_id", "id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- Everything below is maintained by hand. Prisma does not model it.

ALTER TABLE "routine_suggestion"
  ADD CONSTRAINT "routine_suggestion_workspace_id_settled_by_fkey" FOREIGN KEY ("workspace_id", "settled_by") REFERENCES "actor"("workspace_id", "id") ON DELETE NO ACTION ON UPDATE NO ACTION DEFERRABLE INITIALLY DEFERRED,
  ADD CONSTRAINT "routine_suggestion_settled" CHECK (("state" = 'open') = ("settled_by" IS NULL));

GRANT SELECT, INSERT, UPDATE ("state", "settled_by") ON "routine_suggestion" TO company_app;
ALTER TABLE "routine_suggestion" ENABLE ROW LEVEL SECURITY;
CREATE POLICY visible ON "routine_suggestion" USING (
  workspace_id = scope_workspace() AND EXISTS (
    SELECT 1 FROM "conversation" c
    WHERE c.workspace_id = routine_suggestion.workspace_id AND c.id = routine_suggestion.conversation_id
  )
);
