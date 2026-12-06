UPDATE "t_sport_definition"
SET "family" = 'STRENGTH',
    "is_default_for_family" = TRUE,
    "updated_at" = CURRENT_TIMESTAMP
WHERE "code" = 'STRENGTH_TRAINING';

UPDATE "t_activity"
SET "sport_type" = 'STRENGTH'
WHERE "sport_definition_code" = 'STRENGTH_TRAINING'
  AND "sport_type" = 'UNKNOWN';

UPDATE "t_plan_workout"
SET "sport_type" = 'STRENGTH'
WHERE ("sport_definition_code" = 'STRENGTH_TRAINING' OR "structure_kind" = 'STRENGTH')
  AND "sport_type" = 'UNKNOWN';
