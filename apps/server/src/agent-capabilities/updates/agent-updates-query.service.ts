import { Injectable, Optional } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { PrismaService } from '@/prisma/prisma.service';
import { ActivityQueryService } from '@/api/activity/activity-query.service';
import { HealthDataQueryService } from '@/health-data/health-data-query.service';
import { PlanQueryService } from '@/api/plan/application/plan-query.service';
import { UserService } from '@/api/user/user.service';
import { AthleteMemoryDocumentService } from '@/athlete-memory/application/athlete-memory-document.service';
import { AthleteMemoryPreferenceService } from '@/athlete-memory/application/athlete-memory-preference.service';
import { readAthleteChanges } from '@/api/training-evidence';
import { effectiveMcpScopes } from '@shared/mcp-permissions';
import { isActivityTitleSource } from '@shared/activity-title';
import { resolveLocalizedActivityTitleOrNull } from '@/utils/activity-title-copy';
import {
  CapabilityError,
  CapabilityInputError,
  type AgentCapabilityExecutionContext,
} from '../capability.types';
import { McpCursorService, mcpCursorCodec } from '../mcp-cursor.service';
import { readPermissions } from '../read-permissions';
import { MCP_BRIDGE_CATALOG_VERSION } from '../mcp-catalog-version';
import { assessAthleteProfileReadiness } from '../profile/athlete-readiness-check';
import {
  updatesAccess,
  type UpdatesLaunchInput,
  type UpdatesLaunchOutput,
} from './updates.contract';

const DEFAULT_WINDOW_MS = 7 * 86_400_000;
const MAX_CURSOR_AGE_MS = 30 * 86_400_000;
const OUTPUT_BUDGET_BYTES = 8192;
const DEFAULT_LAUNCH_LIMIT = 30;

function formatLocalDate(value: Date, timezone: string): string {
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: timezone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(value);
  } catch {
    return value.toISOString().slice(0, 10);
  }
}

const HEALTH_WATCH_METRICS = new Set([
  'SLEEP_ASLEEP_SECONDS',
  'SLEEP_SCORE',
  'HRV_RMSSD_MS',
  'HRV_SDNN_MS',
  'RESTING_HEART_RATE_BPM',
  'BODY_BATTERY_LATEST',
  'STRESS_LEVEL_AVG',
  'BODY_MASS_KG',
  'BODY_FAT_PERCENT',
  'SPO2_AVG_PERCENT',
]);

export type AgentUpdatesQueryInput = {
  userId: string;
  since?: string;
  includeHealth?: boolean;
  includeMemory?: boolean;
  grantedScopes: readonly string[];
  limit?: number;
};

@Injectable()
export class AgentUpdatesQueryService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly activities: ActivityQueryService,
    private readonly health: HealthDataQueryService,
    private readonly plans: PlanQueryService,
    @Optional() private readonly users?: UserService,
    @Optional() private readonly moduleRef?: ModuleRef,
    @Optional()
    private readonly memoryDocuments?: AthleteMemoryDocumentService,
    @Optional()
    private readonly memoryPreferences?: AthleteMemoryPreferenceService,
    @Optional() private readonly cursors?: McpCursorService,
  ) {}

  private resetCursor(): CapabilityError {
    return new CapabilityError(
      'RESET_REQUIRED',
      'Update cursor is invalid, expired, or no longer matches your current permissions and filters. Repeat the query without a cursor to establish a new baseline.',
    );
  }

  async readLaunchUpdates(
    context: AgentCapabilityExecutionContext,
    input: UpdatesLaunchInput,
  ): Promise<UpdatesLaunchOutput> {
    const asOf = new Date(Date.now());
    const cursorService = this.cursors ?? mcpCursorCodec;
    const { included, omitted } = updatesAccess(input, context.scopes);
    const limit = input.limit ?? DEFAULT_LAUNCH_LIMIT;
    const sectionsKey = input.sections
      ? [...input.sections].sort()
      : 'ALL_AUTHORIZED';
    const subject = JSON.stringify([
      'get_updates',
      context.userId,
      context.clientId,
      context.authMethod ?? 'oauth2',
      context.credentialVersion ?? null,
      context.extendedCatalog === true,
      effectiveMcpScopes(context.scopes),
      sectionsKey,
    ]);

    let afterSeq: number | undefined;
    let highWaterSeq: number | undefined;
    let sinceDate: Date | undefined;
    let mode: 'cursor' | 'window' = 'window';
    let issuedAt = asOf.getTime();

    if (input.cursor) {
      const state = cursorService.decodeUpdates(input.cursor, subject);
      if (
        asOf.getTime() - state.issuedAt > MAX_CURSOR_AGE_MS ||
        state.issuedAt > asOf.getTime() + 60_000
      ) {
        throw this.resetCursor();
      }
      afterSeq = state.afterSeq;
      highWaterSeq = state.mode === 'page' ? state.highWaterSeq : undefined;
      if (state.mode === 'page' && state.since) {
        const parsedSince = new Date(state.since);
        if (Number.isNaN(parsedSince.getTime())) {
          throw this.resetCursor();
        }
        sinceDate = parsedSince;
        mode = 'window';
      } else {
        mode = 'cursor';
      }
      issuedAt = state.mode === 'page' ? state.issuedAt : asOf.getTime();
    } else {
      sinceDate = input.since
        ? new Date(input.since)
        : new Date(asOf.getTime() - DEFAULT_WINDOW_MS);
      if (Number.isNaN(sinceDate.getTime())) {
        throw new CapabilityInputError('since must be a valid ISO timestamp.');
      }
      if (sinceDate.getTime() > asOf.getTime() + 60_000) {
        throw new CapabilityInputError('since must not be in the future.');
      }
    }

    const result = await this.prisma.$transaction(
      (tx) =>
        readAthleteChanges(tx, context.userId, {
          domains: included,
          afterSeq,
          highWaterSeq,
          since: mode === 'window' ? sinceDate : undefined,
          limit,
          asOf,
        }),
      { isolationLevel: 'RepeatableRead' },
    );

    if (result.status === 'RESET_REQUIRED') {
      throw this.resetCursor();
    }

    const coverage: 'COMPLETE' | 'PARTIAL' =
      mode === 'window' ? 'PARTIAL' : result.coverage;
    const resyncRange =
      mode === 'window' && sinceDate
        ? (result.resyncRange ?? {
            from: formatLocalDate(sinceDate, result.timezone),
            through: formatLocalDate(new Date(issuedAt), result.timezone),
          })
        : null;

    const limitations: string[] = [];
    if (mode === 'window') {
      limitations.push('WINDOW_SUMMARY_ONLY');
      if (result.retentionFloorSeq > 0) {
        limitations.push('HISTORY_PRUNED');
      }
    }
    if (included.includes('health')) {
      limitations.push('HEALTH_DAILY_SUMMARY_ONLY');
    }
    if (
      included.some((section) =>
        ['activity', 'plan', 'delivery'].includes(section),
      )
    ) {
      limitations.push('EXTERNAL_UNSYNCED_NOT_OBSERVED');
    }

    const encodePageCursor = (lastSeq: number) =>
      cursorService.encodeUpdates(subject, {
        mode: 'page',
        afterSeq: lastSeq,
        highWaterSeq: result.highWaterSeq,
        ...(mode === 'window' && sinceDate
          ? { since: sinceDate.toISOString() }
          : {}),
        issuedAt,
      });

    const encodeCheckpointCursor = () =>
      cursorService.encodeUpdates(subject, {
        mode: 'checkpoint',
        afterSeq: result.highWaterSeq,
        issuedAt: asOf.getTime(),
      });

    const basePayload: UpdatesLaunchOutput = {
      asOf: asOf.toISOString(),
      timezone: result.timezone,
      mode,
      since: mode === 'window' && sinceDate ? sinceDate.toISOString() : null,
      coverage,
      resyncRange,
      included,
      omitted,
      limitations: result.items.length
        ? limitations
        : [...limitations, 'NO_CHANGES'],
      items: [],
      nextCursor: null,
      checkpointCursor: null,
    };

    if (result.items.length === 0) {
      const emptyPayload: UpdatesLaunchOutput = {
        ...basePayload,
        nextCursor: null,
        checkpointCursor: encodeCheckpointCursor(),
      };
      return emptyPayload;
    }

    const worstPageCursor = encodePageCursor(result.highWaterSeq);
    const checkpointToken = encodeCheckpointCursor();
    const reservedCursor =
      worstPageCursor.length >= checkpointToken.length
        ? worstPageCursor
        : checkpointToken;
    let remainingBytes =
      OUTPUT_BUDGET_BYTES -
      Buffer.byteLength(
        JSON.stringify({
          ...basePayload,
          items: [],
          nextCursor: reservedCursor,
          checkpointCursor: null,
        }),
        'utf8',
      );

    let end = 0;
    while (end < result.items.length) {
      const itemBytes =
        Buffer.byteLength(JSON.stringify(result.items[end]), 'utf8') +
        (end === 0 ? 0 : 1);
      if (itemBytes > remainingBytes) break;
      remainingBytes -= itemBytes;
      end += 1;
    }

    if (end === 0) {
      throw new CapabilityError(
        'OUTPUT_BUDGET_EXCEEDED',
        'A change record exceeds the page budget. Narrow the requested sections.',
      );
    }

    const packedItems = result.items.slice(0, end);
    const hasMore = end < result.items.length || result.hasMoreAfterLimit;
    const lastPackedSeq = packedItems[packedItems.length - 1]!.seq;

    const payload: UpdatesLaunchOutput = {
      ...basePayload,
      items: packedItems,
      nextCursor: hasMore ? encodePageCursor(lastPackedSeq) : null,
      checkpointCursor: hasMore ? null : checkpointToken,
    };

    if (
      Buffer.byteLength(JSON.stringify(payload), 'utf8') > OUTPUT_BUDGET_BYTES
    ) {
      throw new CapabilityError(
        'OUTPUT_BUDGET_EXCEEDED',
        'The response exceeds the page budget. Reduce limit or narrow sections.',
      );
    }

    return payload;
  }

  private resolveMemoryDocuments(): AthleteMemoryDocumentService | null {
    if (this.memoryDocuments) return this.memoryDocuments;
    try {
      return (
        this.moduleRef?.get(AthleteMemoryDocumentService, { strict: false }) ??
        null
      );
    } catch {
      return null;
    }
  }

  private resolveMemoryPreferences(): AthleteMemoryPreferenceService | null {
    if (this.memoryPreferences) return this.memoryPreferences;
    try {
      return (
        this.moduleRef?.get(AthleteMemoryPreferenceService, {
          strict: false,
        }) ?? null
      );
    } catch {
      return null;
    }
  }

  async getUpdates(input: AgentUpdatesQueryInput) {
    const now = new Date();
    const sinceDate = input.since
      ? new Date(input.since)
      : new Date(now.getTime() - 7 * 86_400_000);
    const limit = Math.min(Math.max(input.limit ?? 15, 1), 30);
    const access = readPermissions(input.grantedScopes);
    const timezone =
      (await this.users
        ?.getPreferredTimezone(input.userId)
        .catch(() => null)) ?? 'UTC';

    const canReadHealth = input.includeHealth !== false && access.health;
    const canReadMemory = input.includeMemory !== false && access.memory;

    const [
      recentActivities,
      changedWorkouts,
      failedOrPendingMappings,
      changedMarkers,
      healthSummary,
      memoryStatus,
      profileReadiness,
    ] = await Promise.all([
      this.loadRecentActivities(input.userId, sinceDate, limit),
      this.loadChangedWorkouts(input.userId, sinceDate, limit),
      access.delivery ? this.loadAttentionMappings(input.userId, limit) : [],
      canReadMemory
        ? this.loadCalendarMarkers(input.userId, sinceDate, now, limit)
        : [],
      canReadHealth
        ? this.loadHealthUpdates(input.userId, sinceDate, now)
        : Promise.resolve(null),
      canReadMemory
        ? this.loadMemoryStatus(input.userId, sinceDate)
        : Promise.resolve(null),
      access.profile
        ? assessAthleteProfileReadiness({
            userId: input.userId,
            prisma: this.prisma,
            users: this.users,
          })
        : null,
    ]);

    return {
      asOf: now.toISOString(),
      since: sinceDate.toISOString(),
      timezone,
      catalogVersion: MCP_BRIDGE_CATALOG_VERSION,
      activities: {
        count: recentActivities.length,
        items: recentActivities,
      },
      health: healthSummary,
      planChanges: {
        updatedWorkoutCount: changedWorkouts.length,
        workouts: changedWorkouts,
        ...(canReadMemory ? { calendarMarkers: changedMarkers } : {}),
      },
      ...(access.delivery
        ? {
            syncAttention: {
              issueCount: failedOrPendingMappings.length,
              items: failedOrPendingMappings,
            },
          }
        : {}),
      memory: memoryStatus,
      ...(profileReadiness ? { profileReadiness } : {}),
      omittedSections: [
        ...(!canReadHealth ? ['health (requires health:read scope)'] : []),
        ...(!canReadMemory ? ['memory (requires memory:read scope)'] : []),
      ],
    };
  }

  private async loadRecentActivities(
    userId: string,
    sinceDate: Date,
    limit: number,
  ) {
    const [rows, locale, fallbackTimezone] = await Promise.all([
      this.activities.searchActivitiesForAi({
        userId,
        from: sinceDate,
        to: new Date(),
        sortBy: 'startTime',
        order: 'desc',
        offset: 0,
        limit,
      }),
      typeof this.users?.getPreferredLocale === 'function'
        ? this.users.getPreferredLocale(userId).catch(() => null)
        : Promise.resolve(null),
      typeof this.users?.getPreferredTimezone === 'function'
        ? this.users.getPreferredTimezone(userId).catch(() => null)
        : Promise.resolve(null),
    ]);
    return rows.slice(0, limit).map((row) => {
      const linkedWorkout =
        (
          row as {
            planWorkoutLinks?: Array<{
              planWorkout?: {
                id: string;
                planId: string | null;
                name: string | null;
              } | null;
            }>;
          }
        ).planWorkoutLinks?.[0]?.planWorkout ?? null;
      const displayTitle = resolveLocalizedActivityTitleOrNull(
        {
          activityName: row.activityName,
          titleSource: (row as { titleSource?: string | null }).titleSource,
          sportType: row.sportType ? String(row.sportType) : null,
          sportDefinitionCode:
            (row as { sportDefinitionCode?: string | null })
              .sportDefinitionCode ?? null,
          startTime: row.startTime,
          timezone:
            (row as { timezone?: string | null }).timezone ?? fallbackTimezone,
        },
        locale,
      );
      return {
        hashId: row.hashId,
        activityName: row.activityName ?? null,
        displayTitle,
        titleSource: isActivityTitleSource(
          (row as { titleSource?: string | null }).titleSource,
        )
          ? (row as { titleSource?: string | null }).titleSource
          : null,
        ...(linkedWorkout ? { linkedWorkout } : {}),
        sportType: row.sportType ?? null,
        startTime: row.startTime?.toISOString() ?? null,
        durationMinutes:
          typeof row.timerTime === 'number'
            ? Math.round((row.timerTime / 60) * 10) / 10
            : typeof row.elapsedTime === 'number'
              ? Math.round((row.elapsedTime / 60) * 10) / 10
              : null,
        distanceKm:
          typeof row.distance === 'number'
            ? Math.round((row.distance / 1000) * 100) / 100
            : null,
        trainingLoad:
          typeof row.aiLoad === 'number'
            ? Math.round(row.aiLoad * 10) / 10
            : null,
      };
    });
  }

  private async loadChangedWorkouts(
    userId: string,
    sinceDate: Date,
    limit: number,
  ) {
    const rows = await this.plans.findWorkouts({
      where: {
        userId,
        updatedAt: { gte: sinceDate },
      },
      orderBy: [{ updatedAt: 'desc' }],
      take: limit,
      select: {
        id: true,
        planId: true,
        scheduledDate: true,
        sportType: true,
        name: true,
        status: true,
        estimatedLoad: true,
        updatedAt: true,
      },
    });
    return rows.map((row) => ({
      id: row.id,
      planId: row.planId ?? null,
      scheduledDate: row.scheduledDate?.toISOString().slice(0, 10) ?? null,
      sportType: String(row.sportType),
      name: row.name ?? null,
      status: String(row.status),
      estimatedLoad:
        row.estimatedLoad == null ? null : Number(row.estimatedLoad),
      updatedAt: row.updatedAt.toISOString(),
    }));
  }

  private async loadAttentionMappings(userId: string, limit: number) {
    const rows = await this.plans.findMappings({
      where: {
        userId,
        remoteDeletedAt: null,
        syncState: { in: ['FAILED', 'CONFLICT', 'LOCAL_CHANGED'] },
      },
      orderBy: [{ updatedAt: 'desc' }],
      take: limit,
      select: {
        planWorkoutId: true,
        provider: true,
        syncState: true,
        lastError: true,
        updatedAt: true,
      },
    });
    return rows.map((row) => ({
      workoutId: row.planWorkoutId,
      provider: String(row.provider),
      syncState: String(row.syncState),
      hasError: Boolean(row.lastError),
      updatedAt: row.updatedAt.toISOString(),
    }));
  }

  private async loadCalendarMarkers(
    userId: string,
    sinceDate: Date,
    now: Date,
    limit: number,
  ) {
    const horizonEnd = new Date(now.getTime() + 14 * 86_400_000);
    const rows = await this.prisma.calendarDayMarker.findMany({
      where: {
        userId,
        OR: [
          { updatedAt: { gte: sinceDate } },
          { date: { gte: sinceDate, lte: horizonEnd } },
        ],
      },
      orderBy: [{ date: 'asc' }],
      take: limit,
      select: {
        date: true,
        type: true,
        note: true,
        updatedAt: true,
      },
    });
    return rows.map((row) => ({
      date: row.date.toISOString().slice(0, 10),
      type: String(row.type),
      note: row.note ?? null,
      updatedAt: row.updatedAt.toISOString(),
    }));
  }

  private async loadHealthUpdates(userId: string, sinceDate: Date, now: Date) {
    const diffDays = Math.ceil(
      (now.getTime() - sinceDate.getTime()) / 86_400_000,
    );
    const days = Math.min(Math.max(diffDays, 7), 30);
    const overview = await this.health.getOverview(userId, days);
    const latestByMetric = new Map<
      string,
      {
        type: string;
        date: string;
        value: number;
        unit: string | null;
        provider: string | null;
      }
    >();
    const baselineSums = new Map<string, { sum: number; count: number }>();

    for (const day of overview.days) {
      for (const metric of day.metrics) {
        if (!HEALTH_WATCH_METRICS.has(metric.type)) continue;
        const current = latestByMetric.get(metric.type);
        if (!current || day.date >= current.date) {
          latestByMetric.set(metric.type, {
            type: metric.type,
            date: day.date,
            value: metric.value,
            unit: metric.unit,
            provider: metric.provider,
          });
        }
        const stat = baselineSums.get(metric.type) ?? { sum: 0, count: 0 };
        stat.sum += metric.value;
        stat.count += 1;
        baselineSums.set(metric.type, stat);
      }
    }

    const notables: Array<{
      type: string;
      date: string;
      value: number;
      baselineAverage: number;
      deltaPercent: number;
      direction: 'above_baseline' | 'below_baseline';
    }> = [];
    for (const [type, latest] of latestByMetric.entries()) {
      const stat = baselineSums.get(type);
      if (!stat || stat.count < 4) continue;
      const avg = stat.sum / stat.count;
      if (!Number.isFinite(avg) || avg <= 0) continue;
      const deltaPercent = Math.round(((latest.value - avg) / avg) * 1000) / 10;
      if (Math.abs(deltaPercent) >= 12) {
        notables.push({
          type,
          date: latest.date,
          value: latest.value,
          baselineAverage: Math.round(avg * 10) / 10,
          deltaPercent,
          direction: deltaPercent > 0 ? 'above_baseline' : 'below_baseline',
        });
      }
    }

    return {
      startDate: overview.startDate,
      endDate: overview.endDate,
      latestMetrics: [...latestByMetric.values()],
      notableDeviations: notables.slice(0, 10),
    };
  }

  private async loadMemoryStatus(userId: string, sinceDate: Date) {
    const documents = this.resolveMemoryDocuments();
    const preferences = this.resolveMemoryPreferences();
    if (!documents || !preferences || !(await preferences.isEnabled(userId)))
      return null;
    const doc = await documents.read(userId);
    return {
      enabled: true,
      version: doc.version,
      updatedAt: doc.updatedAt.toISOString(),
      changedSinceQuery: doc.updatedAt >= sinceDate,
      characterCount: doc.markdown.length,
    };
  }
}
