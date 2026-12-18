-- Add nullable source_provider on t_plan_workout for THIRD_PARTY inbound workouts
-- and prevent third-party imports or THIRD_PARTY workout mutations from bumping
-- outbound_revision in t_plan_workout_change_revision.

ALTER TABLE "t_plan_workout"
  ADD COLUMN IF NOT EXISTS "source_provider" "enum_third_party_provider";

CREATE OR REPLACE FUNCTION record_plan_workout_change_revision_with_outbound(
  change_user TEXT,
  fallback_source TEXT,
  calendar_version TEXT DEFAULT NULL,
  allow_outbound BOOLEAN DEFAULT true
) RETURNS void LANGUAGE plpgsql AS $$
DECLARE
  change_source TEXT := COALESCE(NULLIF(current_setting('trainingload.plan_workout_change_source', true), ''), fallback_source);
  is_outbound BOOLEAN := allow_outbound AND change_source NOT IN (
    'garmin_schedule_import',
    'external_import',
    'third_party_plan_import'
  );
BEGIN
  IF NOT EXISTS (SELECT 1 FROM t_user WHERE id = change_user) THEN
    RETURN;
  END IF;

  INSERT INTO t_plan_workout_change_revision AS changes
    (user_id, revision, outbound_revision, source, outbound_source,
     calendar_revision, calendar_adjustment_version_id, updated_at)
  VALUES (change_user, 1, CASE WHEN is_outbound THEN 1 ELSE 0 END, change_source,
    CASE WHEN is_outbound THEN change_source END,
    CASE WHEN calendar_version IS NOT NULL THEN 1 ELSE 0 END,
    calendar_version, clock_timestamp())
  ON CONFLICT (user_id) DO UPDATE
    SET revision = changes.revision + 1,
        outbound_revision = changes.outbound_revision + EXCLUDED.outbound_revision,
        source = EXCLUDED.source,
        outbound_source = COALESCE(EXCLUDED.outbound_source, changes.outbound_source),
        calendar_revision = CASE WHEN calendar_version IS NOT NULL
          THEN changes.revision + 1 ELSE changes.calendar_revision END,
        calendar_adjustment_version_id = COALESCE(calendar_version, changes.calendar_adjustment_version_id),
        updated_at = EXCLUDED.updated_at;
END;
$$;

CREATE OR REPLACE FUNCTION record_plan_workout_change_revision(
  change_user TEXT, fallback_source TEXT, calendar_version TEXT DEFAULT NULL
) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  PERFORM record_plan_workout_change_revision_with_outbound(
    change_user,
    fallback_source,
    calendar_version,
    true
  );
END;
$$;

CREATE OR REPLACE FUNCTION plan_workout_record_committed_change() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  old_visible BOOLEAN := false;
  new_visible BOOLEAN := false;
  is_third_party BOOLEAN := false;
BEGIN
  IF TG_OP <> 'INSERT' THEN
    old_visible := OLD.scheduled_date IS NOT NULL AND
      (OLD.plan_id IS NULL OR EXISTS (
        SELECT 1 FROM t_plan WHERE id = OLD.plan_id AND status IN ('ACTIVE', 'PAUSED', 'SCHEDULED')));
    is_third_party := is_third_party OR OLD.origin = 'THIRD_PARTY';
  END IF;
  IF TG_OP <> 'DELETE' THEN
    new_visible := NEW.scheduled_date IS NOT NULL AND
      (NEW.plan_id IS NULL OR EXISTS (
        SELECT 1 FROM t_plan WHERE id = NEW.plan_id AND status IN ('ACTIVE', 'PAUSED', 'SCHEDULED')));
    is_third_party := is_third_party OR NEW.origin = 'THIRD_PARTY';
  END IF;
  IF old_visible OR new_visible THEN
    PERFORM record_plan_workout_change_revision_with_outbound(
      CASE WHEN TG_OP = 'DELETE' THEN OLD.user_id ELSE NEW.user_id END,
      'workout_' || lower(TG_OP),
      NULL,
      NOT is_third_party
    );
  END IF;
  RETURN NULL;
END;
$$;
