import { hasFrozenFitnessMetrics } from '@/analyze/resolved-fitness-context';
import { effectiveTimezoneQuery } from '@/api/user/effective-timezone-query';
import {
  BadRequestException,
  HttpException,
  Injectable,
  Logger,
} from '@nestjs/common';
import { $Enums, Activity, Prisma } from '@prisma/client';
import { I18nContext, I18nService } from 'nestjs-i18n';
import { PlanQueryService } from '@/api/plan/application/plan-query.service';
import {
  resolveActivityCalendarDayStr,
  scheduledDateFromCalendar,
} from '@/api/plan/plan-link-calendar.util';
import {
  ACTIVITY_TEMPORAL_CLASSIFICATION_SELECT,
  formatActivityTemporalFactsFromRow,
  resolveActivityEffectiveTimezoneFromRow,
  type ActivityTemporalRow,
} from '@/timezone/activity-temporal.util';
import {
  buildAiSportTypePrismaFilter,
  extractProviderSportTypeFromSources,
  resolveEffectiveAiSportType,
} from '@/api/ai/core/ai-activity-sport.util';
import { UserQueryService } from '@/api/user/user-query.service';
import { BusinessException } from '@/filters/business-exception/business.exception';
import { BUSINESS_ERROR_CODE } from '@/filters/business-exception/business-exception.error.codes';
import { PrismaService } from '@/prisma/prisma.service';
import { readyActivityWhere } from '@/utils/activity-ready-where';
import {
  resolveActivityDeviceAndRecordingSource,
  type ActivityRecordingSource,
} from '@/utils/activity-recording-source';
import { ActivityMapDerivationService } from './activity-map-derivation.service';
import { ActivityMapThumbJobService } from './activity-map-thumb-job.service';
import {
  FROZEN_LOAD_SELECT,
  frozenSnapshotLoad,
  resolveActivityLoads,
  LoadReadoutService,
  type ActualLoadReadout,
} from './load-readout.service';
import { ActivityWeatherService } from '@/weather/activity-weather.service';
import {
  ExternalActivityMirrorService,
  type ExternalActivityMirrorDto,
  type ExternalActivityTimelineCursor,
} from '@/importing/external-activity-mirror.service';
import { UserAnalysisConfigService } from '@/api/user/user-analysis-config.service';
import { resolveEffectiveActivityVo2Max } from '@/analyze/vo2max/vo2max-source';
import type { ActivityStrengthFusionSummary } from '@shared/strength-activity';

export interface ActivityFilters {
  sportType?: string;
  sportDefinitionCodes?: readonly string[];
  startDate?: Date;
  endDate?: Date;
  thirdPartyProvider?: string;
  search?: string;
  minDuration?: number;
  maxDuration?: number;
  minDistance?: number;
  maxDistance?: number;
  calendarTimeZone?: string;
  calendarStartDate?: string;
  calendarEndDate?: string;
}

export interface ActivityOrderOptions {
  orderBy?: string;
  orderDirection?: 'asc' | 'desc';
}

function isSportType(value: string): value is $Enums.SportType {
  return (Object.values($Enums.SportType) as string[]).includes(value);
}

function isThirdPartyProvider(
  value: string,
): value is $Enums.ThirdPartyProvider {
  return (Object.values($Enums.ThirdPartyProvider) as string[]).includes(value);
}

export const MAX_AI_LOAD_SORT_CANDIDATES = 2_000;
export const MAX_UNPAGINATED_ACTIVITY_LIST_ROWS = 2_000;
export const MAX_AI_SEARCH_SCAN_BATCHES = 50;
export const MAX_AI_ZONE_SUMMARY_ACTIVITIES = 2_000;

export class ActivityLoadSortLimitError extends BadRequestException {
  constructor() {
    super(
      `Load sorting supports at most ${MAX_AI_LOAD_SORT_CANDIDATES} activities; narrow the date range or filters.`,
    );
  }
}

const ACTIVITY_LIST_SELECT = {
  id: true,
  startTime: true,
  timezone: true,
  activityName: true,
  titleSource: true,
  originalTitle: true,
  sportType: true,
  sportDefinitionCode: true,
  subSport: true,
  startLat: true,
  startLng: true,
  endTime: true,
  elapsedTime: true,
  distance: true,
  enhancedAscent: true,
  ascent: true,
  enhancedDescent: true,
  descent: true,
  effectiveDistance: true,
  avgSpeed: true,
  maxSpeed: true,
  avgHeartRate: true,
  maxHeartRate: true,
  minHeartRate: true,
  avgPower: true,
  maxPower: true,
  minPower: true,
  avgCadence: true,
  maxCadence: true,
  calories: true,
  fatCalories: true,
  cycles: true,
  work: true,
  strokes: true,
  sessionRpe: true,
  avgAerobicEfficiency: true,
  pwHr: true,
  paHr: true,
  avgGAP: true,
  NGP: true,
  eftp: true,
  ecp: true,
  ewPrime: true,
  epmax: true,
  description: true,
  thirdPartyProvider: true,
  hashId: true,
  createdAt: true,
  status: true,
  processingStatus: true,
  processingUpdatedAt: true,
  readyAt: true,
  fitnessMetricsSnapshot: { select: FROZEN_LOAD_SELECT },
  vo2max: {
    select: {
      vo2maxVdotByRace: true,
      vo2maxVdotByHr: true,
      vo2maxVdotByFactor: true,
    },
  },
  planWorkoutLinks: {
    where: { unlinkedAt: null },
    take: 1,
    orderBy: { linkedAt: 'desc' as const },
    select: {
      source: true,
      planWorkout: {
        select: { id: true, name: true, sportType: true, planId: true },
      },
    },
  },
  thirdPartyMappings: {
    where: { isActive: true },
    orderBy: [
      { isPrimary: 'desc' as const },
      { lastSyncedAt: 'desc' as const },
    ],
    select: {
      id: true,
      isPrimary: true,
      syncDirection: true,
      lastSyncedAt: true,
      thirdPartyActivity: {
        select: { provider: true, externalId: true },
      },
    },
  },
  activitySources: {
    where: { isActive: true },
    orderBy: [{ isPrimary: 'desc' as const }, { createdAt: 'asc' as const }],
    select: {
      id: true,
      sourceKind: true,
      provider: true,
      externalId: true,
      isPrimary: true,
      metadata: true,
    },
  },
} satisfies Prisma.ActivitySelect;

type ActivityListDbRow = Prisma.ActivityGetPayload<{
  select: typeof ACTIVITY_LIST_SELECT;
}>;

type ActivityTimelineCursorPayload = {
  v: 1;
  startTime: string | null;
  kind: 'activity' | 'external_activity_mirror';
  id: string;
};

type ActivityTimelineCandidate =
  | {
      kind: 'activity';
      id: string;
      startTime: Date | null;
      activity: ActivityListDbRow;
    }
  | {
      kind: 'external_activity_mirror';
      id: string;
      startTime: Date | null;
      mirror: ExternalActivityMirrorDto;
    };

function timelineKindRank(kind: ActivityTimelineCandidate['kind']): number {
  return kind === 'activity' ? 0 : 1;
}

/** 与数据库查询一致：时间倒序、同一时刻正式活动在前、同类 ID 倒序。 */
function compareTimelineCandidates(
  left: ActivityTimelineCandidate,
  right: ActivityTimelineCandidate,
): number {
  const leftTime = left.startTime?.getTime() ?? Number.NEGATIVE_INFINITY;
  const rightTime = right.startTime?.getTime() ?? Number.NEGATIVE_INFINITY;
  if (leftTime !== rightTime) return rightTime - leftTime;
  const kindOrder = timelineKindRank(left.kind) - timelineKindRank(right.kind);
  if (kindOrder !== 0) return kindOrder;
  if (left.kind === 'activity' && right.kind === 'activity') {
    return Number(right.id) - Number(left.id);
  }
  return right.id.localeCompare(left.id);
}

function encodeTimelineCursor(candidate: ActivityTimelineCandidate): string {
  const payload: ActivityTimelineCursorPayload = {
    v: 1,
    startTime: candidate.startTime?.toISOString() ?? null,
    kind: candidate.kind,
    id: candidate.id,
  };
  return Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
}

function decodeTimelineCursor(
  value?: string,
): ExternalActivityTimelineCursor | null {
  if (!value) return null;
  try {
    const parsed = JSON.parse(
      Buffer.from(value, 'base64url').toString('utf8'),
    ) as Partial<ActivityTimelineCursorPayload>;
    if (
      parsed.v !== 1 ||
      (parsed.kind !== 'activity' &&
        parsed.kind !== 'external_activity_mirror') ||
      typeof parsed.id !== 'string' ||
      !parsed.id
    ) {
      throw new Error('invalid cursor shape');
    }
    if (parsed.kind === 'activity') {
      const id = Number(parsed.id);
      if (!Number.isSafeInteger(id) || id <= 0) {
        throw new Error('invalid activity cursor id');
      }
    }
    const startTime = parsed.startTime ? new Date(parsed.startTime) : null;
    if (startTime && Number.isNaN(startTime.getTime())) {
      throw new Error('invalid cursor time');
    }
    return { startTime, kind: parsed.kind, id: parsed.id };
  } catch {
    throw new BadRequestException('Invalid activity timeline cursor');
  }
}

const ACTIVITY_FOR_AI_INCLUDE = {
  laps: true,
  activityZones: true,
  trimp: true,
  epoc: true,
  vo2max: true,
  coggan: true,
  bikeScore: true,
  fitnessMetricsSnapshot: true,
  metricDistributions: {
    where: { metric: 'CADENCE' },
    select: {
      metric: true,
      unit: true,
      average: true,
      activeAverage: true,
      max: true,
    },
  },
  planWorkoutLinks: ACTIVITY_LIST_SELECT.planWorkoutLinks,
  activitySources: {
    where: { isActive: true },
    orderBy: [
      { isPrimary: 'desc' as const },
      { lastImportedAt: 'desc' as const },
    ],
    take: 2,
    select: {
      isPrimary: true,
      sourceKind: true,
      provider: true,
      metadata: true,
    },
  },
} satisfies Prisma.ActivityInclude;

const ACTIVITY_METRIC_BASE_SELECT = {
  id: true,
  userId: true,
  sportType: true,
  startTime: true,
} satisfies Prisma.ActivitySelect;

const ACTIVITY_AI_SUMMARY_SELECT = {
  ...ACTIVITY_METRIC_BASE_SELECT,
  ...ACTIVITY_TEMPORAL_CLASSIFICATION_SELECT,
  hashId: true,
  titleSource: true,
  timerTime: true,
  elapsedTime: true,
  distance: true,
  ascent: true,
  avgHeartRate: true,
  avgPower: true,
  pwHr: true,
  paHr: true,
  trimp: { select: { trimp100: true } },
  coggan: {
    select: {
      bikeStress: true,
      isopower: true,
      intensityFactor: true,
      efficiencyFactor: true,
    },
  },
  vo2max: ACTIVITY_LIST_SELECT.vo2max,
  fitnessMetricsSnapshot: {
    select: {
      ...FROZEN_LOAD_SELECT,
      resolvedVo2maxValue: true,
      resolvedVo2maxSource: true,
      ftpValue: true,
    },
  },
} satisfies Prisma.ActivitySelect;

type ActivityAiSummaryRow = Prisma.ActivityGetPayload<{
  select: typeof ACTIVITY_AI_SUMMARY_SELECT;
}>;

const ACTIVITY_DETAIL_INCLUDE = {
  laps: true,
  activityPeakMetrics: {
    orderBy: [
      { type: 'asc' as const },
      { scaleType: 'asc' as const },
      { scaleValue: 'asc' as const },
    ],
  },
  activityPerformanceTTs: {
    orderBy: [
      { targetScaleType: 'asc' as const },
      { targetScaleValue: 'asc' as const },
    ],
  },
  planWorkoutLinks: {
    where: { unlinkedAt: null },
    take: 1,
    orderBy: { linkedAt: 'desc' as const },
    select: {
      source: true,
      planWorkout: {
        select: { id: true, name: true, sportType: true, planId: true },
      },
    },
  },
  activitySources: {
    where: { isActive: true },
    orderBy: [{ isPrimary: 'desc' as const }, { createdAt: 'asc' as const }],
    select: {
      id: true,
      sourceKind: true,
      provider: true,
      externalId: true,
      isPrimary: true,
      metadata: true,
    },
  },
  strengthFusions: {
    where: { status: 'ACTIVE' as const },
    take: 1,
    orderBy: { fusedAt: 'desc' as const },
    select: {
      id: true,
      physiologySourceUid: true,
      strengthSourceUid: true,
      matchEvidence: true,
    },
  },
} satisfies Prisma.ActivityInclude;

type ActivityForAi = Prisma.ActivityGetPayload<{
  include: typeof ACTIVITY_FOR_AI_INCLUDE;
}> &
  ActualLoadReadout;

@Injectable()
export class ActivityQueryService {
  private readonly logger = new Logger(ActivityQueryService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly users: UserQueryService,
    private readonly i18n: I18nService,
    private readonly planQuery: PlanQueryService,
    private readonly loadReadout: LoadReadoutService,
    private readonly thumbJobs: ActivityMapThumbJobService,
    private readonly mapDerivation: ActivityMapDerivationService,
    private readonly activityWeather: ActivityWeatherService,
    private readonly externalActivityMirrors: ExternalActivityMirrorService,
    private readonly analysisConfigs: UserAnalysisConfigService,
  ) {}

  private async resolveAiVo2max<T extends ActivityAiSummaryRow>(
    userId: string,
    rows: T[],
  ) {
    let latest: Date | undefined;
    for (const row of rows) {
      if (!row.vo2max || hasFrozenFitnessMetrics(row.fitnessMetricsSnapshot)) {
        continue;
      }
      const start = row.startTime ?? new Date(0);
      if (!latest || start > latest) latest = start;
    }
    const versions = latest
      ? await this.analysisConfigs.listVersions(userId, latest)
      : [];
    return rows.map((row) => {
      const snapshot = row.fitnessMetricsSnapshot;
      if (hasFrozenFitnessMetrics(snapshot)) {
        return {
          ...row,
          aiVo2max:
            snapshot?.resolvedVo2maxValue == null
              ? null
              : Number(snapshot.resolvedVo2maxValue),
          aiVo2maxSource: snapshot?.resolvedVo2maxSource ?? null,
        };
      }
      if (!row.vo2max) return { ...row, aiVo2max: null, aiVo2maxSource: null };
      const config = this.analysisConfigs.resolveFromVersions(
        versions,
        row.startTime,
      );
      const resolved = resolveEffectiveActivityVo2Max(
        row.vo2max,
        config?.defaultVdotSource,
        config?.vo2maxCorrectionFactor,
      );
      return {
        ...row,
        aiVo2max: resolved?.value ?? null,
        aiVo2maxSource: resolved?.source ?? null,
      };
    });
  }

  private toPlanDateYmd(value: Date | null | undefined): string | null {
    if (!value) return null;
    const date = value instanceof Date ? value : new Date(value);
    return Number.isNaN(date.getTime())
      ? null
      : date.toISOString().slice(0, 10);
  }

  private findActivityListTimezone(userId: string) {
    return this.users.bodyMetrics().findFirst(effectiveTimezoneQuery(userId));
  }

  async getActivityCards(userId: string, hashIds: string[]) {
    this.assertUserId(userId);
    if (!hashIds.length) return [];
    const [activities, activePlanRow, userTzMetric] = await Promise.all([
      this.prisma.activity.findMany({
        where: readyActivityWhere({ userId, hashId: { in: hashIds } }),
        select: ACTIVITY_LIST_SELECT,
      }),
      this.planQuery.findActiveDateRange(userId),
      this.findActivityListTimezone(userId),
    ]);
    return this.mapActivityListRows({
      activities,
      userId,
      activePlanRow,
      userTzFallback: userTzMetric?.value ?? null,
      readOnly: true,
    });
  }

  private buildActivityWhere(
    userId: string,
    filters: ActivityFilters,
  ): Prisma.ActivityWhereInput {
    const where: Prisma.ActivityWhereInput = readyActivityWhere({ userId });

    if (filters.sportType && isSportType(filters.sportType)) {
      where.sportType = filters.sportType;
    }
    if (filters.sportDefinitionCodes?.length) {
      where.sportDefinitionCode = { in: [...filters.sportDefinitionCodes] };
    }
    if (filters.startDate || filters.endDate) {
      where.startTime = {};
      if (filters.startDate) where.startTime.gte = filters.startDate;
      if (filters.endDate) where.startTime.lte = filters.endDate;
    }

    if (filters.thirdPartyProvider === 'manual') {
      this.appendAnd(where, {
        OR: [
          {
            activitySources: {
              some: {
                sourceKind: $Enums.ImportSourceKind.FILE,
                isActive: true,
              },
            },
          },
          {
            thirdPartyProvider: null,
            activitySources: {
              none: {
                isActive: true,
              },
            },
          },
        ],
      });
    } else if (
      filters.thirdPartyProvider &&
      isThirdPartyProvider(filters.thirdPartyProvider)
    ) {
      const provider = filters.thirdPartyProvider;
      this.appendAnd(where, {
        OR: [
          { thirdPartyProvider: provider },
          {
            thirdPartyMappings: {
              some: {
                isActive: true,
                thirdPartyActivity: { provider },
              },
            },
          },
          { activitySources: { some: { provider, isActive: true } } },
        ],
      });
    }

    if (filters.search) {
      where.OR = [
        { activityName: { contains: filters.search, mode: 'insensitive' } },
        { description: { contains: filters.search, mode: 'insensitive' } },
      ];
    }
    if (filters.minDuration || filters.maxDuration) {
      where.elapsedTime = {};
      if (filters.minDuration) where.elapsedTime.gte = filters.minDuration;
      if (filters.maxDuration) where.elapsedTime.lte = filters.maxDuration;
    }
    if (filters.minDistance || filters.maxDistance) {
      where.distance = {};
      if (filters.minDistance) where.distance.gte = filters.minDistance;
      if (filters.maxDistance) where.distance.lte = filters.maxDistance;
    }

    return where;
  }

  private canIncludeMirrors(filters: ActivityFilters): boolean {
    return (
      !filters.sportType &&
      !filters.sportDefinitionCodes?.length &&
      !filters.minDuration &&
      !filters.maxDuration &&
      !filters.minDistance &&
      !filters.maxDistance
    );
  }

  private activityTimelineCursorWhere(
    cursor: ExternalActivityTimelineCursor | null,
  ): Prisma.ActivityWhereInput | null {
    if (!cursor) return null;
    if (cursor.startTime) {
      return {
        OR: [
          { startTime: { lt: cursor.startTime } },
          ...(cursor.kind === 'activity'
            ? [
                {
                  startTime: { equals: cursor.startTime },
                  id: { lt: Number(cursor.id) },
                },
              ]
            : []),
          { startTime: null },
        ],
      };
    }
    if (cursor.kind === 'activity') {
      return { startTime: null, id: { lt: Number(cursor.id) } };
    }
    // 同一 null 时间下，正式活动排在影子之前；游标已经落到影子后便无需再读正式活动。
    return { id: { lt: 0 } };
  }

  /**
   * 活动列表专用的统一时间线接口。
   *
   * Activity 与影子仍从各自的数据源读取，只在查询层组成带 kind 的只读 feed。
   * 排序与 keyset cursor 都由服务端负责，apps/client/mobile 只按 kind 渲染。
   */
  async getActivityTimeline(args: {
    userId: string;
    filters?: ActivityFilters;
    cursor?: string;
    limit: number;
    readOnly?: boolean;
  }) {
    this.assertUserId(args.userId);
    const filters = args.filters ?? {};
    const cursor = decodeTimelineCursor(args.cursor);
    const where = this.buildActivityWhere(args.userId, filters);
    const cursorWhere = this.activityTimelineCursorWhere(cursor);
    if (cursorWhere) this.appendAnd(where, cursorWhere);
    const countWhere = this.buildActivityWhere(args.userId, filters);
    const includeMirrors = this.canIncludeMirrors(filters);

    const [
      totalActivities,
      activityRows,
      activePlanRow,
      userTzMetric,
      mirrorCandidates,
    ] = await Promise.all([
      this.prisma.activity.count({ where: countWhere }),
      this.prisma.activity.findMany({
        where,
        orderBy: [
          { startTime: { sort: 'desc', nulls: 'last' } },
          { id: 'desc' },
        ],
        select: ACTIVITY_LIST_SELECT,
        take: args.limit + 1,
      }),
      this.planQuery.findActiveDateRange(args.userId),
      this.findActivityListTimezone(args.userId),
      includeMirrors
        ? this.externalActivityMirrors.listTimelineCandidates({
            userId: args.userId,
            take: args.limit + 1,
            cursor,
            search: filters.search,
            provider: filters.thirdPartyProvider,
            startDate: filters.startDate,
            endDate: filters.endDate,
          })
        : Promise.resolve([]),
    ]);

    const candidates: ActivityTimelineCandidate[] = [
      ...activityRows.map((activity) => ({
        kind: 'activity' as const,
        id: String(activity.id),
        startTime: activity.startTime,
        activity,
      })),
      ...mirrorCandidates.map((candidate) => ({
        kind: 'external_activity_mirror' as const,
        id: candidate.mirror.id,
        startTime: candidate.sortTime,
        mirror: candidate.mirror,
      })),
    ].sort(compareTimelineCandidates);
    const pageCandidates = candidates.slice(0, args.limit);
    const selectedActivities = pageCandidates.flatMap((candidate) =>
      candidate.kind === 'activity' ? [candidate.activity] : [],
    );
    const mappedActivities = await this.mapActivityListRows({
      activities: selectedActivities,
      userId: args.userId,
      activePlanRow,
      userTzFallback: userTzMetric?.value ?? null,
      readOnly: args.readOnly,
    });
    const activityById = new Map(
      mappedActivities.map((activity) => [activity.id, activity]),
    );
    const items: Array<
      | {
          kind: 'activity';
          activity: (typeof mappedActivities)[number];
        }
      | {
          kind: 'external_activity_mirror';
          mirror: ExternalActivityMirrorDto;
        }
    > = [];
    for (const candidate of pageCandidates) {
      if (candidate.kind === 'external_activity_mirror') {
        items.push({
          kind: 'external_activity_mirror',
          mirror: candidate.mirror,
        });
        continue;
      }
      const activity = activityById.get(candidate.activity.id);
      if (activity) items.push({ kind: 'activity', activity });
    }
    const hasMore = candidates.length > args.limit;
    const lastCandidate = pageCandidates[pageCandidates.length - 1];

    return {
      items,
      nextCursor:
        hasMore && lastCandidate ? encodeTimelineCursor(lastCandidate) : null,
      totalActivities,
    };
  }

  private async mapActivityListRows(args: {
    activities: ActivityListDbRow[];
    userId: string;
    activePlanRow: { startDate: Date | null; endDate: Date | null } | null;
    userTzFallback: string | null;
    readOnly?: boolean;
  }) {
    if (!args.activities.length) return [];
    const activeStart = this.toPlanDateYmd(args.activePlanRow?.startDate);
    const activeEnd = this.toPlanDateYmd(args.activePlanRow?.endDate);
    const visibleIds = new Set<number>();
    const pendingDays = new Map<number, string>();
    const activityIds: number[] = [];
    for (const activity of args.activities) {
      activityIds.push(activity.id);
      if (activity.planWorkoutLinks?.length) {
        visibleIds.add(activity.id);
        continue;
      }
      if (!activity.startTime) continue;
      const effectiveTimezone = resolveActivityEffectiveTimezoneFromRow(
        activity,
        args.userTzFallback,
      );
      const day = resolveActivityCalendarDayStr(
        activity.startTime,
        effectiveTimezone,
        null,
        args.userTzFallback,
      );
      if (!day) continue;
      if (activeStart && activeEnd && day >= activeStart && day <= activeEnd) {
        visibleIds.add(activity.id);
      } else {
        pendingDays.set(activity.id, day);
      }
    }

    const dates = [...new Set(pendingDays.values())];
    const [independent, thumbUrlMap, loads] = await Promise.all([
      dates.length
        ? this.planQuery.findLinkCandidatesForDates(args.userId, dates)
        : [],
      this.thumbJobs.getSucceededThumbUrlVariantMap(activityIds),
      resolveActivityLoads(args.activities, this.loadReadout),
    ]);
    const sportsByDay = new Map<string, Set<string>>();
    for (const workout of independent) {
      const day = this.toPlanDateYmd(workout.scheduledDate);
      if (!day) continue;
      const sports = sportsByDay.get(day) ?? new Set<string>();
      sports.add(workout.sportType);
      sportsByDay.set(day, sports);
    }
    const canLink = (activity: ActivityListDbRow) => {
      if (visibleIds.has(activity.id)) return true;
      const day = pendingDays.get(activity.id);
      const sports = day ? sportsByDay.get(day) : undefined;
      if (!sports) return false;
      return (
        !activity.sportType ||
        activity.sportType === 'UNKNOWN' ||
        sports.has(activity.sportType) ||
        sports.has('UNKNOWN')
      );
    };
    const filteredActivities = args.activities.map((activity) => {
      const { deviceName, recordingSource } =
        resolveActivityDeviceAndRecordingSource(activity);
      const activitySources = (activity.activitySources ?? []).map(
        ({ metadata: _metadata, ...source }) => source,
      );
      return {
        id: activity.id,
        activityName: activity.activityName,
        titleSource: activity.titleSource ?? null,
        originalTitle: activity.originalTitle ?? null,
        sportType: activity.sportType,
        sportDefinitionCode: activity.sportDefinitionCode ?? null,
        subSportType: activity.sportDefinitionCode ?? null,
        fitSubSport: activity.subSport ?? null,
        subSport: activity.subSport ?? null,
        startTime: activity.startTime,
        endTime: activity.endTime,
        timezone: resolveActivityEffectiveTimezoneFromRow(
          activity,
          args.userTzFallback,
        ),
        duration: activity.elapsedTime,
        elapsedTime: activity.elapsedTime,
        distance: activity.distance,
        ascent: activity.enhancedAscent ?? activity.ascent ?? null,
        descent: activity.enhancedDescent ?? activity.descent ?? null,
        effectiveDistance: activity.effectiveDistance ?? null,
        averageSpeed: activity.avgSpeed ?? null,
        maxSpeed: activity.maxSpeed ?? null,
        avgHeartRate: activity.avgHeartRate ?? null,
        maxHeartRate: activity.maxHeartRate ?? null,
        minHeartRate: activity.minHeartRate ?? null,
        avgPower: activity.avgPower ?? null,
        maxPower: activity.maxPower ?? null,
        minPower: activity.minPower ?? null,
        avgCadence: activity.avgCadence ?? null,
        maxCadence: activity.maxCadence ?? null,
        calories: activity.calories ?? null,
        fatCalories: activity.fatCalories ?? null,
        cycles: activity.cycles ?? null,
        work: activity.work ?? null,
        strokes: activity.strokes ?? null,
        sessionRpe: activity.sessionRpe ?? null,
        avgAerobicEfficiency: activity.avgAerobicEfficiency ?? null,
        pwHr: activity.pwHr ?? null,
        paHr: activity.paHr ?? null,
        avgGAP: activity.avgGAP ?? null,
        NGP: activity.NGP ?? null,
        eftp: activity.eftp ?? null,
        ecp: activity.ecp ?? null,
        ewPrime: activity.ewPrime ?? null,
        epmax: activity.epmax ?? null,
        load: loads.get(activity.id)?.actualLoad ?? null,
        description: activity.description,
        thirdPartyProvider: activity.thirdPartyProvider,
        deviceName,
        recordingSource,
        activitySources,
        thirdPartyMappings:
          activity.thirdPartyMappings?.map((mapping) => ({
            id: mapping.id,
            provider: mapping.thirdPartyActivity?.provider ?? null,
            externalId: mapping.thirdPartyActivity?.externalId ?? null,
            syncDirection: mapping.syncDirection ?? null,
            isPrimary: Boolean(mapping.isPrimary),
            lastSyncedAt: mapping.lastSyncedAt ?? null,
          })) ?? [],
        hashId: activity.hashId,
        createdAt: activity.createdAt,
        status: activity.status,
        processingStatus: activity.processingStatus,
        processingUpdatedAt: activity.processingUpdatedAt,
        readyAt: activity.readyAt,
        vo2maxVdotByRace: activity.vo2max?.vo2maxVdotByRace ?? null,
        vo2maxVdotByHr: activity.vo2max?.vo2maxVdotByHr ?? null,
        vo2maxVdotByFactor: activity.vo2max?.vo2maxVdotByFactor ?? null,
        mapThumbnailUrl: thumbUrlMap.get(activity.id)?.lightUrl ?? null,
        mapThumbnailDarkUrl:
          thumbUrlMap.get(activity.id)?.darkUrl ??
          thumbUrlMap.get(activity.id)?.lightUrl ??
          null,
        linkedPlanWorkout: (() => {
          const link = activity.planWorkoutLinks?.[0];
          const workout = link?.planWorkout;
          return link && workout
            ? {
                planId: workout.planId,
                workoutId: workout.id,
                name: workout.name,
                sportType: workout.sportType,
                source: link.source,
              }
            : null;
        })(),
        planLinkUiVisible: canLink(activity),
        planLinkActiveStartDate: activeStart,
        planLinkActiveEndDate: activeEnd,
      };
    });

    const missingThumbIds = args.readOnly
      ? []
      : filteredActivities
          .filter((activity) => {
            const urls = thumbUrlMap.get(activity.id);
            return !urls?.lightUrl || !urls?.darkUrl;
          })
          .map((activity) => activity.id);
    if (missingThumbIds.length > 0) {
      void this.mapDerivation
        .ensureThumbsBestEffort(missingThumbIds, args.userId)
        .catch((error) => {
          this.logger.warn(
            `[活动地图缩略图] 列表兜底入队失败 userId=${args.userId}: ${
              error instanceof Error ? error.message : String(error)
            }`,
          );
        });
    }

    return filteredActivities;
  }

  async getActivities(
    userId: string,
    filters: ActivityFilters = {},
    orderOptions: ActivityOrderOptions = {},
    page?: number,
    perPage?: number,
    options: { readOnly?: boolean } = {},
  ) {
    this.assertUserId(userId);
    try {
      const paginated =
        typeof page === 'number' &&
        typeof perPage === 'number' &&
        page > 0 &&
        perPage > 0;
      const filterByActivityLocalDay = Boolean(
        filters.calendarTimeZone &&
        filters.calendarStartDate &&
        filters.calendarEndDate,
      );
      const skip =
        paginated && !filterByActivityLocalDay
          ? (page - 1) * perPage
          : undefined;
      const take =
        paginated && !filterByActivityLocalDay
          ? perPage
          : MAX_UNPAGINATED_ACTIVITY_LIST_ROWS;
      const where = this.buildActivityWhere(userId, filters);

      const { orderBy = 'startTime', orderDirection = 'desc' } = orderOptions;
      const orderField = this.resolveOrderField(orderBy);
      const orderByArg: Prisma.ActivityOrderByWithRelationInput[] = [
        { [orderField]: orderDirection },
        { id: orderDirection },
      ];
      // 是否包含外部活动镜像
      const includeMirrors = this.canIncludeMirrors(filters);
      const [
        total,
        rawActivities,
        activePlanRow,
        userTzMetric,
        externalActivityMirrors,
      ] = await Promise.all([
        // 正式活动与影子分别查询：total 和 activities 永远只来自 t_activity。
        paginated && !filterByActivityLocalDay
          ? this.prisma.activity.count({ where })
          : null,
        this.prisma.activity.findMany({
          where,
          orderBy: orderByArg,
          select: ACTIVITY_LIST_SELECT,
          skip,
          take,
        }),
        this.planQuery.findActiveDateRange(userId),
        this.findActivityListTimezone(userId),
        includeMirrors
          ? // 影子是并列的只读时间线投影，不能混入 Activity DTO 或活动统计。
            this.externalActivityMirrors.listForUser({
              userId,
              page,
              search: filters.search,
              provider: filters.thirdPartyProvider,
              startDate: filters.startDate,
              endDate: filters.endDate,
            })
          : Promise.resolve([]),
      ]);

      const userTzFallback = userTzMetric?.value ?? null;
      const effectiveFallbackTz =
        userTzFallback ?? filters.calendarTimeZone ?? null;
      const localDayMatchedActivities = filterByActivityLocalDay
        ? rawActivities.filter((row) => {
            if (!row.startTime) return false;
            const effectiveTimezone = resolveActivityEffectiveTimezoneFromRow(
              row,
              effectiveFallbackTz,
            );
            const day = resolveActivityCalendarDayStr(
              row.startTime,
              effectiveTimezone,
              null,
              effectiveFallbackTz,
            );
            return Boolean(
              day &&
              day >= filters.calendarStartDate! &&
              day <= filters.calendarEndDate!,
            );
          })
        : rawActivities;
      const effectiveTotal = filterByActivityLocalDay
        ? localDayMatchedActivities.length
        : total;
      const activities =
        filterByActivityLocalDay && paginated
          ? localDayMatchedActivities.slice(
              (page - 1) * perPage,
              (page - 1) * perPage + perPage,
            )
          : localDayMatchedActivities;

      const filteredActivities = await this.mapActivityListRows({
        activities,
        userId,
        activePlanRow,
        userTzFallback,
        readOnly: options.readOnly,
      });

      return {
        activities: filteredActivities,
        total: effectiveTotal ?? filteredActivities.length,
        externalActivityMirrors,
      };
    } catch (error) {
      this.logger.error(
        `[获取活动列表] 失败：${
          error instanceof Error ? error.message : String(error)
        }`,
      );
      if (error instanceof HttpException) throw error;
      throw this.internalError();
    }
  }

  private appendAnd(
    where: Prisma.ActivityWhereInput,
    clause: Prisma.ActivityWhereInput,
  ): void {
    const prior = where.AND;
    where.AND = [
      ...(Array.isArray(prior) ? prior : prior ? [prior] : []),
      clause,
    ];
  }

  private resolveOrderField(
    requested: string,
  ): 'startTime' | 'distance' | 'elapsedTime' | 'createdAt' {
    if (requested === 'totalDistance') return 'distance';
    if (requested === 'totalElapsedTime') return 'elapsedTime';
    return requested === 'distance' ||
      requested === 'elapsedTime' ||
      requested === 'createdAt'
      ? requested
      : 'startTime';
  }

  async getActivityElevationComparison(userId: string, activityId: number) {
    try {
      const activity = await this.prisma.activity.findFirst({
        where: readyActivityWhere({ id: activityId, userId }),
        select: {
          id: true,
          activityName: true,
          titleSource: true,
          ascent: true,
          descent: true,
          enhancedAscent: true,
          enhancedDescent: true,
          enhancedMinElevation: true,
          enhancedMaxElevation: true,
        },
      });
      if (!activity) {
        throw new BusinessException({
          code: BUSINESS_ERROR_CODE.COMMON,
          message: 'Activity not found',
        });
      }
      return {
        activityId: activity.id,
        activityName: activity.activityName,
        titleSource: activity.titleSource ?? null,
        original: {
          totalAscent: activity.ascent,
          totalDescent: activity.descent,
        },
        enhanced: {
          totalAscent: null,
          totalDescent: null,
          minElevation: null,
          maxElevation: null,
        },
        improvements: {
          ascentImprovement: null,
          descentImprovement: null,
        },
        hasEnhancedData: false,
      };
    } catch (error) {
      this.logger.error(
        `[获取活动海拔对比] 失败：${
          error instanceof Error ? error.message : String(error)
        }`,
      );
      if (error instanceof HttpException) throw error;
      throw this.internalError();
    }
  }

  /** Metric endpoints use the same access and merge rules without loading laps or peaks. */
  getActivityMetricContext(hashId: string, userId: string) {
    return this.readOwnedActivity(hashId, userId, (where) =>
      this.prisma.activity.findFirst({
        where,
        select: {
          ...ACTIVITY_METRIC_BASE_SELECT,
          timezone: true,
          status: true,
          distance: true,
          timerTime: true,
          elapsedTime: true,
          avgSpeed: true,
          poolLength: true,
          poolLengthUnit: true,
        },
      }),
    );
  }

  getActivityHeartRateContext(hashId: string, userId: string) {
    return this.readOwnedActivity(hashId, userId, (where) =>
      this.prisma.activity.findFirst({
        where,
        select: {
          ...ACTIVITY_METRIC_BASE_SELECT,
          avgHeartRate: true,
          minHeartRate: true,
          maxHeartRate: true,
          calories: true,
          paHr: true,
          pwHr: true,
          maxHrDrop: true,
          fitnessMetricsSnapshot: {
            select: { maxHrValue: true, restHrValue: true },
          },
          epoc: { select: { epoc: true } },
          trimp: { select: { trimp: true } },
        },
      }),
    );
  }

  getActivityPowerContext(hashId: string, userId: string) {
    return this.readOwnedActivity(hashId, userId, (where) =>
      this.prisma.activity.findFirst({
        where,
        select: {
          ...ACTIVITY_METRIC_BASE_SELECT,
          avgPower: true,
          maxPower: true,
          avgHeartRate: true,
          aePower: true,
          re: true,
          ei: true,
          eftp: true,
          ecp: true,
          fitnessMetricsSnapshot: { select: { ftpValue: true, cpValue: true } },
          coggan: {
            select: {
              isopower: true,
              bikeStress: true,
              intensityFactor: true,
              variabilityIndex: true,
              efficiencyFactor: true,
              tssPerHour: true,
            },
          },
          bikeScore: {
            select: {
              xPower: true,
              bikeScore: true,
              relativeIntensity: true,
              variabilityIndex: true,
              aerobicTISS: true,
              anaerobicTISS: true,
            },
          },
        },
      }),
    );
  }

  getActivityPaceContext(hashId: string, userId: string) {
    return this.readOwnedActivity(hashId, userId, (where) =>
      this.prisma.activity.findFirst({
        where,
        select: {
          ...ACTIVITY_METRIC_BASE_SELECT,
          avgSpeed: true,
          avgGAP: true,
          avgAerobicEfficiency: true,
          vo2max: ACTIVITY_LIST_SELECT.vo2max,
          fitnessMetricsSnapshot: {
            select: { resolutionVersion: true, resolvedVo2maxValue: true },
          },
        },
      }),
    );
  }

  async getActivityByHashId(
    hashId: string,
    userId?: string,
  ): Promise<
    Activity & {
      subSportType: string | null;
      fitSubSport: number | null;
      averageSpeed: number | null;
      deviceName: string | null;
      recordingSource: ActivityRecordingSource | null;
    }
  > {
    const activity = await this.readOwnedActivity(hashId, userId, (where) =>
      this.prisma.activity.findFirst({
        where,
        include: ACTIVITY_DETAIL_INCLUDE,
      }),
    );
    return this.withAliases(activity);
  }

  private async readOwnedActivity<T extends { userId: string }>(
    hashId: string,
    userId: string,
    read: (where: Prisma.ActivityWhereInput) => Promise<T | null>,
    allowNumericId = false,
  ): Promise<T> {
    if (!hashId) {
      throw new BusinessException({
        code: BUSINESS_ERROR_CODE.COMMON,
        message: this.i18n.t('common.error.activity_hash_id_cannot_be_empty'),
      });
    }
    this.assertUserId(userId);
    const ready = (key: { id: number } | { hashId: string }) =>
      read(readyActivityWhere({ ...key, userId }));
    const merged = async (key: { id: number } | { hashId: string }) => {
      const alias = await this.prisma.activity.findFirst({
        where: {
          ...key,
          userId,
          state: 0,
          mergedIntoActivityId: { not: null },
        },
        select: { mergedIntoActivityId: true },
      });
      return alias?.mergedIntoActivityId
        ? ready({ id: alias.mergedIntoActivityId })
        : null;
    };

    // Keep hash precedence and the legacy numeric fallback of the detail route.
    let activity = await ready({ hashId });
    if (!activity && allowNumericId && /^\d+$/.test(hashId)) {
      const id = Number(hashId);
      if (Number.isSafeInteger(id) && id > 0 && id <= 2_147_483_647) {
        activity = (await ready({ id })) ?? (await merged({ id }));
      }
    }
    if (!activity) activity = await merged({ hashId });
    if (!activity) {
      throw new BusinessException({
        code: BUSINESS_ERROR_CODE.ACTIVITY_NOT_FOUND,
        message: this.i18n.t(
          'common.error.activity_not_found_or_no_permission',
        ),
      });
    }
    if (activity.userId !== userId) {
      throw new BusinessException({
        code: BUSINESS_ERROR_CODE.ACCESS_FORBIDDEN,
        message: this.i18n.t(
          'common.error.activity_not_found_or_no_permission',
        ),
      });
    }
    return activity;
  }

  async getActivityByIdentifier(identifier: string, userId: string) {
    const { fitnessMetricsSnapshot, ...activity } =
      await this.readOwnedActivity(
        identifier?.trim(),
        userId,
        (where) =>
          this.prisma.activity.findFirst({
            where,
            include: {
              ...ACTIVITY_DETAIL_INCLUDE,
              fitnessMetricsSnapshot: { select: FROZEN_LOAD_SELECT },
            },
          }),
        true,
      );
    const [urlMap, actualLoad, weather, fusionStrengthStats] =
      await Promise.all([
        this.thumbJobs.getSucceededThumbUrlVariantMap([activity.id]),
        frozenSnapshotLoad(fitnessMetricsSnapshot) ??
          this.loadReadout.getActualLoadForActivity(activity.id),
        this.activityWeather.read(activity.id, activity.userId),
        Array.isArray(activity.strengthFusions) &&
        activity.strengthFusions.length > 0
          ? this.readStrengthFusionStats(activity.id)
          : Promise.resolve(null),
      ]);
    const urls = urlMap.get(activity.id) ?? null;
    const aliased = this.withAliases(activity);
    return {
      ...aliased,
      ...(aliased.strengthFusion && fusionStrengthStats
        ? {
            strengthFusion: {
              ...aliased.strengthFusion,
              ...fusionStrengthStats,
            },
          }
        : {}),
      actualLoadSource: actualLoad.actualLoadSource,
      load: actualLoad.actualLoad,
      mapThumbnailUrl: urls?.lightUrl ?? null,
      mapThumbnailDarkUrl: urls?.darkUrl ?? urls?.lightUrl ?? null,
      weather,
    };
  }

  private withAliases<
    T extends {
      sportDefinitionCode: string | null;
      subSport: number | null;
      avgSpeed: number | null;
      thirdPartyProvider?: string | null;
      planWorkoutLinks?: ReadonlyArray<{
        source: string;
        planWorkout?: {
          id: string;
          name: string | null;
          sportType: $Enums.SportType;
          planId: string | null;
        } | null;
      }>;
      activitySources?: ReadonlyArray<{
        isPrimary?: boolean | null;
        metadata?: unknown;
        provider?: string | null;
        sourceKind?: string | null;
        [key: string]: unknown;
      }>;
      strengthFusions?: ReadonlyArray<{
        id: string;
        physiologySourceUid: string;
        strengthSourceUid: string;
        matchEvidence?: unknown;
      }>;
    },
  >(activity: T) {
    const { deviceName, recordingSource } =
      resolveActivityDeviceAndRecordingSource(activity);
    const sanitizedSources = Array.isArray(activity.activitySources)
      ? activity.activitySources.map(({ metadata: _metadata, ...rest }) => rest)
      : undefined;
    const { planWorkoutLinks, strengthFusions, ...restActivity } = activity;
    const primaryLink = Array.isArray(planWorkoutLinks)
      ? planWorkoutLinks[0]
      : undefined;
    const linkedWorkout = primaryLink?.planWorkout;
    const linkedPlanWorkout =
      primaryLink && linkedWorkout
        ? {
            planId: linkedWorkout.planId,
            workoutId: linkedWorkout.id,
            name: linkedWorkout.name,
            sportType: linkedWorkout.sportType,
            source: primaryLink.source,
          }
        : null;
    const strengthFusion = this.sanitizeStrengthFusionSummary(
      strengthFusions,
      activity,
    );
    return {
      ...restActivity,
      ...(sanitizedSources !== undefined
        ? { activitySources: sanitizedSources }
        : {}),
      ...(planWorkoutLinks !== undefined ? { linkedPlanWorkout } : {}),
      ...(strengthFusions !== undefined ? { strengthFusion } : {}),
      subSportType: activity.sportDefinitionCode ?? null,
      fitSubSport: activity.subSport ?? null,
      averageSpeed: activity.avgSpeed ?? null,
      deviceName,
      recordingSource,
    };
  }

  private sanitizeStrengthFusionSummary(
    fusions:
      | ReadonlyArray<{
          id: string;
          physiologySourceUid: string;
          strengthSourceUid: string;
          matchEvidence?: unknown;
        }>
      | undefined,
    activity: {
      thirdPartyProvider?: string | null;
      startTime?: Date | null;
      elapsedTime?: number | null;
      timerTime?: number | null;
    },
  ): ActivityStrengthFusionSummary | null {
    const active = Array.isArray(fusions) ? fusions[0] : undefined;
    if (!active) return null;
    const evidence =
      active.matchEvidence &&
      typeof active.matchEvidence === 'object' &&
      !Array.isArray(active.matchEvidence)
        ? (active.matchEvidence as Record<string, unknown>)
        : null;
    const physiologyProvider =
      typeof evidence?.physiologyProvider === 'string' &&
      evidence.physiologyProvider.trim().length > 0
        ? evidence.physiologyProvider.trim().toLowerCase()
        : (activity.thirdPartyProvider?.toLowerCase() ?? 'upload');
    const strengthProvider =
      typeof evidence?.strengthProvider === 'string' &&
      evidence.strengthProvider.trim().length > 0
        ? evidence.strengthProvider.trim().toLowerCase()
        : 'unknown';
    const physiologyStartedAt =
      typeof evidence?.physiologyStartedAt === 'string'
        ? evidence.physiologyStartedAt
        : activity.startTime instanceof Date
          ? activity.startTime.toISOString()
          : null;
    const physiologyDurationSeconds =
      typeof evidence?.physiologyDurationSecondsSnapshot === 'number' &&
      Number.isFinite(evidence.physiologyDurationSecondsSnapshot)
        ? Math.round(evidence.physiologyDurationSecondsSnapshot)
        : (activity.elapsedTime ?? activity.timerTime ?? null);
    const strengthStartedAt =
      typeof evidence?.strengthStartedAt === 'string'
        ? evidence.strengthStartedAt
        : null;
    const strengthDurationSeconds =
      typeof evidence?.strengthDurationSecondsSnapshot === 'number' &&
      Number.isFinite(evidence.strengthDurationSecondsSnapshot)
        ? Math.round(evidence.strengthDurationSecondsSnapshot)
        : null;
    return {
      fusionId: active.id,
      physiologyProvider,
      strengthProvider,
      canUnmerge: true,
      physiologyStartedAt,
      physiologyDurationSeconds,
      strengthStartedAt,
      strengthDurationSeconds,
    };
  }

  private async readStrengthFusionStats(activityId: number) {
    if (typeof this.prisma.activityStrengthExercise?.findMany !== 'function') {
      return null;
    }
    const exercises = await this.prisma.activityStrengthExercise.findMany({
      where: { activityId },
      select: {
        id: true,
        sets: {
          select: {
            setType: true,
            completedReps: true,
            completedAt: true,
            loadType: true,
            loadValue: true,
            loadUnit: true,
          },
        },
      },
    });
    let setCount = 0;
    let volumeLoadKg = 0;
    let volumeLoadLb = 0;
    for (const exercise of exercises) {
      for (const set of exercise.sets) {
        setCount += 1;
        if (!set.completedAt || set.setType === 'WARMUP') continue;
        const reps = Math.max(0, Number(set.completedReps ?? 0));
        if (
          (set.loadType === 'ABSOLUTE' ||
            set.loadType === 'BODYWEIGHT_OFFSET') &&
          typeof set.loadValue === 'number'
        ) {
          const volume = Math.max(0, set.loadValue) * reps;
          if (set.loadUnit === 'KG') volumeLoadKg += volume;
          if (set.loadUnit === 'LB') volumeLoadLb += volume;
        }
      }
    }
    return {
      strengthExerciseCount: exercises.length,
      strengthSetCount: setCount,
      strengthVolumeLoadKg: Math.round(volumeLoadKg * 100) / 100,
      strengthVolumeLoadLb: Math.round(volumeLoadLb * 100) / 100,
    };
  }

  async getActivityReadiness(hashId: string, userId: string) {
    const activity = await this.prisma.activity.findFirst({
      where: { hashId, userId, state: 1 },
      select: { hashId: true, processingStatus: true, readyAt: true },
    });
    if (!activity) {
      throw new BusinessException({
        code: BUSINESS_ERROR_CODE.ACTIVITY_NOT_FOUND,
        message: this.i18n.t(
          'common.error.activity_not_found_or_no_permission',
        ),
      });
    }
    const status = String(activity.processingStatus ?? '').toUpperCase();
    return {
      activityHashId: activity.hashId,
      failed: status === 'FAILED' || status === 'PARTIAL_FAILED',
      ready: Boolean(activity.readyAt) || status === 'READY',
      status,
    };
  }

  async getActivityByHashIdForAi(
    hashId: string,
    userId: string,
  ): Promise<ActivityForAi> {
    if (!hashId) {
      throw new BusinessException({
        code: BUSINESS_ERROR_CODE.COMMON,
        message: this.i18n.t('common.error.activity_hash_id_cannot_be_empty'),
      });
    }
    this.assertUserId(userId);
    const activity = await this.prisma.activity.findFirst({
      where: readyActivityWhere({ hashId, userId }),
      include: ACTIVITY_FOR_AI_INCLUDE,
    });
    if (!activity) {
      throw new BusinessException({
        code: BUSINESS_ERROR_CODE.ACTIVITY_NOT_FOUND,
        message: this.i18n.t(
          'common.error.activity_not_found_or_no_permission',
        ),
      });
    }
    return {
      ...activity,
      ...(frozenSnapshotLoad(activity.fitnessMetricsSnapshot) ??
        (await this.loadReadout.getActualLoadForActivity(activity.id))),
    };
  }

  async getRecentActivitiesForAi(args: {
    userId: string;
    limit: number;
    sportType?: string;
    to?: Date;
  }) {
    const { userId, limit, sportType, to } = args;
    this.assertUserId(userId);
    const take = Math.max(1, Math.min(20, Math.floor(limit || 10)));
    const sportFilter = buildAiSportTypePrismaFilter(sportType);
    const rows = await this.prisma.activity.findMany({
      where: readyActivityWhere({
        userId,
        ...(sportFilter ? { AND: [sportFilter] } : {}),
        ...(to ? { startTime: { lte: to } } : {}),
      }),
      orderBy: { startTime: 'desc' },
      take,
      select: {
        ...ACTIVITY_AI_SUMMARY_SELECT,
        planWorkoutLinks: ACTIVITY_LIST_SELECT.planWorkoutLinks,
      },
    });
    return this.enrichAiActivityRows(userId, rows);
  }

  private async enrichAiActivityRows<T extends ActivityAiSummaryRow>(
    userId: string,
    rows: T[],
    resolved?: Map<number, ActualLoadReadout>,
  ) {
    const [loads, vo2Rows] = await Promise.all([
      resolved ?? resolveActivityLoads(rows, this.loadReadout),
      this.resolveAiVo2max(userId, rows),
    ]);
    return vo2Rows.map((row) => ({
      ...row,
      sportType: resolveEffectiveAiSportType(
        row.sportType ? String(row.sportType) : null,
        row.sportDefinitionCode ?? null,
        extractProviderSportTypeFromSources(row.activitySources),
      ),
      aiLoad: loads.get(row.id)?.actualLoad ?? null,
      aiLoadSource: loads.get(row.id)?.actualLoadSource ?? null,
    }));
  }

  async searchActivitiesForAi(args: {
    userId: string;
    limit: number;
    offset?: number;
    sportType?: string;
    search?: string;
    from?: Date;
    to?: Date;
    calendar?: { from?: string; to?: string; timezone: string };
    timezone?: string;
    weekdays?: ReadonlyArray<string | number>;
    minDurationMin?: number;
    sortBy?: 'startTime' | 'distance' | 'duration' | 'load';
    order?: 'asc' | 'desc';
  }) {
    const {
      userId,
      limit,
      offset = 0,
      sportType,
      search,
      from,
      to,
      calendar,
      timezone,
      weekdays,
      minDurationMin,
      sortBy,
      order,
    } = args;
    this.assertUserId(userId);
    const take = Math.max(1, Math.min(21, Math.floor(limit || 8)));
    const skip = Math.max(0, Math.min(10_000, Math.floor(offset || 0)));
    const direction: 'asc' | 'desc' = order === 'asc' ? 'asc' : 'desc';
    const andFilters: Prisma.ActivityWhereInput[] = [];
    const sportFilter = buildAiSportTypePrismaFilter(sportType);
    if (sportFilter) {
      andFilters.push(sportFilter);
    }
    const minDurationSec =
      typeof minDurationMin === 'number' &&
      Number.isFinite(minDurationMin) &&
      minDurationMin > 0
        ? minDurationMin * 60
        : null;
    if (minDurationSec != null) {
      andFilters.push({
        OR: [
          { timerTime: { gte: minDurationSec } },
          {
            AND: [
              { timerTime: null },
              { elapsedTime: { gte: minDurationSec } },
            ],
          },
        ],
      });
    }
    const query = String(search ?? '').trim();
    if (query) {
      andFilters.push({
        OR: [
          { activityName: { contains: query, mode: 'insensitive' } },
          { description: { contains: query, mode: 'insensitive' } },
        ],
      });
    }
    const where: Prisma.ActivityWhereInput = readyActivityWhere({
      userId,
      ...(andFilters.length > 0 ? { AND: andFilters } : {}),
    });
    if (calendar) {
      const dayMs = 86_400_000;
      // Query the UTC superset first, then apply each activity's calendar day.
      where.startTime = {
        ...(calendar.from
          ? {
              gte: new Date(
                scheduledDateFromCalendar(calendar.from).getTime() - dayMs,
              ),
            }
          : {}),
        ...(calendar.to
          ? {
              lt: new Date(
                scheduledDateFromCalendar(calendar.to).getTime() + 2 * dayMs,
              ),
            }
          : {}),
      };
    } else if (from || to) {
      where.startTime = { gte: from, lte: to };
    }
    const weekdaySet = normalizeWeekdayFilterSet(weekdays);
    const effectiveTimezone = calendar?.timezone ?? timezone ?? 'UTC';
    const needsPostFilter = Boolean(calendar || weekdaySet.size > 0);
    const matchesRowPostFilters = (
      row: ActivityTemporalRow & {
        startTime: Date | null;
        timezone: string | null;
      },
    ) => {
      if (calendar && !matchesAiActivityCalendar(row, calendar)) return false;
      if (weekdaySet.size > 0) {
        const temporal = formatActivityTemporalFactsFromRow(row, {
          athleteTimezone: effectiveTimezone,
        });
        if (!temporal?.dayOfWeek || !weekdaySet.has(temporal.dayOfWeek)) {
          return false;
        }
      }
      return true;
    };
    const orderBy =
      sortBy === 'distance'
        ? ({ distance: direction } as const)
        : sortBy === 'duration'
          ? ({ timerTime: direction } as const)
          : ({ startTime: direction } as const);
    const loadSort = sortBy === 'load';
    const queryBatch = (args: {
      batchOffset?: number;
      cursorId?: number;
      batchLimit: number;
    }) =>
      this.prisma.activity.findMany({
        where,
        orderBy: [orderBy, { id: direction }],
        ...(args.cursorId != null
          ? { cursor: { id: args.cursorId }, skip: 1 }
          : args.batchOffset
            ? { skip: args.batchOffset }
            : {}),
        take: args.batchLimit,
        select: {
          ...ACTIVITY_AI_SUMMARY_SELECT,
          description: true,
          planWorkoutLinks: ACTIVITY_LIST_SELECT.planWorkoutLinks,
        },
      });
    let rows: Awaited<ReturnType<typeof queryBatch>>;
    if (needsPostFilter && !loadSort) {
      rows = [];
      const batchSize = 100;
      let cursorId: number | undefined;
      for (
        let batchCount = 0;
        batchCount < MAX_AI_SEARCH_SCAN_BATCHES && rows.length < skip + take;
        batchCount += 1
      ) {
        const batch = await queryBatch({ cursorId, batchLimit: batchSize });
        rows.push(...batch.filter(matchesRowPostFilters));
        if (batch.length < batchSize) break;
        cursorId = batch[batch.length - 1]?.id;
        if (cursorId == null) break;
      }
      rows = rows.slice(skip, skip + take);
    } else {
      rows = await queryBatch({
        batchOffset: loadSort ? 0 : skip,
        batchLimit: loadSort ? MAX_AI_LOAD_SORT_CANDIDATES + 1 : take,
      });
      if (loadSort && rows.length > MAX_AI_LOAD_SORT_CANDIDATES) {
        throw new ActivityLoadSortLimitError();
      }
      if (needsPostFilter) {
        rows = rows.filter(matchesRowPostFilters);
      }
    }
    if (!loadSort) return this.enrichAiActivityRows(userId, rows);

    // Loads determine page membership. Resolve other metrics only on that page.
    const loads = await resolveActivityLoads(rows, this.loadReadout);
    rows.sort((left, right) => {
      const a = loads.get(left.id)?.actualLoad;
      const b = loads.get(right.id)?.actualLoad;
      if (a == null && b == null)
        return this.compareActivityRecency(left, right);
      if (a == null) return 1;
      if (b == null) return -1;
      const difference = direction === 'asc' ? a - b : b - a;
      return difference || this.compareActivityRecency(left, right);
    });
    return this.enrichAiActivityRows(
      userId,
      rows.slice(skip, skip + take),
      loads,
    );
  }

  async getActivitiesWithZonesForAi(args: {
    userId: string;
    from: Date;
    to: Date;
  }) {
    const { userId, from, to } = args;
    this.assertUserId(userId);
    return this.prisma.activity.findMany({
      where: readyActivityWhere({
        userId,
        startTime: { gte: from, lte: to },
      }),
      orderBy: [{ startTime: 'desc' }, { id: 'desc' }],
      take: MAX_AI_ZONE_SUMMARY_ACTIVITIES,
      select: {
        id: true,
        activityZones: {
          select: {
            zoneType: true,
            name: true,
            duration: true,
          },
        },
      },
    });
  }

  /**
   * Bounded, user-scoped activity facts for MCP aggregate statistics.
   * The internal numeric id is used only to resolve the canonical load and is
   * never exposed by the MCP provider.
   */
  async getStatisticsRowsForMcp(args: {
    userId: string;
    from: Date;
    to: Date;
    sportType?: string;
    limit: number;
  }) {
    this.assertUserId(args.userId);
    const sportFilter = buildAiSportTypePrismaFilter(args.sportType);
    const rows = await this.prisma.activity.findMany({
      where: readyActivityWhere({
        userId: args.userId,
        startTime: { gte: args.from, lte: args.to },
        ...(sportFilter ? { AND: [sportFilter] } : {}),
      }),
      orderBy: [{ startTime: 'desc' }, { id: 'desc' }],
      take: Math.max(1, Math.min(1_001, Math.floor(args.limit + 1))),
      select: {
        id: true,
        startTime: true,
        sportType: true,
        sportDefinitionCode: true,
        activitySources:
          ACTIVITY_TEMPORAL_CLASSIFICATION_SELECT.activitySources,
        timerTime: true,
        elapsedTime: true,
        distance: true,
        fitnessMetricsSnapshot: { select: FROZEN_LOAD_SELECT },
      },
    });
    const loads = await resolveActivityLoads(
      rows.slice(0, args.limit),
      this.loadReadout,
    );
    return rows.map(({ fitnessMetricsSnapshot: _snapshot, ...row }) => ({
      ...row,
      actualLoad: loads.get(row.id)?.actualLoad ?? null,
    }));
  }

  private assertUserId(userId: string): void {
    if (userId) return;
    throw new BusinessException({
      code: BUSINESS_ERROR_CODE.UNAUTHORIZED,
      message: this.i18n.t('common.error.current_user_not_logged_in'),
    });
  }

  private compareActivityRecency(
    left: { id: number; startTime?: Date | null },
    right: { id: number; startTime?: Date | null },
  ) {
    const timeDifference =
      (right.startTime?.getTime() ?? 0) - (left.startTime?.getTime() ?? 0);
    return timeDifference || right.id - left.id;
  }

  private internalError(): BusinessException {
    return new BusinessException({
      code: BUSINESS_ERROR_CODE.COMMON,
      message: this.i18n.t('error.common.internal_server_error', {
        lang: I18nContext.current()?.lang,
      }),
    });
  }
}

function normalizeWeekdayFilterSet(
  weekdays?: ReadonlyArray<string | number>,
): Set<string> {
  const result = new Set<string>();
  if (!Array.isArray(weekdays) || weekdays.length === 0) return result;
  const aliases: Record<string, string> = {
    '0': 'Sunday',
    '7': 'Sunday',
    sun: 'Sunday',
    sunday: 'Sunday',
    '1': 'Monday',
    mon: 'Monday',
    monday: 'Monday',
    '2': 'Tuesday',
    tue: 'Tuesday',
    tues: 'Tuesday',
    tuesday: 'Tuesday',
    '3': 'Wednesday',
    wed: 'Wednesday',
    wednesday: 'Wednesday',
    '4': 'Thursday',
    thu: 'Thursday',
    thur: 'Thursday',
    thurs: 'Thursday',
    thursday: 'Thursday',
    '5': 'Friday',
    fri: 'Friday',
    friday: 'Friday',
    '6': 'Saturday',
    sat: 'Saturday',
    saturday: 'Saturday',
  };
  for (const item of weekdays) {
    const key = String(item ?? '')
      .trim()
      .toLowerCase();
    const canonical = aliases[key];
    if (canonical) result.add(canonical);
  }
  return result;
}

function matchesAiActivityCalendar(
  row: ActivityTemporalRow & {
    startTime: Date | null;
    timezone: string | null;
  },
  calendar: { from?: string; to?: string; timezone: string },
) {
  if (!row.startTime) return false;
  const effectiveTimezone = resolveActivityEffectiveTimezoneFromRow(
    row,
    calendar.timezone,
  );
  const date = resolveActivityCalendarDayStr(
    row.startTime,
    effectiveTimezone,
    null,
    calendar.timezone,
  );
  return (
    date != null &&
    (!calendar.from || date >= calendar.from) &&
    (!calendar.to || date <= calendar.to)
  );
}
