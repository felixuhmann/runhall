-- CreateEnum
CREATE TYPE "page_access" AS ENUM ('everyone', 'selected');

-- CreateTable
CREATE TABLE "page" (
    "workspace_id" UUID NOT NULL,
    "id" UUID NOT NULL,
    "parent_id" UUID,
    "access" "page_access" NOT NULL,
    "revision" INTEGER NOT NULL,
    "created_by" UUID NOT NULL,
    "creation_key" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "trashed_at" TIMESTAMPTZ(3),

    CONSTRAINT "page_pkey" PRIMARY KEY ("workspace_id","id")
);

-- CreateTable
CREATE TABLE "page_revision" (
    "workspace_id" UUID NOT NULL,
    "page_id" UUID NOT NULL,
    "number" INTEGER NOT NULL,
    "title" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "author_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    -- "simple" keeps codes and names as written, "english" matches word forms, and A weighs more.
    "search" tsvector GENERATED ALWAYS AS (
      setweight(to_tsvector('simple', "title"), 'A') || setweight(to_tsvector('english', "title"), 'A')
      || to_tsvector('simple', "body") || to_tsvector('english', "body")
    ) STORED,

    CONSTRAINT "page_revision_pkey" PRIMARY KEY ("workspace_id","page_id","number")
);

-- CreateTable
CREATE TABLE "page_reader" (
    "workspace_id" UUID NOT NULL,
    "page_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,

    CONSTRAINT "page_reader_pkey" PRIMARY KEY ("workspace_id","page_id","user_id")
);

-- CreateIndex
CREATE UNIQUE INDEX "page_workspace_id_id_revision_key" ON "page"("workspace_id", "id", "revision");

-- CreateIndex
CREATE UNIQUE INDEX "page_workspace_id_created_by_creation_key_key" ON "page"("workspace_id", "created_by", "creation_key");

-- AddForeignKey
ALTER TABLE "page" ADD CONSTRAINT "page_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "page" ADD CONSTRAINT "page_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "page" ADD CONSTRAINT "page_workspace_id_parent_id_fkey" FOREIGN KEY ("workspace_id", "parent_id") REFERENCES "page"("workspace_id", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "page" ADD CONSTRAINT "page_workspace_id_id_revision_fkey" FOREIGN KEY ("workspace_id", "id", "revision") REFERENCES "page_revision"("workspace_id", "page_id", "number") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "page_revision" ADD CONSTRAINT "page_revision_workspace_id_page_id_fkey" FOREIGN KEY ("workspace_id", "page_id") REFERENCES "page"("workspace_id", "id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "page_revision" ADD CONSTRAINT "page_revision_author_id_fkey" FOREIGN KEY ("author_id") REFERENCES "user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "page_reader" ADD CONSTRAINT "page_reader_workspace_id_page_id_fkey" FOREIGN KEY ("workspace_id", "page_id") REFERENCES "page"("workspace_id", "id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "page_reader" ADD CONSTRAINT "page_reader_workspace_id_user_id_fkey" FOREIGN KEY ("workspace_id", "user_id") REFERENCES "membership"("workspace_id", "user_id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- Everything below is maintained by hand. Prisma does not model it, nor the generated column above.

-- A page and its current revision reference each other, so check at commit.
ALTER TABLE "page" ALTER CONSTRAINT "page_workspace_id_id_revision_fkey" DEFERRABLE INITIALLY DEFERRED;

-- The home page has the ID of its workspace.
ALTER TABLE "page" ADD CONSTRAINT "page_home_stays_open" CHECK (
  "id" <> "workspace_id" OR ("access" = 'everyone' AND "trashed_at" IS NULL AND "parent_id" IS NULL)
);

GRANT SELECT, INSERT, UPDATE ("access", "revision", "trashed_at") ON "page" TO company_app;
GRANT SELECT, INSERT ON "page_revision" TO company_app;
GRANT SELECT, INSERT, DELETE ON "page_reader" TO company_app;

ALTER TABLE "page" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "page_revision" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "page_reader" ENABLE ROW LEVEL SECURITY;

-- Whether the acting person is a selected reader. It reads past the policy on page_reader, because
-- that policy depends on the one on page, which calls this.
CREATE FUNCTION is_page_reader(page uuid) RETURNS boolean
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
  RETURN EXISTS (
    SELECT 1 FROM public."page_reader" r
    WHERE r.workspace_id = public.scope_workspace() AND r.page_id = page AND r.user_id = public.scope_user()
  );
REVOKE EXECUTE ON FUNCTION is_page_reader(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION is_page_reader(uuid) TO company_app;

-- One rule for reading and writing. A changed row must stay visible to whoever changed it, so add
-- reader rows before restricting a page.
CREATE POLICY visible ON "page" USING (
  workspace_id = scope_workspace()
  AND (trashed_at IS NULL OR trashed_at > now() - interval '30 days')
  AND (
    access = 'everyone'
    OR EXISTS (SELECT 1 FROM "workspace" w WHERE w.id = "page".workspace_id AND w.owner_id = scope_user())
    OR is_page_reader(id)
  )
);
CREATE POLICY own ON "page" AS RESTRICTIVE FOR INSERT WITH CHECK (created_by = scope_user());

CREATE POLICY visible ON "page_revision" USING (
  workspace_id = scope_workspace()
  AND EXISTS (SELECT 1 FROM "page" p WHERE p.workspace_id = "page_revision".workspace_id AND p.id = page_id)
);
CREATE POLICY own ON "page_revision" AS RESTRICTIVE FOR INSERT WITH CHECK (author_id = scope_user());

CREATE POLICY visible ON "page_reader" USING (
  workspace_id = scope_workspace()
  AND EXISTS (SELECT 1 FROM "page" p WHERE p.workspace_id = "page_reader".workspace_id AND p.id = page_id)
);

-- The only way to delete a page. It takes no argument, so its caller cannot choose what goes.
CREATE FUNCTION purge_expired_pages() RETURNS void
  LANGUAGE sql SECURITY DEFINER SET search_path = ''
  BEGIN ATOMIC
    UPDATE public."page" child SET parent_id = NULL FROM public."page" parent
    WHERE parent.workspace_id = child.workspace_id AND parent.id = child.parent_id
      AND parent.trashed_at <= now() - interval '30 days';
    DELETE FROM public."page" WHERE trashed_at <= now() - interval '30 days';
  END;
REVOKE EXECUTE ON FUNCTION purge_expired_pages() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION purge_expired_pages() TO company_app;

-- Every existing workspace gets its home page. The API creates it for new ones.
INSERT INTO "page" ("workspace_id", "id", "access", "revision", "created_by")
  SELECT "id", "id", 'everyone', 1, "owner_id" FROM "workspace";
INSERT INTO "page_revision" ("workspace_id", "page_id", "number", "title", "body", "author_id")
  SELECT "id", "id", 1, 'Home', 'Start here. Edit this page to introduce your workspace, then add pages below it.', "owner_id"
  FROM "workspace";
