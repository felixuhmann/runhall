ALTER TABLE "model" ADD COLUMN "reads_pictures" BOOLEAN NOT NULL DEFAULT false;
GRANT UPDATE ("reads_pictures") ON "model" TO company_app;
