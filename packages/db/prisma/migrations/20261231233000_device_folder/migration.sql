-- AlterTable
ALTER TABLE "device_request" ADD COLUMN "folder" TEXT;
ALTER TABLE "device" ADD COLUMN "folder" TEXT;

-- In steps, because is_ready() takes a whole row of "device". The runner keeps every device there
-- unless it was told otherwise.
UPDATE "device_request" SET "folder" = '~/.runhall/devices';
UPDATE "device" SET "folder" = '~/.runhall/devices';
ALTER TABLE "device_request" ALTER COLUMN "folder" SET NOT NULL;
ALTER TABLE "device" ALTER COLUMN "folder" SET NOT NULL;
