import { BadRequestException, Injectable, Optional } from '@nestjs/common';
import { BodyMetricType } from '@prisma/client';
import { createHash } from 'node:crypto';
import { UserQueryService } from '../../user/user-query.service';
import {
  activityCalendarYmdInZone,
  normalizePlanLinkTimeZone,
} from '../plan-link-calendar.util';
import {
  PlanDeliveryReadService,
  type PlanDeliverySnapshot,
} from './plan-delivery-read.service';
import { PlanExternalSyncService } from './plan-external-sync.service';

export const DELIVERY_WINDOW_SCHEMA_VERSION = 1 as const;
export const DEFAULT_DELIVERY_WINDOW_DAYS = 7;
export const MIN_DELIVERY_WINDOW_DAYS = 1;
export const MAX_DELIVERY_WINDOW_DAYS = 14;

export type DeliveryWindowUnitSystem = 'metric' | 'imperial';

export type PlanDeliveryWindowWorkout = {
  planWorkoutId: string;
  planId: string | null;
  scheduledDate: string;
  sessionIndex: number;
  revision: number;
  checksum: string;
  snapshot: PlanDeliverySnapshot;
};

export type PlanDeliveryWindowResponse = {
  schemaVersion: typeof DELIVERY_WINDOW_SCHEMA_VERSION;
  windowHash: string;
  timezone: string;
  unitSystem: DeliveryWindowUnitSystem;
  windowStart: string;
  windowEnd: string;
  workouts: PlanDeliveryWindowWorkout[];
};

export function parseDeliveryWindowDays(raw?: string | number | null): number {
  if (raw == null || raw === '') return DEFAULT_DELIVERY_WINDOW_DAYS;
  const parsed =
    typeof raw === 'number'
      ? raw
      : /^\d+$/.test(raw.trim())
        ? Number.parseInt(raw.trim(), 10)
        : Number.NaN;
  if (
    !Number.isInteger(parsed) ||
    parsed < MIN_DELIVERY_WINDOW_DAYS ||
    parsed > MAX_DELIVERY_WINDOW_DAYS
  ) {
    throw new BadRequestException(
      `days must be an integer between ${MIN_DELIVERY_WINDOW_DAYS} and ${MAX_DELIVERY_WINDOW_DAYS}`,
    );
  }
  return parsed;
}

export function formatDeliveryWindowEtag(windowHash: string): string {
  return `"${windowHash}"`;
}

export function matchesIfNoneMatch(
  headerValue: string | undefined,
  etag: string,
): boolean {
  if (!headerValue) return false;
  const normalizedTarget = stripEtagDecorators(etag);
  return headerValue
    .split(',')
    .map((candidate) => candidate.trim())
    .some((candidate) => {
      if (!candidate) return false;
      if (candidate === '*') return true;
      return stripEtagDecorators(candidate) === normalizedTarget;
    });
}

function stripEtagDecorators(value: string): string {
  const withoutWeak = value.startsWith('W/') ? value.slice(2).trim() : value;
  return withoutWeak.replace(/^"+|"+$/g, '');
}

function addCalendarDaysUtc(ymd: string, deltaDays: number): string {
  const [year, month, day] = ymd.split('-').map((part) => Number.parseInt(part, 10));
  const date = new Date(Date.UTC(year, month - 1, day + deltaDays));
  return date.toISOString().slice(0, 10);
}

@Injectable()
export class PlanDeliveryWindowService {
  constructor(
    private readonly planSync: PlanExternalSyncService,
    private readonly deliveryRead: PlanDeliveryReadService,
    @Optional() private readonly userQuery?: UserQueryService,
  ) {}

  async getWindow(
    userId: string,
    options?: { days?: number; now?: Date },
  ): Promise<PlanDeliveryWindowResponse> {
    const days = parseDeliveryWindowDays(options?.days);
    const now = options?.now ?? new Date();
    const { timezone, unitSystem } = await this.resolveUserPreferences(userId);
    const windowStart =
      activityCalendarYmdInZone(now, timezone) ?? now.toISOString().slice(0, 10);
    const windowEnd = addCalendarDaysUtc(windowStart, days - 1);

    const start = new Date(`${windowStart}T00:00:00.000Z`);
    const end = new Date(`${windowEnd}T23:59:59.999Z`);
    const candidates = await this.planSync.findExportWindowWorkouts({
      userId,
      start,
      end,
    });

    const workouts: PlanDeliveryWindowWorkout[] = [];
    for (const candidate of candidates) {
      const snapshot = await this.deliveryRead.snapshot(userId, candidate.id);
      if (!snapshot) continue;
      const scheduledDate =
        snapshot.scheduledDate ??
        (candidate.scheduledDate instanceof Date
          ? candidate.scheduledDate.toISOString().slice(0, 10)
          : String(candidate.scheduledDate ?? '').slice(0, 10));
      if (!scheduledDate) continue;
      workouts.push({
        planWorkoutId: candidate.id,
        planId: candidate.planId ?? null,
        scheduledDate,
        sessionIndex:
          typeof candidate.sessionIndex === 'number' &&
          Number.isFinite(candidate.sessionIndex) &&
          candidate.sessionIndex > 0
            ? Math.trunc(candidate.sessionIndex)
            : 1,
        revision: snapshot.revision,
        checksum: snapshot.checksum,
        snapshot,
      });
    }

    // Preserve deterministic ordering across dates and multi-session days.
    workouts.sort(
      (left, right) =>
        left.scheduledDate.localeCompare(right.scheduledDate) ||
        left.sessionIndex - right.sessionIndex ||
        left.planWorkoutId.localeCompare(right.planWorkoutId),
    );

    const hashPayload = {
      schemaVersion: DELIVERY_WINDOW_SCHEMA_VERSION,
      timezone,
      unitSystem,
      windowStart,
      windowEnd,
      workouts: workouts.map((workout) => ({
        planWorkoutId: workout.planWorkoutId,
        planId: workout.planId,
        scheduledDate: workout.scheduledDate,
        sessionIndex: workout.sessionIndex,
        revision: workout.revision,
        checksum: workout.checksum,
      })),
    };
    const windowHash = `sha256:${createHash('sha256').update(JSON.stringify(hashPayload)).digest('hex')}`;

    return {
      schemaVersion: DELIVERY_WINDOW_SCHEMA_VERSION,
      windowHash,
      timezone,
      unitSystem,
      windowStart,
      windowEnd,
      workouts,
    };
  }

  private async resolveUserPreferences(userId: string): Promise<{
    timezone: string;
    unitSystem: DeliveryWindowUnitSystem;
  }> {
    if (!this.userQuery) {
      return { timezone: 'UTC', unitSystem: 'metric' };
    }
    const [timezoneRow, unitSetting] = await Promise.all([
      this.userQuery
        .bodyMetrics()
        .findFirst({
          where: { userId, type: BodyMetricType.TIMEZONE },
          orderBy: [{ effectiveDate: 'desc' }, { createdAt: 'desc' }],
          select: { value: true },
        })
        .catch(() => null),
      this.userQuery
        .settings()
        .findUnique({
          where: { userId_category: { userId, category: 'UNIT_SYSTEM' } },
          select: { value: true },
        })
        .catch(() => null),
    ]);
    const timezone = normalizePlanLinkTimeZone(timezoneRow?.value);
    const unitSystem: DeliveryWindowUnitSystem =
      String(unitSetting?.value ?? '')
        .trim()
        .toLowerCase() === 'imperial'
        ? 'imperial'
        : 'metric';
    return { timezone, unitSystem };
  }
}
