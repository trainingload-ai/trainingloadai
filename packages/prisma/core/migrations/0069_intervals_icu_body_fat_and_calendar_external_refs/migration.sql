-- Add BODY_FAT_PERCENT to enum_health_metric_type and nullable external sync identity
-- columns on t_competition_event and t_calendar_day_marker for third-party calendar imports.

ALTER TYPE "enum_health_metric_type" ADD VALUE IF NOT EXISTS 'BODY_FAT_PERCENT';

ALTER TABLE "t_competition_event"
  ADD COLUMN IF NOT EXISTS "external_provider" "enum_third_party_provider",
  ADD COLUMN IF NOT EXISTS "external_event_id" TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS "t_competition_event_user_external_ref_key"
  ON "t_competition_event"("user_id", "external_provider", "external_event_id");

ALTER TABLE "t_calendar_day_marker"
  ADD COLUMN IF NOT EXISTS "external_provider" "enum_third_party_provider",
  ADD COLUMN IF NOT EXISTS "external_event_id" TEXT;

CREATE INDEX IF NOT EXISTS "t_calendar_day_marker_user_external_ref_idx"
  ON "t_calendar_day_marker"("user_id", "external_provider", "external_event_id");
