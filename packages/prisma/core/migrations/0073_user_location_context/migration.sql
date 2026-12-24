-- Create coarse-grained per-user latest location context table (`t_user_location_context`)
-- used exclusively as weather context input for Today Suggestion generation.
-- Intentionally has no fitness_revision trigger and is excluded from UserDataExport.

CREATE TYPE "enum_user_location_source" AS ENUM ('CLIENT', 'ACTIVITY');

CREATE TABLE "t_user_location_context" (
  "user_id" TEXT NOT NULL,
  "latitude_e2" INTEGER NOT NULL,
  "longitude_e2" INTEGER NOT NULL,
  "source" "enum_user_location_source" NOT NULL,
  "observed_at" TIMESTAMPTZ(3) NOT NULL,
  "accuracy_meters" INTEGER,
  "source_activity_id" INTEGER,
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "t_user_location_context_pkey" PRIMARY KEY ("user_id"),
  CONSTRAINT "t_user_location_context_user_id_fkey"
    FOREIGN KEY ("user_id") REFERENCES "t_user"("id")
    ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "t_user_location_context_lat_check"
    CHECK ("latitude_e2" BETWEEN -9000 AND 9000),
  CONSTRAINT "t_user_location_context_lng_check"
    CHECK ("longitude_e2" BETWEEN -18000 AND 18000),
  CONSTRAINT "t_user_location_context_accuracy_check"
    CHECK ("accuracy_meters" IS NULL OR ("accuracy_meters" >= 0 AND "accuracy_meters" <= 20000))
);

CREATE INDEX "t_user_location_context_observed_at_idx"
  ON "t_user_location_context"("observed_at");
