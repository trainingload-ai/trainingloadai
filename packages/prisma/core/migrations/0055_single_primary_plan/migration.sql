-- Single primary plan per user (lossless preservation & consolidation).
-- Preserves existing plans, workouts, steps, exercises, activity links, external sync
-- mappings, coach contexts/threads/branches/messages/events/decisions/commits/summaries,
-- calendar drafts, and previews before enforcing per-user uniqueness.
-- Never fabricates CURRENT_DATE or activates unconfirmed workouts from never-activated
-- DRAFT or deactivated CANCELLED/SUPERSEDED plans, and never cascade-deletes coach history.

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

-- Keep the retired 1.3.0 fixed completion table through the two-minor window.
-- Only the older sharing tables can be removed in 1.4.0.
DROP TABLE IF EXISTS "t_plan_share";
DROP TABLE IF EXISTS "t_plan_share_lineage";

-- Drop obsolete plan share enums
DROP TYPE IF EXISTS "enum_plan_share_visibility";
DROP TYPE IF EXISTS "enum_plan_share_status";
DROP TYPE IF EXISTS "enum_plan_share_origin";

-- Allow multiple template imports to reference the same consolidated primary plan
DROP INDEX IF EXISTS "t_plan_template_preview_created_plan_id_key";

-- 2. Losslessly consolidate legacy plans into one primary plan per user without clearing
--    workouts, fabricating dates on unconfirmed DRAFT/CANCELLED workouts, triggering
--    ON DELETE SET NULL on t_plan_workout_external_mapping, or cascade-deleting coach history.
DO $$
DECLARE
  v_already_consolidated BOOLEAN := EXISTS (
    SELECT 1
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE c.relkind IN ('i', 'I')
      AND c.relname = 't_plan_user_id_key'
      AND n.nspname = current_schema()
  );
  v_leftover_count BIGINT := 0;
  v_review_job_leftovers BIGINT := 0;
BEGIN
  IF v_already_consolidated THEN
    RETURN;
  END IF;

  CREATE TEMP TABLE "_spp_plan_map" (
    "user_id" TEXT NOT NULL,
    "plan_id" TEXT NOT NULL PRIMARY KEY,
    "primary_plan_id" TEXT NOT NULL,
    "is_primary" BOOLEAN NOT NULL,
    "orig_status" "enum_plan_status" NOT NULL,
    "orig_title" TEXT NOT NULL,
    "orig_start_date" DATE,
    "primary_should_activate" BOOLEAN NOT NULL,
    "target_start_date" DATE,
    "needs_workout_reindex" BOOLEAN NOT NULL
  ) ON COMMIT DROP;

  WITH ranked_plans AS (
    SELECT
      p."id" AS plan_id,
      p."user_id",
      p."status" AS orig_status,
      p."title" AS orig_title,
      p."start_date" AS orig_start_date,
      ROW_NUMBER() OVER (
        PARTITION BY p."user_id"
        ORDER BY
          CASE p."status"
            WHEN 'ACTIVE'::"enum_plan_status" THEN 0
            WHEN 'PAUSED'::"enum_plan_status" THEN 1
            WHEN 'SCHEDULED'::"enum_plan_status" THEN 2
            WHEN 'COMPLETED'::"enum_plan_status" THEN 3
            WHEN 'DRAFT'::"enum_plan_status" THEN 4
            WHEN 'CANCELLED'::"enum_plan_status" THEN 5
            ELSE 6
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
      r.orig_status AS primary_orig_status,
      r.orig_start_date AS primary_orig_start_date,
      (
        r.orig_status IN (
          'ACTIVE'::"enum_plan_status",
          'PAUSED'::"enum_plan_status",
          'SCHEDULED'::"enum_plan_status",
          'COMPLETED'::"enum_plan_status"
        )
      ) AS primary_should_activate,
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
            WHEN p."start_date" IS NOT NULL
              AND (
                p."status" IN (
                  'ACTIVE'::"enum_plan_status",
                  'PAUSED'::"enum_plan_status",
                  'SCHEDULED'::"enum_plan_status",
                  'COMPLETED'::"enum_plan_status"
                )
                OR w."status" = 'DONE'::"enum_plan_workout_status"
                OR EXISTS (
                  SELECT 1
                  FROM "t_plan_workout_activity_link" l
                  WHERE l."plan_workout_id" = w."id"
                    AND l."unlinked_at" IS NULL
                )
              )
              THEN (p."start_date" + w."day_offset")::date
            ELSE NULL
          END
        )
      ) AS min_workout_date
    FROM "t_plan_workout" w
    JOIN "t_plan" p ON p."id" = w."plan_id"
    WHERE w."plan_id" IS NOT NULL
      AND (
        p."status" IN (
          'ACTIVE'::"enum_plan_status",
          'PAUSED'::"enum_plan_status",
          'SCHEDULED'::"enum_plan_status",
          'COMPLETED'::"enum_plan_status"
        )
        OR w."status" = 'DONE'::"enum_plan_workout_status"
        OR EXISTS (
          SELECT 1
          FROM "t_plan_workout_activity_link" l
          WHERE l."plan_workout_id" = w."id"
            AND l."unlinked_at" IS NULL
        )
      )
    GROUP BY w."user_id"
  ),
  user_targets AS (
    SELECT
      pp."user_id",
      pp.primary_plan_id,
      pp.primary_orig_start_date,
      pp.primary_should_activate,
      pp.plan_count,
      CASE
        WHEN NOT pp.primary_should_activate THEN
          CASE
            WHEN pp.plan_count = 1 THEN pp.primary_orig_start_date
            ELSE LEAST(
              COALESCE(pp.primary_orig_start_date, uew.min_workout_date),
              COALESCE(uew.min_workout_date, pp.primary_orig_start_date)
            )
          END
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
    "orig_status",
    "orig_title",
    "orig_start_date",
    "primary_should_activate",
    "target_start_date",
    "needs_workout_reindex"
  )
  SELECT
    r."user_id",
    r.plan_id,
    ut.primary_plan_id,
    (r.rn = 1) AS is_primary,
    r.orig_status,
    r.orig_title,
    r.orig_start_date,
    ut.primary_should_activate,
    ut.target_start_date,
    (
      ut.plan_count > 1
      OR (ut.primary_should_activate AND ut.primary_orig_start_date IS NULL)
      OR ut.primary_orig_start_date IS DISTINCT FROM ut.target_start_date
    ) AS needs_workout_reindex
  FROM ranked_plans r
  JOIN user_targets ut ON ut."user_id" = r."user_id";

  -- 2a. Keep unconfirmed workouts from never-activated DRAFT or deactivated
  --     CANCELLED/SUPERSEDED plans preserved as records, but clear/omit scheduled_date
  --     so they never turn into active future calendar/external-export workouts.
  UPDATE "t_plan_workout" w
  SET "scheduled_date" = NULL
  FROM "_spp_plan_map" m
  WHERE w."plan_id" = m."plan_id"
    AND w."scheduled_date" IS NOT NULL
    AND m."orig_status" IN (
      'DRAFT'::"enum_plan_status",
      'CANCELLED'::"enum_plan_status",
      'SUPERSEDED'::"enum_plan_status"
    )
    AND w."status" <> 'DONE'::"enum_plan_workout_status"
    AND NOT EXISTS (
      SELECT 1
      FROM "t_plan_workout_activity_link" l
      WHERE l."plan_workout_id" = w."id"
        AND l."unlinked_at" IS NULL
    );

  --     Backfill scheduled_date ONLY for confirmed/activated workouts whose source plan
  --     was activated (ACTIVE/PAUSED/SCHEDULED/COMPLETED) or that are DONE/linked, and
  --     never fabricate CURRENT_DATE for unactivated plans.
  UPDATE "t_plan_workout" w
  SET "scheduled_date" = (
    COALESCE(
      m."orig_start_date",
      CASE WHEN m."primary_should_activate" THEN m."target_start_date" ELSE NULL END
    ) + w."day_offset"
  )::date
  FROM "_spp_plan_map" m
  WHERE w."plan_id" = m."plan_id"
    AND w."scheduled_date" IS NULL
    AND (
      m."orig_status" IN (
        'ACTIVE'::"enum_plan_status",
        'PAUSED'::"enum_plan_status",
        'SCHEDULED'::"enum_plan_status",
        'COMPLETED'::"enum_plan_status"
      )
      OR w."status" = 'DONE'::"enum_plan_workout_status"
      OR EXISTS (
        SELECT 1
        FROM "t_plan_workout_activity_link" l
        WHERE l."plan_workout_id" = w."id"
          AND l."unlinked_at" IS NULL
      )
    )
    AND COALESCE(
      m."orig_start_date",
      CASE WHEN m."primary_should_activate" THEN m."target_start_date" ELSE NULL END
    ) IS NOT NULL;

  -- 2b. Re-home workouts for users with multiple plans or updated start_date in two
  --     collision-free passes so (plan_id, day_offset, session_index) never conflicts.
  --     Pass 1 assigns a per-plan globally unique temporary session_index (> 1,000,000)
  --     ordered with scheduled primary workouts first and unscheduled draft rows last.
  WITH affected AS (
    SELECT
      w."id" AS workout_id,
      m."primary_plan_id",
      CASE
        WHEN w."scheduled_date" IS NOT NULL AND m."target_start_date" IS NOT NULL
          THEN (w."scheduled_date" - m."target_start_date")::integer
        ELSE COALESCE(w."day_offset", 0)
      END AS new_day_offset,
      ROW_NUMBER() OVER (
        PARTITION BY m."primary_plan_id"
        ORDER BY
          CASE WHEN w."scheduled_date" IS NOT NULL THEN 0 ELSE 1 END ASC,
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

  -- 2e. Losslessly consolidate all t_coach_context records and child history onto the
  --     surviving primary plan so deleting retired plans never cascades into coach data.

  -- 2e.1. If the primary plan has no t_coach_context yet, adopt the newest secondary one.
  CREATE TEMP TABLE "_spp_adopted_context" (
    "context_id" TEXT NOT NULL PRIMARY KEY,
    "source_plan_id" TEXT NOT NULL
  ) ON COMMIT DROP;

  WITH adoptable_context AS (
    SELECT
      c."id" AS context_id,
      c."plan_id" AS source_plan_id,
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
  INSERT INTO "_spp_adopted_context" ("context_id", "source_plan_id")
  SELECT context_id, source_plan_id
  FROM adoptable_context
  WHERE rn = 1;

  UPDATE "t_coach_context" c
  SET "plan_id" = m."primary_plan_id"
  FROM "_spp_adopted_context" ac
  JOIN "_spp_plan_map" m ON m."plan_id" = ac."source_plan_id"
  WHERE c."id" = ac."context_id";

  -- 2e.2. Map every remaining secondary t_coach_context to the user's primary context.
  CREATE TEMP TABLE "_spp_coach_context_map" (
    "user_id" TEXT NOT NULL,
    "source_context_id" TEXT NOT NULL PRIMARY KEY,
    "source_plan_id" TEXT NOT NULL,
    "source_plan_title" TEXT NOT NULL,
    "source_plan_status" TEXT NOT NULL,
    "target_context_id" TEXT NOT NULL,
    "target_plan_id" TEXT NOT NULL
  ) ON COMMIT DROP;

  INSERT INTO "_spp_coach_context_map" (
    "user_id",
    "source_context_id",
    "source_plan_id",
    "source_plan_title",
    "source_plan_status",
    "target_context_id",
    "target_plan_id"
  )
  SELECT
    sc."user_id",
    sc."id" AS source_context_id,
    m."plan_id" AS source_plan_id,
    m."orig_title" AS source_plan_title,
    m."orig_status"::text AS source_plan_status,
    pc."id" AS target_context_id,
    m."primary_plan_id" AS target_plan_id
  FROM "t_coach_context" sc
  JOIN "_spp_plan_map" m
    ON m."plan_id" = sc."plan_id"
   AND m."is_primary" = FALSE
  JOIN "t_coach_context" pc
    ON pc."plan_id" = m."primary_plan_id"
   AND pc."user_id" = sc."user_id";

  -- 2e.3. Re-home t_coach_event rows onto target_context_id with collision-free seq
  --       and preserve source plan/context metadata in payload.
  CREATE TEMP TABLE "_spp_event_seq_map" (
    "event_id" TEXT NOT NULL PRIMARY KEY,
    "source_context_id" TEXT NOT NULL,
    "source_plan_id" TEXT NOT NULL,
    "target_context_id" TEXT NOT NULL,
    "old_seq" INTEGER NOT NULL,
    "new_seq" INTEGER NOT NULL,
    UNIQUE ("source_context_id", "old_seq")
  ) ON COMMIT DROP;

  WITH target_event_base AS (
    SELECT
      pc."id" AS target_context_id,
      GREATEST(
        COALESCE(pc."head_event_seq", 0),
        COALESCE(MAX(pe."seq"), 0)
      )::integer AS base_seq
    FROM "t_coach_context" pc
    LEFT JOIN "t_coach_event" pe ON pe."context_id" = pc."id"
    WHERE pc."id" IN (SELECT DISTINCT "target_context_id" FROM "_spp_coach_context_map")
    GROUP BY pc."id", pc."head_event_seq"
  )
  INSERT INTO "_spp_event_seq_map" (
    "event_id",
    "source_context_id",
    "source_plan_id",
    "target_context_id",
    "old_seq",
    "new_seq"
  )
  SELECT
    e."id" AS event_id,
    cm."source_context_id",
    cm."source_plan_id",
    cm."target_context_id",
    e."seq" AS old_seq,
    (
      tb.base_seq + ROW_NUMBER() OVER (
        PARTITION BY cm."target_context_id"
        ORDER BY e."occurred_at" ASC, e."created_at" ASC, e."seq" ASC, e."id" ASC
      )
    )::integer AS new_seq
  FROM "t_coach_event" e
  JOIN "_spp_coach_context_map" cm ON cm."source_context_id" = e."context_id"
  JOIN target_event_base tb ON tb.target_context_id = cm."target_context_id";

  UPDATE "t_coach_event" e
  SET
    "context_id" = r."target_context_id",
    "seq" = r."new_seq",
    "payload" = COALESCE(e."payload", '{}'::jsonb) || jsonb_build_object(
      '_migratedFromPlanId', r."source_plan_id",
      '_migratedFromContextId', r."source_context_id",
      '_migratedOriginalSeq', r."old_seq"
    )
  FROM "_spp_event_seq_map" r
  WHERE e."id" = r."event_id";

  -- 2e.4. Re-home t_coach_thread rows onto target_context_id while keeping at most one
  --       MAIN thread per target context (preferring the existing primary MAIN thread).
  WITH migrated_threads AS (
    SELECT
      t."id" AS thread_id,
      cm."target_context_id",
      t."kind",
      t."status",
      EXISTS (
        SELECT 1
        FROM "t_coach_thread" pt
        WHERE pt."context_id" = cm."target_context_id"
          AND pt."kind" = 'MAIN'::"enum_coach_thread_kind"
      ) AS target_has_main,
      ROW_NUMBER() OVER (
        PARTITION BY cm."target_context_id", t."kind"
        ORDER BY t."updated_at" DESC, t."created_at" DESC, t."id" DESC
      ) AS kind_rn
    FROM "t_coach_thread" t
    JOIN "_spp_coach_context_map" cm ON cm."source_context_id" = t."context_id"
  )
  UPDATE "t_coach_thread" t
  SET
    "context_id" = mt."target_context_id",
    "kind" = CASE
      WHEN mt."kind" = 'MAIN'::"enum_coach_thread_kind"
       AND (mt.target_has_main OR mt.kind_rn > 1)
        THEN 'SYSTEM'::"enum_coach_thread_kind"
      ELSE mt."kind"
    END,
    "status" = CASE
      WHEN mt."status" IN (
        'OPEN'::"enum_coach_flow_status",
        'REBASE_REQUIRED'::"enum_coach_flow_status"
      )
        THEN 'CLOSED'::"enum_coach_flow_status"
      ELSE mt."status"
    END
  FROM migrated_threads mt
  WHERE t."id" = mt.thread_id;

  -- 2e.5. Re-home t_coach_branch rows onto target_context_id (messages and compactions
  --       stay attached via intact thread_id and branch_id foreign keys).
  WITH migrated_branches AS (
    SELECT
      b."id" AS branch_id,
      cm."target_context_id",
      cm."source_plan_id",
      COALESCE(esm."new_seq", b."base_event_seq") AS new_base_event_seq
    FROM "t_coach_branch" b
    JOIN "_spp_coach_context_map" cm ON cm."source_context_id" = b."context_id"
    LEFT JOIN "_spp_event_seq_map" esm
      ON esm."source_context_id" = b."context_id"
     AND esm."old_seq" = b."base_event_seq"
  )
  UPDATE "t_coach_branch" b
  SET
    "context_id" = mb."target_context_id",
    "base_event_seq" = mb.new_base_event_seq,
    "status" = CASE
      WHEN b."status" IN (
        'OPEN'::"enum_coach_flow_status",
        'REBASE_REQUIRED'::"enum_coach_flow_status"
      )
        THEN 'CLOSED'::"enum_coach_flow_status"
      ELSE b."status"
    END,
    "closed_at" = CASE
      WHEN b."status" IN (
        'OPEN'::"enum_coach_flow_status",
        'REBASE_REQUIRED'::"enum_coach_flow_status"
      )
        THEN COALESCE(b."closed_at", CURRENT_TIMESTAMP)
      ELSE b."closed_at"
    END,
    "open_reason" = CASE
      WHEN b."open_reason" IS NULL OR b."open_reason" = ''
        THEN '[migrated_from_plan:' || mb."source_plan_id" || ']'
      WHEN POSITION('[migrated_from_plan:' IN b."open_reason") > 0
        THEN b."open_reason"
      ELSE b."open_reason" || ' [migrated_from_plan:' || mb."source_plan_id" || ']'
    END
  FROM migrated_branches mb
  WHERE b."id" = mb.branch_id;

  -- 2e.6. Re-home t_coach_decision rows onto target_context_id (options and apply
  --       attempts stay attached via intact decision_id FKs). Safely supersede pending
  --       (DRAFT / PROPOSED / APPROVED) decisions originating from non-primary plans.
  WITH migrated_decisions AS (
    SELECT
      d."id" AS decision_id,
      cm."target_context_id",
      cm."source_context_id",
      cm."source_plan_id",
      COALESCE(esm."new_seq", d."base_event_seq") AS new_base_event_seq
    FROM "t_coach_decision" d
    JOIN "_spp_coach_context_map" cm ON cm."source_context_id" = d."context_id"
    LEFT JOIN "_spp_event_seq_map" esm
      ON esm."source_context_id" = d."context_id"
     AND esm."old_seq" = d."base_event_seq"
  )
  UPDATE "t_coach_decision" d
  SET
    "context_id" = md."target_context_id",
    "base_event_seq" = md.new_base_event_seq,
    "state" = CASE
      WHEN d."state" IN (
        'DRAFT'::"enum_coach_decision_state",
        'PROPOSED'::"enum_coach_decision_state",
        'APPROVED'::"enum_coach_decision_state"
      )
        THEN 'SUPERSEDED'::"enum_coach_decision_state"
      ELSE d."state"
    END,
    "payload" = COALESCE(d."payload", '{}'::jsonb) || jsonb_build_object(
      '_migratedFromPlanId', md."source_plan_id",
      '_migratedFromContextId', md."source_context_id",
      '_migratedPreviousState', d."state"::text
    )
  FROM migrated_decisions md
  WHERE d."id" = md.decision_id;

  UPDATE "t_coach_decision" d
  SET
    "state" = 'SUPERSEDED'::"enum_coach_decision_state",
    "payload" = COALESCE(d."payload", '{}'::jsonb) || jsonb_build_object(
      '_migratedFromPlanId', ac."source_plan_id",
      '_migratedFromContextId', ac."context_id",
      '_migratedPreviousState', d."state"::text
    )
  FROM "_spp_adopted_context" ac
  WHERE d."context_id" = ac."context_id"
    AND d."state" IN (
      'DRAFT'::"enum_coach_decision_state",
      'PROPOSED'::"enum_coach_decision_state",
      'APPROVED'::"enum_coach_decision_state"
    );

  -- 2e.7. Re-home t_coach_commit rows onto target_context_id with remapped seq bounds.
  WITH migrated_commits AS (
    SELECT
      c."id" AS commit_id,
      cm."target_context_id",
      COALESCE(esm_from."new_seq", c."event_from_seq") AS new_event_from_seq,
      COALESCE(esm_to."new_seq", c."event_to_seq") AS new_event_to_seq
    FROM "t_coach_commit" c
    JOIN "_spp_coach_context_map" cm ON cm."source_context_id" = c."context_id"
    LEFT JOIN "_spp_event_seq_map" esm_from
      ON esm_from."source_context_id" = c."context_id"
     AND esm_from."old_seq" = c."event_from_seq"
    LEFT JOIN "_spp_event_seq_map" esm_to
      ON esm_to."source_context_id" = c."context_id"
     AND esm_to."old_seq" = c."event_to_seq"
  )
  UPDATE "t_coach_commit" c
  SET
    "context_id" = mc."target_context_id",
    "event_from_seq" = mc.new_event_from_seq,
    "event_to_seq" = mc.new_event_to_seq
  FROM migrated_commits mc
  WHERE c."id" = mc.commit_id;

  -- 2e.8. Re-home t_coach_assessment_case references onto target_context_id.
  UPDATE "t_coach_assessment_case" ac
  SET "context_id" = cm."target_context_id"
  FROM "_spp_coach_context_map" cm
  WHERE ac."context_id" = cm."source_context_id";

  -- 2e.9. Consolidate ephemeral t_coach_cycle_review_job rows if the table exists.
  IF to_regclass('t_coach_cycle_review_job') IS NOT NULL THEN
    WITH adoptable_review_job AS (
      SELECT
        j."context_id" AS source_context_id,
        cm."target_context_id",
        ROW_NUMBER() OVER (
          PARTITION BY cm."target_context_id"
          ORDER BY (j."completed_at" IS NULL) DESC, j."available_at" DESC, j."context_id" DESC
        ) AS rn
      FROM "t_coach_cycle_review_job" j
      JOIN "_spp_coach_context_map" cm ON cm."source_context_id" = j."context_id"
      WHERE NOT EXISTS (
        SELECT 1
        FROM "t_coach_cycle_review_job" pj
        WHERE pj."context_id" = cm."target_context_id"
      )
    )
    UPDATE "t_coach_cycle_review_job" j
    SET "context_id" = a."target_context_id"
    FROM adoptable_review_job a
    WHERE j."context_id" = a.source_context_id
      AND a.rn = 1;

    DELETE FROM "t_coach_cycle_review_job" j
    USING "_spp_coach_context_map" cm
    WHERE j."context_id" = cm."source_context_id";
  END IF;

  -- 2e.10. Consolidate t_coach_summary losslessly (UNIQUE(context_id), UNIQUE(plan_id)).
  --        First adopt the newest secondary summary if the primary context/plan has none.
  WITH adoptable_summary AS (
    SELECT
      s."id" AS summary_id,
      cm."target_context_id",
      cm."target_plan_id",
      ROW_NUMBER() OVER (
        PARTITION BY cm."target_context_id"
        ORDER BY s."updated_at" DESC, s."created_at" DESC, s."id" DESC
      ) AS rn
    FROM "t_coach_summary" s
    JOIN "_spp_coach_context_map" cm ON cm."source_context_id" = s."context_id"
    WHERE NOT EXISTS (
      SELECT 1
      FROM "t_coach_summary" ps
      WHERE ps."context_id" = cm."target_context_id"
         OR ps."plan_id" = cm."target_plan_id"
    )
  )
  UPDATE "t_coach_summary" s
  SET
    "context_id" = a."target_context_id",
    "plan_id" = a."target_plan_id"
  FROM adoptable_summary a
  WHERE s."id" = a.summary_id
    AND a.rn = 1;

  --        Archive any remaining secondary summaries as lossless CONTEXT_SUPERSEDED
  --        events on target_context_id and append their markdown to the surviving summary.
  WITH target_event_base AS (
    SELECT
      pc."id" AS target_context_id,
      GREATEST(
        COALESCE(pc."head_event_seq", 0),
        COALESCE(MAX(pe."seq"), 0)
      )::integer AS base_seq
    FROM "t_coach_context" pc
    LEFT JOIN "t_coach_event" pe ON pe."context_id" = pc."id"
    WHERE pc."id" IN (SELECT DISTINCT "target_context_id" FROM "_spp_coach_context_map")
    GROUP BY pc."id", pc."head_event_seq"
  ),
  archived_summaries AS (
    SELECT
      s."id" AS summary_id,
      cm."target_context_id",
      cm."source_context_id",
      cm."source_plan_id",
      cm."source_plan_title",
      cm."source_plan_status",
      s."period_start",
      s."period_end",
      s."adherence_score",
      s."progress_label",
      s."key_drivers",
      s."risk_flags",
      s."next_cycle_suggestion",
      s."markdown",
      s."created_at",
      s."updated_at",
      (
        tb.base_seq + ROW_NUMBER() OVER (
          PARTITION BY cm."target_context_id"
          ORDER BY s."created_at" ASC, s."id" ASC
        )
      )::integer AS archive_seq
    FROM "t_coach_summary" s
    JOIN "_spp_coach_context_map" cm ON cm."source_context_id" = s."context_id"
    JOIN target_event_base tb ON tb.target_context_id = cm."target_context_id"
  )
  INSERT INTO "t_coach_event" (
    "id",
    "context_id",
    "seq",
    "type",
    "occurred_at",
    "source",
    "dedupe_key",
    "payload",
    "schema_version",
    "created_at"
  )
  SELECT
    'evt_spp_sum_' || md5(a.summary_id || ':' || a."target_context_id"),
    a."target_context_id",
    a.archive_seq,
    'CONTEXT_SUPERSEDED'::"enum_coach_event_type",
    COALESCE(a."updated_at", a."created_at", CURRENT_TIMESTAMP),
    'migration:single_primary_plan',
    'spp_summary:' || a.summary_id,
    jsonb_build_object(
      '_migratedFromPlanId', a."source_plan_id",
      '_migratedFromPlanTitle', a."source_plan_title",
      '_migratedFromPlanStatus', a."source_plan_status",
      '_migratedFromContextId', a."source_context_id",
      'archivedSummary', jsonb_build_object(
        'id', a.summary_id,
        'periodStart', a."period_start",
        'periodEnd', a."period_end",
        'adherenceScore', a."adherence_score",
        'progressLabel', a."progress_label",
        'keyDrivers', a."key_drivers",
        'riskFlags', a."risk_flags",
        'nextCycleSuggestion', a."next_cycle_suggestion",
        'markdown', a."markdown",
        'createdAt', a."created_at",
        'updatedAt', a."updated_at"
      )
    ),
    1,
    CURRENT_TIMESTAMP
  FROM archived_summaries a;

  WITH appended_markdown AS (
    SELECT
      cm."target_context_id",
      STRING_AGG(
        '---' || E'\n'
          || '[Migrated summary from plan "' || cm."source_plan_title"
          || '" (' || cm."source_plan_id" || ')]' || E'\n\n'
          || BTRIM(s."markdown"),
        E'\n\n'
        ORDER BY s."created_at" ASC, s."id" ASC
      ) AS extra_markdown
    FROM "t_coach_summary" s
    JOIN "_spp_coach_context_map" cm ON cm."source_context_id" = s."context_id"
    WHERE s."markdown" IS NOT NULL AND BTRIM(s."markdown") <> ''
    GROUP BY cm."target_context_id"
  )
  UPDATE "t_coach_summary" ps
  SET
    "markdown" = CASE
      WHEN ps."markdown" IS NULL OR BTRIM(ps."markdown") = ''
        THEN am.extra_markdown
      ELSE ps."markdown" || E'\n\n' || am.extra_markdown
    END,
    "updated_at" = CURRENT_TIMESTAMP
  FROM appended_markdown am
  WHERE ps."context_id" = am."target_context_id";

  DELETE FROM "t_coach_summary" s
  USING "_spp_coach_context_map" cm
  WHERE s."context_id" = cm."source_context_id";

  UPDATE "t_coach_summary" s
  SET "plan_id" = c."plan_id"
  FROM "t_coach_context" c
  WHERE s."context_id" = c."id"
    AND s."plan_id" IS DISTINCT FROM c."plan_id";

  -- 2e.11. Advance head_event_seq on every target_context_id to cover all migrated
  --        and archived events so future appends never collide on (context_id, seq).
  WITH event_heads AS (
    SELECT
      e."context_id",
      MAX(e."seq")::integer AS max_seq
    FROM "t_coach_event" e
    WHERE e."context_id" IN (SELECT DISTINCT "target_context_id" FROM "_spp_coach_context_map")
    GROUP BY e."context_id"
  )
  UPDATE "t_coach_context" c
  SET
    "head_event_seq" = GREATEST(c."head_event_seq", eh.max_seq),
    "updated_at" = CURRENT_TIMESTAMP
  FROM event_heads eh
  WHERE c."id" = eh."context_id"
    AND eh.max_seq > c."head_event_seq";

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

  -- 2g. Clear self-references to retired plans and normalize surviving primary plans.
  --     Only plans whose user already had an activated/scheduled/completed plan are
  --     normalized to ACTIVE; never-activated DRAFT or CANCELLED-only plans keep their
  --     non-active status and NULL activated_at/start_date.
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
    "status" = CASE
      WHEN m."primary_should_activate" THEN 'ACTIVE'::"enum_plan_status"
      ELSE p."status"
    END,
    "planning_mode" = 'ROLLING'::"enum_plan_planning_mode",
    "period_weeks" = NULL,
    "start_date" = m."target_start_date",
    "end_date" = NULL,
    "activated_at" = CASE
      WHEN m."primary_should_activate" THEN COALESCE(p."activated_at", CURRENT_TIMESTAMP)
      ELSE p."activated_at"
    END,
    "paused_at" = CASE WHEN m."primary_should_activate" THEN NULL ELSE p."paused_at" END,
    "completed_at" = CASE WHEN m."primary_should_activate" THEN NULL ELSE p."completed_at" END,
    "cancelled_at" = CASE WHEN m."primary_should_activate" THEN NULL ELSE p."cancelled_at" END,
    "superseded_at" = CASE WHEN m."primary_should_activate" THEN NULL ELSE p."superseded_at" END
  FROM "_spp_plan_map" m
  WHERE p."id" = m."plan_id"
    AND m."is_primary" = TRUE;

  -- 2h. Explicit zero-loss safety guard before deleting empty retired contexts and plans.
  --     Abort the entire transaction if ANY child record still references a retiring
  --     plan or coach context, preventing any silent ON DELETE CASCADE data loss.
  SELECT
    (SELECT COUNT(*) FROM "t_plan_workout" w
      JOIN "_spp_plan_map" m ON m."plan_id" = w."plan_id" AND m."is_primary" = FALSE)
    + (SELECT COUNT(*) FROM "t_plan_workout_activity_link" l
      JOIN "_spp_plan_map" m ON m."plan_id" = l."plan_id" AND m."is_primary" = FALSE)
    + (SELECT COUNT(*) FROM "t_plan_calendar_draft" d
      JOIN "_spp_plan_map" m ON m."plan_id" = d."plan_id" AND m."is_primary" = FALSE)
    + (SELECT COUNT(*) FROM "t_plan_proposal_preview" pp
      JOIN "_spp_plan_map" m ON m."plan_id" = pp."source_plan_id" AND m."is_primary" = FALSE)
    + (SELECT COUNT(*) FROM "t_coach_summary" s
      JOIN "_spp_plan_map" m ON m."plan_id" = s."plan_id" AND m."is_primary" = FALSE)
    + (SELECT COUNT(*) FROM "t_coach_summary" s
      JOIN "t_coach_context" c ON c."id" = s."context_id"
      JOIN "_spp_plan_map" m ON m."plan_id" = c."plan_id" AND m."is_primary" = FALSE)
    + (SELECT COUNT(*) FROM "t_coach_event" e
      JOIN "t_coach_context" c ON c."id" = e."context_id"
      JOIN "_spp_plan_map" m ON m."plan_id" = c."plan_id" AND m."is_primary" = FALSE)
    + (SELECT COUNT(*) FROM "t_coach_thread" t
      JOIN "t_coach_context" c ON c."id" = t."context_id"
      JOIN "_spp_plan_map" m ON m."plan_id" = c."plan_id" AND m."is_primary" = FALSE)
    + (SELECT COUNT(*) FROM "t_coach_branch" b
      JOIN "t_coach_context" c ON c."id" = b."context_id"
      JOIN "_spp_plan_map" m ON m."plan_id" = c."plan_id" AND m."is_primary" = FALSE)
    + (SELECT COUNT(*) FROM "t_coach_branch_message" bm
      JOIN "t_coach_thread" t ON t."id" = bm."thread_id"
      JOIN "t_coach_context" c ON c."id" = t."context_id"
      JOIN "_spp_plan_map" m ON m."plan_id" = c."plan_id" AND m."is_primary" = FALSE)
    + (SELECT COUNT(*) FROM "t_coach_branch_message" bm
      JOIN "t_coach_branch" b ON b."id" = bm."branch_id"
      JOIN "t_coach_context" c ON c."id" = b."context_id"
      JOIN "_spp_plan_map" m ON m."plan_id" = c."plan_id" AND m."is_primary" = FALSE)
    + (SELECT COUNT(*) FROM "t_coach_branch_compaction" bc
      JOIN "t_coach_branch" b ON b."id" = bc."branch_id"
      JOIN "t_coach_context" c ON c."id" = b."context_id"
      JOIN "_spp_plan_map" m ON m."plan_id" = c."plan_id" AND m."is_primary" = FALSE)
    + (SELECT COUNT(*) FROM "t_coach_decision" dec
      JOIN "t_coach_context" c ON c."id" = dec."context_id"
      JOIN "_spp_plan_map" m ON m."plan_id" = c."plan_id" AND m."is_primary" = FALSE)
    + (SELECT COUNT(*) FROM "t_coach_decision_option" dopt
      JOIN "t_coach_decision" dec ON dec."id" = dopt."decision_id"
      JOIN "t_coach_context" c ON c."id" = dec."context_id"
      JOIN "_spp_plan_map" m ON m."plan_id" = c."plan_id" AND m."is_primary" = FALSE)
    + (SELECT COUNT(*) FROM "t_coach_apply_attempt" aa
      JOIN "t_coach_decision" dec ON dec."id" = aa."decision_id"
      JOIN "t_coach_context" c ON c."id" = dec."context_id"
      JOIN "_spp_plan_map" m ON m."plan_id" = c."plan_id" AND m."is_primary" = FALSE)
    + (SELECT COUNT(*) FROM "t_coach_commit" cm_row
      JOIN "t_coach_context" c ON c."id" = cm_row."context_id"
      JOIN "_spp_plan_map" m ON m."plan_id" = c."plan_id" AND m."is_primary" = FALSE)
    + (SELECT COUNT(*) FROM "t_coach_assessment_case" ac
      JOIN "t_coach_context" c ON c."id" = ac."context_id"
      JOIN "_spp_plan_map" m ON m."plan_id" = c."plan_id" AND m."is_primary" = FALSE)
  INTO v_leftover_count;

  IF to_regclass('t_coach_cycle_review_job') IS NOT NULL THEN
    EXECUTE '
      SELECT COUNT(*)
      FROM "t_coach_cycle_review_job" j
      JOIN "t_coach_context" c ON c."id" = j."context_id"
      JOIN "_spp_plan_map" m ON m."plan_id" = c."plan_id" AND m."is_primary" = FALSE
    ' INTO v_review_job_leftovers;
    v_leftover_count := v_leftover_count + COALESCE(v_review_job_leftovers, 0);
  END IF;

  IF v_leftover_count > 0 THEN
    RAISE EXCEPTION 'single_primary_plan migration aborted: % unmigrated child record(s) still attached to non-primary plan(s) or coach context(s)', v_leftover_count;
  END IF;

  DELETE FROM "t_coach_context" c
  USING "_spp_coach_context_map" cm
  WHERE c."id" = cm."source_context_id";

  SELECT COUNT(*)
  INTO v_leftover_count
  FROM "t_coach_context" c
  JOIN "_spp_plan_map" m ON m."plan_id" = c."plan_id" AND m."is_primary" = FALSE;

  IF v_leftover_count > 0 THEN
    RAISE EXCEPTION 'single_primary_plan migration aborted: % unmigrated t_coach_context row(s) still attached to non-primary plan(s)', v_leftover_count;
  END IF;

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
