import { Injectable } from '@nestjs/common';
import { z } from 'zod';
import { TrainingInsightQueryService } from '@/training-insights/training-insight-query.service';
import { MCP_SCOPE } from '@/oauth/oauth-scopes';
import type {
  AgentCapabilityDefinition,
  AgentCapabilityProvider,
} from '../capability.types';

const date = z.string().date();
const nullableNumber = z.number().finite().nullable();
const loadPoint = z.object({
  date,
  load: z.number().finite(),
  atl: nullableNumber,
  ctl: nullableNumber,
  tsb: nullableNumber,
});
const trainingLoadInput = z
  .object({
    from: date,
    to: date,
    sportType: z.string().trim().min(1).max(40).optional(),
  })
  .strict()
  .refine((value) => value.from <= value.to, 'from must not be later than to')
  .refine(
    (value) =>
      new Date(`${value.to}T00:00:00Z`).getTime() -
        new Date(`${value.from}T00:00:00Z`).getTime() <=
      179 * 86_400_000,
    'training load range cannot exceed 180 days',
  );
const trainingLoadOutput = z.object({
  range: z.object({ from: date, to: date }),
  timezone: z.string(),
  sportType: z.string().nullable(),
  totalLoad: z.number().finite(),
  series: z.array(loadPoint).max(180),
});

const loadWindow = z.object({
  totalLoad: z.number().finite(),
  averageDailyLoad: z.number().finite(),
  activeDays: z.number().int().nonnegative(),
});
const snapshotInput = z
  .object({
    asOf: date.optional(),
    sportType: z.string().trim().min(1).max(40).optional(),
  })
  .strict();
const snapshotOutput = z.object({
  asOf: date,
  timezone: z.string(),
  sportType: z.string().nullable(),
  latestAvailableDate: date.nullable(),
  current: z.object({
    atl: nullableNumber,
    ctl: nullableNumber,
    tsb: nullableNumber,
    acuteChronicRatio: nullableNumber,
  }),
  windows: z.object({
    last7: loadWindow,
    last14: loadWindow,
    last28: loadWindow,
  }),
  week: z.object({
    currentLoad: z.number().finite(),
    previousLoad: z.number().finite(),
    delta: z.number().finite(),
  }),
  recentActivities: z
    .array(
      z.object({
        hashId: z.string(),
        sportType: z.string().nullable(),
        startTime: z.string().nullable(),
        durationMinutes: nullableNumber,
        distanceKm: nullableNumber,
        trainingLoad: nullableNumber,
      }),
    )
    .max(3),
  plannedWorkouts: z
    .array(
      z.object({
        id: z.string(),
        scheduledDate: date.nullable(),
        sportType: z.string(),
        name: z.string().nullable(),
        status: z.string(),
        plannedDurationMinutes: nullableNumber,
        estimatedLoad: nullableNumber,
      }),
    )
    .max(3),
});

@Injectable()
export class TrainingCapabilityProvider implements AgentCapabilityProvider {
  constructor(private readonly insights: TrainingInsightQueryService) {}

  definitions(): AgentCapabilityDefinition[] {
    return [this.snapshot(), this.trainingLoad()];
  }

  private snapshot(): AgentCapabilityDefinition<
    typeof snapshotInput,
    typeof snapshotOutput
  > {
    return {
      name: 'get_training_snapshot',
      title: 'Get current training snapshot',
      description:
        'Aggregate recent load, fitness, fatigue, form, week-over-week change, and recent activities for the authorized athlete. Prefer this tool before making several narrower calls.',
      inputSchema: snapshotInput,
      outputSchema: snapshotOutput,
      requiredScopes: [
        MCP_SCOPE.TRAINING_READ,
        MCP_SCOPE.PLAN_READ,
        MCP_SCOPE.ACTIVITY_READ,
      ],
      execute: async (context, input) => {
        const snapshot = await this.insights.getSnapshot({
          userId: context.userId,
          ...input,
        });
        return {
          asOf: snapshot.asOf,
          timezone: snapshot.timezone,
          sportType: snapshot.sportType ?? null,
          latestAvailableDate: snapshot.latestAvailableDate ?? null,
          current: {
            atl: snapshot.current.ATL ?? null,
            ctl: snapshot.current.CTL ?? null,
            tsb: snapshot.current.TSB ?? null,
            acuteChronicRatio: snapshot.current.AC_ratio ?? null,
          },
          windows: {
            last7: {
              ...snapshot.windows.last7,
              averageDailyLoad: snapshot.windows.last7.avgDailyLoad,
            },
            last14: {
              ...snapshot.windows.last14,
              averageDailyLoad: snapshot.windows.last14.avgDailyLoad,
            },
            last28: {
              ...snapshot.windows.last28,
              averageDailyLoad: snapshot.windows.last28.avgDailyLoad,
            },
          },
          week: {
            currentLoad: snapshot.week.currentLoad,
            previousLoad: snapshot.week.previousLoad,
            delta: snapshot.week.delta,
          },
          recentActivities: snapshot.recentActivities.map((activity) => ({
            hashId: activity.hashId,
            sportType: activity.sportType ?? null,
            startTime: activity.startTime ?? null,
            durationMinutes: activity.durationMin ?? null,
            distanceKm: activity.distanceKm ?? null,
            trainingLoad: activity.load ?? null,
          })),
          plannedWorkouts: snapshot.plannedWorkouts.map((workout) => ({
            id: workout.id,
            scheduledDate: workout.scheduledDate,
            sportType: workout.sportType,
            name: workout.name,
            status: workout.status,
            plannedDurationMinutes: workout.plannedDurationMin,
            estimatedLoad: workout.estimatedLoad,
          })),
        };
      },
    };
  }

  private trainingLoad(): AgentCapabilityDefinition<
    typeof trainingLoadInput,
    typeof trainingLoadOutput
  > {
    return {
      name: 'get_training_load',
      title: 'Get training load',
      description:
        'Read the authorized athlete training load, fitness, fatigue, and form series for a range of at most 180 days.',
      inputSchema: trainingLoadInput,
      outputSchema: trainingLoadOutput,
      requiredScopes: [MCP_SCOPE.TRAINING_READ],
      execute: (context, input) =>
        this.insights.getTrainingLoad({ userId: context.userId, ...input }),
    };
  }
}
