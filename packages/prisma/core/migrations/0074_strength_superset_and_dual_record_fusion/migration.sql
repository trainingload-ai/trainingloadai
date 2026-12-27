-- Add nullable superset grouping key to strength plan/activity exercises
-- and introduce platform-agnostic dual-record strength fusion persistence.

ALTER TABLE "t_plan_workout_exercise"
  ADD COLUMN IF NOT EXISTS "superset_key" VARCHAR(64);

ALTER TABLE "t_activity_strength_exercise"
  ADD COLUMN IF NOT EXISTS "superset_key" VARCHAR(64);

DO $$
BEGIN
  CREATE TYPE "enum_activity_strength_fusion_status" AS ENUM (
    'ACTIVE',
    'UNMERGED'
  );
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

CREATE TABLE IF NOT EXISTS "t_activity_strength_fusion" (
  "id" TEXT NOT NULL,
  "user_id" TEXT NOT NULL,
  "activity_id" INTEGER NOT NULL,
  "absorbed_activity_id" INTEGER,
  "physiology_source_uid" VARCHAR(255) NOT NULL,
  "strength_source_uid" VARCHAR(255) NOT NULL,
  "pair_key" VARCHAR(64) NOT NULL,
  "status" "enum_activity_strength_fusion_status" NOT NULL DEFAULT 'ACTIVE',
  "match_score" DOUBLE PRECISION NOT NULL,
  "match_evidence" JSONB NOT NULL,
  "fused_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "unmerged_at" TIMESTAMP(3),
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "t_activity_strength_fusion_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "t_activity_strength_fusion_user_id_pair_key_key"
  ON "t_activity_strength_fusion"("user_id", "pair_key");

CREATE INDEX IF NOT EXISTS "t_activity_strength_fusion_activity_id_status_idx"
  ON "t_activity_strength_fusion"("activity_id", "status");

CREATE INDEX IF NOT EXISTS "t_activity_strength_fusion_user_id_strength_source_uid_stat_idx"
  ON "t_activity_strength_fusion"("user_id", "strength_source_uid", "status");

CREATE INDEX IF NOT EXISTS "t_activity_strength_fusion_user_id_physiology_source_uid_st_idx"
  ON "t_activity_strength_fusion"("user_id", "physiology_source_uid", "status");

DO $$
BEGIN
  ALTER TABLE "t_activity_strength_fusion"
    ADD CONSTRAINT "t_activity_strength_fusion_user_id_fkey"
    FOREIGN KEY ("user_id") REFERENCES "t_user"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$
BEGIN
  ALTER TABLE "t_activity_strength_fusion"
    ADD CONSTRAINT "t_activity_strength_fusion_activity_id_fkey"
    FOREIGN KEY ("activity_id") REFERENCES "t_activity"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;
