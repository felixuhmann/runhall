-- The model a conversation runs on. Both columns become null together when the model is removed,
-- and the conversation then asks for another one.
ALTER TABLE "conversation" ADD COLUMN "connection_id" UUID, ADD COLUMN "model" TEXT,
  ADD CONSTRAINT "conversation_model_check" CHECK (("connection_id" IS NULL) = ("model" IS NULL));

-- Conversations so far ran on the model the owner picked.
UPDATE "conversation" c SET "connection_id" = a."connection_id", "model" = a."model"
FROM "ask_model" a WHERE a."workspace_id" = c."workspace_id";

-- Checks and removals read past the policies, which show models to the owner only.
ALTER TABLE "conversation" ADD CONSTRAINT "conversation_workspace_id_connection_id_model_fkey"
  FOREIGN KEY ("workspace_id", "connection_id", "model") REFERENCES "model"("workspace_id", "connection_id", "name")
  ON DELETE SET NULL ("connection_id", "model") ON UPDATE NO ACTION;

GRANT UPDATE ("connection_id", "model") ON "conversation" TO company_app;
