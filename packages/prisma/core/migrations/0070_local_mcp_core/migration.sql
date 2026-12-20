-- CreateEnum
CREATE TYPE "enum_workout_delivery_mode" AS ENUM ('LOCAL', 'ONLY');

-- CreateTable
CREATE TABLE "t_agent_capability_rate_window" (
    "key" TEXT NOT NULL,
    "count" INTEGER NOT NULL,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "t_agent_capability_rate_window_pkey" PRIMARY KEY ("key")
);

-- CreateTable
CREATE TABLE "t_mcp_write_receipt" (
    "user_id" TEXT NOT NULL,
    "tool_name" TEXT NOT NULL,
    "key_hash" CHAR(64) NOT NULL,
    "payload_hash" CHAR(64) NOT NULL,
    "receipt" JSONB,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "t_mcp_write_receipt_pkey" PRIMARY KEY ("user_id","tool_name","key_hash")
);

-- CreateTable
CREATE TABLE "t_agent_capability_seat" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "tool_name" TEXT NOT NULL,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "t_agent_capability_seat_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "t_mcp_access_token" (
    "mcp_extended_catalog" BOOLEAN NOT NULL DEFAULT false,
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "token_prefix" TEXT NOT NULL,
    "token_hash" CHAR(64) NOT NULL,
    "scopes" TEXT[],
    "expires_at" TIMESTAMPTZ(3),
    "last_used_at" TIMESTAMPTZ(3),
    "revoked_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "t_mcp_access_token_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "t_workout_delivery_policy" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "workout_id" TEXT NOT NULL,
    "workout_revision" INTEGER NOT NULL,
    "mode" "enum_workout_delivery_mode" NOT NULL,
    "allowed_targets" JSONB NOT NULL DEFAULT '[]',
    "explicit_withdraw_targets" JSONB NOT NULL DEFAULT '[]',
    "suppressed_targets" JSONB NOT NULL DEFAULT '[]',
    "loss_summary_digest" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "t_workout_delivery_policy_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "t_mcp_memory_change" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "client_id" TEXT NOT NULL,
    "auth_method" TEXT NOT NULL,
    "credential_version" TEXT NOT NULL,
    "token_id" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "source_name" TEXT NOT NULL,
    "key_hash" TEXT NOT NULL,
    "payload_hash" TEXT NOT NULL,
    "review_hash" TEXT NOT NULL,
    "base_version" INTEGER NOT NULL,
    "operation" TEXT NOT NULL,
    "edit" JSONB,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "decided_at" TIMESTAMPTZ(3),
    "saved_version" INTEGER,
    "receipt_id" TEXT,

    CONSTRAINT "t_mcp_memory_change_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "t_mcp_calendar_change" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "client_id" TEXT NOT NULL,
    "auth_method" TEXT NOT NULL,
    "credential_version" TEXT NOT NULL,
    "token_id" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "source_name" TEXT NOT NULL,
    "key_hash" TEXT NOT NULL,
    "payload_hash" TEXT NOT NULL,
    "review_hash" TEXT NOT NULL,
    "preview_digest" TEXT NOT NULL,
    "timezone" TEXT NOT NULL,
    "today" TEXT NOT NULL,
    "delivery_mode" TEXT NOT NULL,
    "edit_count" INTEGER NOT NULL,
    "payload" JSONB,
    "summary" JSONB,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "decided_at" TIMESTAMPTZ(3),
    "receipt_id" TEXT,
    "receipt" JSONB,

    CONSTRAINT "t_mcp_calendar_change_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "t_mcp_delivery_change" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "client_id" TEXT NOT NULL,
    "auth_method" TEXT NOT NULL,
    "credential_version" TEXT NOT NULL,
    "token_id" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "source_name" TEXT NOT NULL,
    "key_hash" TEXT NOT NULL,
    "payload_hash" TEXT NOT NULL,
    "review_hash" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "workout_count" INTEGER NOT NULL,
    "target_count" INTEGER NOT NULL,
    "payload" JSONB,
    "summary" JSONB,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "decided_at" TIMESTAMPTZ(3),
    "receipt_id" TEXT,
    "receipt" JSONB,

    CONSTRAINT "t_mcp_delivery_change_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "t_workout_delivery_intent" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "change_id" TEXT NOT NULL,
    "change_kind" TEXT NOT NULL DEFAULT 'calendar',
    "receipt_id" TEXT NOT NULL,
    "client_id" TEXT,
    "auth_method" TEXT,
    "credential_version" TEXT,
    "token_id" TEXT,
    "workout_id" TEXT NOT NULL,
    "workout_revision" INTEGER NOT NULL,
    "connection_id" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "external_athlete_id" TEXT,
    "auth_epoch" TEXT,
    "action" TEXT NOT NULL DEFAULT 'SEND',
    "operation_key" TEXT NOT NULL,
    "loss_summary_digest" TEXT,
    "accept_degraded" BOOLEAN NOT NULL DEFAULT false,
    "confirmed_losses" JSONB,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "claim_token" TEXT,
    "claim_expires_at" TIMESTAMPTZ(3),
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "next_attempt_at" TIMESTAMPTZ(3),
    "provider_delivery_id" TEXT,
    "external_id" TEXT,
    "error_code" TEXT,
    "error_category" TEXT,
    "error_message" TEXT,
    "retryable" BOOLEAN NOT NULL DEFAULT false,
    "retry_after_seconds" INTEGER,
    "reconciled_at" TIMESTAMPTZ(3),
    "completed_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "t_workout_delivery_intent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "t_agent_capability_rate_window_expires_at_idx" ON "t_agent_capability_rate_window"("expires_at");

-- CreateIndex
CREATE INDEX "t_agent_capability_seat_expires_at_idx" ON "t_agent_capability_seat"("expires_at");

-- CreateIndex
CREATE UNIQUE INDEX "t_mcp_access_token_token_hash_key" ON "t_mcp_access_token"("token_hash");

-- CreateIndex
CREATE INDEX "t_mcp_access_token_user_id_revoked_at_created_at_idx" ON "t_mcp_access_token"("user_id", "revoked_at", "created_at");

-- CreateIndex
CREATE INDEX "t_mcp_access_token_expires_at_idx" ON "t_mcp_access_token"("expires_at");

-- CreateIndex
CREATE INDEX "t_workout_delivery_policy_user_id_updated_at_idx" ON "t_workout_delivery_policy"("user_id", "updated_at");

-- CreateIndex
CREATE UNIQUE INDEX "t_workout_delivery_policy_user_id_workout_id_key" ON "t_workout_delivery_policy"("user_id", "workout_id");

-- CreateIndex
CREATE UNIQUE INDEX "t_mcp_memory_change_receipt_id_key" ON "t_mcp_memory_change"("receipt_id");

-- CreateIndex
CREATE INDEX "t_mcp_memory_change_user_id_created_at_idx" ON "t_mcp_memory_change"("user_id", "created_at");

-- CreateIndex
CREATE INDEX "t_mcp_memory_change_status_expires_at_idx" ON "t_mcp_memory_change"("status", "expires_at");

-- CreateIndex
CREATE UNIQUE INDEX "mcp_memory_request_key" ON "t_mcp_memory_change"("user_id", "client_id", "credential_version", "key_hash");

-- CreateIndex
CREATE UNIQUE INDEX "t_mcp_calendar_change_receipt_id_key" ON "t_mcp_calendar_change"("receipt_id");

-- CreateIndex
CREATE INDEX "t_mcp_calendar_change_user_id_created_at_idx" ON "t_mcp_calendar_change"("user_id", "created_at");

-- CreateIndex
CREATE INDEX "t_mcp_calendar_change_status_expires_at_idx" ON "t_mcp_calendar_change"("status", "expires_at");

-- CreateIndex
CREATE UNIQUE INDEX "mcp_calendar_request_key" ON "t_mcp_calendar_change"("user_id", "client_id", "credential_version", "key_hash");

-- CreateIndex
CREATE UNIQUE INDEX "t_mcp_delivery_change_receipt_id_key" ON "t_mcp_delivery_change"("receipt_id");

-- CreateIndex
CREATE INDEX "t_mcp_delivery_change_user_id_created_at_idx" ON "t_mcp_delivery_change"("user_id", "created_at");

-- CreateIndex
CREATE INDEX "t_mcp_delivery_change_status_expires_at_idx" ON "t_mcp_delivery_change"("status", "expires_at");

-- CreateIndex
CREATE UNIQUE INDEX "mcp_delivery_request_key" ON "t_mcp_delivery_change"("user_id", "client_id", "credential_version", "key_hash");

-- CreateIndex
CREATE UNIQUE INDEX "t_workout_delivery_intent_operation_key_key" ON "t_workout_delivery_intent"("operation_key");

-- CreateIndex
CREATE INDEX "t_workout_delivery_intent_user_id_change_id_idx" ON "t_workout_delivery_intent"("user_id", "change_id");

-- CreateIndex
CREATE INDEX "t_workout_delivery_intent_user_id_workout_id_status_idx" ON "t_workout_delivery_intent"("user_id", "workout_id", "status");

-- CreateIndex
CREATE INDEX "t_workout_delivery_intent_user_id_connection_id_status_idx" ON "t_workout_delivery_intent"("user_id", "connection_id", "status");

-- CreateIndex
CREATE INDEX "t_workout_delivery_intent_user_id_provider_status_idx" ON "t_workout_delivery_intent"("user_id", "provider", "status");

-- CreateIndex
CREATE INDEX "t_workout_delivery_intent_status_next_attempt_at_claim_expi_idx" ON "t_workout_delivery_intent"("status", "next_attempt_at", "claim_expires_at");

-- AddForeignKey
ALTER TABLE "t_mcp_write_receipt" ADD CONSTRAINT "t_mcp_write_receipt_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "t_user"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "t_mcp_access_token" ADD CONSTRAINT "t_mcp_access_token_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "t_user"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "t_workout_delivery_policy" ADD CONSTRAINT "t_workout_delivery_policy_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "t_user"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "t_mcp_memory_change" ADD CONSTRAINT "t_mcp_memory_change_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "t_user"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "t_mcp_calendar_change" ADD CONSTRAINT "t_mcp_calendar_change_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "t_user"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "t_mcp_delivery_change" ADD CONSTRAINT "t_mcp_delivery_change_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "t_user"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "t_workout_delivery_intent" ADD CONSTRAINT "t_workout_delivery_intent_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "t_user"("id") ON DELETE CASCADE ON UPDATE CASCADE;
