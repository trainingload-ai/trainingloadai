-- Add CalendarDayMarker and PlanWorkoutComment tables for calendar day status markers and workout comments.

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'enum_calendar_day_marker_type') THEN
    CREATE TYPE "enum_calendar_day_marker_type" AS ENUM ('REST', 'SICK', 'INJURED', 'VACATION', 'AVAILABILITY', 'NOTE');
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'enum_plan_workout_comment_author_role') THEN
    CREATE TYPE "enum_plan_workout_comment_author_role" AS ENUM ('USER', 'COACH');
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS "t_calendar_day_marker" (
  "id" TEXT NOT NULL,
  "user_id" TEXT NOT NULL,
  "date" DATE NOT NULL,
  "type" "enum_calendar_day_marker_type" NOT NULL,
  "note" TEXT,
  "source" TEXT NOT NULL DEFAULT 'MANUAL',
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "t_calendar_day_marker_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "t_calendar_day_marker_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "t_user"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "t_calendar_day_marker_user_id_date_key" ON "t_calendar_day_marker"("user_id", "date");
CREATE INDEX IF NOT EXISTS "t_calendar_day_marker_user_id_date_idx" ON "t_calendar_day_marker"("user_id", "date");

CREATE TABLE IF NOT EXISTS "t_plan_workout_comment" (
  "id" TEXT NOT NULL,
  "workout_id" TEXT NOT NULL,
  "user_id" TEXT NOT NULL,
  "author_role" "enum_plan_workout_comment_author_role" NOT NULL DEFAULT 'USER',
  "content" TEXT NOT NULL,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "t_plan_workout_comment_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "t_plan_workout_comment_workout_id_fkey" FOREIGN KEY ("workout_id") REFERENCES "t_plan_workout"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "t_plan_workout_comment_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "t_user"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "t_plan_workout_comment_workout_id_created_at_idx" ON "t_plan_workout_comment"("workout_id", "created_at");
CREATE INDEX IF NOT EXISTS "t_plan_workout_comment_user_id_created_at_idx" ON "t_plan_workout_comment"("user_id", "created_at");
