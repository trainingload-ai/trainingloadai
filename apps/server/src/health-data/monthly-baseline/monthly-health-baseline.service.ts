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
  type Prisma,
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
import { selectEffectiveFitnessMetric } from '@/api/user/fitness-metric-selection';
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

    const [dailyRows, sickMarkerRows] = await Promise.all([
      this.health.dailyMetrics().findMany({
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
        },
      }),
      this.prisma.calendarDayMarker.findMany({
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
    ]);

    const restingHrSamples: MonthlyBaselineSample[] = [];
    const weightSamples: MonthlyBaselineSample[] = [];
    for (const row of dailyRows) {
      if (typeof row.value !== 'number' || !Number.isFinite(row.value)) {
        continue;
      }
      const sample = { dateKey: dateColumnKey(row.date), value: row.value };
      if (row.metricType === HealthMetricType.RESTING_HEART_RATE_BPM) {
        restingHrSamples.push(sample);
      } else if (row.metricType === HealthMetricType.BODY_MASS_KG) {
        weightSamples.push(sample);
      }
    }

    const sickDateKeys = new Set(
      sickMarkerRows.map((row) => dateColumnKey(row.date)),
    );
    const effectiveAt = ensureNonMidnightInstant(clock.instant);

    const txResult = await this.prisma.$transaction(async (tx) => {
      await lockFitnessUser(tx, userId);

      const [
        rawFitnessRows,
        latestManualRestingHr,
        latestAutoRestingHr,
        latestWeightRow,
        latestManualWeight,
        latestAutoWeight,
      ] = await Promise.all([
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
        this.users.fitnessMetrics(tx).findFirst({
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
          orderBy: [{ recordedAt: 'desc' }, { createdAt: 'desc' }],
          select: { recordedAt: true, createdAt: true },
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
          select: { recordedAt: true, originExternalId: true },
        }),
        this.users.bodyMetrics(tx).findFirst({
          where: { userId, type: BodyMetricType.WEIGHT },
          orderBy: [{ effectiveDate: 'desc' }, { createdAt: 'desc' }],
          select: { value: true },
        }),
        this.users.bodyMetrics(tx).findFirst({
          where: {
            userId,
            type: BodyMetricType.WEIGHT,
            changeSource: ChangeSource.USER_MANUAL,
          },
          orderBy: [{ effectiveDate: 'desc' }, { createdAt: 'desc' }],
          select: { effectiveDate: true, createdAt: true },
        }),
        this.users.bodyMetrics(tx).findFirst({
          where: {
            userId,
            type: BodyMetricType.WEIGHT,
            originExternalId: {
              startsWith: `${MONTHLY_BASELINE_ORIGIN_PREFIX}:`,
            },
          },
          orderBy: [{ effectiveDate: 'desc' }, { createdAt: 'desc' }],
          select: { effectiveDate: true, originExternalId: true },
        }),
      ]);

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
      let referenceMaxHr = parsePositiveNumber(
        effectiveUnknownMaxHr?.value as number | null | undefined,
      );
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

      const restingHrEval = evaluateMonthlyBaselineMetric({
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
        lastManualDates: latestManualRestingHr
          ? [
              healthLocalDateKey(
                latestManualRestingHr.recordedAt,
                clock.timezone,
              ),
              healthLocalDateKey(
                latestManualRestingHr.createdAt,
                clock.timezone,
              ),
            ]
          : [],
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

      const weightEval = evaluateMonthlyBaselineMetric({
        metric: 'WEIGHT',
        localToday: clock.localDate,
        samples: weightSamples,
        currentValue: parsePositiveNumber(latestWeightRow?.value),
        lastManualDates: latestManualWeight
          ? [
              healthLocalDateKey(
                latestManualWeight.effectiveDate,
                clock.timezone,
              ),
              healthLocalDateKey(latestManualWeight.createdAt, clock.timezone),
            ]
          : [],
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

      if (restingHrEval.status === 'UPDATE') {
        rejectSystemCalculatedManualWrite({
          source: MetricSource.AUTO,
          changeSource: ChangeSource.SYSTEM_CALCULATED,
        });
        const originExternalId = buildMonthlyBaselineOriginId(
          window.cycleMonth,
          'RESTING_HR',
        );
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
        };
        const originChecksum = sha256Hex(originPayload);

        await this.users.fitnessMetrics(tx).upsert({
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
            originExternalId,
            originChecksum,
            originPayload: originPayload as Prisma.InputJsonValue,
            originSyncedAt: null,
          },
          update: {
            value: restingHrEval.candidateValue,
            changeSource: ChangeSource.SYSTEM_CALCULATED,
            originProvider: null,
            originExternalId,
            originChecksum,
            originPayload: originPayload as Prisma.InputJsonValue,
            originSyncedAt: null,
          },
        });

        updatedMetrics.push('RESTING_HR');
        changes.push({
          metric: 'RESTING_HR',
          previousValue: restingHrEval.previousValue,
          nextValue: restingHrEval.candidateValue,
        });
      }

      if (weightEval.status === 'UPDATE') {
        const originExternalId = buildMonthlyBaselineOriginId(
          window.cycleMonth,
          'WEIGHT',
        );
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
        };
        const originChecksum = sha256Hex(originPayload);

        await this.users.bodyMetrics(tx).create({
          data: {
            userId,
            type: BodyMetricType.WEIGHT,
            value: String(weightEval.candidateValue),
            effectiveDate: effectiveAt,
            changeSource: ChangeSource.SYSTEM_CALCULATED,
            originProvider: null,
            originExternalId,
            originChecksum,
            originPayload: originPayload as Prisma.InputJsonValue,
            originSyncedAt: null,
          },
        });

        updatedMetrics.push('WEIGHT');
        changes.push({
          metric: 'WEIGHT',
          previousValue: weightEval.previousValue,
          nextValue: weightEval.candidateValue,
        });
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
      };
    });

    if (txResult.updatedMetrics.includes('RESTING_HR')) {
      await emitUserFitnessInvalidated(
        this.events,
        new UserFitnessInvalidatedEvent(
          userId,
          UserFitnessMetricType.RESTING_HR,
          undefined,
          [effectiveAt.getTime()],
          MetricSource.AUTO,
        ),
      );
      await recordPlanWorkoutChangeRevision(
        this.prisma,
        userId,
        'zones_updated',
      ).catch((error) => {
        this.logger.warn(
          `[MonthlyBaseline] Failed to bump plan revision userId=${userId}: ${
            error instanceof Error ? error.message : String(error)
          }`,
        );
      });
    }

    if (txResult.updatedMetrics.includes('WEIGHT')) {
      await emitUserFitnessContextChanged(
        this.events,
        new UserFitnessContextChangedEvent(
          userId,
          'BODY',
          [effectiveAt.getTime()],
          [BodyMetricType.WEIGHT],
        ),
      );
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
