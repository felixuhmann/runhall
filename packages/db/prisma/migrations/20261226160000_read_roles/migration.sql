-- CreateTable
CREATE TABLE "read_role" (
    "workspace_id" UUID NOT NULL,
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,

    CONSTRAINT "read_role_pkey" PRIMARY KEY ("workspace_id","id")
);

-- CreateTable
CREATE TABLE "read_role_member" (
    "workspace_id" UUID NOT NULL,
    "role_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,

    CONSTRAINT "read_role_member_pkey" PRIMARY KEY ("workspace_id","role_id","user_id")
);

-- CreateTable
CREATE TABLE "page_read_role" (
    "workspace_id" UUID NOT NULL,
    "page_id" UUID NOT NULL,
    "role_id" UUID NOT NULL,

    CONSTRAINT "page_read_role_pkey" PRIMARY KEY ("workspace_id","page_id","role_id")
);

-- AddForeignKey
ALTER TABLE "read_role" ADD CONSTRAINT "read_role_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "read_role_member" ADD CONSTRAINT "read_role_member_workspace_id_role_id_fkey" FOREIGN KEY ("workspace_id", "role_id") REFERENCES "read_role"("workspace_id", "id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "read_role_member" ADD CONSTRAINT "read_role_member_workspace_id_user_id_fkey" FOREIGN KEY ("workspace_id", "user_id") REFERENCES "membership"("workspace_id", "user_id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "page_read_role" ADD CONSTRAINT "page_read_role_workspace_id_page_id_fkey" FOREIGN KEY ("workspace_id", "page_id") REFERENCES "page"("workspace_id", "id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "page_read_role" ADD CONSTRAINT "page_read_role_workspace_id_role_id_fkey" FOREIGN KEY ("workspace_id", "role_id") REFERENCES "read_role"("workspace_id", "id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- Everything below is maintained by hand. Prisma does not model it.

GRANT SELECT, INSERT, UPDATE ("name"), DELETE ON "read_role" TO company_app;
GRANT SELECT, INSERT, DELETE ON "read_role_member" TO company_app;
GRANT SELECT, INSERT, DELETE ON "page_read_role" TO company_app;

ALTER TABLE "read_role" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "read_role_member" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "page_read_role" ENABLE ROW LEVEL SECURITY;

-- Everyone in the workspace sees the roles. Only the owner writes them, because being in one opens
-- pages that admins cannot read.
CREATE FUNCTION is_scope_owner() RETURNS boolean LANGUAGE sql STABLE
  RETURN EXISTS (
    SELECT 1 FROM "workspace" w WHERE w.id = scope_workspace() AND w.owner_id = scope_user()
  );
CREATE POLICY visible ON "read_role" FOR SELECT USING (workspace_id = scope_workspace());
CREATE POLICY add ON "read_role" FOR INSERT
  WITH CHECK (workspace_id = scope_workspace() AND is_scope_owner());
CREATE POLICY change ON "read_role" FOR UPDATE
  USING (workspace_id = scope_workspace() AND is_scope_owner());
CREATE POLICY remove ON "read_role" FOR DELETE
  USING (workspace_id = scope_workspace() AND is_scope_owner());
CREATE POLICY visible ON "read_role_member" FOR SELECT USING (workspace_id = scope_workspace());
CREATE POLICY add ON "read_role_member" FOR INSERT
  WITH CHECK (workspace_id = scope_workspace() AND is_scope_owner());
CREATE POLICY remove ON "read_role_member" FOR DELETE
  USING (workspace_id = scope_workspace() AND is_scope_owner());

CREATE POLICY visible ON "page_read_role" USING (
  workspace_id = scope_workspace()
  AND EXISTS (SELECT 1 FROM "page" p WHERE p.workspace_id = "page_read_role".workspace_id AND p.id = page_id)
);

-- A selected reader is now someone chosen by name or through a role.
CREATE OR REPLACE FUNCTION is_page_reader(page uuid) RETURNS boolean
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
  RETURN EXISTS (
    SELECT 1 FROM public."page_reader" r
    WHERE r.workspace_id = public.scope_workspace() AND r.page_id = page AND r.user_id = public.scope_user()
  ) OR EXISTS (
    SELECT 1 FROM public."page_read_role" r
    JOIN public."read_role_member" m ON m.workspace_id = r.workspace_id AND m.role_id = r.role_id
    WHERE r.workspace_id = public.scope_workspace() AND r.page_id = page AND m.user_id = public.scope_user()
  );

-- A new page is empty, so creating one twice loses nothing and needs no key to find the first.
DROP INDEX "page_workspace_id_created_by_creation_key_key";
ALTER TABLE "page" DROP COLUMN "creation_key";
