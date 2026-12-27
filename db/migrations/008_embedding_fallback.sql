-- ============================================================================
-- InternTrack - Embedding Fallback (008_embedding_fallback.sql)
-- Safe to run on a live database, and safe to run twice: no table data is removed.
-- If the embedding model is down, rows are saved anyway and marked here. The app
-- recalculates marked vectors as soon as the model works again.
-- ============================================================================

BEGIN;

ALTER TABLE student ADD COLUMN IF NOT EXISTS embedding_stale BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE internship_posting ADD COLUMN IF NOT EXISTS embedding_stale BOOLEAN NOT NULL DEFAULT FALSE;

-- Almost always empty, so checking for work costs next to nothing
CREATE INDEX IF NOT EXISTS idx_student_embedding_stale ON student (student_id) WHERE embedding_stale;
CREATE INDEX IF NOT EXISTS idx_posting_embedding_stale ON internship_posting (posting_id) WHERE embedding_stale;

COMMIT;
