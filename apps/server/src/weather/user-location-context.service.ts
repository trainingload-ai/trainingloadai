import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
  Optional,
} from '@nestjs/common';
import { Prisma, UserLocationSource } from '@prisma/client';
import { AiDataConsentService } from '@/ai-data-consent/ai-data-consent.service';
import { UserQueryService } from '@/api/user/user-query.service';
import { isValidGpsCoordinate } from '@/importing/cross-source-activity-match.policy';
import { PrismaService } from '@/prisma/prisma.service';
import {
  ACTIVITY_LOCATION_MAX_FUTURE_SKEW_MS,
  USER_LOCATION_TTL_MS,
} from './outdoor-activity-location.policy';

export const USER_LOCATION_PRUNE_AGE_MS = 30 * 86_400_000;
export const USER_LOCATION_PRUNE_INTERVAL_MS = 6 * 3_600_000;
export const CLIENT_LOCATION_MAX_AGE_MS = 30 * 60_000;
export const CLIENT_LOCATION_MAX_FUTURE_SKEW_MS = 2 * 60_000;
export const CLIENT_LOCATION_SAME_GRID_THROTTLE_MS = 15 * 60_000;
export const CLIENT_LOCATION_ACTIVITY_PROTECT_MS = 24 * 3_600_000;
export const USER_LOCATION_MAX_ACCURACY_METERS = 20_000;

export type UserLocationClientUpsertStatus =
  | 'UPDATED'
  | 'THROTTLED'
  | 'IGNORED'
  | 'CONSENT_REQUIRED';

export type UserLocationClientUpsertResult = {
  ok: true;
  status: UserLocationClientUpsertStatus;
  observedAt: string | null;
};

export type UserLocationActivityUpsertResult = {
  updated: boolean;
  reason:
    | 'UPDATED'
    | 'CONSENT_REQUIRED'
    | 'INVALID_COORDINATE'
    | 'OUT_OF_WINDOW'
    | 'ACCOUNT_DELETING'
    | 'ARBITRATION_REJECTED';
  observedAt: string | null;
};

export type ActiveUserLocation = {
  latitude: number;
  longitude: number;
  source: UserLocationSource;
  observedAt: Date;
  capturedAt: string;
  accuracyMeters: number | null;
};

export function toCoordinateE2(value: number): number {
  const rounded = Math.round(value * 100);
  return rounded === 0 ? 0 : rounded;
}

export function fromCoordinateE2(valueE2: number): number {
  return valueE2 / 100;
}

function parseTimestamp(value: Date | string): Date | null {
  const parsed = value instanceof Date ? value : new Date(value);
  return Number.isFinite(parsed.getTime()) ? parsed : null;
}

@Injectable()
export class UserLocationContextService
  implements OnModuleInit, OnModuleDestroy
{
  private readonly logger = new Logger(UserLocationContextService.name);
  private pruneTimer: ReturnType<typeof setInterval> | null = null;
  private destroyed = false;

  constructor(
    private readonly prisma: PrismaService,
    @Optional() private readonly aiDataConsent?: AiDataConsentService,
    @Optional() private readonly users?: UserQueryService,
  ) {}

  onModuleInit() {
    if (this.destroyed || process.env.NODE_ENV === 'test') return;
    this.pruneTimer = setInterval(() => {
      if (this.destroyed) return;
      void this.pruneStaleLocations().catch((error) => {
        this.logger.warn(
          `Failed to prune stale user location rows: ${
            error instanceof Error ? error.message : String(error)
          }`,
        );
      });
    }, USER_LOCATION_PRUNE_INTERVAL_MS);
    this.pruneTimer.unref?.();
  }

  onModuleDestroy() {
    this.destroyed = true;
    if (this.pruneTimer) {
      clearInterval(this.pruneTimer);
      this.pruneTimer = null;
    }
  }

  private async isAiConsentGranted(userId: string): Promise<boolean> {
    if (!this.aiDataConsent) return false;
    return this.aiDataConsent.isGranted(userId);
  }

  private async isUserActive(userId: string): Promise<boolean> {
    if (!this.users) return false;
    const user = await this.users.users().findUnique({
      where: { id: userId },
      select: { accountDeletionRequestedAt: true },
    });
    return Boolean(user && user.accountDeletionRequestedAt === null);
  }

  /**
   * Atomically upsert a coarse-grained client location with 15-minute same-grid
   * throttling and observed_at-based arbitration against ACTIVITY rows.
   * Never emits Today Suggestion regeneration events.
   */
  async upsertFromClient(args: {
    userId: string;
    latitude: number;
    longitude: number;
    capturedAt: Date | string;
    accuracyMeters?: number | null;
    now?: Date;
  }): Promise<UserLocationClientUpsertResult> {
    const now = args.now ?? new Date();
    if (!(await this.isAiConsentGranted(args.userId))) {
      return { ok: true, status: 'CONSENT_REQUIRED', observedAt: null };
    }

    if (!isValidGpsCoordinate(args.latitude, args.longitude)) {
      return { ok: true, status: 'IGNORED', observedAt: null };
    }

    const observedAt = parseTimestamp(args.capturedAt);
    if (!observedAt) {
      return { ok: true, status: 'IGNORED', observedAt: null };
    }
    const observedMs = observedAt.getTime();
    const nowMs = now.getTime();
    if (
      observedMs < nowMs - CLIENT_LOCATION_MAX_AGE_MS ||
      observedMs > nowMs + CLIENT_LOCATION_MAX_FUTURE_SKEW_MS
    ) {
      return { ok: true, status: 'IGNORED', observedAt: null };
    }

    let normalizedAccuracy: number | null = null;
    if (args.accuracyMeters !== undefined && args.accuracyMeters !== null) {
      if (
        typeof args.accuracyMeters !== 'number' ||
        !Number.isFinite(args.accuracyMeters) ||
        args.accuracyMeters < 0 ||
        args.accuracyMeters > USER_LOCATION_MAX_ACCURACY_METERS
      ) {
        return { ok: true, status: 'IGNORED', observedAt: null };
      }
      normalizedAccuracy = Math.round(args.accuracyMeters);
    }

    if (!(await this.isUserActive(args.userId))) {
      return { ok: true, status: 'IGNORED', observedAt: null };
    }

    const latitudeE2 = toCoordinateE2(args.latitude);
    const longitudeE2 = toCoordinateE2(args.longitude);
    if (
      latitudeE2 < -9000 ||
      latitudeE2 > 9000 ||
      longitudeE2 < -18000 ||
      longitudeE2 > 18000
    ) {
      return { ok: true, status: 'IGNORED', observedAt: null };
    }

    const throttleCutoff = new Date(
      nowMs - CLIENT_LOCATION_SAME_GRID_THROTTLE_MS,
    );

    const rows = await this.prisma.$queryRaw<Array<{ observedAt: Date }>>(
      Prisma.sql`
        INSERT INTO "t_user_location_context" (
          "user_id",
          "latitude_e2",
          "longitude_e2",
          "source",
          "observed_at",
          "accuracy_meters",
          "source_activity_id",
          "created_at",
          "updated_at"
        )
        VALUES (
          ${args.userId},
          ${latitudeE2},
          ${longitudeE2},
          'CLIENT'::"enum_user_location_source",
          ${observedAt},
          ${normalizedAccuracy},
          NULL,
          ${now},
          ${now}
        )
        ON CONFLICT ("user_id") DO UPDATE SET
          "latitude_e2" = EXCLUDED."latitude_e2",
          "longitude_e2" = EXCLUDED."longitude_e2",
          "source" = 'CLIENT'::"enum_user_location_source",
          "observed_at" = EXCLUDED."observed_at",
          "accuracy_meters" = EXCLUDED."accuracy_meters",
          "source_activity_id" = NULL,
          "updated_at" = EXCLUDED."updated_at"
        WHERE (
          (
            "t_user_location_context"."source" = 'ACTIVITY'::"enum_user_location_source"
            AND EXCLUDED."observed_at" >= ("t_user_location_context"."observed_at" - INTERVAL '24 hours')
          )
          OR (
            "t_user_location_context"."source" = 'CLIENT'::"enum_user_location_source"
            AND EXCLUDED."observed_at" >= "t_user_location_context"."observed_at"
            AND NOT (
              "t_user_location_context"."latitude_e2" = EXCLUDED."latitude_e2"
              AND "t_user_location_context"."longitude_e2" = EXCLUDED."longitude_e2"
              AND "t_user_location_context"."updated_at" > ${throttleCutoff}
            )
          )
        )
        RETURNING "observed_at" AS "observedAt"
      `,
    );

    if (rows.length > 0 && rows[0]?.observedAt) {
      return {
        ok: true,
        status: 'UPDATED',
        observedAt: new Date(rows[0].observedAt).toISOString(),
      };
    }

    const existing = await this.prisma.userLocationContext.findUnique({
      where: { userId: args.userId },
      select: {
        source: true,
        latitudeE2: true,
        longitudeE2: true,
        observedAt: true,
        updatedAt: true,
      },
    });
    if (!existing) {
      return { ok: true, status: 'IGNORED', observedAt: null };
    }

    const isSameGridThrottled =
      existing.source === UserLocationSource.CLIENT &&
      existing.latitudeE2 === latitudeE2 &&
      existing.longitudeE2 === longitudeE2 &&
      observedMs >= existing.observedAt.getTime() &&
      existing.updatedAt.getTime() > throttleCutoff.getTime();

    return {
      ok: true,
      status: isSameGridThrottled ? 'THROTTLED' : 'IGNORED',
      observedAt: existing.observedAt.toISOString(),
    };
  }

  /**
   * Atomically upsert a coarse-grained location extracted from a verified outdoor
   * GPS activity. Enforces the 7-day TTL window and the 24-hour CLIENT protection
   * window. Never emits Today Suggestion regeneration events.
   */
  async upsertFromActivity(args: {
    userId: string;
    activityId: number;
    latitude: number;
    longitude: number;
    observedAt: Date | string;
    now?: Date;
  }): Promise<UserLocationActivityUpsertResult> {
    const now = args.now ?? new Date();
    if (!(await this.isAiConsentGranted(args.userId))) {
      return {
        updated: false,
        reason: 'CONSENT_REQUIRED',
        observedAt: null,
      };
    }

    if (!isValidGpsCoordinate(args.latitude, args.longitude)) {
      return {
        updated: false,
        reason: 'INVALID_COORDINATE',
        observedAt: null,
      };
    }

    const observedAt = parseTimestamp(args.observedAt);
    if (!observedAt) {
      return { updated: false, reason: 'OUT_OF_WINDOW', observedAt: null };
    }
    const observedMs = observedAt.getTime();
    const nowMs = now.getTime();
    if (
      observedMs < nowMs - USER_LOCATION_TTL_MS ||
      observedMs > nowMs + ACTIVITY_LOCATION_MAX_FUTURE_SKEW_MS
    ) {
      return { updated: false, reason: 'OUT_OF_WINDOW', observedAt: null };
    }

    if (!(await this.isUserActive(args.userId))) {
      return { updated: false, reason: 'ACCOUNT_DELETING', observedAt: null };
    }

    const latitudeE2 = toCoordinateE2(args.latitude);
    const longitudeE2 = toCoordinateE2(args.longitude);
    const clientProtectionCutoff = new Date(
      nowMs - CLIENT_LOCATION_ACTIVITY_PROTECT_MS,
    );

    const rows = await this.prisma.$queryRaw<Array<{ observedAt: Date }>>(
      Prisma.sql`
        INSERT INTO "t_user_location_context" (
          "user_id",
          "latitude_e2",
          "longitude_e2",
          "source",
          "observed_at",
          "accuracy_meters",
          "source_activity_id",
          "created_at",
          "updated_at"
        )
        VALUES (
          ${args.userId},
          ${latitudeE2},
          ${longitudeE2},
          'ACTIVITY'::"enum_user_location_source",
          ${observedAt},
          NULL,
          ${args.activityId},
          ${now},
          ${now}
        )
        ON CONFLICT ("user_id") DO UPDATE SET
          "latitude_e2" = EXCLUDED."latitude_e2",
          "longitude_e2" = EXCLUDED."longitude_e2",
          "source" = 'ACTIVITY'::"enum_user_location_source",
          "observed_at" = EXCLUDED."observed_at",
          "accuracy_meters" = NULL,
          "source_activity_id" = EXCLUDED."source_activity_id",
          "updated_at" = EXCLUDED."updated_at"
        WHERE (
          (
            "t_user_location_context"."source" = 'ACTIVITY'::"enum_user_location_source"
            AND EXCLUDED."observed_at" > "t_user_location_context"."observed_at"
          )
          OR (
            "t_user_location_context"."source" = 'CLIENT'::"enum_user_location_source"
            AND (
              "t_user_location_context"."observed_at" < ${clientProtectionCutoff}
              OR EXCLUDED."observed_at" > "t_user_location_context"."observed_at"
            )
          )
        )
        RETURNING "observed_at" AS "observedAt"
      `,
    );

    if (rows.length > 0 && rows[0]?.observedAt) {
      return {
        updated: true,
        reason: 'UPDATED',
        observedAt: new Date(rows[0].observedAt).toISOString(),
      };
    }

    return {
      updated: false,
      reason: 'ARBITRATION_REJECTED',
      observedAt: null,
    };
  }

  /**
   * Read the user's active coarse-grained location if AI consent is granted and
   * the stored coordinate is within the strict 7-day TTL window.
   */
  async getActiveLocation(
    userId: string,
    now: Date = new Date(),
  ): Promise<ActiveUserLocation | null> {
    if (!(await this.isAiConsentGranted(userId))) {
      return null;
    }

    const row = await this.prisma.userLocationContext.findUnique({
      where: { userId },
      select: {
        latitudeE2: true,
        longitudeE2: true,
        source: true,
        observedAt: true,
        accuracyMeters: true,
      },
    });
    if (!row) return null;

    const observedMs = row.observedAt.getTime();
    const nowMs = now.getTime();
    if (
      !Number.isFinite(observedMs) ||
      observedMs < nowMs - USER_LOCATION_TTL_MS ||
      observedMs > nowMs + ACTIVITY_LOCATION_MAX_FUTURE_SKEW_MS
    ) {
      return null;
    }

    const latitude = fromCoordinateE2(row.latitudeE2);
    const longitude = fromCoordinateE2(row.longitudeE2);
    if (!isValidGpsCoordinate(latitude, longitude)) {
      return null;
    }

    return {
      latitude,
      longitude,
      source: row.source,
      observedAt: row.observedAt,
      capturedAt: row.observedAt.toISOString(),
      accuracyMeters: row.accuracyMeters,
    };
  }

  async deleteForUser(userId: string): Promise<number> {
    const result = await this.prisma.userLocationContext.deleteMany({
      where: { userId },
    });
    return result.count;
  }

  async pruneStaleLocations(now: Date = new Date()): Promise<number> {
    const cutoff = new Date(now.getTime() - USER_LOCATION_PRUNE_AGE_MS);
    const result = await this.prisma.userLocationContext.deleteMany({
      where: {
        observedAt: {
          lt: cutoff,
        },
      },
    });
    if (result.count > 0) {
      this.logger.log(
        `Pruned ${result.count} stale user location context row(s) older than 30 days`,
      );
    }
    return result.count;
  }
}
