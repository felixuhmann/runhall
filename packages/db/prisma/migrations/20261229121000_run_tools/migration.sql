ALTER TABLE "run" ADD COLUMN "connected" jsonb;
GRANT UPDATE ("connected") ON "run" TO company_app;
