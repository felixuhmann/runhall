-- CreateTable
CREATE TABLE "model_connection" (
    "workspace_id" UUID NOT NULL,
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "address" TEXT NOT NULL,
    "sealed_key" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "model_connection_pkey" PRIMARY KEY ("workspace_id","id")
);

-- CreateTable
CREATE TABLE "model" (
    "workspace_id" UUID NOT NULL,
    "connection_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "context_window" INTEGER,

    CONSTRAINT "model_pkey" PRIMARY KEY ("workspace_id","connection_id","name")
);

-- CreateTable
CREATE TABLE "ask_model" (
    "workspace_id" UUID NOT NULL,
    "connection_id" UUID NOT NULL,
    "model" TEXT NOT NULL,

    CONSTRAINT "ask_model_pkey" PRIMARY KEY ("workspace_id")
);

-- AddForeignKey
ALTER TABLE "model_connection" ADD CONSTRAINT "model_connection_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "model" ADD CONSTRAINT "model_workspace_id_connection_id_fkey" FOREIGN KEY ("workspace_id", "connection_id") REFERENCES "model_connection"("workspace_id", "id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "ask_model" ADD CONSTRAINT "ask_model_workspace_id_connection_id_model_fkey" FOREIGN KEY ("workspace_id", "connection_id", "model") REFERENCES "model"("workspace_id", "connection_id", "name") ON DELETE CASCADE ON UPDATE NO ACTION;

-- Everything below is maintained by hand. Prisma does not model it.

GRANT SELECT, INSERT, UPDATE ("name", "address", "sealed_key"), DELETE ON "model_connection" TO company_app;
GRANT SELECT, INSERT, UPDATE ("context_window"), DELETE ON "model" TO company_app;
GRANT SELECT, INSERT, UPDATE ("connection_id", "model") ON "ask_model" TO company_app;

ALTER TABLE "model_connection" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "model" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ask_model" ENABLE ROW LEVEL SECURITY;

-- For the workspace owner alone, because an endpoint receives pages that admins cannot read.
CREATE FUNCTION scope_user_owns(target uuid) RETURNS boolean LANGUAGE sql STABLE
  RETURN target = scope_workspace()
    AND EXISTS (SELECT 1 FROM "workspace" w WHERE w.id = target AND w.owner_id = scope_user());
CREATE POLICY owner ON "model_connection" USING (scope_user_owns(workspace_id));
CREATE POLICY owner ON "model" USING (scope_user_owns(workspace_id));
CREATE POLICY owner ON "ask_model" USING (scope_user_owns(workspace_id));
