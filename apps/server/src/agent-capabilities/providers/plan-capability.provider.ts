import {
  planPosition,
  rememberWorkout,
  type ScheduledWorkout,
} from '../plan-sync/workout-schedule';
import { createHash } from 'node:crypto';
import { Injectable, Optional } from '@nestjs/common';
import { SportType } from '@prisma/client';
import { z } from 'zod';
import { PlanQueryService } from '@/api/plan/application/plan-query.service';
import { PlanService } from '@/api/plan/plan.service';
import {
  PlanSummaryNotFoundError,
  PlanSummaryService,
} from '@/api/plan/application/plan-summary.service';
import { WorkoutDefinitionService } from '@/api/workout/workout-definition.service';
import type { WorkoutStructureKind } from '@shared/workout-structure';
import { MCP_SCOPE } from '@/oauth/oauth-scopes';
import { McpCursorService } from '../mcp-cursor.service';
import {
  summarizeNotesPreview,
  weekdayNameForYmd,
} from '../plan-sync/plan-sync.contract';
import type {
  AgentCapabilityDefinition,
  AgentCapabilityProvider,
} from '../capability.types';
import {
  CapabilityInputError,
  CapabilityNotFoundError,
} from '../capability.types';

const date = z.string().date();
const nullableNumber = z.number().finite().nullable();

const workoutSummary = z.object({
  id: z.string(),
  planId: z.string().nullable().optional(),
  scheduledDate: date.nullable(),
  sportType: z.string(),
  name: z.string().nullable(),
  status: z.string(),
  structureKind: z.string(),
  plannedDurationMinutes: nullableNumber,
  plannedSessionRpe: nullableNumber,
  estimatedLoad: nullableNumber,
  poolLength: nullableNumber.optional(),
  poolLengthUnit: z.string().nullable().optional(),
});

const listInput = z
  .object({
    from: date,
    to: date,
    limit: z.number().int().min(1).max(20).default(10),
    cursor: z.string().min(16).max(1_024).optional(),
  })
  .strict()
  .refine((value) => value.from <= value.to, 'from must not be later than to')
  .refine(
    (value) =>
      new Date(`${value.to}T00:00:00Z`).getTime() -
        new Date(`${value.from}T00:00:00Z`).getTime() <=
      366 * 86_400_000,
    'planned workout range cannot exceed 366 days',
  );
const listOutput = z.object({
  items: z.array(workoutSummary).max(20),
  nextCursor: z.string().nullable(),
});

const getInput = z.object({ workoutId: z.string().min(1).max(128) }).strict();
const getOutput = z.object({
  workout: workoutSummary.extend({
    text: z.string(),
    notes: z.string().nullable(),
    steps: z.array(
      z.object({
        id: z.string(),
        parentId: z.string().nullable(),
        orderIndex: z.number().int(),
        stepType: z.string(),
        name: z.string().nullable(),
        notes: z.string().nullable(),
        intensity: z.string().nullable(),
        durationType: z.string(),
        durationValue: nullableNumber,
        durationUnit: z.string().nullable(),
        targetType: z.string().nullable(),
        targetValueLow: nullableNumber,
        targetValueHigh: nullableNumber,
        targetUnit: z.string().nullable(),
        targetZoneIndex: z.number().int().nullable(),
        targetZoneLabel: z.string().nullable(),
      }),
    ),
  }),
});

const planStatus = z.enum([
  'DRAFT',
  'SCHEDULED',
  'ACTIVE',
  'PAUSED',
  'COMPLETED',
  'CANCELLED',
  'SUPERSEDED',
]);

const primaryPlanInput = z
  .object({
    week: z
      .number()
      .int()
      .min(1)
      .max(5200)
      .optional()
      .describe(
        'Optional 1-based plan week. Omit when using from/to, or omit both to open the current week of the primary plan.',
      ),
    from: date
      .optional()
      .describe('Optional calendar start date (YYYY-MM-DD) for scheduled workouts.'),
    to: date
      .optional()
      .describe('Optional calendar end date (YYYY-MM-DD) for scheduled workouts.'),
  })
  .strict()
  .refine(
    (value) => !(value.week != null && (value.from || value.to)),
    'Use week or from/to, not both',
  )
  .refine(
    (value) => !value.from || !value.to || value.from <= value.to,
    'from must not be later than to',
  )
  .refine((value) => {
    if (!value.from || !value.to) return true;
    return (
      new Date(`${value.to}T00:00:00Z`).getTime() -
        new Date(`${value.from}T00:00:00Z`).getTime() <=
      180 * 86_400_000
    );
  }, 'primary plan date range cannot exceed 180 days');

const primaryPlanOutput = z.object({
  plan: z.object({
    id: z.string(),
    title: z.string(),
    description: z.string().nullable(),
    goal: z.string().nullable(),
    status: planStatus,
    planningMode: z.enum(['FIXED', 'ROLLING']),
    periodWeeks: z.number().int().nonnegative().nullable(),
    startDate: date.nullable(),
  }),
  week: z.number().int().nullable(),
  startDate: date.nullable(),
  endDate: date.nullable(),
  timezone: z.string(),
  hasNextWeek: z.boolean(),
  workouts: z
    .array(
      z.object({
        id: z.string(),
        scheduledDate: date.nullable(),
        sportType: z.string(),
        name: z.string().nullable(),
        status: z.string(),
        structureKind: z.string(),
        sessionIndex: z.number().int().positive(),
        weekday: z.number().int().min(1).max(7).nullable(),
        plannedDurationMinutes: nullableNumber,
        estimatedLoad: nullableNumber,
        poolLength: nullableNumber,
        poolLengthUnit: z.string().nullable(),
        text: z.string(),
        notes: z.string().nullable(),
      }),
    )
    .max(100),
  truncated: z.boolean(),
});

const adherenceInput = z
  .object({
    from: date,
    to: date,
    sportTypes: z
      .array(
        z.enum(['RUN', 'CYCLING', 'SWIM', 'STRENGTH', 'STRETCHING', 'UNKNOWN']),
      )
      .min(1)
      .max(6)
      .optional(),
  })
  .strict()
  .refine((value) => value.from <= value.to, 'from must not be later than to')
  .refine(
    (value) =>
      new Date(`${value.to}T00:00:00Z`).getTime() -
        new Date(`${value.from}T00:00:00Z`).getTime() <=
      179 * 86_400_000,
    'plan adherence range cannot exceed 180 days',
  );

const statusCounts = z.object({
  planned: z.number().int().nonnegative(),
  inProgress: z.number().int().nonnegative(),
  done: z.number().int().nonnegative(),
  skipped: z.number().int().nonnegative(),
});

const adherenceOutput = z.object({
  range: z.object({ from: date, to: date }),
  workoutCount: z.number().int().nonnegative().max(500),
  statuses: statusCounts,
  completionRatePercent: nullableNumber,
  decisionRatePercent: nullableNumber,
  plannedTotals: z.object({
    durationMinutes: nullableNumber,
    estimatedLoad: nullableNumber,
    durationCoveragePercent: z.number().finite().min(0).max(100),
    loadCoveragePercent: z.number().finite().min(0).max(100),
  }),
  bySport: z
    .array(
      z.object({
        sportType: z.string(),
        workoutCount: z.number().int().nonnegative(),
        statuses: statusCounts,
      }),
    )
    .max(6),
  truncated: z.boolean(),
  countingRule: z.string(),
});

const planSummaryInput = z
  .object({
    planId: z
      .string()
      .min(1)
      .max(128)
      .optional()
      .describe(
        'Optional plan ID. Omit to summarize the user permanently active single primary plan.',
      ),
  })
  .strict();

const planSummaryOutput = z.object({
  planId: z.string(),
  status: planStatus,
  planningMode: z.enum(['FIXED', 'ROLLING']).optional(),
  workoutWindow: z.object({ from: date, through: date }).optional(),
  periodWeeks: z.number().int().nonnegative().nullable(),
  totals: z.object({
    workoutCount: z.number().int().nonnegative(),
    doneCount: z.number().int().nonnegative(),
    plannedCount: z.number().int().nonnegative(),
    inProgressCount: z.number().int().nonnegative(),
    skippedCount: z.number().int().nonnegative(),
    movedCount: z.number().int().nonnegative(),
    estimatedLoad: z.number().finite().nonnegative(),
    actualLoad: z.number().finite().nonnegative(),
    completionRate: z.number().finite().min(0).max(100),
    complianceRate: nullableNumber,
  }),
  weeks: z
    .array(
      z.object({
        weekIndex: z.number().int().nonnegative(),
        workoutCount: z.number().int().nonnegative(),
        doneCount: z.number().int().nonnegative(),
        plannedCount: z.number().int().nonnegative(),
        inProgressCount: z.number().int().nonnegative(),
        skippedCount: z.number().int().nonnegative(),
        movedCount: z.number().int().nonnegative(),
        estimatedLoad: z.number().finite().nonnegative(),
        actualLoad: z.number().finite().nonnegative(),
        complianceRate: z.number().finite().nonnegative(),
      }),
    )
    .max(104),
  bySport: z
    .array(
      z.object({
        sport: z.enum(['RUN', 'CYCLING', 'SWIM', 'OTHER']),
        workoutCount: z.number().int().nonnegative(),
        doneCount: z.number().int().nonnegative(),
        estimatedLoad: z.number().finite().nonnegative(),
        actualLoad: z.number().finite().nonnegative(),
        complianceRate: z.number().finite().nonnegative(),
      }),
    )
    .max(4),
  truncated: z.boolean(),
});

const upsertWorkoutItemSchema = z
  .object({
    clientWorkoutKey: z.string().trim().min(1).max(64),
    workoutId: z.string().trim().min(1).max(128).optional(),
    scheduledDate: date,
    sportType: z.enum(['RUN', 'CYCLING', 'SWIM', 'STRENGTH']),
    sportDefinitionCode: z.string().trim().min(1).max(64).optional(),
    name: z.string().trim().min(1).max(160),
    workoutText: z.string().trim().min(1).max(3_000),
    notes: z.string().trim().max(1_000).optional(),
    poolLength: z.number().finite().positive().max(1_000).optional(),
    poolLengthUnit: z.enum(['METER', 'YARD']).optional(),
  })
  .strict();

const upsertWorkoutsInput = z
  .object({
    idempotencyKey: z
      .string()
      .trim()
      .min(8)
      .max(128)
      .describe(
        'Caller-supplied idempotency key so retries never duplicate workouts in the primary plan.',
      ),
    conflictPolicy: z.enum(['fail', 'skip', 'overwrite']).default('fail'),
    workouts: z
      .array(upsertWorkoutItemSchema)
      .min(1)
      .max(30)
      .refine(
        (items) =>
          new Set(items.map((item) => item.clientWorkoutKey)).size ===
          items.length,
        'clientWorkoutKey must be unique across workouts',
      ),
  })
  .strict();

const upsertWorkoutsOutput = z.object({
  planId: z.string(),
  status: z.enum(['succeeded', 'partial_success', 'failed']),
  summary: z.object({
    total: z.number().int().nonnegative(),
    created: z.number().int().nonnegative(),
    updated: z.number().int().nonnegative(),
    skipped: z.number().int().nonnegative(),
    failed: z.number().int().nonnegative(),
  }),
  items: z
    .array(
      z.object({
        clientWorkoutKey: z.string(),
        workoutId: z.string().nullable(),
        scheduledDate: date,
        scheduledWeekday: z.string().nullable().optional(),
        status: z.enum(['created', 'updated', 'skipped', 'failed']),
        conflictWorkoutId: z.string().nullable(),
        conflict: z
          .object({
            existingWorkoutId: z.string(),
            existingName: z.string().nullable(),
            existingNotesPreview: z.string().nullable(),
            existingSource: z.string().nullable(),
            scheduledDate: date,
            scheduledWeekday: z.string().nullable(),
          })
          .nullable()
          .optional(),
        error: z.string().nullable(),
      }),
    )
    .max(30),
});

function deterministicUuid(seed: string): string {
  const bytes = createHash('sha256').update(seed).digest().subarray(0, 16);
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = bytes.toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}

@Injectable()
export class PlanCapabilityProvider implements AgentCapabilityProvider {
  constructor(
    private readonly plans: PlanQueryService,
    private readonly cursors: McpCursorService,
    @Optional() private readonly planService?: PlanService,
    @Optional() private readonly planSummaries?: PlanSummaryService,
    @Optional() private readonly workoutDefinitions?: WorkoutDefinitionService,
  ) {}

  definitions(): AgentCapabilityDefinition[] {
    return [
      this.getPrimaryPlan(),
      this.listPlannedWorkouts(),
      this.getPlannedWorkout(),
      this.upsertPlannedWorkouts(),
      this.planSummary(),
      this.planAdherence(),
    ];
  }

  private getPrimaryPlan(): AgentCapabilityDefinition<
    typeof primaryPlanInput,
    typeof primaryPlanOutput
  > {
    return {
      name: 'get_primary_plan',
      title: 'Get primary training plan',
      description:
        'Open the athlete permanently active single primary training plan and its scheduled workouts for a specific week, calendar date range, or the current week.',
      inputSchema: primaryPlanInput,
      outputSchema: primaryPlanOutput,
      requiredScopes: [MCP_SCOPE.PLAN_READ],
      outputBudgetBytes: 128 * 1024,
      execute: async (context, input) => {
        const primary = await this.resolvePrimaryPlan(context.userId);
        if (!primary) {
          throw new CapabilityNotFoundError('Primary training plan not found');
        }

        if (input.from || input.to) {
          const fromStr = input.from ?? input.to!;
          const toStr = input.to ?? input.from!;
          const fromDate = new Date(`${fromStr}T00:00:00.000Z`);
          const toDate = new Date(`${toStr}T23:59:59.999Z`);
          const rows = await this.plans.findWorkouts({
            where: {
              userId: context.userId,
              planId: primary.id,
              scheduledDate: { gte: fromDate, lte: toDate },
            },
            orderBy: [{ scheduledDate: 'asc' }, { sessionIndex: 'asc' }],
            take: 101,
            select: {
              id: true,
              scheduledDate: true,
              sportType: true,
              name: true,
              status: true,
              structureKind: true,
              sessionIndex: true,
              plannedDurationSeconds: true,
              estimatedLoad: true,
              poolLength: true,
              poolLengthUnit: true,
              text: true,
              notes: true,
            },
          });
          return {
            plan: {
              id: primary.id,
              title: primary.title,
              description: primary.description ?? null,
              goal: primary.goal ?? null,
              status: String(primary.status) as z.infer<typeof planStatus>,
              planningMode: primary.planningMode ?? 'ROLLING',
              periodWeeks: primary.periodWeeks ?? null,
              startDate: primary.startDate,
            },
            week: null,
            startDate: fromStr,
            endDate: toStr,
            timezone: primary.timezone ?? 'UTC',
            hasNextWeek: true,
            workouts: rows.slice(0, 100).map((workout) => ({
              id: workout.id,
              scheduledDate:
                workout.scheduledDate?.toISOString().slice(0, 10) ?? null,
              sportType: String(workout.sportType),
              name: workout.name ?? null,
              status: String(workout.status),
              structureKind: String(workout.structureKind),
              sessionIndex: workout.sessionIndex ?? 1,
              weekday: workout.scheduledDate
                ? ((workout.scheduledDate.getUTCDay() + 6) % 7) + 1
                : null,
              plannedDurationMinutes:
                workout.plannedDurationSeconds == null
                  ? null
                  : Math.round((workout.plannedDurationSeconds / 60) * 10) / 10,
              estimatedLoad:
                workout.estimatedLoad == null
                  ? null
                  : Number(workout.estimatedLoad),
              poolLength:
                workout.poolLength == null ? null : Number(workout.poolLength),
              poolLengthUnit: workout.poolLengthUnit ?? null,
              text: workout.text.slice(0, 700),
              notes: workout.notes?.slice(0, 250) ?? null,
            })),
            truncated: rows.length > 100,
          };
        }

        const weekResult = await this.plans.getPlanWeekForMcp(
          context.userId,
          primary.id,
          input.week,
        );
        if (!weekResult) {
          throw new CapabilityNotFoundError('Primary training plan not found');
        }
        const { firstDayOffset, workouts, ...window } = weekResult;
        const startMilliseconds = window.startDate
          ? Date.parse(window.startDate)
          : null;
        return {
          plan: {
            id: window.plan.id,
            title: window.plan.title,
            description: window.plan.description ?? null,
            goal: primary.goal ?? null,
            status: String(window.plan.status) as z.infer<typeof planStatus>,
            planningMode: window.plan.planningMode ?? 'ROLLING',
            periodWeeks: window.plan.periodWeeks ?? null,
            startDate: primary.startDate,
          },
          week: window.week,
          startDate: window.startDate,
          endDate: window.endDate,
          timezone: window.timezone,
          hasNextWeek: window.hasNextWeek,
          workouts: workouts.slice(0, 100).map((workout) => {
            const offset =
              workout.scheduledDate && startMilliseconds != null
                ? Math.round(
                    (workout.scheduledDate.getTime() - startMilliseconds) /
                      86_400_000,
                  )
                : workout.dayOffset - firstDayOffset;
            const weekday = Math.min(7, Math.max(1, offset + 1));
            return {
              id: workout.id,
              scheduledDate:
                workout.scheduledDate?.toISOString().slice(0, 10) ?? null,
              sportType: String(workout.sportType),
              name: workout.name ?? null,
              status: String(workout.status),
              structureKind: String(workout.structureKind),
              sessionIndex: workout.sessionIndex,
              weekday,
              plannedDurationMinutes:
                workout.plannedDurationSeconds == null
                  ? null
                  : Math.round((workout.plannedDurationSeconds / 60) * 10) / 10,
              estimatedLoad: null,
              poolLength: null,
              poolLengthUnit: null,
              text: workout.text.slice(0, 700),
              notes: workout.notes?.slice(0, 250) ?? null,
            };
          }),
          truncated: workouts.length > 100,
        };
      },
    };
  }

  private listPlannedWorkouts(): AgentCapabilityDefinition<
    typeof listInput,
    typeof listOutput
  > {
    return {
      name: 'list_planned_workouts',
      title: 'List planned workouts',
      description:
        'List scheduled planned workouts for the authorized athlete within a bounded date range (at most 366 days).',
      inputSchema: listInput,
      outputSchema: listOutput,
      requiredScopes: [MCP_SCOPE.PLAN_READ],
      execute: async (context, input) => {
        const offset = this.cursors.decode(
          input.cursor,
          'planned-workouts',
          context.userId,
        );
        const rows = await this.plans.listWorkoutsForMcp({
          userId: context.userId,
          from: new Date(`${input.from}T00:00:00.000Z`),
          to: new Date(`${input.to}T23:59:59.999Z`),
          offset,
          limit: input.limit,
        });
        return {
          items: rows.slice(0, input.limit).map((row) => this.summary(row)),
          nextCursor:
            rows.length > input.limit
              ? this.cursors.encode(
                  'planned-workouts',
                  context.userId,
                  offset + input.limit,
                )
              : null,
        };
      },
    };
  }

  private getPlannedWorkout(): AgentCapabilityDefinition<
    typeof getInput,
    typeof getOutput
  > {
    return {
      name: 'get_planned_workout',
      title: 'Get planned workout',
      description:
        'Read one planned workout and its structured step breakdown by workoutId. Use list_planned_workouts or get_primary_plan first to obtain valid IDs.',
      inputSchema: getInput,
      outputSchema: getOutput,
      requiredScopes: [MCP_SCOPE.PLAN_READ],
      execute: async (context, input) => {
        const workout = await this.plans.getWorkoutForMcp(
          context.userId,
          input.workoutId,
        );
        if (!workout) {
          throw new CapabilityNotFoundError('Planned workout not found');
        }
        return {
          workout: {
            ...this.summary(workout),
            text: workout.text,
            notes: workout.notes ?? null,
            steps: workout.steps.map((step) => ({
              id: step.id,
              parentId: step.parentId ?? null,
              orderIndex: step.orderIndex,
              stepType: String(step.stepType),
              name: step.name ?? null,
              notes: step.notes ?? null,
              intensity: step.intensity ?? null,
              durationType: String(step.durationType),
              durationValue: step.durationValue ?? null,
              durationUnit: step.durationUnit ?? null,
              targetType: step.targetType ?? null,
              targetValueLow: step.targetValueLow ?? null,
              targetValueHigh: step.targetValueHigh ?? null,
              targetUnit: step.targetUnit ?? null,
              targetZoneIndex: step.targetZoneIndex ?? null,
              targetZoneLabel: step.targetZoneLabel ?? null,
            })),
          },
        };
      },
    };
  }

  private upsertPlannedWorkouts(): AgentCapabilityDefinition<
    typeof upsertWorkoutsInput,
    typeof upsertWorkoutsOutput
  > {
    return {
      name: 'upsert_planned_workouts',
      title: 'Create or update workouts in primary training plan',
      description:
        'Persist one or more structured workouts (RUN, CYCLING, SWIM with optional poolLength, or STRENGTH) directly into the athlete single primary plan. Requires plan:write scope and a caller-supplied idempotencyKey. Workouts saved here appear immediately in Web, Mobile, and Apple Watch Companion, and can then be pushed to third-party watches via sync_workouts_to_platform.',
      inputSchema: upsertWorkoutsInput,
      outputSchema: upsertWorkoutsOutput,
      requiredScopes: [MCP_SCOPE.PLAN_READ, 'plan:write'],
      advertiseForScopeUpgrade: true,
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
      rateLimit: {
        userPerMinute: 20,
        clientPerMinute: 60,
        toolPerMinute: 20,
        maxUserConcurrency: 2,
        maxToolConcurrency: 2,
      },
      outputBudgetBytes: 64 * 1024,
      execute: async (context, input) => {
        if (!this.planService) {
          throw new CapabilityInputError(
            'Plan write service is not configured in this runtime.',
          );
        }
        const primary = await this.planService.getOrCreatePrimaryPlan(
          context.userId,
        );
        const planId = primary.plan.id;

        const uniqueDates = [
          ...new Set(input.workouts.map((item) => item.scheduledDate)),
        ].sort();
        const existingRows = uniqueDates.length
          ? await this.plans.findWorkouts({
              where: {
                userId: context.userId,
                scheduledDate: {
                  gte: new Date(`${uniqueDates[0]}T00:00:00.000Z`),
                  lte: new Date(`${uniqueDates.at(-1)!}T23:59:59.999Z`),
                },
                status: { in: ['PLANNED', 'IN_PROGRESS'] },
              },
              select: {
                id: true,
                planId: true,
                revision: true,
                scheduledDate: true,
                name: true,
                notes: true,
                plan: { select: { sourceType: true } },
              },
              take: 200,
            })
          : [];
        const byDate = new Map<string, ScheduledWorkout[]>();
        for (const row of existingRows) {
          const key = row.scheduledDate?.toISOString().slice(0, 10);
          if (!key) continue;
          byDate.set(key, [...(byDate.get(key) ?? []), row]);
        }

        const results: z.infer<typeof upsertWorkoutsOutput>['items'] = [];
        let created = 0;
        let updated = 0;
        let skipped = 0;
        let failed = 0;

        for (const item of input.workouts) {
          const kind: WorkoutStructureKind =
            item.sportType === 'STRENGTH' ? 'STRENGTH' : 'ENDURANCE';
          if (this.workoutDefinitions) {
            try {
              this.workoutDefinitions.resolve({
                kind,
                version: 1,
                source: 'TEXT',
                text: item.workoutText,
              });
            } catch (error) {
              failed += 1;
              results.push({
                clientWorkoutKey: item.clientWorkoutKey,
                workoutId: item.workoutId ?? null,
                scheduledDate: item.scheduledDate,
                scheduledWeekday: weekdayNameForYmd(item.scheduledDate),
                status: 'failed',
                conflictWorkoutId: null,
                conflict: null,
                error:
                  error instanceof Error
                    ? error.message
                    : 'Invalid workout DSL syntax',
              });
              continue;
            }
          }

          const dayRows = byDate.get(item.scheduledDate) ?? [];
          const conflicting = dayRows.find((row) => row.id !== item.workoutId);
          const scheduledWeekday = weekdayNameForYmd(item.scheduledDate);

          if (conflicting && input.conflictPolicy === 'fail') {
            failed += 1;
            const conflictRow = conflicting as typeof conflicting & {
              notes?: string | null;
              plan?: { sourceType?: string | null } | null;
            };
            results.push({
              clientWorkoutKey: item.clientWorkoutKey,
              workoutId: null,
              scheduledDate: item.scheduledDate,
              scheduledWeekday,
              status: 'failed',
              conflictWorkoutId: conflicting.id,
              conflict: {
                existingWorkoutId: conflicting.id,
                existingName: conflicting.name ?? null,
                existingNotesPreview: summarizeNotesPreview(conflictRow.notes),
                existingSource: conflictRow.plan?.sourceType
                  ? String(conflictRow.plan.sourceType)
                  : null,
                scheduledDate: item.scheduledDate,
                scheduledWeekday,
              },
              error: `A planned workout (${conflicting.name ?? conflicting.id}) already exists on ${item.scheduledDate} (${scheduledWeekday ?? ''}). Ask the user whether to skip, overwrite, or reschedule.`,
            });
            continue;
          }

          if (conflicting && input.conflictPolicy === 'skip') {
            skipped += 1;
            results.push({
              clientWorkoutKey: item.clientWorkoutKey,
              workoutId: conflicting.id,
              scheduledDate: item.scheduledDate,
              scheduledWeekday,
              status: 'skipped',
              conflictWorkoutId: conflicting.id,
              conflict: null,
              error: null,
            });
            continue;
          }

          const targetId =
            item.workoutId ??
            (input.conflictPolicy === 'overwrite'
              ? conflicting?.id
              : undefined);
          const definition = {
            kind,
            version: 1 as const,
            source: 'TEXT' as const,
            text: item.workoutText,
          };

          try {
            if (targetId) {
              const existing = await this.plans.findWorkout({
                where: { id: targetId, userId: context.userId },
                select: {
                  id: true,
                  planId: true,
                  revision: true,
                  plan: { select: { startDate: true } },
                  notes: true,
                },
              });
              if (!existing) {
                throw new CapabilityNotFoundError(
                  'Workout not found. Reload the plan before choosing an update target.',
                );
              }
              // Strictly preserve existing handwritten notes when caller omits notes.
              const resolvedNotes =
                item.notes !== undefined
                  ? item.notes
                  : ((existing as { notes?: string | null }).notes ?? null);
              if (existing.planId) {
                await this.planService.updateWorkout(
                  context.userId,
                  existing.planId,
                  existing.id,
                  {
                    ...planPosition(
                      existing.plan?.startDate,
                      item.scheduledDate,
                    ),
                    name: item.name,
                    notes: resolvedNotes,
                    text: item.workoutText,
                    sportType: item.sportType as SportType,
                    ...(item.sportDefinitionCode
                      ? { sportDefinitionCode: item.sportDefinitionCode }
                      : {}),
                    ...(item.poolLength != null
                      ? { poolLength: item.poolLength }
                      : {}),
                    ...(item.poolLengthUnit
                      ? { poolLengthUnit: item.poolLengthUnit }
                      : {}),
                    definition,
                    expectedRevision: existing.revision,
                  },
                );
              } else {
                await this.planService.updateIndependentWorkout(
                  context.userId,
                  existing.id,
                  {
                    scheduledDate: item.scheduledDate,
                    sportType: item.sportType,
                    ...(item.sportDefinitionCode
                      ? { sportDefinitionCode: item.sportDefinitionCode }
                      : {}),
                    name: item.name,
                    notes: resolvedNotes,
                    text: item.workoutText,
                    ...(item.poolLength != null
                      ? { poolLength: item.poolLength }
                      : {}),
                    ...(item.poolLengthUnit
                      ? { poolLengthUnit: item.poolLengthUnit }
                      : {}),
                    definition,
                    expectedRevision: existing.revision,
                  },
                );
                await this.planService.attachWorkoutToPlan(
                  context.userId,
                  planId,
                  existing.id,
                );
              }
              rememberWorkout(byDate, item.scheduledDate, {
                id: existing.id,
                name: item.name,
                notes: resolvedNotes,
              });
              updated += 1;
              results.push({
                clientWorkoutKey: item.clientWorkoutKey,
                workoutId: existing.id,
                scheduledDate: item.scheduledDate,
                scheduledWeekday,
                status: 'updated',
                conflictWorkoutId: conflicting?.id ?? null,
                conflict: null,
                error: null,
              });
              continue;
            }

            const createdRes = await this.planService.createIndependentWorkout(
              context.userId,
              {
                scheduledDate: item.scheduledDate,
                sportType: item.sportType,
                ...(item.sportDefinitionCode
                  ? { sportDefinitionCode: item.sportDefinitionCode }
                  : {}),
                name: item.name,
                notes: item.notes ?? null,
                text: item.workoutText,
                ...(item.poolLength != null
                  ? { poolLength: item.poolLength }
                  : {}),
                ...(item.poolLengthUnit
                  ? { poolLengthUnit: item.poolLengthUnit }
                  : {}),
                definition,
                idempotencyKey: deterministicUuid(
                  `mcp-primary-plan:${context.userId}:${input.idempotencyKey}:${item.clientWorkoutKey}`,
                ),
              },
            );
            const newId = createdRes.workout?.id;
            if (!newId) {
              throw new Error('Could not persist workout to primary plan');
            }
            if (!createdRes.workout.planId) {
              await this.planService.attachWorkoutToPlan(
                context.userId,
                planId,
                newId,
              );
            }
            rememberWorkout(byDate, item.scheduledDate, {
              id: newId,
              name: item.name,
              notes: item.notes,
            });
            created += 1;
            results.push({
              clientWorkoutKey: item.clientWorkoutKey,
              workoutId: newId,
              scheduledDate: item.scheduledDate,
              scheduledWeekday,
              status: 'created',
              conflictWorkoutId: null,
              conflict: null,
              error: null,
            });
          } catch (error) {
            failed += 1;
            results.push({
              clientWorkoutKey: item.clientWorkoutKey,
              workoutId: null,
              scheduledDate: item.scheduledDate,
              scheduledWeekday,
              status: 'failed',
              conflictWorkoutId: conflicting?.id ?? null,
              conflict: null,
              error:
                error instanceof Error
                  ? error.message
                  : 'Failed to save planned workout',
            });
          }
        }

        const positive = created + updated + skipped;
        const status =
          failed === 0
            ? 'succeeded'
            : positive > 0
              ? 'partial_success'
              : 'failed';
        return {
          planId,
          status,
          summary: {
            total: input.workouts.length,
            created,
            updated,
            skipped,
            failed,
          },
          items: results,
        };
      },
    };
  }

  private planSummary(): AgentCapabilityDefinition<
    typeof planSummaryInput,
    typeof planSummaryOutput
  > {
    return {
      name: 'get_plan_summary',
      title: 'Get training plan summary',
      description:
        'Read the primary training plan summary with completion, planned-versus-actual load, weekly progress, and sport breakdown. Omit planId to target the permanently active primary plan.',
      inputSchema: planSummaryInput,
      outputSchema: planSummaryOutput,
      requiredScopes: [MCP_SCOPE.PLAN_READ, MCP_SCOPE.ACTIVITY_READ],
      execute: async (context, input) => {
        if (!this.planSummaries) {
          throw new CapabilityNotFoundError('Plan summary service unavailable');
        }
        const targetPlanId =
          input.planId ?? (await this.resolvePrimaryPlan(context.userId))?.id;
        if (!targetPlanId) {
          throw new CapabilityNotFoundError('Training plan not found');
        }
        const summary = await this.getAuthorizedPlanSummary(
          context.userId,
          targetPlanId,
        );
        return {
          ...summary,
          status: summary.status as z.infer<typeof planStatus>,
          weeks: summary.weeks.slice(0, 104),
          bySport: summary.bySport.slice(0, 4),
          truncated: summary.weeks.length > 104,
        };
      },
    };
  }

  private planAdherence(): AgentCapabilityDefinition<
    typeof adherenceInput,
    typeof adherenceOutput
  > {
    return {
      name: 'get_plan_adherence',
      title: 'Get training plan adherence',
      description:
        'Summarize planned workout completion, skipped count, planned volume, and per-sport breakdown over a bounded date range (up to 180 days) on the primary training plan.',
      inputSchema: adherenceInput,
      outputSchema: adherenceOutput,
      requiredScopes: [MCP_SCOPE.PLAN_READ, MCP_SCOPE.ACTIVITY_READ],
      execute: async (context, input) => {
        const limit = 500;
        const rows = await this.plans.findWorkouts({
          where: {
            userId: context.userId,
            scheduledDate: {
              gte: new Date(`${input.from}T00:00:00.000Z`),
              lte: new Date(`${input.to}T23:59:59.999Z`),
            },
            status: { not: 'MOVED' },
            ...(input.sportTypes?.length
              ? { sportType: { in: input.sportTypes as SportType[] } }
              : {}),
          },
          orderBy: [{ scheduledDate: 'asc' }, { sessionIndex: 'asc' }],
          take: limit + 1,
          select: {
            sportType: true,
            status: true,
            plannedDurationSeconds: true,
            estimatedLoad: true,
          },
        });
        const selected = rows.slice(0, limit);
        const statuses = this.statuses(selected);
        const decided = statuses.done + statuses.skipped;
        const durations = selected.filter(
          (row) => row.plannedDurationSeconds != null,
        );
        const loads = selected.filter((row) => row.estimatedLoad != null);
        const grouped = new Map<string, typeof selected>();
        for (const row of selected) {
          const type = String(row.sportType);
          grouped.set(type, [...(grouped.get(type) ?? []), row]);
        }
        return {
          range: { from: input.from, to: input.to },
          workoutCount: selected.length,
          statuses,
          completionRatePercent:
            selected.length > 0
              ? this.round((statuses.done / selected.length) * 100)
              : null,
          decisionRatePercent:
            selected.length > 0
              ? this.round((decided / selected.length) * 100)
              : null,
          plannedTotals: {
            durationMinutes:
              durations.length > 0
                ? this.round(
                    durations.reduce(
                      (sum, row) =>
                        sum + Number(row.plannedDurationSeconds ?? 0) / 60,
                      0,
                    ),
                  )
                : null,
            estimatedLoad:
              loads.length > 0
                ? this.round(
                    loads.reduce(
                      (sum, row) => sum + Number(row.estimatedLoad ?? 0),
                      0,
                    ),
                  )
                : null,
            durationCoveragePercent:
              selected.length > 0
                ? this.round((durations.length / selected.length) * 100)
                : 0,
            loadCoveragePercent:
              selected.length > 0
                ? this.round((loads.length / selected.length) * 100)
                : 0,
          },
          bySport: [...grouped].map(([type, items]) => ({
            sportType: type,
            workoutCount: items.length,
            statuses: this.statuses(items),
          })),
          truncated: rows.length > limit,
          countingRule:
            'Completion rate is DONE divided by every non-moved workout in the requested range at query time; future pending workouts therefore remain in the denominator.',
        };
      },
    };
  }

  private async resolvePrimaryPlan(userId: string): Promise<{
    id: string;
    title: string;
    description: string | null;
    goal: string | null;
    status: string;
    planningMode: 'FIXED' | 'ROLLING';
    periodWeeks: number | null;
    startDate: string | null;
    timezone: string | null;
  } | null> {
    if (this.planService) {
      const { plan } = await this.planService.getOrCreatePrimaryPlan(userId);
      return {
        id: plan.id,
        title: plan.title,
        description: plan.description ?? null,
        goal: plan.goal ?? null,
        status: String(plan.status),
        planningMode:
          plan.planningMode === 'FIXED' ? 'FIXED' : 'ROLLING',
        periodWeeks: plan.periodWeeks ?? null,
        startDate:
          typeof plan.startDate === 'string'
            ? plan.startDate.slice(0, 10)
            : null,
        timezone: null,
      };
    }
    const now = new Date();
    const from = new Date(now);
    from.setUTCFullYear(from.getUTCFullYear() - 5);
    const to = new Date(now);
    to.setUTCFullYear(to.getUTCFullYear() + 5);
    const rows = await this.plans.listPlansForMcp({
      userId,
      from,
      to,
      offset: 0,
      limit: 1,
    });
    const row = rows[0];
    if (!row) return null;
    return {
      id: row.id,
      title: row.title,
      description: row.description ?? null,
      goal: row.goal ?? null,
      status: String(row.status),
      planningMode: row.planningMode === 'FIXED' ? 'FIXED' : 'ROLLING',
      periodWeeks: row.periodWeeks ?? null,
      startDate: row.startDate?.toISOString().slice(0, 10) ?? null,
      timezone: null,
    };
  }

  private async getAuthorizedPlanSummary(userId: string, planId: string) {
    try {
      return await this.planSummaries!.summarize(userId, planId);
    } catch (error) {
      if (error instanceof PlanSummaryNotFoundError) {
        throw new CapabilityNotFoundError('Training plan not found');
      }
      throw error;
    }
  }

  private summary(row: {
    id: string;
    planId?: string | null;
    scheduledDate: Date | null;
    sportType: unknown;
    name: string | null;
    status: unknown;
    structureKind: unknown;
    plannedDurationSeconds: number | null;
    plannedSessionRpe: number | null;
    estimatedLoad: number | null;
    poolLength?: number | null;
    poolLengthUnit?: string | null;
  }) {
    return {
      id: row.id,
      ...(row.planId !== undefined ? { planId: row.planId } : {}),
      scheduledDate: row.scheduledDate?.toISOString().slice(0, 10) ?? null,
      sportType: String(row.sportType),
      name: row.name ?? null,
      status: String(row.status),
      structureKind: String(row.structureKind),
      plannedDurationMinutes:
        row.plannedDurationSeconds == null
          ? null
          : Math.round((row.plannedDurationSeconds / 60) * 10) / 10,
      plannedSessionRpe: row.plannedSessionRpe ?? null,
      estimatedLoad: row.estimatedLoad ?? null,
      ...(row.poolLength !== undefined ? { poolLength: row.poolLength } : {}),
      ...(row.poolLengthUnit !== undefined
        ? { poolLengthUnit: row.poolLengthUnit }
        : {}),
    };
  }

  private statuses(rows: Array<{ status: unknown }>) {
    const count = (status: string) =>
      rows.filter((row) => String(row.status) === status).length;
    return {
      planned: count('PLANNED'),
      inProgress: count('IN_PROGRESS'),
      done: count('DONE'),
      skipped: count('SKIPPED'),
    };
  }

  private round(value: number) {
    return Math.round(value * 10) / 10;
  }
}
