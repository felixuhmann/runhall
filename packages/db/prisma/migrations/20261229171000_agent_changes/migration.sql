-- What an agent changed lately, without reading all it ever wrote.
CREATE INDEX "page_revision_workspace_id_author_id_created_at_idx" ON "page_revision"("workspace_id", "author_id", "created_at" DESC);
