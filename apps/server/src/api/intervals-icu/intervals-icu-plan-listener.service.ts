import { Injectable, Logger } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { Interval } from '@nestjs/schedule';
import { Prisma } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { PrismaService } from '@/prisma/prisma.service';
import { PLAN_WORKOUTS_CHANGED_EVENT } from '@/api/plan/events/plan.events';
import { IntervalsIcuApiError } from '@/integrations/intervals-icu/intervals-icu.client';
import { IntervalsIcuPlanSyncService } from './intervals-icu-plan-sync.service';

const DEBOUNCE_MS = 1_200;
const LEASE_MS = 60_000;
const POLL_MS = 2_000;
const UNIFIED_WINDOW_DAYS = 7;

type ClaimedRevision = {
  connectionId: string;
  userId: string;
  outboundRevision: bigint;
  token: string;
  retryCount: number;
};

function computeBackoffMs(attempt: number): number {
  const schedule = [60_000, 5 * 60_000, 15 * 60_000, 60 * 60_000];
  return schedule[Math.max(0, Math.min(schedule.length - 1, attempt - 1))];
}

function classifyError(error: unknown): {
  blockedReason: 'AUTH_REVOKED' | 'MISSING_PERMISSION' | null;
  errorCode: string;
  retryAfterMs?: number;
} {
  if (error instanceof IntervalsIcuApiError) {
    if (error.status === 401) {
      return { blockedReason: 'AUTH_REVOKED', errorCode: 'HTTP_401' };
    }
    if (error.status === 403) {
      return { blockedReason: 'MISSING_PERMISSION', errorCode: 'HTTP_403' };
    }
    if (error.status === 429) {
      return {
        blockedReason: null,
        errorCode: 'RATE_LIMITED',
        retryAfterMs: 60_000,
      };
    }
    return { blockedReason: null, errorCode: `HTTP_${error.status}` };
  }
  const msg = error instanceof Error ? error.message : String(error ?? '');
  if (/401|UNAUTHORIZED|AUTH_REVOKED/i.test(msg)) {
    return { blockedReason: 'AUTH_REVOKED', errorCode: 'AUTH_REVOKED' };
  }
  if (/403|FORBIDDEN|MISSING_PERMISSION/i.test(msg)) {
    return {
      blockedReason: 'MISSING_PERMISSION',
      errorCode: 'MISSING_PERMISSION',
    };
  }
  return { blockedReason: null, errorCode: 'TRANSIENT_ERROR' };
}

/**
 * Track 1 near-term outbound sync listener for Intervals.icu.
 * Mirrors GarminTrainingPlanListener:
 * - Joins t_plan_workout_change_revision -> t_external_plan_sync_state -> active export-enabled connections
 * - Zero scans/writes for users without Intervals.icu outbound sync enabled
 * - Shares the unified 7-day upload-only window reconciler with Track 2 daily rolling sync
 */
@Injectable()
export class IntervalsIcuPlanListener {
  private readonly logger = new Logger(IntervalsIcuPlanListener.name);
  private draining = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly planSync: IntervalsIcuPlanSyncService,
  ) {}

  @OnEvent(PLAN_WORKOUTS_CHANGED_EVENT, { suppressErrors: true })
  async handle(event: {
    userId?: string;
    reason?: string;
    calendarAdjustmentVersionId?: string;
  }) {
    if (
      !event.userId ||
      event.reason === 'external_import' ||
      event.reason === 'garmin_schedule_import' ||
      event.reason === 'third_party_plan_import'
    ) {
      return;
    }
    try {
      const [claim] = await this.claim(event.userId);
      if (claim) {
        await this.run(claim);
      }
    } catch (error) {
      this.logger.warn(
        `Intervals.icu near-term sync deferred: ${error instanceof Error ? error.name : 'UnknownError'}`,
      );
    }
  }

  @Interval(POLL_MS)
  async drain() {
    if (this.draining) return;
    this.draining = true;
    try {
      await Promise.allSettled(
        (await this.claim()).map((claim) => this.run(claim)),
      );
    } catch (error) {
      this.logger.warn(
        `Could not claim Intervals.icu near-term sync work: ${error instanceof Error ? error.name : 'UnknownError'}`,
      );
    } finally {
      this.draining = false;
    }
  }

  private claim(userId?: string) {
    const token = randomUUID();
    return this.prisma.$queryRaw<ClaimedRevision[]>`
      WITH due AS (
        SELECT
          state.connection_id,
          revisions.user_id,
          revisions.outbound_revision
        FROM t_plan_workout_change_revision revisions
        INNER JOIN t_external_plan_sync_state state
          ON state.user_id = revisions.user_id
          AND state.provider = 'intervals_icu'::enum_third_party_provider
        INNER JOIN t_external_provider_connection conn
          ON conn.id = state.connection_id
        WHERE conn.status = 'ACTIVE'
          AND COALESCE(conn.credential_ciphertext, '') <> ''
          AND LOWER(COALESCE(conn.metadata->'planSync'->>'exportPlannedWorkouts', 'false')) = 'true'
          AND state.blocked_reason IS NULL
          AND revisions.outbound_revision > state.acknowledged_outbound_revision
          AND (state.next_retry_at IS NULL OR state.next_retry_at <= clock_timestamp())
          AND (state.lease_expires_at IS NULL OR state.lease_expires_at <= clock_timestamp())
          ${
            userId
              ? Prisma.sql`AND revisions.user_id = ${userId}`
              : Prisma.sql`AND revisions.updated_at <= clock_timestamp() - ${DEBOUNCE_MS}::integer * interval '1 millisecond'`
          }
        ORDER BY revisions.updated_at, state.connection_id
        LIMIT 8
        FOR UPDATE OF state SKIP LOCKED
      ), claimed AS (
        UPDATE t_external_plan_sync_state state
        SET lease_token = ${token},
            lease_expires_at = clock_timestamp() + ${LEASE_MS}::integer * interval '1 millisecond',
            updated_at = clock_timestamp()
        FROM due
        WHERE state.connection_id = due.connection_id
          AND (state.lease_expires_at IS NULL OR state.lease_expires_at <= clock_timestamp())
        RETURNING state.connection_id, state.user_id, state.lease_token, state.retry_count
      )
      SELECT
        claimed.connection_id AS "connectionId",
        claimed.user_id AS "userId",
        due.outbound_revision AS "outboundRevision",
        claimed.lease_token AS token,
        claimed.retry_count AS "retryCount"
      FROM claimed
      JOIN due USING (connection_id)
    `;
  }

  private async run(claim: ClaimedRevision) {
    const ownsLease = Prisma.sql`connection_id = ${claim.connectionId} AND lease_token = ${claim.token}
      AND lease_expires_at > clock_timestamp()`;
    const pulse = setInterval(() => {
      void this.prisma.$executeRaw`
        UPDATE t_external_plan_sync_state
        SET lease_expires_at = clock_timestamp() + ${LEASE_MS}::integer * interval '1 millisecond'
        WHERE ${ownsLease}
      `.catch(() =>
        this.logger.warn('Intervals.icu near-term sync lease renewal failed'),
      );
    }, LEASE_MS / 3);
    pulse.unref();

    try {
      const [held] = await this.prisma.$queryRaw<Array<{ held: boolean }>>`
        SELECT EXISTS (SELECT 1 FROM t_external_plan_sync_state WHERE ${ownsLease}) AS held
      `;
      if (!held?.held) {
        throw new Error('Intervals.icu near-term sync lease was lost');
      }

      const result = await this.planSync.syncUploadWindow({
        userId: claim.userId,
        windowDays: UNIFIED_WINDOW_DAYS,
        trigger: 'near_term',
      });

      const exportFailed = Number(result?.export?.failed ?? 0);
      const exportErrors = Array.isArray(result?.export?.errors)
        ? result.export.errors
        : [];
      const hasRetryableFailure =
        exportFailed > 0 &&
        (exportErrors.length === 0 ||
          exportErrors.some(
            (entry) => !String(entry).includes('PAYLOAD_REJECTED'),
          ));

      if (hasRetryableFailure) {
        const attempt = claim.retryCount + 1;
        const delay = computeBackoffMs(attempt);
        const errorSummary =
          exportErrors.slice(0, 3).join('; ').slice(0, 500) || 'PARTIAL_FAILURE';
        await this.prisma.$executeRaw`
          UPDATE t_external_plan_sync_state
          SET next_retry_at = clock_timestamp() + ${delay}::integer * interval '1 millisecond',
              lease_token = NULL,
              lease_expires_at = NULL,
              last_error_code = 'PARTIAL_FAILURE',
              last_error = ${errorSummary},
              last_summary = ${JSON.stringify(result ?? null)}::jsonb,
              retry_count = ${attempt},
              updated_at = clock_timestamp()
          WHERE ${ownsLease}
        `;
        this.logger.warn(
          `Intervals.icu near-term sync had retryable failures (failed=${exportFailed}), scheduling retry attempt=${attempt}`,
        );
        return;
      }

      await this.prisma.$executeRaw`
        UPDATE t_external_plan_sync_state
        SET acknowledged_outbound_revision = GREATEST(acknowledged_outbound_revision, ${claim.outboundRevision}),
            lease_token = NULL,
            lease_expires_at = NULL,
            next_retry_at = NULL,
            retry_count = 0,
            last_error_code = NULL,
            last_error = NULL,
            last_summary = ${JSON.stringify(result ?? null)}::jsonb,
            last_synced_at = clock_timestamp(),
            updated_at = clock_timestamp()
        WHERE ${ownsLease}
      `;
    } catch (error) {
      const classified = classifyError(error);
      const reason =
        error instanceof Error ? error.message.slice(0, 500) : 'UnknownError';
      if (classified.blockedReason) {
        await this.prisma.$executeRaw`
          UPDATE t_external_plan_sync_state
          SET blocked_reason = ${classified.blockedReason},
              last_error_code = ${classified.errorCode},
              last_error = ${reason},
              lease_token = NULL,
              lease_expires_at = NULL,
              next_retry_at = NULL,
              updated_at = clock_timestamp()
          WHERE ${ownsLease}
        `;
        return;
      }
      const attempt = claim.retryCount + 1;
      const delay = classified.retryAfterMs ?? computeBackoffMs(attempt);
      await this.prisma.$executeRaw`
        UPDATE t_external_plan_sync_state
        SET next_retry_at = clock_timestamp() + ${delay}::integer * interval '1 millisecond',
            lease_token = NULL,
            lease_expires_at = NULL,
            last_error_code = ${classified.errorCode},
            last_error = ${reason},
            retry_count = ${attempt},
            updated_at = clock_timestamp()
        WHERE ${ownsLease}
      `;
      this.logger.warn(
        `Intervals.icu near-term sync will retry code=${classified.errorCode} attempt=${attempt}`,
      );
      throw error;
    } finally {
      clearInterval(pulse);
    }
  }
}
