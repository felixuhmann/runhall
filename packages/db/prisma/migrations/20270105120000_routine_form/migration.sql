-- AlterTable
ALTER TABLE "routine" ADD COLUMN     "revision" INTEGER NOT NULL DEFAULT 1;

-- CreateTable
CREATE TABLE "routine_owner" (
    "workspace_id" UUID NOT NULL,
    "routine_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,

    CONSTRAINT "routine_owner_pkey" PRIMARY KEY ("workspace_id","routine_id","user_id")
);

-- AddForeignKey
ALTER TABLE "routine_owner" ADD CONSTRAINT "routine_owner_workspace_id_routine_id_fkey" FOREIGN KEY ("workspace_id", "routine_id") REFERENCES "routine"("workspace_id", "id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "routine_owner" ADD CONSTRAINT "routine_owner_workspace_id_user_id_fkey" FOREIGN KEY ("workspace_id", "user_id") REFERENCES "membership"("workspace_id", "user_id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- Everything below is maintained by hand. Prisma does not model it.

GRANT UPDATE ("revision") ON "routine" TO company_app;

-- Nobody else hears of a routine for one person.
GRANT SELECT, INSERT, DELETE ON "routine_owner" TO company_app;
ALTER TABLE "routine_owner" ENABLE ROW LEVEL SECURITY;
CREATE POLICY visible ON "routine_owner" USING (
  workspace_id = scope_workspace() AND EXISTS (
    SELECT 1 FROM "routine" r WHERE r.workspace_id = routine_owner.workspace_id
      AND r.id = routine_owner.routine_id AND r.private_to IS NULL
  )
);

-- Who hears of a routine now that these can be several, by the rule of `owners_of` for the threads of
-- its runs. So nothing has to be passed on when one of them leaves.
DROP FUNCTION routine_owner(uuid);
CREATE FUNCTION routine_owners(routine uuid) RETURNS SETOF uuid
  LANGUAGE sql STABLE
  BEGIN ATOMIC
    WITH own AS MATERIALIZED (
      SELECT r.private_to, r.owner_id, r.agent_id, a.created_by, w.owner_id AS last_one
      FROM "routine" r
      JOIN "workspace" w ON w.id = r.workspace_id
      LEFT JOIN "agent" a ON a.workspace_id = r.workspace_id AND a.id = r.agent_id
      WHERE r.workspace_id = scope_workspace() AND r.id = routine
    ), able AS MATERIALIZED (
      SELECT p.user_id FROM own, agent_people(own.agent_id) AS p(user_id) WHERE own.private_to IS NULL
    ), chosen AS MATERIALIZED (
      SELECT able.user_id FROM able WHERE able.user_id IN (
        SELECT own.owner_id FROM own
        UNION ALL
        SELECT o.user_id FROM "routine_owner" o WHERE o.workspace_id = scope_workspace() AND o.routine_id = routine
      )
    )
    SELECT chosen.user_id FROM chosen
    UNION ALL
    SELECT CASE
      WHEN own.private_to IS NOT NULL THEN own.private_to
      WHEN own.created_by IN (SELECT able.user_id FROM able) THEN own.created_by
      ELSE own.last_one
    END
    FROM own WHERE NOT EXISTS (SELECT 1 FROM chosen);
  END;
