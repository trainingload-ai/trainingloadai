CREATE TABLE "t_plan_calendar_draft" (
 "id" TEXT NOT NULL PRIMARY KEY,
 "user_id" TEXT NOT NULL REFERENCES "t_user"("id") ON DELETE CASCADE ON UPDATE CASCADE,
 "plan_id" TEXT NOT NULL REFERENCES "t_plan"("id") ON DELETE CASCADE ON UPDATE CASCADE,
 "current" BOOLEAN DEFAULT true CHECK ("current" IS NULL OR "current" = true),
 "revision" INTEGER NOT NULL DEFAULT 1,
 "data" JSONB NOT NULL,
 "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 "updated_at" TIMESTAMP(3) NOT NULL
);
CREATE UNIQUE INDEX "t_plan_calendar_draft_user_id_plan_id_current_key" ON "t_plan_calendar_draft"("user_id", "plan_id", "current");
