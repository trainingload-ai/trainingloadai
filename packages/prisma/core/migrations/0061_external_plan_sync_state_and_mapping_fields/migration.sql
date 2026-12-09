-- Dual-track third-party workout sync (Daily Rolling + Near-Term):
-- 1. Extend enum_plan_workout_external_sync_state with SKIPPED_UNSUPPORTED.
-- 2. Extend t_plan_workout_external_mapping with scheduled_date, external_schedule_id,
--    last_error_code, delivery_quality, next_retry_at, retry_count and composite indexes,
--    and idempotently backfill historical mapping dates/schedule IDs.
-- 3. Create t_external_plan_sync_state with lease pair CHECK constraint and indexes,
--    and backfill active connections with plan sync enabled.

ALTER TYPE "enum_plan_workout_external_sync_state" ADD VALUE IF NOT EXISTS 'SKIPPED_UNSUPPORTED';

ALTER TABLE "t_plan_workout_external_mapping"
  ADD COLUMN IF NOT EXISTS "scheduled_date" DATE,
  ADD COLUMN IF NOT EXISTS "external_schedule_id" TEXT,
  ADD COLUMN IF NOT EXISTS "last_error_code" TEXT,
  ADD COLUMN IF NOT EXISTS "delivery_quality" TEXT,
  ADD COLUMN IF NOT EXISTS "next_retry_at" TIMESTAMPTZ(3),
  ADD COLUMN IF NOT EXISTS "retry_count" INTEGER NOT NULL DEFAULT 0;

UPDATE "t_plan_workout_external_mapping" m
SET
  "scheduled_date" = COALESCE(
    m."scheduled_date",
    CASE
      WHEN (m."metadata"->>'scheduledDate') ~ '^\d{4}-\d{2}-\d{2}$'
        THEN (m."metadata"->>'scheduledDate')::date
      ELSE NULL
    END,
    w."scheduled_date"
  ),
  "external_schedule_id" = COALESCE(
    m."external_schedule_id",
    NULLIF(m."metadata"->>'scheduleId', '')
  )
FROM "t_plan_workout" w
WHERE m."plan_workout_id" = w."id"
  AND (m."scheduled_date" IS NULL OR m."external_schedule_id" IS NULL);

UPDATE "t_plan_workout_external_mapping" m
SET
  "scheduled_date" = COALESCE(
    m."scheduled_date",
    CASE
      WHEN (m."metadata"->>'scheduledDate') ~ '^\d{4}-\d{2}-\d{2}$'
        THEN (m."metadata"->>'scheduledDate')::date
      ELSE NULL
    END
  ),
  "external_schedule_id" = COALESCE(
    m."external_schedule_id",
    NULLIF(m."metadata"->>'scheduleId', '')
  )
WHERE m."plan_workout_id" IS NULL
  AND (m."scheduled_date" IS NULL OR m."external_schedule_id" IS NULL);

CREATE INDEX IF NOT EXISTS "idx_plan_workout_ext_map_conn_sched"
  ON "t_plan_workout_external_mapping"("connection_id", "provider", "scheduled_date", "remote_deleted_at");

CREATE INDEX IF NOT EXISTS "idx_plan_workout_ext_map_user_sched"
  ON "t_plan_workout_external_mapping"("user_id", "provider", "scheduled_date", "remote_deleted_at");

CREATE INDEX IF NOT EXISTS "idx_plan_workout_ext_map_retry"
  ON "t_plan_workout_external_mapping"("user_id", "provider", "next_retry_at");

CREATE TABLE IF NOT EXISTS "t_external_plan_sync_state" (
  "connection_id" TEXT NOT NULL PRIMARY KEY
    REFERENCES "t_external_provider_connection"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "user_id" TEXT NOT NULL,
  "provider" "enum_third_party_provider" NOT NULL,
  "acknowledged_outbound_revision" BIGINT NOT NULL DEFAULT 0,
  "last_daily_synced_local_date" TEXT,
  "last_daily_synced_at" TIMESTAMPTZ(3),
  "last_synced_at" TIMESTAMPTZ(3),
  "lease_token" TEXT,
  "lease_expires_at" TIMESTAMPTZ(3),
  "next_retry_at" TIMESTAMPTZ(3),
  "retry_count" INTEGER NOT NULL DEFAULT 0,
  "blocked_reason" TEXT,
  "last_error_code" TEXT,
  "last_error" TEXT,
  "last_summary" JSONB,
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "chk_external_plan_sync_state_lease_pair"
    CHECK (("lease_token" IS NULL) = ("lease_expires_at" IS NULL))
);

CREATE INDEX IF NOT EXISTS "idx_ext_plan_sync_state_sched"
  ON "t_external_plan_sync_state"("provider", "blocked_reason", "next_retry_at", "lease_expires_at");

CREATE INDEX IF NOT EXISTS "idx_ext_plan_sync_state_user_provider"
  ON "t_external_plan_sync_state"("user_id", "provider");

INSERT INTO "t_external_plan_sync_state" (
  "connection_id",
  "user_id",
  "provider",
  "last_daily_synced_local_date",
  "created_at",
  "updated_at"
)
SELECT
  c."id",
  c."user_id",
  c."provider",
  NULLIF(c."metadata"->'planRolling'->>'lastCompletedLocalDate', ''),
  CURRENT_TIMESTAMP,
  CURRENT_TIMESTAMP
FROM "t_external_provider_connection" c
WHERE c."status" = 'ACTIVE'
  AND (
    LOWER(COALESCE(c."metadata"->'planSync'->>'exportPlannedWorkouts', 'false')) = 'true'
    OR LOWER(COALESCE(c."metadata"->'planSync'->>'syncPlannedWorkouts', 'false')) = 'true'
  )
ON CONFLICT ("connection_id") DO NOTHING;
