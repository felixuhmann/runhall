-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateEnum
CREATE TYPE "workspace_kind" AS ENUM ('team', 'private');

-- CreateEnum
CREATE TYPE "member_role" AS ENUM ('admin', 'member');

-- CreateTable
CREATE TABLE "user" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "name" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "emailVerified" BOOLEAN NOT NULL,
    "image" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "user_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "session" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "token" TEXT NOT NULL,
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,
    "ipAddress" TEXT,
    "userAgent" TEXT,
    "userId" UUID NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "session_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "account" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "accountId" TEXT NOT NULL,
    "providerId" TEXT NOT NULL,
    "userId" UUID NOT NULL,
    "accessToken" TEXT,
    "refreshToken" TEXT,
    "idToken" TEXT,
    "accessTokenExpiresAt" TIMESTAMPTZ(3),
    "refreshTokenExpiresAt" TIMESTAMPTZ(3),
    "scope" TEXT,
    "password" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "account_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "verification" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "identifier" TEXT NOT NULL,
    "value" TEXT NOT NULL,
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "verification_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "workspace" (
    "id" UUID NOT NULL,
    "kind" "workspace_kind" NOT NULL,
    "name" TEXT NOT NULL,
    "time_zone" TEXT NOT NULL,
    "owner_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "workspace_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "membership" (
    "workspace_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "role" "member_role" NOT NULL,
    "joined_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "membership_pkey" PRIMARY KEY ("workspace_id","user_id")
);

-- CreateTable
CREATE TABLE "invitation" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "workspace_id" UUID NOT NULL,
    "email" TEXT NOT NULL,
    "role" "member_role" NOT NULL,
    "token_hash" TEXT NOT NULL,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "invitation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "workspace_event" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "workspace_id" UUID NOT NULL,
    "actor_id" UUID NOT NULL,
    "kind" TEXT NOT NULL,
    "detail" JSONB NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "workspace_event_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "user_email_key" ON "user"("email");

-- CreateIndex
CREATE UNIQUE INDEX "session_token_key" ON "session"("token");

-- CreateIndex
CREATE INDEX "session_userId_idx" ON "session"("userId");

-- CreateIndex
CREATE INDEX "account_userId_idx" ON "account"("userId");

-- CreateIndex
CREATE INDEX "verification_identifier_idx" ON "verification"("identifier");

-- CreateIndex
CREATE UNIQUE INDEX "workspace_id_owner_id_key" ON "workspace"("id", "owner_id");

-- CreateIndex
CREATE INDEX "membership_user_id_idx" ON "membership"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "invitation_workspace_id_email_key" ON "invitation"("workspace_id", "email");

-- CreateIndex
CREATE INDEX "workspace_event_workspace_id_created_at_idx" ON "workspace_event"("workspace_id", "created_at");

-- AddForeignKey
ALTER TABLE "session" ADD CONSTRAINT "session_userId_fkey" FOREIGN KEY ("userId") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "account" ADD CONSTRAINT "account_userId_fkey" FOREIGN KEY ("userId") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "workspace" ADD CONSTRAINT "workspace_id_owner_id_fkey" FOREIGN KEY ("id", "owner_id") REFERENCES "membership"("workspace_id", "user_id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "membership" ADD CONSTRAINT "membership_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "membership" ADD CONSTRAINT "membership_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invitation" ADD CONSTRAINT "invitation_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "workspace_event" ADD CONSTRAINT "workspace_event_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "workspace_event" ADD CONSTRAINT "workspace_event_actor_id_fkey" FOREIGN KEY ("actor_id") REFERENCES "user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Everything below is maintained by hand. Prisma does not model it.

-- A workspace and its owner's membership reference each other, so check at commit.
ALTER TABLE "workspace" ALTER CONSTRAINT "workspace_id_owner_id_fkey" DEFERRABLE INITIALLY DEFERRED;

-- The API runs as this role on every connection (see src/index.ts). It never bypasses row-level security.
-- Roles are shared by all databases in a cluster, so another database may already have created it.
DO $$
BEGIN
  CREATE ROLE company_app NOLOGIN NOSUPERUSER NOBYPASSRLS;
EXCEPTION
  WHEN duplicate_object OR unique_violation THEN NULL;
END
$$;
GRANT company_app TO CURRENT_USER;
GRANT USAGE ON SCHEMA public TO company_app;

GRANT SELECT, INSERT, UPDATE, DELETE ON "user", "session", "account", "verification" TO company_app;
GRANT SELECT, INSERT, UPDATE ("name", "time_zone", "owner_id") ON "workspace" TO company_app;
GRANT SELECT, INSERT, UPDATE ("role"), DELETE ON "membership" TO company_app;
GRANT SELECT, INSERT, UPDATE ("role", "token_hash", "expires_at"), DELETE ON "invitation" TO company_app;
GRANT SELECT, INSERT ON "workspace_event" TO company_app;

-- Transaction-local scope. Unset or empty means no scope, which matches no rows.
CREATE FUNCTION scope_workspace() RETURNS uuid LANGUAGE sql STABLE
  RETURN NULLIF(current_setting('app.workspace_id', true), '')::uuid;
CREATE FUNCTION scope_user() RETURNS uuid LANGUAGE sql STABLE
  RETURN NULLIF(current_setting('app.user_id', true), '')::uuid;

ALTER TABLE "workspace" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "membership" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "invitation" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "workspace_event" ENABLE ROW LEVEL SECURITY;

-- People can list their own memberships across workspaces. Everything else needs the workspace scope.
CREATE POLICY read ON "membership" FOR SELECT
  USING (workspace_id = scope_workspace() OR user_id = scope_user());
CREATE POLICY change ON "membership" FOR UPDATE USING (workspace_id = scope_workspace());
CREATE POLICY remove ON "membership" FOR DELETE USING (workspace_id = scope_workspace());
-- A private workspace only ever admits its owner.
CREATE POLICY admit ON "membership" FOR INSERT WITH CHECK (
  workspace_id = scope_workspace()
  AND EXISTS (
    SELECT 1 FROM "workspace" w
    WHERE w.id = "membership".workspace_id AND (w.kind = 'team' OR w.owner_id = "membership".user_id)
  )
);

CREATE POLICY read ON "workspace" FOR SELECT USING (
  id = scope_workspace()
  OR EXISTS (SELECT 1 FROM "membership" m WHERE m.workspace_id = "workspace".id AND m.user_id = scope_user())
);
CREATE POLICY found ON "workspace" FOR INSERT
  WITH CHECK (id = scope_workspace() AND owner_id = scope_user());
CREATE POLICY change ON "workspace" FOR UPDATE USING (id = scope_workspace());

CREATE POLICY read ON "invitation" FOR SELECT USING (workspace_id = scope_workspace());
CREATE POLICY change ON "invitation" FOR UPDATE USING (workspace_id = scope_workspace());
CREATE POLICY remove ON "invitation" FOR DELETE USING (workspace_id = scope_workspace());
CREATE POLICY invite ON "invitation" FOR INSERT WITH CHECK (
  workspace_id = scope_workspace()
  AND EXISTS (SELECT 1 FROM "workspace" w WHERE w.id = "invitation".workspace_id AND w.kind = 'team')
);

CREATE POLICY read ON "workspace_event" FOR SELECT USING (workspace_id = scope_workspace());
CREATE POLICY record ON "workspace_event" FOR INSERT
  WITH CHECK (workspace_id = scope_workspace() AND actor_id = scope_user());
