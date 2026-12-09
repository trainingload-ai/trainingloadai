import dayjs = require('dayjs');
import {
  buildAiTool,
  hasSignedInUser,
  requireSignedInUser,
  type AiToolDef,
} from '../tool.types';
import {
  buildPlanSnapshotFromRow,
  emptyPlanSnapshotOutput,
  type PlanSnapshotToolOutput,
  planSnapshotModelPlan,
} from './plan-snapshot.shared';

type Input = {
  asOf?: string;
  includeAllWorkouts?: boolean;
  showCalendar?: boolean;
  showDetail?: boolean;
};

export const planActiveTool: AiToolDef<Input, PlanSnapshotToolOutput> =
  buildAiTool({
    name: 'plan.active',
    aliases: ['active_plan', 'current_plan'],
    description:
      'The athlete’s single permanently active training plan. Returns today/tomorrow/current-week snapshot (and optionally all workouts). Automatically initializes the primary plan if it does not exist yet.',
    cost: 'low',
    searchHint: 'active plan today tomorrow week workouts',
    isEnabled: async (ctx) => hasSignedInUser(ctx),
    maxResultChars: 16_000,
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        asOf: {
          type: 'string',
          description:
            'Optional anchor date in YYYY-MM-DD. Defaults to athlete-local today.',
        },
        includeAllWorkouts: {
          type: 'boolean',
          description:
            'Include every workout in the active plan. Use for full plan/cycle review only.',
        },
        showCalendar: {
          type: 'boolean',
          description: 'Attach a clickable calendar when the athlete asks to see the active plan schedule.',
        },
        showDetail: { type: 'boolean', description: 'Show a clickable detail card for the active plan.' },
      },
    },
    checkPermissions: async (ctx) => requireSignedInUser(ctx),
    summarizeForModel: ({ output }) => ({
      asOf: output.asOf,
      plan: planSnapshotModelPlan(output.plan),
      today: output.today,
      tomorrow: output.tomorrow,
      currentWeek: output.currentWeek,
      allWorkouts: output.allWorkouts?.slice(0, 80),
      ...(output.allWorkouts
        ? {
            workoutInventory: {
              total: output.allWorkouts.length,
              returned: Math.min(80, output.allWorkouts.length),
              offset: 0,
              hasMore: output.allWorkouts.length > 80,
              nextOffset: output.allWorkouts.length > 80 ? 80 : null,
              readMoreWith: 'plan.by_id',
            },
          }
        : {}),
    }),
    execute: async (ctx, input) => {
      const userId = ctx.session?.user?.id;
      const today = dayjs(ctx.currentTurnCalendar?.date);
      const asOf = input.asOf ? dayjs(input.asOf) : today;
      const anchor = asOf.isValid()
        ? asOf.startOf('day')
        : today.startOf('day');
      const tomorrow = anchor.add(1, 'day');

      let plan = await ctx.planQuery.findCoachPlanSnapshot({
        asOf: anchor.format('YYYY-MM-DD'),
        userId: userId!,
        status: 'ACTIVE',
        orderBy: { activatedAt: 'desc' },
      });

      if (!plan && ctx.planService?.getOrCreatePrimaryPlan) {
        await ctx.planService.getOrCreatePrimaryPlan(userId!);
        plan = await ctx.planQuery.findCoachPlanSnapshot({
          asOf: anchor.format('YYYY-MM-DD'),
          userId: userId!,
          status: 'ACTIVE',
          orderBy: { activatedAt: 'desc' },
        });
      }

      if (!plan) {
        return emptyPlanSnapshotOutput(anchor, tomorrow);
      }

      return buildPlanSnapshotFromRow(plan, input, anchor, tomorrow);
    },
  });
