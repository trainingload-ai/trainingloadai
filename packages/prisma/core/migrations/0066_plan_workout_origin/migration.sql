-- Add explicit workout ownership origin on PlanWorkout so external AI callers
-- can read all authorized workouts while only modifying or delivering workouts
-- created by external AI (`EXTERNAL_AI`). All existing workouts default to `TRAININGLOAD`.

DO $$
BEGIN
  CREATE TYPE "enum_plan_workout_origin" AS ENUM (
    'TRAININGLOAD',
    'EXTERNAL_AI',
    'THIRD_PARTY'
  );
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

ALTER TABLE "t_plan_workout"
  ADD COLUMN IF NOT EXISTS "origin" "enum_plan_workout_origin" NOT NULL DEFAULT 'TRAININGLOAD';
