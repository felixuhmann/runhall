-- CreateEnum
CREATE TYPE "view_kind" AS ENUM ('issue', 'deal');

-- All views of before are of issues. Nobody can change the kind, because no grant allows it.
ALTER TABLE "saved_view" ADD COLUMN     "kind" "view_kind" NOT NULL DEFAULT 'issue';
ALTER TABLE "saved_view" ALTER COLUMN "kind" DROP DEFAULT;
