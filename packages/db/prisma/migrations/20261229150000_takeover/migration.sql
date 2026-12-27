ALTER TYPE "request_kind" ADD VALUE 'takeover';
ALTER TABLE "request" DROP CONSTRAINT "request_check",
  ADD CONSTRAINT "request_check" CHECK (
    CASE kind WHEN 'approval' THEN state <> 'answered'
      ELSE state IN ('open', 'answered', 'closed') END
  );
