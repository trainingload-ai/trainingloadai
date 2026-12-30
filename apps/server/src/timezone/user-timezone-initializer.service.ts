import { Injectable } from '@nestjs/common';
import { BodyMetricType, ChangeSource, Prisma } from '@prisma/client';

import { PrismaService } from '@/prisma/prisma.service';
import { acquireHashtextAdvisoryXactLock } from '@/prisma/hashtext-advisory-lock';
import { UserQueryService } from '@/api/user/user-query.service';
import { ActivityReadService } from '@/api/activity/activity-read.service';
import { readyActivityWhere } from '@/utils/activity-ready-where';

import { normalizeIanaTimezone } from './athlete-timezone';
import { classifyActivityEnvironment } from '@/activity/indoor-virtual-activity.policy';
export { normalizeIanaTimezone } from './athlete-timezone';

export type TimezoneInitializationSource =
  | 'EXISTING'
  | 'ACTIVITY_COORDINATES'
  | 'CLIENT'
  | 'NONE';

export type TimezoneInitializationResult = {
  timezone: string | null;
  initialized: boolean;
  source: TimezoneInitializationSource;
};

@Injectable()
export class UserTimezoneInitializerService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly users: UserQueryService,
    private readonly activityRead: ActivityReadService,
  ) {}

  async initializeFromAvailableSignals(
    userId: string,
    clientTimezone?: string | null,
  ): Promise<TimezoneInitializationResult> {
    const current = await this.currentOrEmpty(userId);
    if (current.timezone) return current;

    const coordinateActivity = await this.activityRead.findFirst({
      where: readyActivityWhere({
        userId,
        timezone: { not: null },
        startLat: { not: null },
        startLng: { not: null },
      }),
      orderBy: [{ startTime: 'desc' }, { createdAt: 'desc' }],
      select: {
        id: true,
        timezone: true,
        sportType: true,
        sportDefinitionCode: true,
        subSport: true,
        activityName: true,
        startLat: true,
        startLng: true,
        activitySources: {
          select: {
            metadata: true,
            fileName: true,
          },
        },
      },
    });
    const candidateEnvironment = coordinateActivity
      ? classifyActivityEnvironment({
          sportType: coordinateActivity.sportType
            ? String(coordinateActivity.sportType)
            : null,
          sportDefinitionCode: coordinateActivity.sportDefinitionCode ?? null,
          subSport: coordinateActivity.subSport ?? null,
          activityName: coordinateActivity.activityName ?? null,
          startLat:
            coordinateActivity.startLat != null
              ? Number(coordinateActivity.startLat)
              : null,
          startLng:
            coordinateActivity.startLng != null
              ? Number(coordinateActivity.startLng)
              : null,
          activitySources: coordinateActivity.activitySources,
        })
      : null;
    const activityTimezone = candidateEnvironment?.isIndoorOrVirtual
      ? null
      : normalizeIanaTimezone(coordinateActivity?.timezone);
    const normalizedClientTimezone = normalizeIanaTimezone(clientTimezone);

    if (activityTimezone) {
      return this.initializeIfAbsent(userId, activityTimezone, {
        source: 'ACTIVITY_COORDINATES',
        activityId: coordinateActivity?.id ?? null,
      });
    }
    if (normalizedClientTimezone) {
      return this.initializeIfAbsent(userId, normalizedClientTimezone, {
        source: 'CLIENT',
      });
    }
    return this.currentOrEmpty(userId);
  }

  async initializeFromCoordinateActivity(
    userId: string,
    activity: {
      id: number;
      timezone?: string | null;
      startLat?: unknown;
      startLng?: unknown;
      sportType?: string | null;
      sportDefinitionCode?: string | null;
      subSport?: number | null;
      activityName?: string | null;
      metadata?: unknown;
      fileName?: string | null;
      activitySources?: ReadonlyArray<{
        metadata?: unknown;
        fileName?: string | null;
      }>;
    },
  ): Promise<TimezoneInitializationResult> {
    const timezone = normalizeIanaTimezone(activity.timezone);
    if (
      !timezone ||
      activity.startLat === null ||
      activity.startLat === undefined ||
      activity.startLng === null ||
      activity.startLng === undefined
    ) {
      return this.currentOrEmpty(userId);
    }
    const env = classifyActivityEnvironment({
      sportType: activity.sportType ? String(activity.sportType) : null,
      sportDefinitionCode: activity.sportDefinitionCode ?? null,
      subSport: activity.subSport ?? null,
      activityName: activity.activityName ?? null,
      startLat: Number(activity.startLat),
      startLng: Number(activity.startLng),
      fileName: activity.fileName ?? null,
      metadata: activity.metadata,
      activitySources: activity.activitySources,
    });
    if (env.isIndoorOrVirtual) {
      return this.currentOrEmpty(userId);
    }
    return this.initializeIfAbsent(userId, timezone, {
      source: 'ACTIVITY_COORDINATES',
      activityId: activity.id,
    });
  }

  private async currentOrEmpty(
    userId: string,
  ): Promise<TimezoneInitializationResult> {
    const current = await this.users.bodyMetrics().findFirst({
      where: { userId, type: BodyMetricType.TIMEZONE },
      orderBy: [{ effectiveDate: 'desc' }, { createdAt: 'desc' }],
      select: { value: true },
    });
    const timezone = normalizeIanaTimezone(current?.value);
    return {
      timezone,
      initialized: false,
      source: timezone ? 'EXISTING' : 'NONE',
    };
  }

  private async initializeIfAbsent(
    userId: string,
    timezone: string,
    origin:
      | { source: 'ACTIVITY_COORDINATES'; activityId: number | null }
      | { source: 'CLIENT' },
  ): Promise<TimezoneInitializationResult> {
    for (let attempt = 0; attempt < 3; attempt += 1) {
      try {
        return await this.prisma.$transaction(
          async (tx) => {
            await acquireHashtextAdvisoryXactLock(
              tx,
              `user-timezone:${userId}`,
            );
            const current = await this.users.bodyMetrics(tx).findFirst({
              where: { userId, type: BodyMetricType.TIMEZONE },
              orderBy: [{ effectiveDate: 'desc' }, { createdAt: 'desc' }],
              select: { value: true },
            });
            const existingTimezone = normalizeIanaTimezone(current?.value);
            if (existingTimezone) {
              return {
                timezone: existingTimezone,
                initialized: false,
                source: 'EXISTING' as const,
              };
            }

            await this.users.bodyMetrics(tx).create({
              data: {
                userId,
                type: BodyMetricType.TIMEZONE,
                value: timezone,
                effectiveDate: new Date(),
                changeSource: ChangeSource.SYSTEM_CALCULATED,
                originPayload: {
                  initializationSource: origin.source,
                  ...('activityId' in origin
                    ? { activityId: origin.activityId }
                    : {}),
                } as Prisma.InputJsonValue,
              },
            });
            return {
              timezone,
              initialized: true,
              source: origin.source,
            };
          },
          { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted },
        );
      } catch (error) {
        if (
          (error as { code?: string } | null)?.code !== 'P2034' ||
          attempt === 2
        ) {
          throw error;
        }
      }
    }
    return this.currentOrEmpty(userId);
  }
}
