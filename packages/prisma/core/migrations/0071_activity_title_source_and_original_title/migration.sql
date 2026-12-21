-- Add structured activity title provenance (`title_source`) and raw upstream
-- title preservation (`original_title`) as nullable additive columns on
-- `t_activity`. Fully backward compatible with existing rows and older clients.

DO $$
BEGIN
  CREATE TYPE "enum_activity_title_source" AS ENUM (
    'AUTO',
    'PROVIDER_DEFAULT',
    'PROVIDER_CUSTOM',
    'USER_CUSTOM'
  );
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

ALTER TABLE "t_activity"
  ADD COLUMN IF NOT EXISTS "title_source" "enum_activity_title_source",
  ADD COLUMN IF NOT EXISTS "original_title" TEXT;
