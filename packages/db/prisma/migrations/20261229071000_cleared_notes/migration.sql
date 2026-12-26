-- Clearing a note takes its words out of what an agent did. What people wrote never changes.
GRANT UPDATE ("content") ON "event" TO company_app;
CREATE POLICY work ON "event" AS RESTRICTIVE FOR UPDATE USING (kind IN ('step', 'result'));
