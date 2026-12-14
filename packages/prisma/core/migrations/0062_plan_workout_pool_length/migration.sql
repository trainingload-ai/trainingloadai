-- Add optional pool length metadata on PlanWorkout for LAP_SWIMMING structured workouts and outbound Garmin auto-sync.
ALTER TABLE "t_plan_workout"
  ADD COLUMN IF NOT EXISTS "pool_length" DOUBLE PRECISION,
  ADD COLUMN IF NOT EXISTS "pool_length_unit" TEXT;
