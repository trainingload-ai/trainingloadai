-- Add unread tracking columns (`opened_generation_token`, `opened_at`) on
-- `t_today_suggestion_engagement_state` and additive trigger provenance column
-- (`trigger_reason`) on `t_ai_today_suggestion`.
-- Fully backward compatible with existing rows and older clients.

ALTER TABLE "t_today_suggestion_engagement_state"
  ADD COLUMN IF NOT EXISTS "opened_generation_token" TEXT,
  ADD COLUMN IF NOT EXISTS "opened_at" TIMESTAMPTZ(3);

ALTER TABLE "t_ai_today_suggestion"
  ADD COLUMN IF NOT EXISTS "trigger_reason" TEXT;
