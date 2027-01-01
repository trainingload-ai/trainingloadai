import { createHash } from 'node:crypto';
import { Injectable, Logger } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import {
  BodyMetricType,
  CalendarDayMarkerType,
  ChangeSource,
  HealthMetricType,
  MetricSource,
  NotificationKind,
  Prisma,
  SportType,
  UserFitnessMetricType,
} from '@prisma/client';
import { recordPlanWorkoutChangeRevision } from '@/api/plan/application/plan-workout-change';
import {
  emitUserFitnessContextChanged,
  emitUserFitnessInvalidated,
  UserFitnessContextChangedEvent,
  UserFitnessInvalidatedEvent,
} from '@/api/user/events/user-fitness.events';
import {
  excludeSystemCalculatedManualMirror,
  rejectSystemCalculatedManualWrite,
  withoutSystemCalculatedManualMirrors,
} from '@/api/user/fitness-metric-adoption';
import { sanitizeMetricOriginPayload } from '@/api/user/metric-origin-payload';
import { selectEffectiveFitnessMetric } from '@/api/user/fitness-metric-selection';
import { validateFitnessMetricCandidate } from '@/api/user/fitness-metric-validator';
import { UserQueryService } from '@/api/user/user-query.service';
import { healthLocalDateKey } from '@/health-data/health-local-day';
import { HealthDataRepository } from '@/health-data/persistence/health-data.repository';
import { NotificationDomainService } from '@/notification/notification-domain.service';
import { lockFitnessUser } from '@/prisma/fitness-write-lock';
import { PrismaService } from '@/prisma/prisma.service';
import { AthleteClockService } from '@/timezone/athlete-clock.service';
import {
  buildMonthlyBaselineNotificationCopy,
  buildMonthlyBaselineNotificationDedupeKey,
  buildMonthlyBaselineOriginId,
  ensureNonMidnightInstant,
  evaluateMonthlyBaselineMetric,
  MONTHLY_BASELINE_ORIGIN_PREFIX,
  type MonthlyBaselineChangeSummary,
  type MonthlyBaselineEvaluationResult,
  type MonthlyBaselineMetric,
  type MonthlyBaselineSample,
  resolveMonthlyBaselineWindow,
} from './monthly-health-baseline.algorithm';

const REFERENCE_MAX_HR_SPORTS: readonly SportType[] = [
  SportType.RUN,
  SportType.CYCLING,
  SportType.SWIM,
];

export type MonthlyBaselineUserCalibrationResult = {
  userId: string;
  timezone: string;
  localDate: string;
  cycleMonth: string;
  restingHr: MonthlyBaselineEvaluationResult;
  weight: MonthlyBaselineEvaluationResult;
  updatedMetrics: MonthlyBaselineMetric[];
  notificationId: string | null;
  notificationCreated: boolean;
};

function dateColumnKey(value: Date): string {
  return value.toISOString().slice(0, 10);
}

function sha256Hex(payload: unknown): string {
  return createHash('sha256').update(JSON.stringify(payload)).digest('hex');
}

function parsePositiveNumber(
  raw: string | number | null | undefined,
): number | null {
  if (raw == null) return null;
  const parsed = typeof raw === 'number' ? raw : Number(raw);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

type PendingDownstreamActions = {
  fitnessInvalidate?: boolean;
  planRevision?: boolean;
  bodyContextChange?: boolean;
};

function asJsonObject(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function readPendingDownstream(payload: unknown): PendingDownstreamActions {
  const raw = asJsonObject(asJsonObject(payload).pendingDownstream);
  return {
    ...(raw.fitnessInvalidate === true ? { fitnessInvalidate: true } : {}),
    ...(raw.planRevision === true ? { planRevision: true } : {}),
    ...(raw.bodyContextChange === true ? { bodyContextChange: true } : {}),
  };
}

function extractManualUpdatedAt(payload: unknown): Date | null {
  const raw = asJsonObject(payload).manualUpdatedAt;
  if (typeof raw !== 'string') return null;
  const parsed = new Date(raw);
  return Number.isFinite(parsed.getTime()) ? parsed : null;
}

@Injectable()
export class MonthlyHealthBaselineService {
  private readonly logger = new Logger(MonthlyHealthBaselineService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly health: HealthDataRepository,
    private readonly users: UserQueryService,
    private readonly athleteClock: AthleteClockService,
    private readonly notifications: NotificationDomainService,
    private readonly events: EventEmitter2,
  ) {}

  /**
   * Returns the local date keys of the latest monthly baseline calibration rows
   * (for RESTING_HR and WEIGHT) to help the scheduler check 30-day eligibility.
   */
  async getLastCalibrationLocalDates(
    userId: string,
    timezone: string,
  ): Promise<string[]> {
    const [latestRestingHr, latestWeight] = await Promise.all([
      this.users.fitnessMetrics().findFirst({
        where: {
          userId,
          type: UserFitnessMetricType.RESTING_HR,
          sport: SportType.UNKNOWN,
          source: MetricSource.AUTO,
          originExternalId: {
            startsWith: `${MONTHLY_BASELINE_ORIGIN_PREFIX}:`,
          },
        },
        orderBy: [{ recordedAt: 'desc' }, { createdAt: 'desc' }],
        select: { recordedAt: true },
      }),
      this.users.bodyMetrics().findFirst({
        where: {
          userId,
          type: BodyMetricType.WEIGHT,
          originExternalId: {
            startsWith: `${MONTHLY_BASELINE_ORIGIN_PREFIX}:`,
          },
        },
        orderBy: [{ effectiveDate: 'desc' }, { createdAt: 'desc' }],
        select: { effectiveDate: true },
      }),
    ]);

    const dates: string[] = [];
    if (latestRestingHr?.recordedAt) {
      dates.push(healthLocalDateKey(latestRestingHr.recordedAt, timezone));
    }
    if (latestWeight?.effectiveDate) {
      dates.push(healthLocalDateKey(latestWeight.effectiveDate, timezone));
    }
    return dates;
  }

  /**
   * Evaluates and applies monthly health baseline calibration for one athlete.
   * Covers strictly RESTING_HR and WEIGHT, persists updates atomically under
   * the per-user fitness lock, emits downstream context events, and sends one
   * deduplicated in-app light notification when at least one metric changes.
   */
  async calibrateUser(
    userId: string,
    now: Date = new Date(),
  ): Promise<MonthlyBaselineUserCalibrationResult> {
    const clock = await this.athleteClock.resolve({ userId, instant: now });
    const window = resolveMonthlyBaselineWindow(clock.localDate);
    const windowStartDate = new Date(
      `${window.windowStartInclusive}T00:00:00.000Z`,
    );
    const windowEndExclusiveDate = new Date(
      `${window.windowEndExclusive}T00:00:00.000Z`,
    );

    const effectiveAt = ensureNonMidnightInstant(clock.instant);
    const restingHrOriginId = buildMonthlyBaselineOriginId(
      window.cycleMonth,
      'RESTING_HR',
    );
    const weightOriginId = buildMonthlyBaselineOriginId(
      window.cycleMonth,
      'WEIGHT',
    );

    const txResult = await this.prisma.$transaction(async (tx) => {
      await lockFitnessUser(tx, userId);

      // Read daily facts (with latest revision status) and SICK markers inside the
      // locked transaction so concurrent withdrawals/markers cannot race with writes (MB08).
      const [
        dailyRows,
        sickMarkerRows,
        rawFitnessRows,
        recentManualRestingHrRows,
        latestAutoRestingHr,
        latestWeightRow,
        recentManualWeightRows,
        latestAutoWeight,
      ] = await Promise.all([
        this.health.dailyMetrics(tx).findMany({
          where: {
            userId,
            metricType: {
              in: [
                HealthMetricType.RESTING_HEART_RATE_BPM,
                HealthMetricType.BODY_MASS_KG,
              ],
            },
            date: {
              gte: windowStartDate,
              lt: windowEndExclusiveDate,
            },
            value: { not: null },
          },
          orderBy: { date: 'asc' },
          select: {
            date: true,
            metricType: true,
            value: true,
            semanticVersion: true,
            revisions: {
              orderBy: { version: 'desc' },
              take: 1,
              select: { status: true, value: true },
            },
          },
        }),
        (tx.calendarDayMarker ?? this.prisma.calendarDayMarker).findMany({
          where: {
            userId,
            type: CalendarDayMarkerType.SICK,
            date: {
              gte: windowStartDate,
              lt: windowEndExclusiveDate,
            },
          },
          select: { date: true },
        }),
        this.users.fitnessMetrics(tx).findMany({
          where: excludeSystemCalculatedManualMirror({
            userId,
            type: {
              in: [
                UserFitnessMetricType.RESTING_HR,
                UserFitnessMetricType.MAX_HR,
                UserFitnessMetricType.LTHR,
              ],
            },
            source: { in: [MetricSource.MANUAL, MetricSource.AUTO] },
          }),
          orderBy: [{ recordedAt: 'desc' }, { createdAt: 'desc' }],
        }),
        this.users.fitnessMetrics(tx).findMany({
          where: excludeSystemCalculatedManualMirror({
            userId,
            type: UserFitnessMetricType.RESTING_HR,
            sport: SportType.UNKNOWN,
            source: MetricSource.MANUAL,
            OR: [
              { changeSource: ChangeSource.USER_MANUAL },
              { changeSource: null, originProvider: null },
            ],
          }),
          orderBy: [{ createdAt: 'desc' }, { recordedAt: 'desc' }],
          take: 25,
          select: { recordedAt: true, createdAt: true, originPayload: true },
        }),
        this.users.fitnessMetrics(tx).findFirst({
          where: {
            userId,
            type: UserFitnessMetricType.RESTING_HR,
            sport: SportType.UNKNOWN,
            source: MetricSource.AUTO,
            originExternalId: {
              startsWith: `${MONTHLY_BASELINE_ORIGIN_PREFIX}:`,
            },
          },
          orderBy: [{ recordedAt: 'desc' }, { createdAt: 'desc' }],
          select: {
            id: true,
            recordedAt: true,
            originExternalId: true,
            originPayload: true,
          },
        }),
        this.users.bodyMetrics(tx).findFirst({
          where: { userId, type: BodyMetricType.WEIGHT },
          orderBy: [{ effectiveDate: 'desc' }, { createdAt: 'desc' }],
          select: { value: true },
        }),
        typeof this.users.bodyMetrics(tx).findMany === 'function'
          ? this.users.bodyMetrics(tx).findMany({
              where: {
                userId,
                type: BodyMetricType.WEIGHT,
                OR: [
                  { changeSource: ChangeSource.USER_MANUAL },
                  { changeSource: null, originProvider: null },
                ],
              },
              orderBy: [{ createdAt: 'desc' }, { effectiveDate: 'desc' }],
              take: 25,
              select: {
                effectiveDate: true,
                createdAt: true,
                originPayload: true,
              },
            })
          : this.users
              .bodyMetrics(tx)
              .findFirst({
                where: {
                  userId,
                  type: BodyMetricType.WEIGHT,
                  changeSource: ChangeSource.USER_MANUAL,
                },
                orderBy: [{ effectiveDate: 'desc' }, { createdAt: 'desc' }],
                select: {
                  effectiveDate: true,
                  createdAt: true,
                  originPayload: true,
                },
              })
              .then((row) => (row ? [row] : [])),
        this.users.bodyMetrics(tx).findFirst({
          where: {
            userId,
            type: BodyMetricType.WEIGHT,
            originExternalId: {
              startsWith: `${MONTHLY_BASELINE_ORIGIN_PREFIX}:`,
            },
          },
          orderBy: [{ effectiveDate: 'desc' }, { createdAt: 'desc' }],
          select: {
            id: true,
            effectiveDate: true,
            originExternalId: true,
            originPayload: true,
          },
        }),
      ]);

      const restingHrSamples: MonthlyBaselineSample[] = [];
      const weightSamples: MonthlyBaselineSample[] = [];
      for (const row of dailyRows) {
        const latestRev = (
          row as {
            semanticVersion?: number;
            revisions?: Array<{ status?: string; value?: number | null }>;
          }
        ).revisions?.[0];
        if (latestRev?.status === 'WITHDRAWN') continue;
        const rawVal =
          (row as { semanticVersion?: number }).semanticVersion &&
          (row as { semanticVersion?: number }).semanticVersion! > 0 &&
          latestRev
            ? latestRev.value
            : row.value;
        if (typeof rawVal !== 'number' || !Number.isFinite(rawVal)) {
          continue;
        }
        const sample = { dateKey: dateColumnKey(row.date), value: rawVal };
        if (row.metricType === HealthMetricType.RESTING_HEART_RATE_BPM) {
          restingHrSamples.push(sample);
        } else if (row.metricType === HealthMetricType.BODY_MASS_KG) {
          weightSamples.push(sample);
        }
      }

      const sickDateKeys = new Set(
        sickMarkerRows.map((row) => dateColumnKey(row.date)),
      );

      const fitnessRows = withoutSystemCalculatedManualMirrors(rawFitnessRows);
      const effectiveRestingHr = selectEffectiveFitnessMetric(
        fitnessRows,
        UserFitnessMetricType.RESTING_HR,
        SportType.UNKNOWN,
      );
      const effectiveUnknownMaxHr = selectEffectiveFitnessMetric(
        fitnessRows,
        UserFitnessMetricType.MAX_HR,
        SportType.UNKNOWN,
      );
      const unknownMaxHr = parsePositiveNumber(
        effectiveUnknownMaxHr?.value as number | null | undefined,
      );
      let referenceMaxHr = unknownMaxHr;
      if (referenceMaxHr == null) {
        const sportMaxHrs = REFERENCE_MAX_HR_SPORTS.map((sport) =>
          parsePositiveNumber(
            selectEffectiveFitnessMetric(
              fitnessRows,
              UserFitnessMetricType.MAX_HR,
              sport,
            )?.value as number | null | undefined,
          ),
        ).filter((value): value is number => value != null);
        if (sportMaxHrs.length > 0) {
          referenceMaxHr = Math.min(...sportMaxHrs);
        }
      }
      const referenceLthr = parsePositiveNumber(
        selectEffectiveFitnessMetric(
          fitnessRows,
          UserFitnessMetricType.LTHR,
          SportType.UNKNOWN,
        )?.value as number | null | undefined,
      );

      // Collect all manual edit timestamps (recordedAt, createdAt, and explicit
      // manualUpdatedAt from historical row edits) so editing an old record still
      // enforces the 30-day manual protection window (MB06).
      const manualRestingHrDates: string[] = [];
      for (const row of recentManualRestingHrRows) {
        manualRestingHrDates.push(
          healthLocalDateKey(row.recordedAt, clock.timezone),
          healthLocalDateKey(row.createdAt, clock.timezone),
        );
        const updatedAt = extractManualUpdatedAt(row.originPayload);
        if (updatedAt) {
          manualRestingHrDates.push(
            healthLocalDateKey(updatedAt, clock.timezone),
          );
        }
      }

      let restingHrEval = evaluateMonthlyBaselineMetric({
        metric: 'RESTING_HR',
        localToday: clock.localDate,
        samples: restingHrSamples,
        sickDateKeys,
        currentValue: parsePositiveNumber(
          effectiveRestingHr?.value as number | null | undefined,
        ),
        referenceMetrics: {
          maxHr: referenceMaxHr,
          lthr: referenceLthr,
        },
        lastManualDates: manualRestingHrDates,
        lastAutoCalibration: latestAutoRestingHr
          ? {
              localDate: healthLocalDateKey(
                latestAutoRestingHr.recordedAt,
                clock.timezone,
              ),
              originExternalId: latestAutoRestingHr.originExternalId,
            }
          : null,
      });

      // MB07: Before publishing global RESTING_HR, validate composed sport-specific
      // profiles for every sport that inherits global RESTING_HR so we never leave
      // a sport profile in an invalid state (e.g. lthr_too_close_to_resting_hr).
      if (restingHrEval.status === 'UPDATE') {
        const candidateRhr = restingHrEval.candidateValue;
        const candidateSports = new Set<SportType>([
          SportType.UNKNOWN,
          ...REFERENCE_MAX_HR_SPORTS,
          ...fitnessRows
            .map((row) => row.sport)
            .filter((sport): sport is SportType => Boolean(sport)),
        ]);
        for (const sport of candidateSports) {
          if (sport !== SportType.UNKNOWN) {
            const hasOwnSportRhr = fitnessRows.some(
              (row) =>
                row.type === UserFitnessMetricType.RESTING_HR &&
                row.sport === sport,
            );
            // Sports with their own RESTING_HR override do not inherit global RESTING_HR.
            if (hasOwnSportRhr) continue;
          }
          const composedMaxHr =
            parsePositiveNumber(
              selectEffectiveFitnessMetric(
                fitnessRows,
                UserFitnessMetricType.MAX_HR,
                sport,
              )?.value as number | null | undefined,
            ) ?? unknownMaxHr;
          const composedLthr =
            parsePositiveNumber(
              selectEffectiveFitnessMetric(
                fitnessRows,
                UserFitnessMetricType.LTHR,
                sport,
              )?.value as number | null | undefined,
            ) ?? referenceLthr;
          const ctx: Partial<Record<UserFitnessMetricType, number | null>> = {
            [UserFitnessMetricType.RESTING_HR]: candidateRhr,
            ...(composedMaxHr != null
              ? { [UserFitnessMetricType.MAX_HR]: composedMaxHr }
              : {}),
            ...(composedLthr != null
              ? { [UserFitnessMetricType.LTHR]: composedLthr }
              : {}),
          };
          const checks = [
            validateFitnessMetricCandidate(
              {
                type: UserFitnessMetricType.RESTING_HR,
                value: candidateRhr,
                sport,
              },
              ctx,
            ),
            ...(composedLthr != null
              ? [
                  validateFitnessMetricCandidate(
                    {
                      type: UserFitnessMetricType.LTHR,
                      value: composedLthr,
                      sport,
                    },
                    ctx,
                  ),
                ]
              : []),
            ...(composedMaxHr != null
              ? [
                  validateFitnessMetricCandidate(
                    {
                      type: UserFitnessMetricType.MAX_HR,
                      value: composedMaxHr,
                      sport,
                    },
                    ctx,
                  ),
                ]
              : []),
          ];
          const failed = checks.find((c) => c.valid === false);
          if (failed && failed.valid === false) {
            restingHrEval = {
              status: 'SKIPPED',
              metric: 'RESTING_HR',
              reason: 'CONFLICTS_WITH_REFERENCE_METRIC',
              cycleMonth: restingHrEval.cycleMonth,
              windowStart: restingHrEval.windowStart,
              windowEnd: restingHrEval.windowEnd,
              sampleCount: restingHrEval.sampleCount,
              retainedCount: restingHrEval.retainedCount,
              outlierCount: restingHrEval.outlierCount,
              illnessExcludedCount: restingHrEval.illnessExcludedCount,
              previousValue: restingHrEval.previousValue,
              candidateValue: candidateRhr,
            };
            break;
          }
        }
      }

      const manualWeightDates: string[] = [];
      for (const row of recentManualWeightRows) {
        manualWeightDates.push(
          healthLocalDateKey(row.effectiveDate, clock.timezone),
          healthLocalDateKey(row.createdAt, clock.timezone),
        );
        const updatedAt = extractManualUpdatedAt(row.originPayload);
        if (updatedAt) {
          manualWeightDates.push(healthLocalDateKey(updatedAt, clock.timezone));
        }
      }

      const weightEval = evaluateMonthlyBaselineMetric({
        metric: 'WEIGHT',
        localToday: clock.localDate,
        samples: weightSamples,
        currentValue: parsePositiveNumber(latestWeightRow?.value),
        lastManualDates: manualWeightDates,
        lastAutoCalibration: latestAutoWeight
          ? {
              localDate: healthLocalDateKey(
                latestAutoWeight.effectiveDate,
                clock.timezone,
              ),
              originExternalId: latestAutoWeight.originExternalId,
            }
          : null,
      });

      const updatedMetrics: MonthlyBaselineMetric[] = [];
      const changes: MonthlyBaselineChangeSummary[] = [];
      let restingHrRowForDownstream: {
        id: string;
        effectiveAt: Date;
        pending: PendingDownstreamActions;
      } | null = null;
      let weightRowForDownstream: {
        id: string;
        effectiveAt: Date;
        pending: PendingDownstreamActions;
      } | null = null;

      if (restingHrEval.status === 'UPDATE') {
        rejectSystemCalculatedManualWrite({
          source: MetricSource.AUTO,
          changeSource: ChangeSource.SYSTEM_CALCULATED,
        });
        const pendingDownstream: PendingDownstreamActions = {
          fitnessInvalidate: true,
          planRevision: true,
        };
        const originPayload = {
          kind: MONTHLY_BASELINE_ORIGIN_PREFIX,
          cycleMonth: window.cycleMonth,
          metric: 'RESTING_HR',
          windowStart: restingHrEval.windowStart,
          windowEnd: restingHrEval.windowEnd,
          sampleCount: restingHrEval.sampleCount,
          retainedCount: restingHrEval.retainedCount,
          outlierCount: restingHrEval.outlierCount,
          illnessExcludedCount: restingHrEval.illnessExcludedCount,
          previousValue: restingHrEval.previousValue,
          candidateValue: restingHrEval.candidateValue,
          pendingDownstream,
        };
        const originChecksum = sha256Hex(originPayload);

        const saved = await this.users.fitnessMetrics(tx).upsert({
          where: {
            userId_type_source_sport_recordedAt: {
              userId,
              type: UserFitnessMetricType.RESTING_HR,
              source: MetricSource.AUTO,
              sport: SportType.UNKNOWN,
              recordedAt: effectiveAt,
            },
          },
          create: {
            userId,
            type: UserFitnessMetricType.RESTING_HR,
            sport: SportType.UNKNOWN,
            value: restingHrEval.candidateValue,
            source: MetricSource.AUTO,
            recordedAt: effectiveAt,
            changeSource: ChangeSource.SYSTEM_CALCULATED,
            originProvider: null,
            originExternalId: restingHrOriginId,
            originChecksum,
            originPayload:
              sanitizeMetricOriginPayload(originPayload) ?? Prisma.JsonNull,
            originSyncedAt: null,
          },
          update: {
            value: restingHrEval.candidateValue,
            changeSource: ChangeSource.SYSTEM_CALCULATED,
            originProvider: null,
            originExternalId: restingHrOriginId,
            originChecksum,
            originPayload:
              sanitizeMetricOriginPayload(originPayload) ?? Prisma.JsonNull,
            originSyncedAt: null,
          },
          select: { id: true },
        });
        if (saved?.id) {
          restingHrRowForDownstream = {
            id: saved.id,
            effectiveAt,
            pending: pendingDownstream,
          };
        }

        updatedMetrics.push('RESTING_HR');
        changes.push({
          metric: 'RESTING_HR',
          previousValue: restingHrEval.previousValue,
          nextValue: restingHrEval.candidateValue,
        });
      } else if (
        latestAutoRestingHr?.id &&
        latestAutoRestingHr.originExternalId === restingHrOriginId
      ) {
        // MB10: Retry any incomplete downstream actions from an earlier committed cycle.
        const pending = readPendingDownstream(
          latestAutoRestingHr.originPayload,
        );
        if (pending.fitnessInvalidate || pending.planRevision) {
          restingHrRowForDownstream = {
            id: latestAutoRestingHr.id,
            effectiveAt: latestAutoRestingHr.recordedAt,
            pending,
          };
        }
      }

      if (weightEval.status === 'UPDATE') {
        const pendingDownstream: PendingDownstreamActions = {
          bodyContextChange: true,
        };
        const originPayload = {
          kind: MONTHLY_BASELINE_ORIGIN_PREFIX,
          cycleMonth: window.cycleMonth,
          metric: 'WEIGHT',
          windowStart: weightEval.windowStart,
          windowEnd: weightEval.windowEnd,
          sampleCount: weightEval.sampleCount,
          retainedCount: weightEval.retainedCount,
          outlierCount: weightEval.outlierCount,
          previousValue: weightEval.previousValue,
          candidateValue: weightEval.candidateValue,
          pendingDownstream,
        };
        const originChecksum = sha256Hex(originPayload);

        const saved = await this.users.bodyMetrics(tx).create({
          data: {
            userId,
            type: BodyMetricType.WEIGHT,
            value: String(weightEval.candidateValue),
            effectiveDate: effectiveAt,
            changeSource: ChangeSource.SYSTEM_CALCULATED,
            originProvider: null,
            originExternalId: weightOriginId,
            originChecksum,
            originPayload:
              sanitizeMetricOriginPayload(originPayload) ?? Prisma.JsonNull,
            originSyncedAt: null,
          },
          select: { id: true },
        });
        if (saved?.id) {
          weightRowForDownstream = {
            id: saved.id,
            effectiveAt,
            pending: pendingDownstream,
          };
        }

        updatedMetrics.push('WEIGHT');
        changes.push({
          metric: 'WEIGHT',
          previousValue: weightEval.previousValue,
          nextValue: weightEval.candidateValue,
        });
      } else if (
        latestAutoWeight?.id &&
        latestAutoWeight.originExternalId === weightOriginId
      ) {
        const pending = readPendingDownstream(latestAutoWeight.originPayload);
        if (pending.bodyContextChange) {
          weightRowForDownstream = {
            id: latestAutoWeight.id,
            effectiveAt: latestAutoWeight.effectiveDate,
            pending,
          };
        }
      }

      let notificationId: string | null = null;
      let notificationCreated = false;

      if (changes.length > 0) {
        const [userRow, unitSetting] = await Promise.all([
          this.users.users(tx).findUnique({
            where: { id: userId },
            select: { preferredLocale: true },
          }),
          this.users.settings(tx).findUnique({
            where: {
              userId_category: { userId, category: 'UNIT_SYSTEM' },
            },
            select: { value: true },
          }),
        ]);

        const copy = buildMonthlyBaselineNotificationCopy({
          locale: userRow?.preferredLocale,
          unitSystem: unitSetting?.value,
          changes,
        });

        const dedupeKey = buildMonthlyBaselineNotificationDedupeKey(
          window.cycleMonth,
          updatedMetrics,
        );

        const notification = await this.notifications.ensureNotification(
          {
            userId,
            kind: NotificationKind.FITNESS_ASSESSMENT,
            dedupeKey,
            title: copy.title,
            bodyMarkdown: copy.bodyMarkdown,
            data: {
              category: 'MONTHLY_HEALTH_BASELINE',
              cycleMonth: window.cycleMonth,
              windowStart: window.windowStartInclusive,
              windowEnd: window.windowEndInclusive,
              updatedMetrics,
              changes,
            } as Prisma.InputJsonValue,
          },
          tx,
        );
        notificationId = notification.notificationId;
        notificationCreated = notification.created;
      }

      return {
        restingHrEval,
        weightEval,
        updatedMetrics,
        notificationId,
        notificationCreated,
        restingHrRowForDownstream,
        weightRowForDownstream,
      };
    });

    const clearFitnessPending = async (
      rowId: string,
      field: 'fitnessInvalidate' | 'planRevision',
    ) => {
      if (
        typeof this.users.fitnessMetrics().findUnique !== 'function' ||
        typeof this.users.fitnessMetrics().update !== 'function'
      ) {
        return;
      }
      const row = await this.users
        .fitnessMetrics()
        .findUnique({ where: { id: rowId }, select: { originPayload: true } });
      if (!row) return;
      const payload = asJsonObject(row.originPayload);
      const pending = { ...readPendingDownstream(payload) };
      delete pending[field];
      await this.users.fitnessMetrics().update({
        where: { id: rowId },
        data: {
          originPayload:
            sanitizeMetricOriginPayload({
              ...payload,
              pendingDownstream: pending,
            }) ?? Prisma.JsonNull,
        },
      });
    };

    const clearBodyPending = async (
      rowId: string,
      field: 'bodyContextChange',
    ) => {
      if (
        typeof this.users.bodyMetrics().findUnique !== 'function' ||
        typeof this.users.bodyMetrics().update !== 'function'
      ) {
        return;
      }
      const row = await this.users
        .bodyMetrics()
        .findUnique({ where: { id: rowId }, select: { originPayload: true } });
      if (!row) return;
      const payload = asJsonObject(row.originPayload);
      const pending = { ...readPendingDownstream(payload) };
      delete pending[field];
      await this.users.bodyMetrics().update({
        where: { id: rowId },
        data: {
          originPayload:
            sanitizeMetricOriginPayload({
              ...payload,
              pendingDownstream: pending,
            }) ?? Prisma.JsonNull,
        },
      });
    };

    const restingHrTarget =
      txResult.restingHrRowForDownstream ??
      (txResult.updatedMetrics.includes('RESTING_HR')
        ? {
            id: '',
            effectiveAt,
            pending: { fitnessInvalidate: true, planRevision: true },
          }
        : null);
    if (restingHrTarget) {
      if (restingHrTarget.pending.fitnessInvalidate) {
        await emitUserFitnessInvalidated(
          this.events,
          new UserFitnessInvalidatedEvent(
            userId,
            UserFitnessMetricType.RESTING_HR,
            undefined,
            [restingHrTarget.effectiveAt.getTime()],
            MetricSource.AUTO,
          ),
        );
        if (restingHrTarget.id) {
          await clearFitnessPending(restingHrTarget.id, 'fitnessInvalidate');
        }
      }
      if (restingHrTarget.pending.planRevision) {
        try {
          await recordPlanWorkoutChangeRevision(
            this.prisma,
            userId,
            'zones_updated',
          );
          if (restingHrTarget.id) {
            await clearFitnessPending(restingHrTarget.id, 'planRevision');
          }
        } catch (error) {
          this.logger.warn(
            `[MonthlyBaseline] Failed to bump plan revision userId=${userId}: ${
              error instanceof Error ? error.message : String(error)
            }`,
          );
        }
      }
    }

    const weightTarget =
      txResult.weightRowForDownstream ??
      (txResult.updatedMetrics.includes('WEIGHT')
        ? {
            id: '',
            effectiveAt,
            pending: { bodyContextChange: true },
          }
        : null);
    if (weightTarget?.pending.bodyContextChange) {
      await emitUserFitnessContextChanged(
        this.events,
        new UserFitnessContextChangedEvent(
          userId,
          'BODY',
          [weightTarget.effectiveAt.getTime()],
          [BodyMetricType.WEIGHT],
        ),
      );
      if (weightTarget.id) {
        await clearBodyPending(weightTarget.id, 'bodyContextChange');
      }
    }

    if (txResult.updatedMetrics.length > 0) {
      this.logger.log(
        `[MonthlyBaseline] Calibrated userId=${userId} cycle=${window.cycleMonth} updated=${txResult.updatedMetrics.join(',')} notificationCreated=${txResult.notificationCreated}`,
      );
    }

    return {
      userId,
      timezone: clock.timezone,
      localDate: clock.localDate,
      cycleMonth: window.cycleMonth,
      restingHr: txResult.restingHrEval,
      weight: txResult.weightEval,
      updatedMetrics: txResult.updatedMetrics,
      notificationId: txResult.notificationId,
      notificationCreated: txResult.notificationCreated,
    };
  }
}
