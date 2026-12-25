CREATE TABLE "installation" (
    "id" INTEGER NOT NULL DEFAULT 1,
    "admin_id" UUID NOT NULL,
    "open_sign_ups" BOOLEAN NOT NULL DEFAULT false,
    "claimed_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "installation_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "installation_only_one" CHECK ("id" = 1)
);

ALTER TABLE "installation" ADD CONSTRAINT "installation_admin_id_fkey" FOREIGN KEY ("admin_id") REFERENCES "user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- The API can claim an unclaimed installation. It cannot hand it to someone else or release it.
GRANT SELECT, INSERT, UPDATE ("open_sign_ups") ON "installation" TO company_app;
