-- Phase B (Plan A):
-- 1. Idempotently backfill orphan t_plan_workout rows (plan_id IS NULL) into
--    each user's unique active primary plan and normalize legacy SKIPPED/MOVED rows.
-- 2. Add 22 missing foreign-key indexes to prevent sequential scans and lock
--    amplification / deadlocks on parent deletes or updates.
-- 3. Safely drop 6 retired / zero-consumer tables while preserving all chat
--    history (t_ai_coach_session / t_ai_coach_message / t_coach_run),
--    activities, primary plans, memory documents, markers, competitions, and
--    today suggestions.

-- 1a. Ensure every user who owns an orphan workout has a unique active primary plan.
WITH orphan_users AS (
  SELECT DISTINCT w."user_id"
  FROM "t_plan_workout" w
  WHERE w."plan_id" IS NULL
    AND NOT EXISTS (
      SELECT 1 FROM "t_plan" p WHERE p."user_id" = w."user_id"
    )
)
INSERT INTO "t_plan" (
  "id",
  "created_at",
  "updated_at",
  "user_id",
  "title",
  "source_type",
  "status",
  "planning_mode",
  "period_weeks",
  "start_date",
  "end_date",
  "activated_at"
)
SELECT
  'plan_' || md5(u."user_id" || ':primary'),
  CURRENT_TIMESTAMP,
  CURRENT_TIMESTAMP,
  u."user_id",
  'Training Plan',
  'AI'::"enum_plan_source_type",
  'ACTIVE'::"enum_plan_status",
  'ROLLING'::"enum_plan_planning_mode",
  NULL,
  COALESCE(
    (
      SELECT MIN(w."scheduled_date")
      FROM "t_plan_workout" w
      WHERE w."user_id" = u."user_id" AND w."scheduled_date" IS NOT NULL
    ),
    CURRENT_DATE
  ),
  NULL,
  CURRENT_TIMESTAMP
FROM orphan_users u
ON CONFLICT ("user_id") DO NOTHING;

-- 1b. Ensure primary plans receiving orphan workouts are ACTIVE with a start_date.
UPDATE "t_plan" p
SET
  "status" = 'ACTIVE'::"enum_plan_status",
  "start_date" = COALESCE(
    p."start_date",
    (
      SELECT MIN(w."scheduled_date")
      FROM "t_plan_workout" w
      WHERE w."user_id" = p."user_id" AND w."scheduled_date" IS NOT NULL
    ),
    CURRENT_DATE
  ),
  "activated_at" = COALESCE(p."activated_at", CURRENT_TIMESTAMP),
  "updated_at" = CURRENT_TIMESTAMP
WHERE EXISTS (
    SELECT 1
    FROM "t_plan_workout" w
    WHERE w."user_id" = p."user_id" AND w."plan_id" IS NULL
  )
  AND (p."start_date" IS NULL OR p."status" <> 'ACTIVE'::"enum_plan_status");

-- 1c. Attach all orphan workouts (plan_id IS NULL) to the user's primary plan
--     with collision-free (plan_id, day_offset, session_index).
WITH target_orphans AS (
  SELECT
    w."id" AS workout_id,
    p."id" AS target_plan_id,
    COALESCE(
      (w."scheduled_date" - p."start_date"),
      w."day_offset",
      0
    )::integer AS target_day_offset,
    w."session_index",
    w."created_at"
  FROM "t_plan_workout" w
  JOIN "t_plan" p ON p."user_id" = w."user_id"
  WHERE w."plan_id" IS NULL
),
existing_max AS (
  SELECT
    "plan_id",
    "day_offset",
    COALESCE(MAX("session_index"), 0) AS max_idx
  FROM "t_plan_workout"
  WHERE "plan_id" IS NOT NULL
  GROUP BY "plan_id", "day_offset"
),
assigned AS (
  SELECT
    o.workout_id,
    o.target_plan_id,
    o.target_day_offset,
    COALESCE(e.max_idx, 0)
      + ROW_NUMBER() OVER (
          PARTITION BY o.target_plan_id, o.target_day_offset
          ORDER BY o."session_index" ASC, o."created_at" ASC, o.workout_id ASC
        )::integer AS target_session_index
  FROM target_orphans o
  LEFT JOIN existing_max e
    ON e."plan_id" = o.target_plan_id
   AND e."day_offset" = o.target_day_offset
)
UPDATE "t_plan_workout" w
SET
  "plan_id" = a.target_plan_id,
  "day_offset" = a.target_day_offset,
  "session_index" = a.target_session_index,
  "scheduled_date" = COALESCE(w."scheduled_date", p."start_date" + a.target_day_offset),
  "updated_at" = CURRENT_TIMESTAMP
FROM assigned a
JOIN "t_plan" p ON p."id" = a.target_plan_id
WHERE w."id" = a.workout_id;

-- 1d. Backfill plan_id on activity-workout links whose workout now belongs to the primary plan.
UPDATE "t_plan_workout_activity_link" l
SET "plan_id" = w."plan_id"
FROM "t_plan_workout" w
WHERE l."plan_workout_id" = w."id"
  AND l."plan_id" IS NULL
  AND w."plan_id" IS NOT NULL;

-- 1e. Normalize legacy SKIPPED / MOVED workouts safely without losing linked activities.
--     Workouts with an active PRIMARY activity link become DONE; unlinked legacy
--     SKIPPED / MOVED rows are removed (FK moved_from_workout_id uses ON DELETE SET NULL).
UPDATE "t_plan_workout" w
SET
  "status" = 'DONE'::"enum_plan_workout_status",
  "completed_at" = COALESCE(w."completed_at", CURRENT_TIMESTAMP),
  "skipped_at" = NULL,
  "updated_at" = CURRENT_TIMESTAMP
WHERE w."status" IN ('SKIPPED'::"enum_plan_workout_status", 'MOVED'::"enum_plan_workout_status")
  AND EXISTS (
    SELECT 1
    FROM "t_plan_workout_activity_link" l
    WHERE l."plan_workout_id" = w."id"
      AND l."unlinked_at" IS NULL
      AND l."role" = 'PRIMARY'::"enum_plan_workout_activity_link_role"
  );

DELETE FROM "t_plan_workout" w
WHERE w."status" IN ('SKIPPED'::"enum_plan_workout_status", 'MOVED'::"enum_plan_workout_status")
  AND NOT EXISTS (
    SELECT 1
    FROM "t_plan_workout_activity_link" l
    WHERE l."plan_workout_id" = w."id"
  );

-- 2. Add 22 missing foreign-key indexes (Public core schema).
CREATE INDEX IF NOT EXISTS "t_user_best_metric_activity_id_idx"
  ON "t_user_best_metric"("activity_id");
CREATE INDEX IF NOT EXISTS "t_user_best_tt_activity_id_idx"
  ON "t_user_best_tt"("activity_id");
CREATE INDEX IF NOT EXISTS "t_import_item_job_activity_id_idx"
  ON "t_import_item_job"("activity_id");
CREATE INDEX IF NOT EXISTS "t_import_item_job_source_object_id_idx"
  ON "t_import_item_job"("source_object_id");
CREATE INDEX IF NOT EXISTS "t_activity_source_batch_job_id_idx"
  ON "t_activity_source"("batch_job_id");
CREATE INDEX IF NOT EXISTS "t_activity_source_source_object_id_idx"
  ON "t_activity_source"("source_object_id");
CREATE INDEX IF NOT EXISTS "t_activity_source_canonical_snapshot_id_idx"
  ON "t_activity_source"("canonical_snapshot_id");
CREATE INDEX IF NOT EXISTS "t_canonical_activity_snapshot_source_object_id_idx"
  ON "t_canonical_activity_snapshot"("source_object_id");
CREATE INDEX IF NOT EXISTS "t_plan_workout_moved_from_workout_id_idx"
  ON "t_plan_workout"("moved_from_workout_id");
CREATE INDEX IF NOT EXISTS "t_plan_calendar_draft_plan_id_idx"
  ON "t_plan_calendar_draft"("plan_id");
CREATE INDEX IF NOT EXISTS "t_coach_decision_superseded_by_decision_id_idx"
  ON "t_coach_decision"("superseded_by_decision_id");
CREATE INDEX IF NOT EXISTS "t_notification_digest_id_idx"
  ON "t_notification"("digest_id");
CREATE INDEX IF NOT EXISTS "t_user_sessions_user_id_idx"
  ON "t_user_sessions"("user_id");
CREATE INDEX IF NOT EXISTS "t_user_accounts_user_id_idx"
  ON "t_user_accounts"("user_id");
CREATE INDEX IF NOT EXISTS "t_import_event_log_user_id_idx"
  ON "t_import_event_log"("user_id");
CREATE INDEX IF NOT EXISTS "t_external_oauth_state_user_id_idx"
  ON "t_external_oauth_state"("user_id");
CREATE INDEX IF NOT EXISTS "t_activity_data_migration_user_id_idx"
  ON "t_activity_data_migration"("user_id");
CREATE INDEX IF NOT EXISTS "t_fitness_calculation_task_id_idx"
  ON "t_fitness_calculation"("task_id");
CREATE INDEX IF NOT EXISTS "t_coach_commit_parent_commit_id_idx"
  ON "t_coach_commit"("parent_commit_id");
CREATE INDEX IF NOT EXISTS "t_plan_template_preview_created_plan_id_idx"
  ON "t_plan_template_preview"("created_plan_id");
CREATE INDEX IF NOT EXISTS "t_provider_sport_mapping_sport_code_idx"
  ON "t_provider_sport_mapping"("sport_code");
CREATE INDEX IF NOT EXISTS "t_saved_route_version_sport_code_idx"
  ON "t_saved_route_version"("sport_code");

-- 3. Safely drop 6 zero-consumer / retired tables.
DROP TABLE IF EXISTS "t_activity_merge_audit" CASCADE;
DROP TABLE IF EXISTS "t_review_digest_trend_point" CASCADE;
DROP TABLE IF EXISTS "t_review_digest_warning" CASCADE;
DROP TABLE IF EXISTS "t_coach_cycle_review_job" CASCADE;
DROP TABLE IF EXISTS "t_coach_plan_validation_rejection" CASCADE;
DROP TABLE IF EXISTS "t_independent_workout_draft" CASCADE;
