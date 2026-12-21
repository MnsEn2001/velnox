-- Preserve a sortable timestamp for legacy pending fixtures and invalidate old decisions on resubmission.
ALTER TABLE stores ADD COLUMN review_version uuid;
UPDATE stores SET submitted_at = updated_at WHERE status = 'pending' AND submitted_at IS NULL;
CREATE INDEX stores_pending_review_queue
  ON stores (submitted_at, id) WHERE status = 'pending' AND submitted_at IS NOT NULL;
