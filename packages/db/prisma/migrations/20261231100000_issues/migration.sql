-- CreateEnum
CREATE TYPE "issue_status" AS ENUM ('backlog', 'todo', 'in_progress', 'in_review', 'done', 'canceled', 'duplicate');

-- CreateEnum
CREATE TYPE "issue_priority" AS ENUM ('none', 'urgent', 'high', 'medium', 'low');

-- CreateTable
CREATE TABLE "issue_counter" (
    "workspace_id" UUID NOT NULL,
    "last" INTEGER NOT NULL,

    CONSTRAINT "issue_counter_pkey" PRIMARY KEY ("workspace_id")
);

-- CreateTable
CREATE TABLE "issue" (
    "workspace_id" UUID NOT NULL,
    "id" UUID NOT NULL,
    "number" INTEGER NOT NULL,
    "revision" INTEGER NOT NULL,
    "status" "issue_status" NOT NULL,
    "priority" "issue_priority" NOT NULL,
    "assignee_id" UUID,
    "due_on" DATE,
    "trashed_at" TIMESTAMPTZ(3),
    "changed_xid" BIGINT NOT NULL DEFAULT 0,

    CONSTRAINT "issue_pkey" PRIMARY KEY ("workspace_id","id")
);

-- CreateTable
CREATE TABLE "issue_revision" (
    "workspace_id" UUID NOT NULL,
    "issue_id" UUID NOT NULL,
    "number" INTEGER NOT NULL,
    "title" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "author_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "started_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "issue_revision_pkey" PRIMARY KEY ("workspace_id","issue_id","number")
);

-- CreateTable
CREATE TABLE "work_event" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "workspace_id" UUID NOT NULL,
    "issue_id" UUID NOT NULL,
    "actor_id" UUID NOT NULL,
    "kind" TEXT NOT NULL,
    "detail" JSONB NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT clock_timestamp(),

    CONSTRAINT "work_event_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "issue_workspace_id_number_key" ON "issue"("workspace_id", "number");

-- CreateIndex
CREATE UNIQUE INDEX "issue_workspace_id_id_revision_key" ON "issue"("workspace_id", "id", "revision");

-- CreateIndex
CREATE INDEX "issue_workspace_id_changed_xid_idx" ON "issue"("workspace_id", "changed_xid");

-- CreateIndex
CREATE INDEX "issue_workspace_id_assignee_id_idx" ON "issue"("workspace_id", "assignee_id");

-- CreateIndex
CREATE INDEX "work_event_workspace_id_issue_id_created_at_idx" ON "work_event"("workspace_id", "issue_id", "created_at");

-- AddForeignKey
ALTER TABLE "issue_counter" ADD CONSTRAINT "issue_counter_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "issue" ADD CONSTRAINT "issue_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "issue" ADD CONSTRAINT "issue_workspace_id_assignee_id_fkey" FOREIGN KEY ("workspace_id", "assignee_id") REFERENCES "actor"("workspace_id", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "issue" ADD CONSTRAINT "issue_workspace_id_id_revision_fkey" FOREIGN KEY ("workspace_id", "id", "revision") REFERENCES "issue_revision"("workspace_id", "issue_id", "number") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "issue_revision" ADD CONSTRAINT "issue_revision_workspace_id_issue_id_fkey" FOREIGN KEY ("workspace_id", "issue_id") REFERENCES "issue"("workspace_id", "id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "issue_revision" ADD CONSTRAINT "issue_revision_workspace_id_author_id_fkey" FOREIGN KEY ("workspace_id", "author_id") REFERENCES "actor"("workspace_id", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "work_event" ADD CONSTRAINT "work_event_workspace_id_issue_id_fkey" FOREIGN KEY ("workspace_id", "issue_id") REFERENCES "issue"("workspace_id", "id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "work_event" ADD CONSTRAINT "work_event_workspace_id_actor_id_fkey" FOREIGN KEY ("workspace_id", "actor_id") REFERENCES "actor"("workspace_id", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- Everything below is maintained by hand. Prisma does not model it.

-- An issue and its current revision reference each other, and a workspace goes in one statement.
ALTER TABLE "issue" ALTER CONSTRAINT "issue_workspace_id_id_revision_fkey" DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE "issue" ALTER CONSTRAINT "issue_workspace_id_assignee_id_fkey" DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE "issue_revision" ALTER CONSTRAINT "issue_revision_workspace_id_author_id_fkey" DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE "work_event" ALTER CONSTRAINT "work_event_workspace_id_actor_id_fkey" DEFERRABLE INITIALLY DEFERRED;

-- Whoever asks for what changed since a snapshot gets every transaction it could not see, also one
-- that wrote before it and committed after. A clock cannot promise that.
CREATE FUNCTION mark_issue_change() RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
  BEGIN
    NEW.changed_xid := pg_current_xact_id()::text::bigint;
    RETURN NEW;
  END
$$;
CREATE TRIGGER mark_issue_change BEFORE INSERT OR UPDATE ON "issue" FOR EACH ROW EXECUTE FUNCTION mark_issue_change();

GRANT SELECT, INSERT, UPDATE ("last") ON "issue_counter" TO company_app;
GRANT SELECT, INSERT, UPDATE ("revision", "status", "priority", "assignee_id", "due_on", "trashed_at") ON "issue" TO company_app;
GRANT SELECT, INSERT, DELETE ON "issue_revision" TO company_app;
GRANT SELECT, INSERT ON "work_event" TO company_app;

ALTER TABLE "issue_counter" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "issue" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "issue_revision" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "work_event" ENABLE ROW LEVEL SECURITY;

CREATE POLICY visible ON "issue_counter" USING (workspace_id = scope_workspace());
CREATE POLICY visible ON "issue" USING (
  workspace_id = scope_workspace()
  AND (trashed_at IS NULL OR trashed_at > now() - interval '30 days')
);
CREATE POLICY visible ON "issue_revision" USING (
  workspace_id = scope_workspace()
  AND EXISTS (SELECT 1 FROM "issue" i WHERE i.workspace_id = "issue_revision".workspace_id AND i.id = issue_id)
);
CREATE POLICY own ON "issue_revision" AS RESTRICTIVE FOR INSERT WITH CHECK (author_id = scope_actor());
CREATE POLICY own_later ON "issue_revision" AS RESTRICTIVE FOR DELETE USING (author_id = scope_actor() AND "number" > 1);
CREATE POLICY visible ON "work_event" USING (
  workspace_id = scope_workspace()
  AND EXISTS (SELECT 1 FROM "issue" i WHERE i.workspace_id = "work_event".workspace_id AND i.id = issue_id)
);
CREATE POLICY own ON "work_event" AS RESTRICTIVE FOR INSERT WITH CHECK (actor_id = scope_actor());

-- The only way to delete an issue. It takes no argument, so its caller cannot choose what goes.
CREATE FUNCTION purge_expired_issues() RETURNS void
  LANGUAGE sql SECURITY DEFINER SET search_path = ''
  BEGIN ATOMIC
    DELETE FROM public."issue" WHERE trashed_at <= now() - interval '30 days';
  END;
REVOKE EXECUTE ON FUNCTION purge_expired_issues() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION purge_expired_issues() TO company_app;

ALTER TABLE "workspace" ADD COLUMN "issue_prefix" TEXT NOT NULL DEFAULT 'ISS',
  ADD CONSTRAINT "workspace_issue_prefix" CHECK ("issue_prefix" ~ '^[A-Z][A-Z0-9]{1,4}$');
ALTER TABLE "workspace" ALTER COLUMN "issue_prefix" DROP DEFAULT;
GRANT UPDATE ("issue_prefix") ON "workspace" TO company_app;
