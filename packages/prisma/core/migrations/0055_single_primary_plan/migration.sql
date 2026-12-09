-- Single permanently active primary plan per user.
-- Removes legacy multi-plan rows, rolling automation tables, plan sharing tables,
-- and fixed-plan completion policy. Actual recorded activities in t_activity are preserved.

DELETE FROM "t_plan";

-- Drop foreign keys and columns referencing removed rolling tables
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

-- Clean up share lineage columns on t_plan and enforce one primary plan per user
DROP INDEX IF EXISTS "t_plan_derived_from_share_id_idx";
DROP INDEX IF EXISTS "t_plan_derived_from_lineage_id_idx";
ALTER TABLE "t_plan" DROP COLUMN IF EXISTS "derived_from_share_id";
ALTER TABLE "t_plan" DROP COLUMN IF EXISTS "derived_from_lineage_id";
ALTER TABLE "t_plan" DROP COLUMN IF EXISTS "root_lineage_id";

ALTER TABLE "t_plan" ALTER COLUMN "source_type" SET DEFAULT 'AI';
ALTER TABLE "t_plan" ALTER COLUMN "status" SET DEFAULT 'ACTIVE';
ALTER TABLE "t_plan" ALTER COLUMN "planning_mode" SET DEFAULT 'ROLLING';

CREATE UNIQUE INDEX IF NOT EXISTS "t_plan_user_id_key" ON "t_plan"("user_id");

-- Allow multiple template imports into the same primary plan
DROP INDEX IF EXISTS "t_plan_template_preview_created_plan_id_key";
