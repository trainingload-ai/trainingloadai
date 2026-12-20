import { Injectable } from '@nestjs/common';
import { z } from 'zod';
import { HealthDataQueryService } from '@/health-data/health-data-query.service';
import { MCP_SCOPE } from '@/oauth/oauth-scopes';
import type {
  AgentCapabilityDefinition,
  AgentCapabilityProvider,
} from '../capability.types';

const healthCategorySchema = z.enum([
  'sleep',
  'recovery',
  'body',
  'nutrition',
  'activity',
]);
type HealthCategory = z.infer<typeof healthCategorySchema>;

function classifyMetric(type: string): HealthCategory {
  if (type.startsWith('SLEEP_')) return 'sleep';
  if (
    type.startsWith('HRV_') ||
    type.startsWith('RESTING_HEART_RATE') ||
    type.startsWith('HEART_RATE_') ||
    type.startsWith('STRESS_') ||
    type.startsWith('REST_STRESS_') ||
    type.startsWith('BODY_BATTERY_') ||
    type.startsWith('RESPIRATION_') ||
    type.startsWith('SPO2_') ||
    type.startsWith('SKIN_TEMPERATURE_')
  ) {
    return 'recovery';
  }
  if (
    type.startsWith('BODY_MASS') ||
    type.startsWith('BODY_FAT') ||
    type === 'VO2_MAX'
  ) {
    return 'body';
  }
  if (type.startsWith('DIETARY_') || type.startsWith('HYDRATION_')) {
    return 'nutrition';
  }
  return 'activity';
}

const healthInput = z
  .object({
    days: z.number().int().min(7).max(90).default(30),
    endDate: z.string().date().optional(),
    categories: z
      .array(healthCategorySchema)
      .min(1)
      .max(5)
      .optional()
      .describe(
        'Optional metric category filter: sleep, recovery, body, nutrition, activity. Omit for all stored metrics.',
      ),
  })
  .strict();

const nullableNumber = z.number().finite().nullable();
const healthOutput = z.object({
  startDate: z.string().date(),
  endDate: z.string().date(),
  sleepSummary: z
    .object({
      nightsWithData: z.number().int().nonnegative(),
      latestDate: z.string().date().nullable(),
      latestAsleepHours: nullableNumber,
      averageAsleepHours: nullableNumber,
      latestSleepScore: nullableNumber,
      latestStagesMinutes: z
        .object({
          deep: nullableNumber,
          rem: nullableNumber,
          core: nullableNumber,
          awake: nullableNumber,
        })
        .nullable(),
    })
    .optional(),
  days: z
    .array(
      z.object({
        date: z.string().date(),
        timezone: z.string().nullable(),
        metrics: z.array(
          z.object({
            type: z.string(),
            value: z.number().finite(),
            unit: z.string().nullable(),
            provider: z.string().nullable(),
          }),
        ),
      }),
    )
    .max(90),
});

@Injectable()
export class HealthCapabilityProvider implements AgentCapabilityProvider {
  constructor(private readonly health: HealthDataQueryService) {}

  definitions(): AgentCapabilityDefinition[] {
    return [this.healthSummary()];
  }

  private healthSummary(): AgentCapabilityDefinition<
    typeof healthInput,
    typeof healthOutput
  > {
    return {
      name: 'get_health_summary',
      title: 'Get health summary',
      description:
        'Read selected daily recovery, sleep (including sleep stages & rollup), heart-rate, HRV, stress, body mass, nutrition/hydration, and activity summaries. Supports optional category filtering. Wellness context only, not a diagnosis.',
      inputSchema: healthInput,
      outputSchema: healthOutput,
      requiredScopes: [MCP_SCOPE.HEALTH_READ],
      advertiseForScopeUpgrade: true,
      outputBudgetBytes: 96 * 1024,
      execute: async (context, input) => {
        const overview = await this.health.getOverview(
          context.userId,
          input.days,
          input.endDate,
        );
        const allowed = input.categories ? new Set(input.categories) : null;
        const filteredDays = overview.days.map((day) => ({
          ...day,
          metrics: allowed
            ? day.metrics.filter((metric) =>
                allowed.has(classifyMetric(metric.type)),
              )
            : day.metrics,
        }));

        const includeSleepSummary = !allowed || allowed.has('sleep');
        const sleepSummary = includeSleepSummary
          ? this.buildSleepSummary(overview.days)
          : undefined;

        return {
          startDate: overview.startDate,
          endDate: overview.endDate,
          ...(sleepSummary ? { sleepSummary } : {}),
          days: filteredDays,
        };
      },
    };
  }

  private buildSleepSummary(
    days: Array<{
      date: string;
      metrics: Array<{ type: string; value: number }>;
    }>,
  ) {
    let nightsWithData = 0;
    let totalAsleepSec = 0;
    let latestDate: string | null = null;
    let latestAsleepSec: number | null = null;
    let latestSleepScore: number | null = null;
    let latestStages: {
      deep: number | null;
      rem: number | null;
      core: number | null;
      awake: number | null;
    } | null = null;

    for (const day of days) {
      const byType = new Map(day.metrics.map((m) => [m.type, m.value]));
      const asleep = byType.get('SLEEP_ASLEEP_SECONDS');
      const score = byType.get('SLEEP_SCORE');
      if (asleep == null && score == null) continue;
      if (asleep != null) {
        nightsWithData += 1;
        totalAsleepSec += asleep;
      }
      if (!latestDate || day.date >= latestDate) {
        latestDate = day.date;
        latestAsleepSec = asleep ?? null;
        latestSleepScore = score ?? null;
        const deep = byType.get('SLEEP_DEEP_SECONDS');
        const rem = byType.get('SLEEP_REM_SECONDS');
        const core = byType.get('SLEEP_CORE_SECONDS');
        const awake = byType.get('SLEEP_AWAKE_SECONDS');
        latestStages =
          deep != null || rem != null || core != null || awake != null
            ? {
                deep: deep != null ? Math.round(deep / 60) : null,
                rem: rem != null ? Math.round(rem / 60) : null,
                core: core != null ? Math.round(core / 60) : null,
                awake: awake != null ? Math.round(awake / 60) : null,
              }
            : null;
      }
    }

    return {
      nightsWithData,
      latestDate,
      latestAsleepHours:
        latestAsleepSec != null
          ? Math.round((latestAsleepSec / 3600) * 100) / 100
          : null,
      averageAsleepHours:
        nightsWithData > 0
          ? Math.round((totalAsleepSec / nightsWithData / 3600) * 100) / 100
          : null,
      latestSleepScore,
      latestStagesMinutes: latestStages,
    };
  }
}
