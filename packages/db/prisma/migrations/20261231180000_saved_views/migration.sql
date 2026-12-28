-- CreateTable
CREATE TABLE "saved_view" (
    "workspace_id" UUID NOT NULL,
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "settings" JSONB NOT NULL,
    "revision" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "saved_view_pkey" PRIMARY KEY ("workspace_id","id")
);

-- AddForeignKey
ALTER TABLE "saved_view" ADD CONSTRAINT "saved_view_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Everything below is maintained by hand. Prisma does not model it.

GRANT SELECT, INSERT, UPDATE ("name", "settings", "revision"), DELETE ON "saved_view" TO company_app;
ALTER TABLE "saved_view" ENABLE ROW LEVEL SECURITY;
CREATE POLICY visible ON "saved_view" USING (workspace_id = scope_workspace());
