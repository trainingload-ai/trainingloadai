-- Single permanently active primary plan per user (preservation & consolidation).
-- Preserves existing plans, workouts, steps, exercises, activity links, external sync
-- mappings, coach contexts/summaries, calendar drafts, and previews by consolidating
-- each user's legacy plans into one deterministic ACTIVE primary plan before enforcing
-- per-user uniqueness. Actual recorded activities in t_activity are preserved.

-- 1. Drop foreign keys, columns, and obsolete rolling/share tables first so plan
--    consolidation never collides with retired tables.
ALTER TABLE "t_plan_workout" DROP CONSTRAINT IF EXISTS "t_plan_workout_generation_id_fkey";
ALTER TABLE "t_plan_workout" DROP COLUMN IF EXISTS "generation_id";
ALTER TABLE "t_plan_workout" DROP COLUMN IF EXISTS "automation_protected";

-- Drop obsolete rolling automation tables
DROP TABLE IF EXISTS "t_rolling_plan_job";
DROP TABLE IF EXISTS "t_rolling_week_month_strategy";
DROP TABLE IF EXISTS "t_rolling_week_generation";
DROP TABLE IF EXISTS "t_rolling_month_strategy";
DROP TABLE IF EXISTS "t_plan_automation_policy";

-- Drop obsolete fixed-plan completion policy and sharing tables
DROP TABLE IF EXISTS "t_plan_fixed_completion_policy";
DROP TABLE IF EXISTS "t_plan_share";
DROP TABLE IF EXISTS "t_plan_share_lineage";

-- Drop obsolete plan share enums
DROP TYPE IF EXISTS "enum_plan_share_visibility";
DROP TYPE IF EXISTS "enum_plan_share_status";
DROP TYPE IF EXISTS "enum_plan_share_origin";

-- Allow multiple template imports to reference the same consolidated primary plan
DROP INDEX IF EXISTS "t_plan_template_preview_created_plan_id_key";

-- 2. Consolidate legacy plans into one ACTIVE primary plan per user without clearing
--    workouts or triggering ON DELETE SET NULL on t_plan_workout_external_mapping.
DO $$
BEGIN
  CREATE TEMP TABLE "_spp_plan_map" (
    "user_id" TEXT NOT NULL,
    "plan_id" TEXT NOT NULL PRIMARY KEY,
    "primary_plan_id" TEXT NOT NULL,
    "is_primary" BOOLEAN NOT NULL,
    "orig_start_date" DATE,
    "target_start_date" DATE NOT NULL,
    "needs_workout_reindex" BOOLEAN NOT NULL
  ) ON COMMIT DROP;

  WITH ranked_plans AS (
    SELECT
      p."id" AS plan_id,
      p."user_id",
      p."start_date" AS orig_start_date,
      ROW_NUMBER() OVER (
        PARTITION BY p."user_id"
        ORDER BY
          CASE p."status"
            WHEN 'ACTIVE'::"enum_plan_status" THEN 0
            WHEN 'PAUSED'::"enum_plan_status" THEN 1
            WHEN 'SCHEDULED'::"enum_plan_status" THEN 2
            WHEN 'DRAFT'::"enum_plan_status" THEN 3
            WHEN 'COMPLETED'::"enum_plan_status" THEN 4
            ELSE 5
          END ASC,
          p."updated_at" DESC,
          p."created_at" DESC,
          p."id" DESC
      ) AS rn,
      COUNT(*) OVER (PARTITION BY p."user_id") AS plan_count
    FROM "t_plan" p
  ),
  primary_plans AS (
    SELECT
      r."user_id",
      r.plan_id AS primary_plan_id,
      r.orig_start_date AS primary_orig_start_date,
      r.plan_count
    FROM ranked_plans r
    WHERE r.rn = 1
  ),
  user_earliest_workout AS (
    SELECT
      w."user_id",
      MIN(
        COALESCE(
          w."scheduled_date",
          CASE
            WHEN p."start_date" IS NOT NULL THEN (p."start_date" + w."day_offset")::date
            ELSE NULL
          END
        )
      ) AS min_workout_date
    FROM "t_plan_workout" w
    LEFT JOIN "t_plan" p ON p."id" = w."plan_id"
    WHERE w."plan_id" IS NOT NULL
    GROUP BY w."user_id"
  ),
  user_targets AS (
    SELECT
      pp."user_id",
      pp.primary_plan_id,
      pp.primary_orig_start_date,
      pp.plan_count,
      CASE
        WHEN pp.plan_count = 1 AND pp.primary_orig_start_date IS NOT NULL
          THEN pp.primary_orig_start_date
        ELSE COALESCE(
          LEAST(
            COALESCE(pp.primary_orig_start_date, uew.min_workout_date),
            COALESCE(uew.min_workout_date, pp.primary_orig_start_date)
          ),
          CURRENT_DATE
        )
      END AS target_start_date
    FROM primary_plans pp
    LEFT JOIN user_earliest_workout uew ON uew."user_id" = pp."user_id"
  )
  INSERT INTO "_spp_plan_map" (
    "user_id",
    "plan_id",
    "primary_plan_id",
    "is_primary",
    "orig_start_date",
    "target_start_date",
    "needs_workout_reindex"
  )
  SELECT
    r."user_id",
    r.plan_id,
    ut.primary_plan_id,
    (r.rn = 1) AS is_primary,
    r.orig_start_date,
    ut.target_start_date,
    (
      ut.plan_count > 1
      OR ut.primary_orig_start_date IS NULL
      OR ut.primary_orig_start_date <> ut.target_start_date
    ) AS needs_workout_reindex
  FROM ranked_plans r
  JOIN user_targets ut ON ut."user_id" = r."user_id";

  -- 2a. Backfill scheduled_date on any plan-attached workout before re-homing so
  --     day_offset can be recomputed cleanly relative to target_start_date.
  UPDATE "t_plan_workout" w
  SET "scheduled_date" = (COALESCE(m."orig_start_date", m."target_start_date") + w."day_offset")::date
  FROM "_spp_plan_map" m
  WHERE w."plan_id" = m."plan_id"
    AND w."scheduled_date" IS NULL;

  -- 2b. Re-home workouts for users with multiple plans or updated start_date in two
  --     collision-free passes so (plan_id, day_offset, session_index) never conflicts.
  --     Pass 1 assigns a per-plan globally unique temporary session_index (> 1,000,000)
  --     already ordered by final slot priority (primary plan first, then status/slot/time).
  WITH affected AS (
    SELECT
      w."id" AS workout_id,
      m."primary_plan_id",
      COALESCE((w."scheduled_date" - m."target_start_date")::integer, w."day_offset", 0) AS new_day_offset,
      ROW_NUMBER() OVER (
        PARTITION BY m."primary_plan_id"
        ORDER BY
          m."is_primary" DESC,
          CASE w."status"
            WHEN 'DONE'::"enum_plan_workout_status" THEN 0
            WHEN 'PLANNED'::"enum_plan_workout_status" THEN 1
            ELSE 2
          END ASC,
          w."session_index" ASC,
          w."created_at" ASC,
          w."id" ASC
      )::integer AS temp_seq
    FROM "t_plan_workout" w
    JOIN "_spp_plan_map" m ON m."plan_id" = w."plan_id"
    WHERE m."needs_workout_reindex" = TRUE
  )
  UPDATE "t_plan_workout" w
  SET
    "plan_id" = a."primary_plan_id",
    "day_offset" = a.new_day_offset,
    "session_index" = 1000000 + a.temp_seq
  FROM affected a
  WHERE w."id" = a.workout_id;

  --     Pass 2 compacts session_index back to 1..N per (plan_id, day_offset) while
  --     preserving the exact priority ordering established in Pass 1.
  WITH compacted AS (
    SELECT
      w."id" AS workout_id,
      ROW_NUMBER() OVER (
        PARTITION BY w."plan_id", w."day_offset"
        ORDER BY w."session_index" ASC, w."id" ASC
      )::integer AS final_session_index
    FROM "t_plan_workout" w
    JOIN "_spp_plan_map" m
      ON m."plan_id" = w."plan_id"
     AND m."is_primary" = TRUE
     AND m."needs_workout_reindex" = TRUE
  )
  UPDATE "t_plan_workout" w
  SET "session_index" = c.final_session_index
  FROM compacted c
  WHERE w."id" = c.workout_id;

  -- 2c. Keep t_plan_workout_activity_link.plan_id aligned with the consolidated primary
  --     plan so deleting retired plan rows never cascades into activity links.
  UPDATE "t_plan_workout_activity_link" l
  SET "plan_id" = w."plan_id"
  FROM "t_plan_workout" w
  WHERE l."plan_workout_id" = w."id"
    AND w."plan_id" IS NOT NULL
    AND l."plan_id" IS DISTINCT FROM w."plan_id";

  UPDATE "t_plan_workout_activity_link" l
  SET "plan_id" = m."primary_plan_id"
  FROM "_spp_plan_map" m
  WHERE l."plan_id" = m."plan_id"
    AND m."is_primary" = FALSE;

  -- 2d. Consolidate t_plan_calendar_draft without violating (user_id, plan_id, current).
  WITH ranked_current_drafts AS (
    SELECT
      d."id",
      ROW_NUMBER() OVER (
        PARTITION BY d."user_id"
        ORDER BY m."is_primary" DESC, d."updated_at" DESC, d."created_at" DESC, d."id" DESC
      ) AS rn
    FROM "t_plan_calendar_draft" d
    JOIN "_spp_plan_map" m ON m."plan_id" = d."plan_id"
    WHERE d."current" = TRUE
  )
  UPDATE "t_plan_calendar_draft" d
  SET "current" = NULL
  FROM ranked_current_drafts r
  WHERE d."id" = r."id"
    AND r.rn > 1;

  UPDATE "t_plan_calendar_draft" d
  SET "plan_id" = m."primary_plan_id"
  FROM "_spp_plan_map" m
  WHERE d."plan_id" = m."plan_id"
    AND m."is_primary" = FALSE;

  -- 2e. Preserve one t_coach_context (and its t_coach_summary) per user on the primary plan.
  WITH adoptable_context AS (
    SELECT
      c."id" AS context_id,
      m."primary_plan_id",
      ROW_NUMBER() OVER (
        PARTITION BY c."user_id"
        ORDER BY c."updated_at" DESC, c."created_at" DESC, c."id" DESC
      ) AS rn
    FROM "t_coach_context" c
    JOIN "_spp_plan_map" m ON m."plan_id" = c."plan_id"
    WHERE m."is_primary" = FALSE
      AND NOT EXISTS (
        SELECT 1
        FROM "t_coach_context" pc
        WHERE pc."plan_id" = m."primary_plan_id"
      )
  )
  UPDATE "t_coach_context" c
  SET "plan_id" = a."primary_plan_id"
  FROM adoptable_context a
  WHERE c."id" = a.context_id
    AND a.rn = 1;

  UPDATE "t_coach_summary" s
  SET "plan_id" = c."plan_id"
  FROM "t_coach_context" c
  WHERE s."context_id" = c."id"
    AND s."plan_id" IS DISTINCT FROM c."plan_id";

  -- 2f. Re-home proposal/template previews that referenced retired plans.
  UPDATE "t_plan_proposal_preview" pp
  SET "source_plan_id" = m."primary_plan_id"
  FROM "_spp_plan_map" m
  WHERE pp."source_plan_id" = m."plan_id"
    AND m."is_primary" = FALSE;

  UPDATE "t_plan_template_preview" tp
  SET "created_plan_id" = m."primary_plan_id"
  FROM "_spp_plan_map" m
  WHERE tp."created_plan_id" = m."plan_id"
    AND m."is_primary" = FALSE;

  -- 2g. Clear self-references to retired plans and normalize every surviving primary plan.
  UPDATE "t_plan" p
  SET "supersedes_plan_id" = NULL
  WHERE p."supersedes_plan_id" IS NOT NULL
    AND EXISTS (
      SELECT 1
      FROM "_spp_plan_map" m
      WHERE m."plan_id" = p."supersedes_plan_id"
        AND m."is_primary" = FALSE
    );

  UPDATE "t_plan" p
  SET
    "status" = 'ACTIVE'::"enum_plan_status",
    "planning_mode" = 'ROLLING'::"enum_plan_planning_mode",
    "period_weeks" = NULL,
    "start_date" = m."target_start_date",
    "end_date" = NULL,
    "activated_at" = COALESCE(p."activated_at", CURRENT_TIMESTAMP),
    "paused_at" = NULL,
    "completed_at" = NULL,
    "cancelled_at" = NULL,
    "superseded_at" = NULL
  FROM "_spp_plan_map" m
  WHERE p."id" = m."plan_id"
    AND m."is_primary" = TRUE;

  -- 2h. Delete only redundant non-primary plan containers (now with zero workouts attached).
  DELETE FROM "t_plan" p
  USING "_spp_plan_map" m
  WHERE p."id" = m."plan_id"
    AND m."is_primary" = FALSE;
END $$;

-- 3. Clean up share lineage columns on t_plan and enforce one primary plan per user
DROP INDEX IF EXISTS "t_plan_derived_from_share_id_idx";
DROP INDEX IF EXISTS "t_plan_derived_from_lineage_id_idx";
ALTER TABLE "t_plan" DROP COLUMN IF EXISTS "derived_from_share_id";
ALTER TABLE "t_plan" DROP COLUMN IF EXISTS "derived_from_lineage_id";
ALTER TABLE "t_plan" DROP COLUMN IF EXISTS "root_lineage_id";

ALTER TABLE "t_plan" ALTER COLUMN "source_type" SET DEFAULT 'AI';
ALTER TABLE "t_plan" ALTER COLUMN "status" SET DEFAULT 'ACTIVE';
ALTER TABLE "t_plan" ALTER COLUMN "planning_mode" SET DEFAULT 'ROLLING';

CREATE UNIQUE INDEX IF NOT EXISTS "t_plan_user_id_key" ON "t_plan"("user_id");
