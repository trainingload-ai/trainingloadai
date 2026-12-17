-- Add composite index on (status, lease_expires_at) for atomic memory extraction job claim and expired lease recovery
CREATE INDEX IF NOT EXISTS "t_ai_coach_memory_extraction_job_status_lease_expires_at_idx"
  ON "t_ai_coach_memory_extraction_job"("status", "lease_expires_at");
