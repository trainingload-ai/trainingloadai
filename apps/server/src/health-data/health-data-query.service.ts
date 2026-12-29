import {
  HEALTH_HRV_TYPES,
  type HealthIntradayMetricKey,
} from '@shared/health-overview';
import { consolidateHealthCandidates } from './health-data-ingest.service';
import { resolveHealthFactProviders } from './health-data-provider-policy.port';
import {
  healthDailyFactSourceWhere,
  healthSessionFactSourceWhere,
} from './health-fact-eligibility';
import {
  healthProjectionFingerprint,
  isHealthSnapshotReady,
} from './health-projection-fingerprint';
import { coachingHealthReadiness } from './health-coaching-readiness';
/**
 * 健康数据面板的读取模型。
 *
 * 每日响应来自已经完成 provider 选优的 `UserDailyHealthMetric`。日内响应沿用相同
 * 的已选 provider，并且只读取有效时序行；如果某个 provider 只提供每日事实，
 * 则返回一个每日点，而不是伪造日内曲线。
 */
import { BadRequestException, Injectable, Optional } from '@nestjs/common';
import {
  BodyMetricType,
  HealthMetricType,
  type HealthDataProvider,
} from '@prisma/client';
import { UserQueryService } from '@/api/user/user-query.service';
import { activityCalendarYmdInZone } from '@/api/plan/plan-link-calendar.util';
import { healthLocalDayBounds } from './health-local-day';
import { HealthSeriesStorageService } from './health-series-storage.service';
import { HealthDataRepository } from './persistence/health-data.repository';
import { SleepClassificationService } from './sleep/sleep-classification.service';
import { AthleteClockService } from '@/timezone/athlete-clock.service';

const OVERVIEW_METRIC_TYPES = [
  'RESTING_HEART_RATE_BPM',
  'HRV_SDNN_MS',
  'HRV_RMSSD_MS',
  'SLEEP_IN_BED_SECONDS',
  'SLEEP_ASLEEP_SECONDS',
  'SLEEP_AWAKE_SECONDS',
  'SLEEP_CORE_SECONDS',
  'SLEEP_DEEP_SECONDS',
  'SLEEP_REM_SECONDS',
  'SLEEP_SCORE',
  'SLEEP_AVG_HEART_RATE_BPM',
  'STEP_COUNT',
  'DIETARY_ENERGY_KCAL',
  'DIETARY_CARBOHYDRATE_G',
  'DIETARY_FAT_G',
  'DIETARY_PROTEIN_G',
  'HYDRATION_ML',
  'SKIN_TEMPERATURE_DELTA_C',
  'ACTIVE_ENERGY_KCAL',
  'ACTIVE_DURATION_SECONDS',
  'STRESS_LEVEL_AVG',
  'STRESS_LEVEL_MAX',
  'SPO2_AVG_PERCENT',
  'SPO2_MIN_PERCENT',
  'BODY_BATTERY_LATEST',
  'BODY_BATTERY_MIN',
  'BODY_BATTERY_MAX',
] as const;

function dateKey(value: Date) {
  return value.toISOString().slice(0, 10);
}

const INTRADAY_METRICS = {
  hrv: {
    metricCode: 'hrv_rmssd_ms',
    dailyTypes: [HealthMetricType.HRV_RMSSD_MS, HealthMetricType.HRV_SDNN_MS],
  },
  restingHeartRate: {
    metricCode: 'resting_heart_rate_bpm',
    dailyTypes: [HealthMetricType.RESTING_HEART_RATE_BPM],
  },
  stress: {
    metricCode: 'stress_level',
    dailyTypes: [
      HealthMetricType.STRESS_LEVEL_AVG,
      HealthMetricType.STRESS_LEVEL_MAX,
    ],
  },
  bodyBattery: {
    metricCode: 'body_battery_level',
    dailyTypes: [
      HealthMetricType.BODY_BATTERY_LATEST,
      HealthMetricType.BODY_BATTERY_MAX,
    ],
  },
} as const;

/** 支持的日内 API 指标键；`sleep` 会解析规范 session 和 segment。 */
export type { HealthIntradayMetricKey };

function requestedDate(value: string) {
  const parsed = /^\d{4}-\d{2}-\d{2}$/.test(value)
    ? new Date(`${value}T00:00:00.000Z`)
    : null;
  if (parsed && !Number.isNaN(parsed.getTime()) && dateKey(parsed) === value)
    return parsed;
  throw new BadRequestException('endDate must be YYYY-MM-DD');
}

/** 基于规范读取模型构建有界的每日及日内健康响应。 */
@Injectable()
export class HealthDataQueryService {
  constructor(
    private readonly seriesStorage: HealthSeriesStorageService,
    private readonly health: HealthDataRepository,
    private readonly athleteClock: AthleteClockService,
    private readonly sleep: SleepClassificationService,
    @Optional() private readonly users?: UserQueryService,
  ) {}

  /** A bounded coaching view of current selected observations and their use limits. */
  async getCoachingFacts(
    userId: string,
    endDate?: string,
    asOf = new Date(),
    days = 7,
  ) {
    return this.readWindow(userId, endDate, asOf, days, 'coaching');
  }

  private async readWindow(
    userId: string,
    endDate: string | undefined,
    asOf: Date,
    days: number,
    view: 'coaching' | 'overview',
  ) {
    const overview = view === 'overview';
    const metricFilter = overview
      ? { metricType: { in: [...OVERVIEW_METRIC_TYPES] } }
      : {};
    const to = endDate ?? (await this.athleteClock.todayYmd(userId));
    const end = requestedDate(to);
    const windowDays = Math.min(90, Math.max(7, Math.trunc(days) || 7));
    const start = new Date(end);
    start.setUTCDate(start.getUTCDate() - windowDays + 1);
    const [rows, sessions, unprojected] = await this.health.runTransaction(
      (tx) =>
        Promise.all([
          this.health.dailyMetrics(tx).findMany({
            where: {
              userId,
              ...metricFilter,
              date: { gte: start, lte: end },
              OR: [
                { semanticVersion: { gt: 0 } },
                {
                  value: { not: null },
                  sources: {
                    some: {
                      ...healthDailyFactSourceWhere(),
                      deletedAt: null,
                      projectToDaily: true,
                    },
                  },
                },
              ],
            },
            orderBy: [{ date: 'desc' }, { metricType: 'asc' }],
            select: {
              id: true,
              date: true,
              metricType: true,
              value: true,
              unit: true,
              timezone: true,
              selectedProvider: true,
              sourceBreakdown: true,
              semanticVersion: true,
              semanticHash: true,
              revisions: {
                orderBy: { version: 'desc' },
                take: overview ? 1 : 2,
                select: {
                  version: true,
                  semanticHash: true,
                  status: true,
                  selectedProvider: true,
                  value: true,
                  unit: true,
                  timezone: true,
                  evidence: true,
                },
              },
              sources: {
                where: {
                  ...healthDailyFactSourceWhere(),
                  deletedAt: null,
                  projectToDaily: true,
                },
                select: {
                  id: true,
                  provider: true,
                  externalId: true,
                  value: true,
                  unit: true,
                  timezone: true,
                  sourceName: true,
                  sourcePriority: true,
                  sourceUpdatedAt: true,
                  sourceNamespace: true,
                  aggregation: true,
                  metadata: true,
                  startTime: true,
                  endTime: true,
                  snapshotId: true,
                  snapshot: { select: { manifest: true } },
                },
              },
            },
          }),
          // Pending canonical sessions are coaching evidence only. The overview
          // gets its sleep summaries from the same classifier as the sleep sheet.
          overview
            ? Promise.resolve([])
            : this.health.sessions(tx).findMany({
                where: {
                  userId,
                  deletedAt: null,
                  sessionType: { in: ['SLEEP', 'NAP'] },
                  calendarDate: { gte: start, lte: end },
                  selectedSource: {
                    ...healthSessionFactSourceWhere(),
                    deletedAt: null,
                  },
                },
                orderBy: [{ startTime: 'desc' }, { id: 'asc' }],
                take: 40,
                select: {
                  id: true,
                  sessionType: true,
                  calendarDate: true,
                  startTime: true,
                  endTime: true,
                  durationSeconds: true,
                  summary: true,
                  selectedProvider: true,
                  selectedSource: {
                    select: {
                      id: true,
                      summary: true,
                      metadata: true,
                      startTime: true,
                      endTime: true,
                      durationSeconds: true,
                      snapshotId: true,
                      snapshot: { select: { manifest: true } },
                    },
                  },
                },
              }),
          this.health.samples(tx).findMany({
            where: {
              userId,
              ...metricFilter,
              localDate: { gte: start, lte: end },
              dailyMetricId: null,
              deletedAt: null,
              projectToDaily: true,
              ...healthDailyFactSourceWhere(),
              value: { not: null },
            },
            distinct: ['localDate', 'metricType'],
            orderBy: [
              { localDate: 'desc' },
              { metricType: 'asc' },
              { id: 'asc' },
            ],
            select: { localDate: true, metricType: true },
          }),
        ]),
      { isolationLevel: 'RepeatableRead' },
    );
    const pending: Array<{
      key: string;
      date: string;
      metric: string;
      reason: string;
    }> = unprojected.map((sample) => ({
      key: `daily:${dateKey(sample.localDate)}:${sample.metricType}`,
      date: dateKey(sample.localDate),
      metric: sample.metricType,
      reason: 'DAILY_PROJECTION_PENDING',
    }));
    const unprojectedKeys = new Set(
      unprojected.map(
        (sample) => `${dateKey(sample.localDate)}:${sample.metricType}`,
      ),
    );
    const withdrawn: Array<{
      key: string;
      date: string;
      metric: string;
      factVersion: number;
    }> = [];
    const publishedChanges: Array<{
      key: string;
      date: string;
      metric: string;
      previousVersion: number | null;
      version: number;
      status: 'AVAILABLE' | 'WITHDRAWN';
    }> = [];
    const observations = rows.flatMap((row) => {
      const scope = {
        key: row.id,
        date: dateKey(row.date),
        metric: row.metricType,
      };
      if (unprojectedKeys.has(`${scope.date}:${scope.metric}`)) return [];
      const markPending = () => {
        pending.push({
          ...scope,
          reason: 'NORMALIZATION_OR_DAILY_PROJECTION_PENDING',
        });
        return [];
      };
      const published = row.semanticVersion > 0;
      const decision = row.revisions?.[0];
      if (
        published &&
        (!decision ||
          decision.version !== row.semanticVersion ||
          decision.semanticHash !== row.semanticHash ||
          decision.value !== row.value ||
          decision.selectedProvider !== row.selectedProvider)
      )
        return markPending();
      if (decision?.status === 'WITHDRAWN') {
        withdrawn.push({ ...scope, factVersion: decision.version });
        publishedChanges.push({
          ...scope,
          previousVersion: row.revisions[1]?.version ?? null,
          version: decision.version,
          status: decision.status,
        });
        return [];
      }
      const stored = decision ?? row;
      if (
        stored.value == null ||
        !Number.isFinite(stored.value) ||
        !stored.selectedProvider
      )
        return [];
      const breakdown = row.sourceBreakdown as Record<
        string,
        { inputFingerprint?: string }
      > | null;
      const byProvider = new Map<string, typeof row.sources>();
      for (const source of row.sources) {
        const sources = byProvider.get(source.provider) ?? [];
        sources.push(source);
        byProvider.set(source.provider, sources);
      }
      const sources = byProvider.get(stored.selectedProvider);
      if (!sources) return published ? markPending() : [];
      if (published) {
        const currentProof =
          byProvider.size === Object.keys(breakdown ?? {}).length &&
          [...byProvider].every(
            ([provider, records]) =>
              breakdown?.[provider]?.inputFingerprint ===
                healthProjectionFingerprint(records, false) &&
              records.every(isHealthSnapshotReady),
          );
        if (!currentProof) return markPending();
      } else {
        const proof = breakdown?.[stored.selectedProvider]?.inputFingerprint;
        const legacy = proof ? null : consolidateHealthCandidates(sources);
        const matches = proof
          ? proof === healthProjectionFingerprint(sources)
          : legacy?.value === stored.value && legacy?.unit === stored.unit;
        if (!matches || !sources.every(isHealthSnapshotReady))
          return markPending();
      }
      const evidence = decision?.evidence;
      const comparabilityUnverified =
        evidence && typeof evidence === 'object' && !Array.isArray(evidence)
          ? evidence.comparabilityUnverified === true
          : byProvider.size > 1;
      if (decision)
        publishedChanges.push({
          ...scope,
          previousVersion: row.revisions[1]?.version ?? null,
          version: decision.version,
          status: decision.status,
        });
      return [
        coachingHealthReadiness(
          {
            ...scope,
            value: stored.value,
            unit: stored.unit,
            timezone: stored.timezone,
            provider: stored.selectedProvider,
            evidenceRevision:
              decision?.semanticHash ??
              healthProjectionFingerprint(sources, false),
            ...(decision ? { factVersion: decision.version } : {}),
            alternativeSources: comparabilityUnverified
              ? 'COMPARABILITY_UNVERIFIED'
              : undefined,
          },
          asOf,
        ),
      ];
    });
    sessions.forEach((row) => {
      if (
        !row.selectedSource ||
        !isHealthSnapshotReady(row.selectedSource) ||
        row.durationSeconds !== row.selectedSource.durationSeconds ||
        row.startTime.getTime() !== row.selectedSource.startTime.getTime() ||
        row.endTime.getTime() !== row.selectedSource.endTime.getTime() ||
        JSON.stringify(row.summary ?? null) !==
          JSON.stringify(row.selectedSource.summary ?? null)
      ) {
        pending.push({
          key: row.id,
          date: dateKey(row.calendarDate ?? row.endTime),
          metric: 'SLEEP_SESSION_SECONDS',
          reason: 'NORMALIZATION_OR_SESSION_PROJECTION_PENDING',
        });
        return;
      }
    });
    const sleepClassification = await this.sleep.getWindow(
      userId,
      dateKey(start),
      to,
      asOf,
    );
    const sleepSessions = overview
      ? []
      : sleepClassification.sessions.flatMap((row) =>
          row.confirmedAsleepSeconds == null
            ? []
            : [
                {
                  ...coachingHealthReadiness(
                    {
                      key: row.id,
                      date: row.date,
                      provider: row.provider,
                      metric: 'SLEEP_SESSION_SECONDS',
                      value: row.confirmedAsleepSeconds,
                      unit: 's',
                      evidenceRevision: row.classification.inputRevision,
                      range: { start: row.startTime, end: row.endTime },
                      sourceStatus: row.sourceStatus,
                    },
                    asOf,
                  ),
                  classification: row.classification,
                },
              ],
        );
    return {
      policy: 'health-coaching-observation-v3',
      window: { from: dateKey(start), to },
      observations,
      sleepSessions,
      sleepClassification,
      withdrawn,
      publishedChanges,
      pending,
      truncated: sessions.length === 40,
      limitations: [
        'Sleep totals, stages and scores are independent reported observations; source completion is unverified.',
        'Sources with unverified comparability do not count as independent confirmation.',
        'Missing data is unknown. Daily cumulative values are partial observations, not full-day totals.',
      ],
    };
  }

  /** Replay durable publication references for a fact owned by the requesting athlete. */
  async listDailyFactPublications(
    userId: string,
    factId: string,
    afterVersion = 0,
  ) {
    const row = await this.health.dailyMetrics().findFirst({
      where: { userId, id: factId },
      select: {
        date: true,
        metricType: true,
        revisions: {
          where: { version: { gt: afterVersion } },
          orderBy: { version: 'asc' },
          take: 50,
          select: { version: true, status: true },
        },
      },
    });
    return (
      row?.revisions.map((revision) => ({
        key: factId,
        date: dateKey(row.date),
        metric: row.metricType,
        previousVersion: revision.version > 1 ? revision.version - 1 : null,
        ...revision,
      })) ?? []
    );
  }

  /** Read both days atomically, but apply metric priority and provider per day. */
  private async selectedDailyMetrics(
    userId: string,
    dates: Date[],
    metricTypes: readonly HealthMetricType[],
  ) {
    const rows = await this.health.dailyMetrics().findMany({
      where: {
        userId,
        date: { in: dates },
        metricType: { in: [...metricTypes] },
        value: { not: null },
        OR: resolveHealthFactProviders().map((provider) => ({
          selectedProvider: provider,
          sources: {
            some: {
              ...healthDailyFactSourceWhere(),
              provider,
              deletedAt: null,
              projectToDaily: true,
            },
          },
        })),
      },
      select: { date: true, metricType: true, selectedProvider: true },
    });
    const selected = new Map<number, (typeof rows)[number]>();
    for (const date of dates) {
      for (const type of metricTypes) {
        const match = rows.find(
          (row) =>
            row.date.getTime() === date.getTime() && row.metricType === type,
        );
        if (match) {
          selected.set(date.getTime(), match);
          break;
        }
      }
    }
    return selected;
  }

  /** 为未提供时序存储的 provider 读取每日来源事实。 */
  private async selectedCandidatePoints(args: {
    userId: string;
    date: Date;
    metricType: HealthMetricType;
    provider: HealthDataProvider;
  }) {
    const samples = await this.health.samples().findMany({
      where: {
        userId: args.userId,
        localDate: args.date,
        metricType: args.metricType,
        ...healthDailyFactSourceWhere(),
        provider: args.provider,
        deletedAt: null,
        projectToDaily: true,
        OR: [
          { snapshotId: null },
          {
            snapshot: {
              manifest: { path: ['status'], equals: 'READY' },
            },
          },
        ],
        value: { not: null },
      },
      orderBy: [{ sourcePriority: 'desc' }, { startTime: 'asc' }],
      select: {
        startTime: true,
        endTime: true,
        value: true,
        provider: true,
      },
    });
    return samples
      .filter(
        (sample): sample is typeof sample & { value: number } =>
          sample.value != null && Number.isFinite(sample.value),
      )
      .map((sample) => ({
        time: sample.startTime.toISOString(),
        endTime: sample.endTime.toISOString(),
        value: sample.value,
        provider: sample.provider,
      }));
  }

  /**
   * 返回以 `requestedEndDate` 结束、包含首尾的 7–90 个本地日期键。
   * 缺失日期使用空指标数组表示，以保持图表横轴稳定。
   */
  async getOverview(
    userId: string,
    requestedDays = 30,
    requestedEndDate?: string,
  ) {
    const days = Math.min(90, Math.max(7, Math.round(requestedDays || 30)));
    const end = requestedDate(
      requestedEndDate ?? (await this.athleteClock.todayYmd(userId)),
    );
    const start = new Date(end);
    start.setUTCDate(start.getUTCDate() - days + 1);

    const { observations, sleepClassification } = await this.readWindow(
      userId,
      dateKey(end),
      new Date(),
      days,
      'overview',
    );
    const sleepByDate = new Map(
      sleepClassification.days.map((day) => [day.date, day]),
    );
    const overviewMetrics = new Set<string>(OVERVIEW_METRIC_TYPES);
    const grouped = new Map<
      string,
      {
        date: string;
        timezone: string | null;
        metrics: Array<{
          type: string;
          value: number;
          unit: string | null;
          provider: string | null;
        }>;
      }
    >();

    for (const row of observations) {
      if (!overviewMetrics.has(row.metric)) continue;
      const day = grouped.get(row.date) ?? {
        date: row.date,
        timezone: row.timezone ?? null,
        metrics: [],
      };
      day.metrics.push({
        type: row.metric,
        value: row.value,
        unit: row.unit,
        provider: row.provider,
      });
      grouped.set(row.date, day);
    }

    const overviewDays: Array<{
      date: string;
      timezone: string | null;
      metrics: Array<{
        type: string;
        value: number;
        unit: string | null;
        provider: string | null;
      }>;
    }> = [];
    const cursor = new Date(start);
    while (cursor <= end) {
      const key = dateKey(cursor);
      overviewDays.push(
        grouped.get(key) ?? {
          date: key,
          timezone: null,
          metrics: [],
        },
      );
      cursor.setUTCDate(cursor.getUTCDate() + 1);
    }

    return {
      startDate: dateKey(start),
      endDate: dateKey(end),
      days: overviewDays.map((day) => ({
        ...day,
        sleepSummary: sleepByDate.get(day.date),
      })),
    };
  }

  /**
   * 返回已选 provider 的有效日内序列；`sleep` 则返回规范睡眠 session。
   * `requestedEndDate` 是日期键，不是绝对时刻。
   */
  async getIntraday(
    userId: string,
    key: HealthIntradayMetricKey,
    requestedEndDate?: string,
    requestedHrvType?: string,
  ) {
    if (
      key !== 'sleep' &&
      !Object.prototype.hasOwnProperty.call(INTRADAY_METRICS, key)
    ) {
      throw new BadRequestException(`Unsupported health metric: ${key}`);
    }

    const hrvType = HEALTH_HRV_TYPES.find((type) => type === requestedHrvType);
    if (requestedHrvType !== undefined && (key !== 'hrv' || !hrvType)) {
      throw new BadRequestException('Unsupported HRV metric type');
    }
    const currentDate = requestedDate(
      requestedEndDate ?? (await this.athleteClock.todayYmd(userId)),
    );
    const previousDate = new Date(currentDate);
    previousDate.setUTCDate(previousDate.getUTCDate() - 1);

    if (key === 'sleep') {
      const sleepClassification = await this.sleep.getWindow(
        userId,
        dateKey(previousDate),
        dateKey(currentDate),
      );
      const pointsFor = (date: Date) => {
        const classified = sleepClassification.sessions.filter(
          (session) => session.date === dateKey(date),
        );
        const points = classified.flatMap((session) => {
          const context = {
            provider: session.provider,
            sessionId: session.id,
            classification: session.classification,
          };
          return session.segments.length > 0
            ? session.segments.map((segment) => ({
                ...context,
                time: segment.startTime,
                endTime: segment.endTime,
                value: segment.durationSeconds,
                stage: segment.stage,
                summaryOnly: false,
              }))
            : [
                {
                  ...context,
                  time: session.startTime,
                  endTime: session.endTime,
                  value: session.asleepSeconds ?? session.elapsedSeconds,
                  stage: session.asleepSeconds == null ? 'in_bed' : 'sleep',
                  summaryOnly: true,
                },
              ];
        });
        return points;
      };
      const current = pointsFor(currentDate);
      const previous = pointsFor(previousDate);
      return {
        key,
        granularity: 'intraday' as const,
        currentDate: dateKey(currentDate),
        previousDate: dateKey(previousDate),
        current,
        previous,
        sleepClassification,
      };
    }

    const config = INTRADAY_METRICS[key];
    const daily = await this.selectedDailyMetrics(
      userId,
      [currentDate, previousDate],
      hrvType ? [hrvType] : config.dailyTypes,
    );
    const readSeries = async (date: Date) => {
      const selected = daily.get(date.getTime());
      if (!selected?.selectedProvider) return [];
      const rows = await this.seriesStorage.readMetricRows({
        userId,
        metricCode:
          selected.metricType === HealthMetricType.HRV_SDNN_MS
            ? 'hrv_sdnn_ms'
            : config.metricCode,
        localDates: [date],
        provider: selected.selectedProvider,
      });
      if (rows.length > 0) {
        return rows
          .filter((row) => row.value != null && Number.isFinite(row.value))
          .map((row) => ({
            time: new Date(row.timestampUtcMs).toISOString(),
            endTime:
              row.endTimestampUtcMs == null
                ? undefined
                : new Date(row.endTimestampUtcMs).toISOString(),
            value: row.value!,
            provider: selected.selectedProvider,
          }));
      }

      // 某些 provider 只提供每日候选，此时保留为单个点，不伪造日内曲线。
      const candidates = await this.selectedCandidatePoints({
        userId,
        date,
        metricType: selected.metricType,
        provider: selected.selectedProvider,
      });
      return candidates.map((point) => ({ ...point, summaryOnly: true }));
    };

    const [current, previous] = await Promise.all([
      readSeries(currentDate),
      readSeries(previousDate),
    ]);
    return {
      key,
      ...(hrvType ? { hrvType } : {}),
      granularity: 'intraday' as const,
      currentDate: dateKey(currentDate),
      previousDate: dateKey(previousDate),
      current,
      previous,
    };
  }

  /**
   * Return bounded daily body weight history (kg) merged from canonical health
   * daily facts (BODY_MASS_KG) and user body-metric entries (WEIGHT).
   * Manual/profile body-metric records take precedence on the same local day.
   */
  async getBodyWeightHistory(
    userId: string,
    requestedDays = 365,
    requestedEndDate?: string,
  ): Promise<{
    startDate: string;
    endDate: string;
    points: Array<{ date: string; value: number; source: 'HEALTH' | 'MANUAL' }>;
    latestValue: number | null;
    latestDate: string | null;
  }> {
    const days = Math.min(366, Math.max(7, Math.round(requestedDays || 365)));
    let timezone = 'UTC';
    let todayYmd: string;
    if (requestedEndDate) {
      todayYmd = dateKey(requestedDate(requestedEndDate));
      timezone = (await this.athleteClock.preferredTimezone(userId)) ?? 'UTC';
    } else if (typeof this.athleteClock.resolve === 'function') {
      const clock = await this.athleteClock.resolve({ userId });
      todayYmd = clock.localDate;
      timezone = clock.timezone;
    } else {
      todayYmd = await this.athleteClock.todayYmd(userId);
    }

    const end = requestedDate(todayYmd);
    const start = new Date(end);
    start.setUTCDate(start.getUTCDate() - days + 1);
    const startYmd = dateKey(start);
    const endYmd = dateKey(end);
    const fromInstant = healthLocalDayBounds(startYmd, timezone).start;
    const untilInstant = healthLocalDayBounds(endYmd, timezone).end;

    const [healthRows, bodyRows] = await Promise.all([
      this.health.dailyMetrics().findMany({
        where: {
          userId,
          metricType: HealthMetricType.BODY_MASS_KG,
          date: { gte: start, lte: end },
          value: { not: null },
        },
        orderBy: { date: 'asc' },
        select: {
          date: true,
          value: true,
          semanticVersion: true,
          revisions: {
            orderBy: { version: 'desc' },
            take: 1,
            select: { status: true, value: true },
          },
        },
      }),
      this.users
        ? this.users.bodyMetrics().findMany({
            where: {
              userId,
              type: BodyMetricType.WEIGHT,
              effectiveDate: { gte: fromInstant, lt: untilInstant },
            },
            orderBy: [
              { effectiveDate: 'asc' },
              { createdAt: 'asc' },
              { id: 'asc' },
            ],
            select: {
              effectiveDate: true,
              value: true,
              changeSource: true,
              originExternalId: true,
            },
          })
        : Promise.resolve([]),
    ]);

    const byDay = new Map<
      string,
      { date: string; value: number; source: 'HEALTH' | 'MANUAL' }
    >();

    for (const row of healthRows) {
      const latestRevision = row.revisions?.[0];
      if (latestRevision?.status === 'WITHDRAWN') continue;
      const numeric =
        row.semanticVersion > 0 && latestRevision
          ? latestRevision.value
          : row.value;
      if (
        typeof numeric !== 'number' ||
        !Number.isFinite(numeric) ||
        numeric <= 0
      ) {
        continue;
      }
      const day = dateKey(row.date);
      if (day < startYmd || day > endYmd) continue;
      const rounded = Math.round(numeric * 100) / 100;
      byDay.set(day, { date: day, value: rounded, source: 'HEALTH' });
    }

    for (const row of bodyRows) {
      const numeric = Number(row.value);
      if (!Number.isFinite(numeric) || numeric <= 0) continue;
      // Monthly baseline SYSTEM_CALCULATED rows are profile baselines, not manual
      // weigh-ins; never label them MANUAL or overwrite same-day measured HEALTH data (MB04).
      const isMonthlyAutoBaseline =
        row.changeSource === 'SYSTEM_CALCULATED' ||
        (typeof row.originExternalId === 'string' &&
          row.originExternalId.startsWith('monthly-health-baseline:'));
      if (isMonthlyAutoBaseline) continue;
      const day =
        activityCalendarYmdInZone(row.effectiveDate, timezone) ??
        dateKey(row.effectiveDate);
      const rounded = Math.round(numeric * 100) / 100;
      if (day < startYmd || day > endYmd) continue;
      byDay.set(day, { date: day, value: rounded, source: 'MANUAL' });
    }

    const points = Array.from(byDay.values()).sort((a, b) =>
      a.date.localeCompare(b.date),
    );
    const latest =
      points[points.length - 1] ??
      (await this.previousManualWeight(userId, fromInstant, timezone));

    return {
      startDate: startYmd,
      endDate: endYmd,
      points,
      latestValue: latest?.value ?? null,
      latestDate: latest?.date ?? null,
    };
  }

  /** Preserve the last known manual weight when the visible window is empty. */
  private async previousManualWeight(
    userId: string,
    before: Date,
    timezone: string,
  ) {
    if (!this.users) return null;
    const size = 16;
    let cursor: string | undefined;
    for (;;) {
      const page = await this.users.bodyMetrics().findMany({
        where: {
          userId,
          type: BodyMetricType.WEIGHT,
          effectiveDate: { lt: before },
          OR: [
            { changeSource: null },
            { changeSource: { not: 'SYSTEM_CALCULATED' } },
          ],
        },
        orderBy: [
          { effectiveDate: 'desc' },
          { createdAt: 'desc' },
          { id: 'desc' },
        ],
        select: { id: true, effectiveDate: true, value: true },
        take: size,
        ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      });
      for (const row of page) {
        const value = Number(row.value);
        if (!Number.isFinite(value) || value <= 0) continue;
        return {
          date:
            activityCalendarYmdInZone(row.effectiveDate, timezone) ??
            dateKey(row.effectiveDate),
          value: Math.round(value * 100) / 100,
        };
      }
      // Only old rows with malformed text weights can require a second page.
      if (page.length < size) return null;
      cursor = page[page.length - 1].id;
    }
  }
}
