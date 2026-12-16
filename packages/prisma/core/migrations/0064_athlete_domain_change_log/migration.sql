CREATE TABLE "t_athlete_change_sequence" (
  "user_id" TEXT PRIMARY KEY REFERENCES "t_user" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "last_seq" BIGINT NOT NULL DEFAULT 0,
  "retention_floor_seq" BIGINT NOT NULL DEFAULT 0,
  "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE "t_athlete_change_log" (
  "user_id" TEXT NOT NULL REFERENCES "t_user" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "seq" BIGINT NOT NULL,
  "domain" TEXT NOT NULL,
  "entity_type" TEXT NOT NULL,
  "entity_id" TEXT NOT NULL,
  "change_type" TEXT NOT NULL,
  "occurred_at" TIMESTAMPTZ(3),
  "committed_at" TIMESTAMPTZ(3) NOT NULL DEFAULT clock_timestamp(),
  "metadata" JSONB,
  PRIMARY KEY ("user_id", "seq")
);

CREATE INDEX "idx_athlete_change_log_user_domain_seq"
  ON "t_athlete_change_log" ("user_id", "domain", "seq");

CREATE INDEX "idx_athlete_change_log_user_committed_seq"
  ON "t_athlete_change_log" ("user_id", "committed_at", "seq");

CREATE FUNCTION record_athlete_change(
  p_user_id TEXT,
  p_domain TEXT,
  p_entity_type TEXT,
  p_entity_id TEXT,
  p_change_type TEXT,
  p_occurred_at TIMESTAMPTZ(3),
  p_metadata JSONB DEFAULT NULL
) RETURNS BIGINT LANGUAGE plpgsql AS $$
DECLARE
  v_seq BIGINT;
BEGIN
  IF p_user_id IS NULL OR NOT EXISTS (SELECT 1 FROM "t_user" WHERE "id" = p_user_id) THEN
    RETURN NULL;
  END IF;

  INSERT INTO "t_athlete_change_sequence" ("user_id", "last_seq", "retention_floor_seq", "updated_at")
  VALUES (p_user_id, 1, 0, clock_timestamp())
  ON CONFLICT ("user_id") DO UPDATE
    SET "last_seq" = "t_athlete_change_sequence"."last_seq" + 1,
        "updated_at" = EXCLUDED."updated_at"
  RETURNING "last_seq" INTO v_seq;

  INSERT INTO "t_athlete_change_log" (
    "user_id",
    "seq",
    "domain",
    "entity_type",
    "entity_id",
    "change_type",
    "occurred_at",
    "committed_at",
    "metadata"
  ) VALUES (
    p_user_id,
    v_seq,
    p_domain,
    p_entity_type,
    p_entity_id,
    p_change_type,
    p_occurred_at,
    clock_timestamp(),
    p_metadata
  );

  RETURN v_seq;
END;
$$;

-- 1. Activity (domain: activity)
CREATE FUNCTION athlete_change_track_activity() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  old_visible BOOLEAN := false;
  new_visible BOOLEAN := false;
  v_change_type TEXT;
BEGIN
  IF TG_OP <> 'INSERT' THEN
    old_visible := OLD.state = 1
      AND OLD.merged_into_activity_id IS NULL
      AND (OLD.processing_status = 'READY' OR OLD.ready_at IS NOT NULL);
  END IF;
  IF TG_OP <> 'DELETE' THEN
    new_visible := NEW.state = 1
      AND NEW.merged_into_activity_id IS NULL
      AND (NEW.processing_status = 'READY' OR NEW.ready_at IS NOT NULL);
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF new_visible THEN
      PERFORM record_athlete_change(
        NEW.user_id,
        'activity',
        'activity',
        NEW.hash_id,
        'created',
        NEW.start_time AT TIME ZONE 'UTC',
        jsonb_strip_nulls(jsonb_build_object(
          'sportType', NEW.sport_type::text,
          'date', to_char(NEW.start_time, 'YYYY-MM-DD')
        ))
      );
    END IF;
  ELSIF TG_OP = 'DELETE' THEN
    IF old_visible THEN
      PERFORM record_athlete_change(
        OLD.user_id,
        'activity',
        'activity',
        OLD.hash_id,
        'deleted',
        OLD.start_time AT TIME ZONE 'UTC',
        NULL
      );
    END IF;
  ELSIF TG_OP = 'UPDATE' THEN
    IF NOT old_visible AND new_visible THEN
      PERFORM record_athlete_change(
        NEW.user_id,
        'activity',
        'activity',
        NEW.hash_id,
        'created',
        NEW.start_time AT TIME ZONE 'UTC',
        jsonb_strip_nulls(jsonb_build_object(
          'sportType', NEW.sport_type::text,
          'date', to_char(NEW.start_time, 'YYYY-MM-DD')
        ))
      );
    ELSIF old_visible AND NOT new_visible THEN
      PERFORM record_athlete_change(
        OLD.user_id,
        'activity',
        'activity',
        OLD.hash_id,
        'deleted',
        OLD.start_time AT TIME ZONE 'UTC',
        NULL
      );
    ELSIF old_visible AND new_visible THEN
      IF (NEW.activity_name, NEW.sport_type, NEW.sport_definition_code, NEW.start_time, NEW.end_time, NEW.description, NEW.session_rpe, NEW.pool_length, NEW.pool_length_unit, NEW.timezone)
         IS DISTINCT FROM
         (OLD.activity_name, OLD.sport_type, OLD.sport_definition_code, OLD.start_time, OLD.end_time, OLD.description, OLD.session_rpe, OLD.pool_length, OLD.pool_length_unit, OLD.timezone) THEN
        v_change_type := 'updated';
      ELSIF (NEW.timer_time, NEW.elapsed_time, NEW.distance, NEW.ascent, NEW.descent, NEW.enhanced_ascent, NEW.enhanced_descent, NEW.avg_power, NEW.avg_heart_rate, NEW.avg_speed, NEW.e_ftp, NEW.e_cp, NEW.calories, NEW.ngp, NEW.ready_at, NEW.status)
         IS DISTINCT FROM
         (OLD.timer_time, OLD.elapsed_time, OLD.distance, OLD.ascent, OLD.descent, OLD.enhanced_ascent, OLD.enhanced_descent, OLD.avg_power, OLD.avg_heart_rate, OLD.avg_speed, OLD.e_ftp, OLD.e_cp, OLD.calories, OLD.ngp, OLD.ready_at, OLD.status) THEN
        v_change_type := 'recomputed';
      ELSE
        RETURN NULL;
      END IF;

      PERFORM record_athlete_change(
        NEW.user_id,
        'activity',
        'activity',
        NEW.hash_id,
        v_change_type,
        NEW.start_time AT TIME ZONE 'UTC',
        jsonb_strip_nulls(jsonb_build_object(
          'sportType', NEW.sport_type::text,
          'date', to_char(NEW.start_time, 'YYYY-MM-DD')
        ))
      );
    END IF;
  END IF;

  RETURN NULL;
END;
$$;

CREATE TRIGGER a_athlete_change_activity
  AFTER INSERT OR UPDATE OR DELETE ON "t_activity"
  FOR EACH ROW EXECUTE FUNCTION athlete_change_track_activity();

-- 2. Training Load / PMC (domain: load)
CREATE FUNCTION athlete_change_track_pmc() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    PERFORM record_athlete_change(
      NEW.user_id,
      'load',
      'pmc_day',
      'pmc:' || to_char(NEW.date, 'YYYY-MM-DD'),
      'created',
      NEW.date AT TIME ZONE 'UTC',
      jsonb_build_object('date', to_char(NEW.date, 'YYYY-MM-DD'))
    );
  ELSIF TG_OP = 'UPDATE' THEN
    IF (NEW.daily_value, NEW.ctl, NEW.atl, NEW.tsb, NEW.cycling_value, NEW.running_value, NEW.swimming_value, NEW.other_value, NEW.activity_count, NEW.total_duration)
       IS DISTINCT FROM
       (OLD.daily_value, OLD.ctl, OLD.atl, OLD.tsb, OLD.cycling_value, OLD.running_value, OLD.swimming_value, OLD.other_value, OLD.activity_count, OLD.total_duration) THEN
      PERFORM record_athlete_change(
        NEW.user_id,
        'load',
        'pmc_day',
        'pmc:' || to_char(NEW.date, 'YYYY-MM-DD'),
        'recomputed',
        NEW.date AT TIME ZONE 'UTC',
        jsonb_build_object('date', to_char(NEW.date, 'YYYY-MM-DD'))
      );
    END IF;
  ELSIF TG_OP = 'DELETE' THEN
    PERFORM record_athlete_change(
      OLD.user_id,
      'load',
      'pmc_day',
      'pmc:' || to_char(OLD.date, 'YYYY-MM-DD'),
      'deleted',
      OLD.date AT TIME ZONE 'UTC',
      NULL
    );
  END IF;

  RETURN NULL;
END;
$$;

CREATE TRIGGER a_athlete_change_pmc
  AFTER INSERT OR UPDATE OR DELETE ON "t_user_pmc_data"
  FOR EACH ROW EXECUTE FUNCTION athlete_change_track_pmc();

-- 3a. Plan (domain: plan)
CREATE FUNCTION athlete_change_track_plan() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  old_visible BOOLEAN := false;
  new_visible BOOLEAN := false;
  v_change_type TEXT;
BEGIN
  IF TG_OP <> 'INSERT' THEN
    old_visible := OLD.status <> 'DRAFT';
  END IF;
  IF TG_OP <> 'DELETE' THEN
    new_visible := NEW.status <> 'DRAFT';
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF new_visible THEN
      PERFORM record_athlete_change(
        NEW.user_id,
        'plan',
        'plan',
        'plan:' || NEW.id,
        'created',
        NEW.start_date::timestamp AT TIME ZONE 'UTC',
        jsonb_strip_nulls(jsonb_build_object(
          'status', NEW.status::text,
          'date', to_char(NEW.start_date, 'YYYY-MM-DD')
        ))
      );
    END IF;
  ELSIF TG_OP = 'DELETE' THEN
    IF old_visible THEN
      PERFORM record_athlete_change(
        OLD.user_id,
        'plan',
        'plan',
        'plan:' || OLD.id,
        'deleted',
        OLD.start_date::timestamp AT TIME ZONE 'UTC',
        NULL
      );
    END IF;
  ELSIF TG_OP = 'UPDATE' THEN
    IF NOT old_visible AND new_visible THEN
      v_change_type := 'created';
    ELSIF old_visible AND NOT new_visible THEN
      v_change_type := 'withdrawn';
    ELSIF old_visible AND new_visible AND
          (NEW.status, NEW.start_date, NEW.end_date, NEW.title, NEW.planning_mode, NEW.supersedes_plan_id)
          IS DISTINCT FROM
          (OLD.status, OLD.start_date, OLD.end_date, OLD.title, OLD.planning_mode, OLD.supersedes_plan_id) THEN
      IF NEW.status IN ('CANCELLED', 'SUPERSEDED') AND OLD.status IS DISTINCT FROM NEW.status THEN
        v_change_type := 'withdrawn';
      ELSE
        v_change_type := 'updated';
      END IF;
    ELSE
      RETURN NULL;
    END IF;

    PERFORM record_athlete_change(
      NEW.user_id,
      'plan',
      'plan',
      'plan:' || NEW.id,
      v_change_type,
      NEW.start_date::timestamp AT TIME ZONE 'UTC',
      CASE WHEN v_change_type = 'withdrawn' THEN NULL
           ELSE jsonb_strip_nulls(jsonb_build_object(
             'status', NEW.status::text,
             'date', to_char(NEW.start_date, 'YYYY-MM-DD')
           ))
      END
    );
  END IF;

  RETURN NULL;
END;
$$;

CREATE TRIGGER a_athlete_change_plan
  AFTER INSERT OR UPDATE OR DELETE ON "t_plan"
  FOR EACH ROW EXECUTE FUNCTION athlete_change_track_plan();

-- 3b. PlanWorkout (domain: plan)
CREATE FUNCTION athlete_change_track_plan_workout() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  old_visible BOOLEAN := false;
  new_visible BOOLEAN := false;
  v_entity_type TEXT;
  v_change_type TEXT;
BEGIN
  IF TG_OP <> 'INSERT' THEN
    old_visible := OLD.plan_id IS NULL OR EXISTS (
      SELECT 1 FROM "t_plan" WHERE "id" = OLD.plan_id AND "status" IN ('ACTIVE', 'PAUSED', 'SCHEDULED')
    );
  END IF;
  IF TG_OP <> 'DELETE' THEN
    new_visible := NEW.plan_id IS NULL OR EXISTS (
      SELECT 1 FROM "t_plan" WHERE "id" = NEW.plan_id AND "status" IN ('ACTIVE', 'PAUSED', 'SCHEDULED')
    );
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF new_visible THEN
      v_entity_type := CASE WHEN NEW.plan_id IS NULL THEN 'independent' ELSE 'workout' END;
      PERFORM record_athlete_change(
        NEW.user_id,
        'plan',
        v_entity_type,
        v_entity_type || ':' || NEW.id,
        'created',
        NEW.scheduled_date::timestamp AT TIME ZONE 'UTC',
        jsonb_strip_nulls(jsonb_build_object(
          'date', to_char(NEW.scheduled_date, 'YYYY-MM-DD'),
          'sportType', NEW.sport_type::text,
          'status', NEW.status::text,
          'revision', NEW.revision
        ))
      );
    END IF;
  ELSIF TG_OP = 'DELETE' THEN
    IF old_visible THEN
      v_entity_type := CASE WHEN OLD.plan_id IS NULL THEN 'independent' ELSE 'workout' END;
      PERFORM record_athlete_change(
        OLD.user_id,
        'plan',
        v_entity_type,
        v_entity_type || ':' || OLD.id,
        'deleted',
        OLD.scheduled_date::timestamp AT TIME ZONE 'UTC',
        NULL
      );
    END IF;
  ELSIF TG_OP = 'UPDATE' THEN
    v_entity_type := CASE WHEN NEW.plan_id IS NULL THEN 'independent' ELSE 'workout' END;
    IF NOT old_visible AND new_visible THEN
      PERFORM record_athlete_change(
        NEW.user_id,
        'plan',
        v_entity_type,
        v_entity_type || ':' || NEW.id,
        'created',
        NEW.scheduled_date::timestamp AT TIME ZONE 'UTC',
        jsonb_strip_nulls(jsonb_build_object(
          'date', to_char(NEW.scheduled_date, 'YYYY-MM-DD'),
          'sportType', NEW.sport_type::text,
          'status', NEW.status::text,
          'revision', NEW.revision
        ))
      );
    ELSIF old_visible AND NOT new_visible THEN
      PERFORM record_athlete_change(
        OLD.user_id,
        'plan',
        v_entity_type,
        v_entity_type || ':' || OLD.id,
        'deleted',
        OLD.scheduled_date::timestamp AT TIME ZONE 'UTC',
        NULL
      );
    ELSIF old_visible AND new_visible THEN
      IF (NEW.scheduled_date, NEW.session_index, NEW.sport_type, NEW.name, NEW.text, NEW.notes, NEW.status, NEW.planned_duration_seconds, NEW.revision, NEW.completed_at, NEW.skipped_at, NEW.moved_from_workout_id, NEW.pool_length, NEW.pool_length_unit)
         IS DISTINCT FROM
         (OLD.scheduled_date, OLD.session_index, OLD.sport_type, OLD.name, OLD.text, OLD.notes, OLD.status, OLD.planned_duration_seconds, OLD.revision, OLD.completed_at, OLD.skipped_at, OLD.moved_from_workout_id, OLD.pool_length, OLD.pool_length_unit) THEN
        v_change_type := 'updated';
      ELSIF (NEW.estimated_load, NEW.estimated_load_computed_at)
         IS DISTINCT FROM
         (OLD.estimated_load, OLD.estimated_load_computed_at) THEN
        v_change_type := 'recomputed';
      ELSE
        RETURN NULL;
      END IF;

      PERFORM record_athlete_change(
        NEW.user_id,
        'plan',
        v_entity_type,
        v_entity_type || ':' || NEW.id,
        v_change_type,
        NEW.scheduled_date::timestamp AT TIME ZONE 'UTC',
        jsonb_strip_nulls(jsonb_build_object(
          'date', to_char(NEW.scheduled_date, 'YYYY-MM-DD'),
          'sportType', NEW.sport_type::text,
          'status', NEW.status::text,
          'revision', NEW.revision
        ))
      );
    END IF;
  END IF;

  RETURN NULL;
END;
$$;

CREATE TRIGGER a_athlete_change_plan_workout
  AFTER INSERT OR UPDATE OR DELETE ON "t_plan_workout"
  FOR EACH ROW EXECUTE FUNCTION athlete_change_track_plan_workout();

-- 3c. PlanWorkoutActivityLink (domain: plan; never exposes activity IDs to plan-only scopes)
CREATE FUNCTION athlete_change_track_workout_link() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  v_workout_id TEXT;
  v_user_id TEXT;
  v_scheduled_date DATE;
BEGIN
  v_workout_id := CASE WHEN TG_OP = 'DELETE' THEN OLD.plan_workout_id ELSE NEW.plan_workout_id END;
  SELECT "user_id", "scheduled_date" INTO v_user_id, v_scheduled_date
    FROM "t_plan_workout"
    WHERE "id" = v_workout_id;

  IF v_user_id IS NULL THEN
    RETURN NULL;
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF NEW.unlinked_at IS NULL THEN
      PERFORM record_athlete_change(
        v_user_id,
        'plan',
        'workout_link',
        'link:' || NEW.id,
        'created',
        COALESCE(NEW.linked_at AT TIME ZONE 'UTC', v_scheduled_date::timestamp AT TIME ZONE 'UTC'),
        jsonb_strip_nulls(jsonb_build_object(
          'workoutId', NEW.plan_workout_id,
          'date', to_char(v_scheduled_date, 'YYYY-MM-DD')
        ))
      );
    END IF;
  ELSIF TG_OP = 'UPDATE' THEN
    IF OLD.unlinked_at IS NULL AND NEW.unlinked_at IS NOT NULL THEN
      PERFORM record_athlete_change(
        v_user_id,
        'plan',
        'workout_link',
        'link:' || NEW.id,
        'withdrawn',
        COALESCE(NEW.unlinked_at AT TIME ZONE 'UTC', v_scheduled_date::timestamp AT TIME ZONE 'UTC'),
        NULL
      );
    ELSIF OLD.unlinked_at IS NOT NULL AND NEW.unlinked_at IS NULL THEN
      PERFORM record_athlete_change(
        v_user_id,
        'plan',
        'workout_link',
        'link:' || NEW.id,
        'created',
        COALESCE(NEW.linked_at AT TIME ZONE 'UTC', v_scheduled_date::timestamp AT TIME ZONE 'UTC'),
        jsonb_strip_nulls(jsonb_build_object(
          'workoutId', NEW.plan_workout_id,
          'date', to_char(v_scheduled_date, 'YYYY-MM-DD')
        ))
      );
    END IF;
  ELSIF TG_OP = 'DELETE' THEN
    IF OLD.unlinked_at IS NULL THEN
      PERFORM record_athlete_change(
        v_user_id,
        'plan',
        'workout_link',
        'link:' || OLD.id,
        'deleted',
        COALESCE(OLD.linked_at AT TIME ZONE 'UTC', v_scheduled_date::timestamp AT TIME ZONE 'UTC'),
        NULL
      );
    END IF;
  END IF;

  RETURN NULL;
END;
$$;

CREATE TRIGGER a_athlete_change_workout_link
  AFTER INSERT OR UPDATE OR DELETE ON "t_plan_workout_activity_link"
  FOR EACH ROW EXECUTE FUNCTION athlete_change_track_workout_link();

-- 4. Health daily summary (domain: health; daily summary granularity, no raw values copied)
CREATE FUNCTION athlete_change_track_health_daily() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  v_change_type TEXT;
BEGIN
  IF TG_OP = 'INSERT' THEN
    v_change_type := CASE WHEN NEW.value IS NULL THEN 'withdrawn' ELSE 'created' END;
    PERFORM record_athlete_change(
      NEW.user_id,
      'health',
      'health_metric',
      'health:' || to_char(NEW.date, 'YYYY-MM-DD') || ':' || NEW.metric_type::text,
      v_change_type,
      NEW.date::timestamp AT TIME ZONE 'UTC',
      CASE WHEN v_change_type = 'withdrawn' THEN NULL
           ELSE jsonb_strip_nulls(jsonb_build_object(
             'date', to_char(NEW.date, 'YYYY-MM-DD'),
             'metricType', NEW.metric_type::text,
             'provider', NEW.selected_provider::text,
             'semanticVersion', NEW.semantic_version
           ))
      END
    );
  ELSIF TG_OP = 'UPDATE' THEN
    IF (NEW.value, NEW.unit, NEW.selected_provider, NEW.semantic_version, NEW.semantic_hash)
       IS DISTINCT FROM
       (OLD.value, OLD.unit, OLD.selected_provider, OLD.semantic_version, OLD.semantic_hash) THEN
      IF OLD.value IS NOT NULL AND NEW.value IS NULL THEN
        v_change_type := 'withdrawn';
      ELSIF OLD.value IS NULL AND NEW.value IS NOT NULL THEN
        v_change_type := 'created';
      ELSE
        v_change_type := 'updated';
      END IF;
      PERFORM record_athlete_change(
        NEW.user_id,
        'health',
        'health_metric',
        'health:' || to_char(NEW.date, 'YYYY-MM-DD') || ':' || NEW.metric_type::text,
        v_change_type,
        NEW.date::timestamp AT TIME ZONE 'UTC',
        CASE WHEN v_change_type = 'withdrawn' THEN NULL
             ELSE jsonb_strip_nulls(jsonb_build_object(
               'date', to_char(NEW.date, 'YYYY-MM-DD'),
               'metricType', NEW.metric_type::text,
               'provider', NEW.selected_provider::text,
               'semanticVersion', NEW.semantic_version
             ))
        END
      );
    END IF;
  ELSIF TG_OP = 'DELETE' THEN
    PERFORM record_athlete_change(
      OLD.user_id,
      'health',
      'health_metric',
      'health:' || to_char(OLD.date, 'YYYY-MM-DD') || ':' || OLD.metric_type::text,
      'deleted',
      OLD.date::timestamp AT TIME ZONE 'UTC',
      NULL
    );
  END IF;

  RETURN NULL;
END;
$$;

CREATE TRIGGER a_athlete_change_health_daily
  AFTER INSERT OR UPDATE OR DELETE ON "t_user_daily_health_metric"
  FOR EACH ROW EXECUTE FUNCTION athlete_change_track_health_daily();

-- 5a. Athlete memory document (domain: memory; zero markdown/body copied)
CREATE FUNCTION athlete_change_track_memory_document() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  v_change_type TEXT;
BEGIN
  IF TG_OP = 'INSERT' THEN
    v_change_type := CASE WHEN NEW.markdown = '' AND NEW.version > 1 THEN 'withdrawn' ELSE 'created' END;
    PERFORM record_athlete_change(
      NEW.user_id,
      'memory',
      'memory_document',
      'memory:athlete.md',
      v_change_type,
      NEW.updated_at,
      CASE WHEN v_change_type = 'withdrawn' THEN NULL
           ELSE jsonb_build_object('version', NEW.version)
      END
    );
  ELSIF TG_OP = 'UPDATE' THEN
    IF (NEW.version, NEW.markdown, NEW.timing::text)
       IS DISTINCT FROM
       (OLD.version, OLD.markdown, OLD.timing::text) THEN
      v_change_type := CASE WHEN OLD.markdown <> '' AND NEW.markdown = '' THEN 'withdrawn' ELSE 'updated' END;
      PERFORM record_athlete_change(
        NEW.user_id,
        'memory',
        'memory_document',
        'memory:athlete.md',
        v_change_type,
        NEW.updated_at,
        CASE WHEN v_change_type = 'withdrawn' THEN NULL
             ELSE jsonb_build_object('version', NEW.version)
        END
      );
    END IF;
  ELSIF TG_OP = 'DELETE' THEN
    PERFORM record_athlete_change(
      OLD.user_id,
      'memory',
      'memory_document',
      'memory:athlete.md',
      'deleted',
      clock_timestamp(),
      NULL
    );
  END IF;

  RETURN NULL;
END;
$$;

CREATE TRIGGER a_athlete_change_memory_document
  AFTER INSERT OR UPDATE OR DELETE ON "t_athlete_memory_document"
  FOR EACH ROW EXECUTE FUNCTION athlete_change_track_memory_document();

-- 5b. Calendar day marker (domain: memory; zero note copied, delete omits markerType too)
CREATE FUNCTION athlete_change_track_calendar_marker() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    PERFORM record_athlete_change(
      NEW.user_id,
      'memory',
      'marker',
      'marker:' || NEW.id,
      'created',
      NEW.date::timestamp AT TIME ZONE 'UTC',
      jsonb_build_object(
        'date', to_char(NEW.date, 'YYYY-MM-DD'),
        'markerType', NEW.type::text
      )
    );
  ELSIF TG_OP = 'UPDATE' THEN
    IF (NEW.date, NEW.type, NEW.note) IS DISTINCT FROM (OLD.date, OLD.type, OLD.note) THEN
      PERFORM record_athlete_change(
        NEW.user_id,
        'memory',
        'marker',
        'marker:' || NEW.id,
        'updated',
        NEW.date::timestamp AT TIME ZONE 'UTC',
        jsonb_build_object(
          'date', to_char(NEW.date, 'YYYY-MM-DD'),
          'markerType', NEW.type::text
        )
      );
    END IF;
  ELSIF TG_OP = 'DELETE' THEN
    PERFORM record_athlete_change(
      OLD.user_id,
      'memory',
      'marker',
      'marker:' || OLD.id,
      'deleted',
      OLD.date::timestamp AT TIME ZONE 'UTC',
      NULL
    );
  END IF;

  RETURN NULL;
END;
$$;

CREATE TRIGGER a_athlete_change_calendar_marker
  AFTER INSERT OR UPDATE OR DELETE ON "t_calendar_day_marker"
  FOR EACH ROW EXECUTE FUNCTION athlete_change_track_calendar_marker();

-- 6. Competition event (domain: competition; zero title/notes on delete)
CREATE FUNCTION athlete_change_track_competition() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  v_change_type TEXT;
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.deleted_at IS NULL THEN
      PERFORM record_athlete_change(
        NEW.user_id,
        'competition',
        'competition',
        'competition:' || NEW.id,
        'created',
        NEW.start_date::timestamp AT TIME ZONE 'UTC',
        jsonb_strip_nulls(jsonb_build_object(
          'date', to_char(NEW.start_date, 'YYYY-MM-DD'),
          'sportType', NEW.sport_type::text,
          'status', NEW.status::text,
          'version', NEW.version
        ))
      );
    END IF;
  ELSIF TG_OP = 'UPDATE' THEN
    IF OLD.deleted_at IS NULL AND NEW.deleted_at IS NOT NULL THEN
      PERFORM record_athlete_change(
        NEW.user_id,
        'competition',
        'competition',
        'competition:' || NEW.id,
        'deleted',
        OLD.start_date::timestamp AT TIME ZONE 'UTC',
        NULL
      );
    ELSIF OLD.deleted_at IS NOT NULL AND NEW.deleted_at IS NULL THEN
      PERFORM record_athlete_change(
        NEW.user_id,
        'competition',
        'competition',
        'competition:' || NEW.id,
        'created',
        NEW.start_date::timestamp AT TIME ZONE 'UTC',
        jsonb_strip_nulls(jsonb_build_object(
          'date', to_char(NEW.start_date, 'YYYY-MM-DD'),
          'sportType', NEW.sport_type::text,
          'status', NEW.status::text,
          'version', NEW.version
        ))
      );
    ELSIF NEW.deleted_at IS NULL AND
          (NEW.title, NEW.sport_type, NEW.distance_meters, NEW.start_date, NEW.end_date, NEW.importance, NEW.goal_type, NEW.target_time_seconds, NEW.status, NEW.version, NEW.notes, NEW.location)
          IS DISTINCT FROM
          (OLD.title, OLD.sport_type, OLD.distance_meters, OLD.start_date, OLD.end_date, OLD.importance, OLD.goal_type, OLD.target_time_seconds, OLD.status, OLD.version, OLD.notes, OLD.location) THEN
      v_change_type := CASE WHEN NEW.status = 'CANCELLED' AND OLD.status IS DISTINCT FROM NEW.status THEN 'withdrawn' ELSE 'updated' END;
      PERFORM record_athlete_change(
        NEW.user_id,
        'competition',
        'competition',
        'competition:' || NEW.id,
        v_change_type,
        NEW.start_date::timestamp AT TIME ZONE 'UTC',
        CASE WHEN v_change_type = 'withdrawn' THEN NULL
             ELSE jsonb_strip_nulls(jsonb_build_object(
               'date', to_char(NEW.start_date, 'YYYY-MM-DD'),
               'sportType', NEW.sport_type::text,
               'status', NEW.status::text,
               'version', NEW.version
             ))
        END
      );
    END IF;
  ELSIF TG_OP = 'DELETE' THEN
    IF OLD.deleted_at IS NULL THEN
      PERFORM record_athlete_change(
        OLD.user_id,
        'competition',
        'competition',
        'competition:' || OLD.id,
        'deleted',
        OLD.start_date::timestamp AT TIME ZONE 'UTC',
        NULL
      );
    END IF;
  END IF;

  RETURN NULL;
END;
$$;

CREATE TRIGGER a_athlete_change_competition
  AFTER INSERT OR UPDATE OR DELETE ON "t_competition_event"
  FOR EACH ROW EXECUTE FUNCTION athlete_change_track_competition();

-- 7. Delivery receipts / external plan mappings (domain: delivery; requires plan:read + profile:read)
CREATE FUNCTION athlete_change_track_delivery() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  v_change_type TEXT;
BEGIN
  IF TG_OP = 'INSERT' THEN
    PERFORM record_athlete_change(
      NEW.user_id,
      'delivery',
      'delivery',
      'delivery:' || NEW.id,
      'created',
      COALESCE(NEW.scheduled_date::timestamp AT TIME ZONE 'UTC', NEW.last_pushed_at AT TIME ZONE 'UTC', NEW.updated_at AT TIME ZONE 'UTC'),
      jsonb_strip_nulls(jsonb_build_object(
        'provider', NEW.provider::text,
        'workoutId', NEW.plan_workout_id,
        'syncState', NEW.sync_state::text,
        'date', to_char(NEW.scheduled_date, 'YYYY-MM-DD')
      ))
    );
  ELSIF TG_OP = 'UPDATE' THEN
    IF (NEW.sync_state, NEW.plan_workout_id, NEW.scheduled_date, NEW.last_pushed_at, NEW.last_pulled_at, NEW.last_conflict_at, NEW.local_deleted_at, NEW.remote_deleted_at, NEW.last_error_code, NEW.delivery_quality, NEW.retry_count)
       IS DISTINCT FROM
       (OLD.sync_state, OLD.plan_workout_id, OLD.scheduled_date, OLD.last_pushed_at, OLD.last_pulled_at, OLD.last_conflict_at, OLD.local_deleted_at, OLD.remote_deleted_at, OLD.last_error_code, OLD.delivery_quality, OLD.retry_count) THEN
      IF (OLD.remote_deleted_at IS NULL AND NEW.remote_deleted_at IS NOT NULL)
         OR (OLD.local_deleted_at IS NULL AND NEW.local_deleted_at IS NOT NULL) THEN
        v_change_type := 'withdrawn';
      ELSE
        v_change_type := 'updated';
      END IF;
      PERFORM record_athlete_change(
        NEW.user_id,
        'delivery',
        'delivery',
        'delivery:' || NEW.id,
        v_change_type,
        COALESCE(NEW.scheduled_date::timestamp AT TIME ZONE 'UTC', NEW.last_pushed_at AT TIME ZONE 'UTC', NEW.updated_at AT TIME ZONE 'UTC'),
        jsonb_strip_nulls(jsonb_build_object(
          'provider', NEW.provider::text,
          'workoutId', NEW.plan_workout_id,
          'syncState', NEW.sync_state::text,
          'date', to_char(NEW.scheduled_date, 'YYYY-MM-DD')
        ))
      );
    END IF;
  ELSIF TG_OP = 'DELETE' THEN
    PERFORM record_athlete_change(
      OLD.user_id,
      'delivery',
      'delivery',
      'delivery:' || OLD.id,
      'deleted',
      COALESCE(OLD.scheduled_date::timestamp AT TIME ZONE 'UTC', OLD.updated_at AT TIME ZONE 'UTC'),
      NULL
    );
  END IF;

  RETURN NULL;
END;
$$;

CREATE TRIGGER a_athlete_change_delivery
  AFTER INSERT OR UPDATE OR DELETE ON "t_plan_workout_external_mapping"
  FOR EACH ROW EXECUTE FUNCTION athlete_change_track_delivery();
