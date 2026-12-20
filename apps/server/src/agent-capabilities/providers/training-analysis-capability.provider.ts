import { Injectable } from '@nestjs/common';
import { z } from 'zod';
import { MCP_SCOPE } from '@/oauth/oauth-scopes';
import { TrainingInsightQueryService } from '@/training-insights/training-insight-query.service';
import type {
  AgentCapabilityDefinition,
  AgentCapabilityProvider,
} from '../capability.types';
import {
  isMcpDateRangeWithinInclusiveDays,
  MCP_MAX_TRAINING_RANGE_DAYS,
} from '../mcp-date-range.contract';

const date = z.string().date();
const nullableNumber = z.number().finite().nullable();
const rangeShape = { from: date, to: date };
const range = z
  .object(rangeShape)
  .strict()
  .refine((value) => value.from <= value.to, 'from must not be later than to')
  .refine(
    (value) =>
      isMcpDateRangeWithinInclusiveDays(
        value.from,
        value.to,
        MCP_MAX_TRAINING_RANGE_DAYS,
      ),
    'range cannot exceed 180 days',
  );
const enduranceSportType = z.enum(['RUN', 'CYCLING', 'SWIM']);
const statisticsSportType = z.enum(['RUN', 'CYCLING', 'SWIM', 'STRENGTH']);

const periodSummary = z.object({
  ...rangeShape,
  days: z.number().int().positive().max(180),
  totalLoad: z.number().finite(),
  averageDailyLoad: z.number().finite(),
  activeDays: z.number().int().nonnegative().max(180),
});

const compareInput = z
  .object({
    periodA: range,
    periodB: range,
    sportType: enduranceSportType.optional(),
  })
  .strict();
const compareOutput = z.object({
  timezone: z.string(),
  sportType: enduranceSportType.nullable(),
  periodA: periodSummary,
  periodB: periodSummary,
  delta: z.object({
    totalLoad: z.number().finite(),
    averageDailyLoad: z.number().finite(),
    activeDays: z.number().int(),
    totalLoadPercent: nullableNumber,
  }),
});

const breakdownInput = range;
const breakdownItem = z.object({
  sportType: enduranceSportType,
  load: z.number().finite().nonnegative(),
  sharePercent: z.number().finite().min(0),
  activeDays: z.number().int().nonnegative().max(180),
});
const breakdownOutput = z.object({
  range: z.object(rangeShape),
  timezone: z.string(),
  totalLoad: z.number().finite().nonnegative(),
  activeDays: z.number().int().nonnegative().max(180),
  items: z.array(breakdownItem).length(3),
  other: z.object({
    load: z.number().finite().nonnegative(),
    sharePercent: z.number().finite().min(0),
  }),
});

const readinessInput = z
  .object({
    asOf: date.optional(),
    sportType: enduranceSportType.optional(),
  })
  .strict();
const readinessOutput = z.object({
  asOf: date,
  timezone: z.string(),
  sportType: enduranceSportType.nullable(),
  latestAvailableDate: date.nullable(),
  dataStatus: z.enum(['NO_DATA', 'CURRENT', 'STALE']),
  freshnessDays: z.number().int().nonnegative().nullable(),
  signals: z.object({
    atl: nullableNumber,
    ctl: nullableNumber,
    tsb: nullableNumber,
    acuteChronicRatio: nullableNumber,
    ratioBand: z.enum(['UNKNOWN', 'LOW', 'BALANCED', 'HIGH']),
    formBand: z.enum([
      'UNKNOWN',
      'VERY_NEGATIVE',
      'NEGATIVE',
      'NEUTRAL',
      'POSITIVE',
    ]),
    last7Load: z.number().finite(),
    previous7Load: z.number().finite(),
    activeDaysLast7: z.number().int().nonnegative().max(7),
  }),
  advisory: z.string(),
});

const activityStatisticsInput = z
  .object({
    from: date,
    to: date,
    sportType: statisticsSportType.optional(),
  })
  .strict()
  .refine((value) => value.from <= value.to, 'from must not be later than to')
  .refine(
    (value) =>
      new Date(`${value.to}T00:00:00Z`).getTime() -
        new Date(`${value.from}T00:00:00Z`).getTime() <=
      365 * 86_400_000,
    'activity statistics range cannot exceed 366 days',
  );
const activityStatisticsSummary = z.object({
  activityCount: z.number().int().nonnegative().max(1_000),
  activeDays: z.number().int().nonnegative().max(366),
  durationMinutes: nullableNumber,
  distanceKm: nullableNumber,
  trainingLoad: nullableNumber,
  coverage: z.object({
    durationPercent: z.number().finite().min(0).max(100),
    distancePercent: z.number().finite().min(0).max(100),
    trainingLoadPercent: z.number().finite().min(0).max(100),
  }),
});
const activityStatisticsOutput = z.object({
  range: z.object(rangeShape),
  timezone: z.string(),
  sportType: statisticsSportType.nullable(),
  totals: activityStatisticsSummary,
  bySport: z
    .array(
      activityStatisticsSummary.extend({
        sportType: z.string(),
      }),
    )
    .max(20),
  truncated: z.boolean(),
  countingRule: z.string(),
});

const consistencyInput = z
  .object({
    days: z.number().int().min(14).max(180).default(56),
    asOf: date.optional(),
    sportType: enduranceSportType.optional(),
  })
  .strict();
const consistencyOutput = z.object({
  range: z.object({
    from: date,
    to: date,
    days: z.number().int().min(14).max(180),
  }),
  timezone: z.string(),
  sportType: enduranceSportType.nullable(),
  storedDays: z.number().int().nonnegative().max(180),
  coveragePercent: z.number().finite().min(0).max(100),
  activeDays: z.number().int().nonnegative().max(180),
  longestActiveDayStreak: z.number().int().nonnegative().max(180),
  currentActiveDayStreak: z.number().int().nonnegative().max(180),
  dailyLoadMean: z.number().finite().nonnegative(),
  dailyLoadStandardDeviation: z.number().finite().nonnegative(),
  loadVariabilityCoefficient: nullableNumber,
  weekly: z
    .array(
      z.object({
        weekStart: date,
        load: z.number().finite().nonnegative(),
        activeDays: z.number().int().nonnegative().max(7),
        storedDays: z.number().int().nonnegative().max(7),
      }),
    )
    .max(27),
  countingRule: z.string(),
});

@Injectable()
export class TrainingAnalysisCapabilityProvider implements AgentCapabilityProvider {
  constructor(private readonly insights: TrainingInsightQueryService) {}

  definitions(): AgentCapabilityDefinition[] {
    return [
      this.comparePeriods(),
      this.breakdown(),
      this.readiness(),
      this.activityStatistics(),
      this.consistency(),
    ];
  }

  private comparePeriods(): AgentCapabilityDefinition<
    typeof compareInput,
    typeof compareOutput
  > {
    return {
      name: 'compare_training_periods',
      title: 'Compare training periods',
      description:
        'Compare load, daily average, and active days across two bounded training periods. The result is observational and does not establish a fitness or recovery change.',
      inputSchema: compareInput,
      outputSchema: compareOutput,
      requiredScopes: [MCP_SCOPE.TRAINING_READ],
      execute: (context, input) =>
        this.insights.comparePeriods({ userId: context.userId, ...input }),
    };
  }

  private breakdown(): AgentCapabilityDefinition<
    typeof breakdownInput,
    typeof breakdownOutput
  > {
    return {
      name: 'get_training_breakdown',
      title: 'Get training breakdown',
      description:
        'Break down the authorized athlete training load by running, cycling, swimming, and other load for a range of at most 180 days.',
      inputSchema: breakdownInput,
      outputSchema: breakdownOutput,
      requiredScopes: [MCP_SCOPE.TRAINING_READ],
      execute: (context, input) =>
        this.insights.getBreakdown({ userId: context.userId, ...input }),
    };
  }

  private readiness(): AgentCapabilityDefinition<
    typeof readinessInput,
    typeof readinessOutput
  > {
    return {
      name: 'get_training_readiness',
      title: 'Get training readiness indicators',
      description:
        'Return current load, form, freshness, and recent-load bands as observational training indicators. This is not a medical assessment or a directive to train.',
      inputSchema: readinessInput,
      outputSchema: readinessOutput,
      requiredScopes: [
        MCP_SCOPE.TRAINING_READ,
        MCP_SCOPE.PLAN_READ,
        MCP_SCOPE.ACTIVITY_READ,
      ],
      execute: (context, input) =>
        this.insights.getReadiness({ userId: context.userId, ...input }),
    };
  }

  private activityStatistics(): AgentCapabilityDefinition<
    typeof activityStatisticsInput,
    typeof activityStatisticsOutput
  > {
    return {
      name: 'get_activity_statistics',
      title: 'Get activity statistics',
      description:
        'Aggregate activity count, active days, duration, distance, and canonical training load by sport (including RUN, CYCLING, SWIM, and STRENGTH) over a bounded period, including metric coverage and truncation status.',
      inputSchema: activityStatisticsInput,
      outputSchema: activityStatisticsOutput,
      requiredScopes: [MCP_SCOPE.TRAINING_READ, MCP_SCOPE.ACTIVITY_READ],
      execute: (context, input) =>
        this.insights.getActivityStatistics({
          userId: context.userId,
          from: input.from,
          to: input.to,
          sportType: input.sportType as 'RUN' | 'CYCLING' | 'SWIM' | undefined,
        }),
    };
  }

  private consistency(): AgentCapabilityDefinition<
    typeof consistencyInput,
    typeof consistencyOutput
  > {
    return {
      name: 'get_training_consistency',
      title: 'Get training consistency',
      description:
        'Summarize stored-day coverage, active-day streaks, daily load variability, and weekly load for 14 to 180 days. Missing days remain missing rather than being treated as zero.',
      inputSchema: consistencyInput,
      outputSchema: consistencyOutput,
      requiredScopes: [MCP_SCOPE.TRAINING_READ],
      execute: (context, input) =>
        this.insights.getConsistency({ userId: context.userId, ...input }),
    };
  }
}
