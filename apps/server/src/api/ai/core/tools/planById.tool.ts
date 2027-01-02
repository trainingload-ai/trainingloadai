import dayjs = require('dayjs');
import { isCalendarDate, scheduleRulePeriods } from '@shared/plan-calendar';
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
  planId: string;
  asOf?: string;
  includeAllWorkouts?: boolean;
  showCalendar?: boolean;
  showDetail?: boolean;
  includePendingCalendarAdjustments?: boolean;
  workoutOffset?: number;
  workoutLimit?: number;
  calendarFrom?: string;
  calendarTo?: string;
  calendarOffset?: number;
  calendarLimit?: number;
  scheduleRuleOffset?: number;
};

export const planByIdTool: AiToolDef<Input, PlanSnapshotToolOutput> =
  buildAiTool({
    name: 'plan.by_id',
    aliases: ['plan_by_id', 'get_plan_by_id', 'saved_plan'],
    description:
      'Load a specific signed-in user plan. scheduleRules.effective is authoritative at asOf; latestConfirmed is a version that can be future or expired. For SCHEDULE read calendarFrom/calendarTo and every scheduleRuleInventory page; use its effective periods rather than copying expired rest rules or treating pending budgets as current.',
    cost: 'low',
    searchHint: 'plan by id draft saved plan user',
    isEnabled: async (ctx) => hasSignedInUser(ctx),
    maxResultChars: 16_000,
    parameters: {
      type: 'object',
      additionalProperties: false,
      required: ['planId'],
      properties: {
        planId: {
          type: 'string',
          description: 'The plan id (cuid) for this user.',
        },
        calendarFrom: {
          type: 'string',
          description:
            'Read the current plan’s related courses from this inclusive calendar date YYYY-MM-DD; use with calendarTo for calendar coordination.',
        },
        calendarTo: {
          type: 'string',
          description: 'Inclusive calendar range end YYYY-MM-DD.',
        },
        calendarOffset: {
          type: 'integer',
          minimum: 0,
          description:
            'Related calendar offset; follow relatedCalendar.nextOffset until hasMore=false.',
        },
        calendarLimit: { type: 'integer', minimum: 1, maximum: 40 },
        scheduleRuleOffset: {
          type: 'integer',
          minimum: 0,
          description:
            'Rule-period offset in the same calendar range; follow scheduleRuleInventory.nextOffset until hasMore=false.',
        },
        asOf: {
          type: 'string',
          description:
            'Optional anchor date in YYYY-MM-DD. Defaults to athlete-local today.',
        },
        workoutOffset: {
          type: 'integer',
          minimum: 0,
          description:
            'Zero-based source inventory offset. Read successive pages when editing a long plan; do not claim unseen workouts were assessed.',
        },
        workoutLimit: {
          type: 'integer',
          minimum: 1,
          maximum: 40,
          description:
            'Source inventory page size, default 40. Each source includes identity and revision.',
        },
        includeAllWorkouts: {
          type: 'boolean',
          description:
            'Include every workout in this plan. Use for full plan/cycle review only.',
        },
        includePendingCalendarAdjustments: {
          type: 'boolean',
          description:
            'Read saved calendar adjustments when the athlete asks to resume or amend one. Use the exact ID and version to propose a delta.',
        },
        showCalendar: {
          type: 'boolean',
          description:
            'Attach a clickable calendar for this plan, opening at calendarFrom or asOf.',
        },
        showDetail: {
          type: 'boolean',
          description: 'Show a clickable detail card for this plan.',
        },
      },
    },
    checkPermissions: async (ctx) => requireSignedInUser(ctx),
    summarizeForModel: ({ output }) => ({
      asOf: output.asOf,
      plan: planSnapshotModelPlan(output.plan),
      today: output.today,
      tomorrow: output.tomorrow,
      currentWeek: output.currentWeek,
      allWorkouts: output.allWorkouts,
      workoutInventory: output.workoutInventory,
      relatedCalendar: output.relatedCalendar,
      scheduleRulePeriods: output.scheduleRulePeriods,
      scheduleRuleInventory: output.scheduleRuleInventory,
      pendingCalendarAdjustments: output.pendingCalendarAdjustments,
      ...(output.pendingCalendarAdjustmentsMeta
        ? {
            pendingCalendarAdjustmentsMeta:
              output.pendingCalendarAdjustmentsMeta,
          }
        : {}),
      truncated: Boolean(
        output.workoutInventory?.hasMore ||
        output.scheduleRuleInventory?.hasMore ||
        output.pendingCalendarAdjustmentsMeta?.truncated,
      ),
      candidateCapacity: 10000,
    }),
    execute: async (ctx, input) => {
      const userId = ctx.session?.user?.id;
      const planId = String(input.planId ?? '').trim();
      const today = dayjs(ctx.currentTurnCalendar?.date);
      const asOf = input.asOf ? dayjs(input.asOf) : today;
      const anchor = asOf.isValid()
        ? asOf.startOf('day')
        : today.startOf('day');
      const tomorrow = anchor.add(1, 'day');

      if (!planId) {
        return emptyPlanSnapshotOutput(anchor, tomorrow);
      }

      const plan = await ctx.planQuery.findCoachPlanSnapshot({
        asOf: anchor.format('YYYY-MM-DD'),
        calendarFrom: input.calendarFrom,
        calendarTo: input.calendarTo,
        userId: userId!,
        planId,
        includeCoachSummary: true,
      });

      if (!plan) {
        return emptyPlanSnapshotOutput(anchor, tomorrow);
      }

      const output = buildPlanSnapshotFromRow(plan, input, anchor, tomorrow);
      if (output.allWorkouts) {
        const offset = Math.max(0, Math.floor(input.workoutOffset ?? 0));
        const limit = Math.max(
          1,
          Math.min(40, Math.floor(input.workoutLimit ?? 40)),
        );
        const total = output.allWorkouts.length;
        output.allWorkouts = output.allWorkouts.slice(offset, offset + limit);
        const nextOffset = offset + output.allWorkouts.length;
        output.workoutInventory = {
          total,
          offset,
          returned: output.allWorkouts.length,
          hasMore: nextOffset < total,
          nextOffset: nextOffset < total ? nextOffset : null,
        };
      }
      if (input.calendarFrom || input.calendarTo) {
        if (
          !isCalendarDate(input.calendarFrom) ||
          !isCalendarDate(input.calendarTo) ||
          input.calendarTo! < input.calendarFrom!
        )
          throw new Error(
            'A valid complete related calendar range is required',
          );
        output.relatedCalendar = await ctx.planQuery.findRelatedCalendarPage({
          userId: userId!,
          planId,
          from: input.calendarFrom!,
          to: input.calendarTo!,
          offset: Math.max(0, Math.floor(input.calendarOffset ?? 0)),
          limit: Math.max(
            1,
            Math.min(40, Math.floor(input.calendarLimit ?? 40)),
          ),
        });
        const periods = scheduleRulePeriods(
          plan.generationMetadata,
          input.calendarFrom!,
          input.calendarTo!,
        );
        const offset = Math.max(0, Math.floor(input.scheduleRuleOffset ?? 0));
        output.scheduleRulePeriods = periods.slice(offset, offset + 40);
        const nextOffset = offset + output.scheduleRulePeriods.length;
        output.scheduleRuleInventory = {
          total: periods.length,
          offset,
          returned: output.scheduleRulePeriods.length,
          hasMore: nextOffset < periods.length,
          nextOffset: nextOffset < periods.length ? nextOffset : null,
        };
      }
      if (input.includePendingCalendarAdjustments && ctx.coachBranching) {
        const adjustments = await ctx.coachBranching.listCalendarAdjustments(
          userId!,
          planId,
        );
        const activeAdjustments = adjustments.filter(
          (item) => !['DISCARDED', 'APPLIED'].includes(item.state),
        );
        const slicedAdjustments = activeAdjustments.slice(0, 12);
        output.pendingCalendarAdjustmentsMeta = {
          totalCount: activeAdjustments.length,
          returnedCount: slicedAdjustments.length,
          truncated: activeAdjustments.length > slicedAdjustments.length,
          hasMore: activeAdjustments.length > slicedAdjustments.length,
        };
        output.pendingCalendarAdjustments = slicedAdjustments.map((item) => {
          const changedRows = item.presentation.rows.filter(
            (row) => row.changeKind && row.changeKind !== 'PRESERVED',
          );
          const slicedRows = changedRows.slice(0, 12);
          return {
            id: item.id,
            versionId: item.versionId,
            state: item.state,
            range: item.presentation.range,
            workoutsTotalCount: changedRows.length,
            workoutsReturnedCount: slicedRows.length,
            workoutsTruncated: changedRows.length > slicedRows.length,
            workouts: slicedRows.map((row) => ({
              name: row.name,
              from: row.beforeScheduledDate,
              to: row.scheduledDate,
            })),
          };
        });
      }
      return output;
    },
  });
