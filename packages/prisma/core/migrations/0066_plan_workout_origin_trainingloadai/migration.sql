-- Rename the in-app PlanWorkoutOrigin enum value from `TRAININGLOAD` to `TRAININGLOADAI`
-- so the stored origin identifier uses the full brand name (`TRAININGLOADAI`).
-- Safe and idempotent across fresh installs, upgrades from pre-0065 databases, and
-- environments that already applied 0065_plan_workout_origin.

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM pg_enum e
    JOIN pg_type t ON t.oid = e.enumtypid
    JOIN pg_namespace n ON n.oid = t.typnamespace
    WHERE n.nspname = current_schema()
      AND t.typname = 'enum_plan_workout_origin'
      AND e.enumlabel = 'TRAININGLOAD'
  ) AND NOT EXISTS (
    SELECT 1
    FROM pg_enum e
    JOIN pg_type t ON t.oid = e.enumtypid
    JOIN pg_namespace n ON n.oid = t.typnamespace
    WHERE n.nspname = current_schema()
      AND t.typname = 'enum_plan_workout_origin'
      AND e.enumlabel = 'TRAININGLOADAI'
  ) THEN
    ALTER TYPE "enum_plan_workout_origin" RENAME VALUE 'TRAININGLOAD' TO 'TRAININGLOADAI';
  END IF;
END $$;

ALTER TABLE "t_plan_workout"
  ALTER COLUMN "origin" SET DEFAULT 'TRAININGLOADAI';
