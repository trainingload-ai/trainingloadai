import { Injectable } from '@nestjs/common';
import { z } from 'zod';
import { MCP_SCOPE } from '@/oauth/oauth-scopes';
import type {
  AgentCapabilityDefinition,
  AgentCapabilityProvider,
} from '../capability.types';
import { AgentUpdatesQueryService } from '../updates/agent-updates-query.service';
import { profileReadinessSchema } from '../profile/athlete-readiness-check';

const isoDateTime = z.string().datetime({ offset: true });
const nullableNumber = z.number().finite().nullable();

const updatesInput = z
  .object({
    since: isoDateTime
      .optional()
      .describe(
        'ISO 8601 timestamp with offset. Omit to summarize updates from the last 7 days.',
      ),
    includeHealth: z
      .boolean()
      .default(true)
      .describe(
        'Include latest wellness metrics and notable deviations when health:read scope is granted.',
      ),
    includeMemory: z
      .boolean()
      .default(true)
      .describe(
        'Include athlete.md memory version status when memory:read scope is granted.',
      ),
    limit: z.number().int().min(1).max(30).default(15),
  })
  .strict();

const updatesOutput = z.object({
  asOf: isoDateTime,
  since: isoDateTime,
  timezone: z.string(),
  catalogVersion: z.string(),
  activities: z.object({
    count: z.number().int().nonnegative(),
    items: z
      .array(
        z.object({
          hashId: z.string(),
          activityName: z.string().nullable(),
          sportType: z.string().nullable(),
          startTime: z.string().nullable(),
          durationMinutes: nullableNumber,
          distanceKm: nullableNumber,
          trainingLoad: nullableNumber,
        }),
      )
      .max(30),
  }),
  health: z
    .object({
      startDate: z.string().date(),
      endDate: z.string().date(),
      latestMetrics: z.array(
        z.object({
          type: z.string(),
          date: z.string().date(),
          value: z.number().finite(),
          unit: z.string().nullable(),
          provider: z.string().nullable(),
        }),
      ),
      notableDeviations: z.array(
        z.object({
          type: z.string(),
          date: z.string().date(),
          value: z.number().finite(),
          baselineAverage: z.number().finite(),
          deltaPercent: z.number().finite(),
          direction: z.enum(['above_baseline', 'below_baseline']),
        }),
      ),
    })
    .nullable(),
  planChanges: z.object({
    updatedWorkoutCount: z.number().int().nonnegative(),
    workouts: z
      .array(
        z.object({
          id: z.string(),
          planId: z.string().nullable(),
          scheduledDate: z.string().date().nullable(),
          sportType: z.string(),
          name: z.string().nullable(),
          status: z.string(),
          estimatedLoad: nullableNumber,
          updatedAt: isoDateTime,
        }),
      )
      .max(30),
    calendarMarkers: z
      .array(
        z.object({
          date: z.string().date(),
          type: z.string(),
          note: z.string().nullable(),
          updatedAt: isoDateTime,
        }),
      )
      .max(30)
      .optional(),
  }),
  syncAttention: z
    .object({
      issueCount: z.number().int().nonnegative(),
      items: z
        .array(
          z.object({
            workoutId: z.string(),
            provider: z.string(),
            syncState: z.string(),
            hasError: z.boolean(),
            updatedAt: isoDateTime,
          }),
        )
        .max(30),
    })
    .optional(),
  memory: z
    .object({
      enabled: z.boolean(),
      version: z.number().int().nonnegative(),
      updatedAt: isoDateTime.nullable(),
      changedSinceQuery: z.boolean(),
      characterCount: z.number().int().nonnegative(),
    })
    .nullable(),
  profileReadiness: profileReadinessSchema.optional(),
  omittedSections: z.array(z.string()),
});

@Injectable()
export class UpdatesCapabilityProvider implements AgentCapabilityProvider {
  constructor(private readonly updates: AgentUpdatesQueryService) {}

  definitions(): AgentCapabilityDefinition[] {
    return [this.getUpdates()];
  }

  private getUpdates(): AgentCapabilityDefinition<
    typeof updatesInput,
    typeof updatesOutput
  > {
    return {
      name: 'get_updates',
      title: 'Get recent athlete updates',
      description:
        'Single-call check-in summarizing what changed since a timestamp (default last 7 days): newly synced activities, latest wellness metrics and notable deviations, primary plan & calendar marker changes, sync items needing attention, and athlete.md memory version. Prefer this at the start of a coaching check-in.',
      inputSchema: updatesInput,
      outputSchema: updatesOutput,
      requiredScopes: [
        MCP_SCOPE.TRAINING_READ,
        MCP_SCOPE.ACTIVITY_READ,
        MCP_SCOPE.PLAN_READ,
      ],
      outputBudgetBytes: 96 * 1024,
      execute: (context, input) =>
        this.updates.getUpdates({
          userId: context.userId,
          since: input.since,
          includeHealth: input.includeHealth,
          includeMemory: input.includeMemory,
          grantedScopes: context.scopes,
          limit: input.limit,
        }),
    };
  }
}
