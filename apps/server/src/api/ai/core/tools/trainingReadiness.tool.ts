import type { CoachMetricCardPayload } from '@shared/coach-metric-card';
import type {
  AcRatioSuppressionReason,
  PmcDataMaturity,
} from '@shared/fitness-thresholds';
import {
  aiToolError,
  buildAiTool,
  hasSignedInUser,
  requireSignedInUser,
  type AiToolDef,
} from '../tool.types';
import {
  READINESS_STALE_OBSERVATION_DAYS,
  readinessObservationAgeDays,
} from '../coach-metric-card-projector';
import { normalizeReadinessSportType } from '@/training-insights/training-insight-query.service';
import type { ActivityStreakSummary } from '../calendar-facts.util';
import {
  formatActivityTemporalFactsFromRow,
  weekdayFromYmd,
  type ActivityTemporalRow,
} from '@/timezone/activity-temporal.util';
import { buildCompactEpistemicHeader } from '../epistemic-header';

type Input = {
  asOf?: string;
  sportType?: string;
  presentCard?: boolean;
};

type WindowSummary = {
  totalLoad: number;
  avgDailyLoad: number;
  activeDays: number;
};

type RecentActivity = {
  hashId: string;
  sportType: string;
  sportDefinitionCode?: string;
  startTime?: string;
  timezone?: string;
  activityDate?: string;
  localDate?: string;
  dayOfWeek?: string;
  localTime?: string;
  localDateTime?: string;
  localTimeOfDay?: string;
  relativeDay?: string;
  durationMin?: number;
  distanceKm?: number;
  avgHr?: number;
  avgPower?: number;
  load?: number;
};

type Output = {
  asOf: string;
  dayOfWeek?: string;
  sportType?: string;
  loadField: 'dailyValue' | 'runningValue' | 'cyclingValue' | 'swimmingValue';
  latestAvailableDate?: string;
  dataMaturity?: PmcDataMaturity;
  acRatioSuppressedReason?: AcRatioSuppressionReason;
  current: {
    ATL?: number;
    CTL?: number;
    TSB?: number;
    AC_ratio?: number;
  };
  activityStreak?: ActivityStreakSummary;
  windows: {
    last7: WindowSummary;
    last14: WindowSummary;
    last28: WindowSummary;
  };
  deltas: {
    load7VsPrev7: number;
    load14VsPrev14: number;
    load28VsPrev28: number;
  };
  week: {
    currentLoad: number;
    previousLoad: number;
    previousFullWeekLoad?: number;
    elapsedDays?: number;
    comparisonWindow?: 'SAME_ELAPSED_DAYS' | 'FULL_WEEK';
    delta: number;
    deltaPct?: number;
  };
  recentActivities: RecentActivity[];
  metricCard?: CoachMetricCardPayload;
};

export const trainingReadinessTool: AiToolDef<Input, Output> = buildAiTool({
  name: 'training.readiness',
  description:
    'Fetch a compact readiness snapshot for the signed-in athlete: latest ATL/CTL/TSB, rolling 7/14/28 day load, week-over-week load, and recent sessions.',
  cost: 'low',
  searchHint: 'fatigue readiness snapshot',
  isEnabled: async (ctx) => hasSignedInUser(ctx),
  parameters: {
    type: 'object',
    additionalProperties: false,
    properties: {
      asOf: {
        type: 'string',
        description: 'Optional anchor date in YYYY-MM-DD. Defaults to today.',
      },
      sportType: {
        type: 'string',
        description:
          'Optional sport filter: RUN, CYCLING, SWIM, run, cycle, swim.',
      },
      presentCard: {
        type: 'boolean',
        description:
          'Deprecated no-op. Readiness gauge/strip JSON cards are retired; summarize readiness metrics in prose.',
      },
    },
  },
  checkPermissions: async (ctx) => requireSignedInUser(ctx),
  validateInput: async (_ctx, input) => {
    if (input.sportType !== undefined && String(input.sportType).trim()) {
      try {
        normalizeReadinessSportType(input.sportType);
      } catch {
        return aiToolError(
          `Unsupported sportType "${input.sportType}". Use RUN, CYCLING (or cycle), SWIM, or omit for all sports.`,
          'INVALID_INPUT',
        );
      }
    }
    return { ok: true };
  },
  summarizeForModel: ({ ctx, output }) => {
    const {
      metricCard: _retiredMetricCard,
      recentActivities,
      ...rest
    } = output;
    void _retiredMetricCard;
    const athleteTz = ctx?.currentTurnCalendar?.timezone ?? 'UTC';
    const anchorDate = ctx?.currentTurnCalendar?.date ?? output.asOf ?? null;
    const observationDate = output.latestAvailableDate ?? null;
    const observationAgeDays = readinessObservationAgeDays(
      output.asOf,
      observationDate,
    );
    const isStale =
      observationAgeDays != null &&
      observationAgeDays > READINESS_STALE_OBSERVATION_DAYS;
    return {
      epistemic: buildCompactEpistemicHeader({
        tier: observationDate ? 'DERIVED_FROM_ANCHOR' : 'UNVERIFIED_MISSING',
        source: 'PMC_READINESS',
        basis: output.sportType ?? 'ALL_SPORTS',
        confidence:
          !observationDate || isStale
            ? 'LOW'
            : (recentActivities?.length ?? 0) >= 3
              ? 'HIGH'
              : 'MEDIUM',
      }),
      ...rest,
      recentActivities: (recentActivities ?? []).map((item) => {
        const { startTime, ...itemRest } = item;
        const temporal = formatActivityTemporalFactsFromRow(
          {
            ...(item as ActivityTemporalRow),
            startTime,
          },
          {
            athleteTimezone: athleteTz,
            anchorLocalDate: anchorDate,
          },
        );
        const localDate =
          item.localDate ?? item.activityDate ?? temporal?.localDate;
        return {
          ...itemRest,
          ...(localDate ? { localDate } : {}),
          ...((item.dayOfWeek ??
          temporal?.dayOfWeek ??
          (localDate ? weekdayFromYmd(localDate) : undefined))
            ? {
                dayOfWeek:
                  item.dayOfWeek ??
                  temporal?.dayOfWeek ??
                  weekdayFromYmd(localDate!),
              }
            : {}),
          ...((item.localTime ?? temporal?.localTime)
            ? { localTime: item.localTime ?? temporal?.localTime }
            : {}),
          ...((item.localDateTime ?? temporal?.localDateTime)
            ? { localDateTime: item.localDateTime ?? temporal?.localDateTime }
            : {}),
          ...((item.localTimeOfDay ?? temporal?.localTimeOfDay)
            ? {
                localTimeOfDay: item.localTimeOfDay ?? temporal?.localTimeOfDay,
              }
            : {}),
          ...((item.timezone ?? temporal?.timezone)
            ? { timezone: item.timezone ?? temporal?.timezone }
            : {}),
          ...((item.relativeDay ?? temporal?.relativeDay)
            ? { relativeDay: item.relativeDay ?? temporal?.relativeDay }
            : {}),
        };
      }),
      observationDate,
      observationAgeDays,
      isStaleObservation:
        observationAgeDays != null &&
        observationAgeDays > READINESS_STALE_OBSERVATION_DAYS,
      cardPresented: false,
    };
  },
  execute: async (ctx, input) => {
    const normalizedSport = normalizeReadinessSportType(input.sportType);
    return ctx.coachTools.trainingReadiness(ctx, {
      ...input,
      ...(normalizedSport ? { sportType: normalizedSport } : {}),
    });
  },
});
