import type { WorkoutMatchingReview } from '@shared/workout-matching';
/**
 * AI Coach 只读工具：把 PlanExecutionContext 压成日/周复盘技能能读的事实切片。
 * 不改计划。对话里问「今天练没练、明天是什么、TSB 多少」应走这个，不要靠聊天记录拼。
 */
import {
  buildAiTool,
  hasSignedInUser,
  requireSignedInUser,
  type AiToolDef,
} from '../tool.types';
import { PLAN_REVIEW_SKILLS } from '../tool-skill-scopes';
import {
  dayOfWeekLabel,
  relativeDayAnchor,
  type RelativeDayAnchorLabel,
} from '../calendar-facts.util';
import { buildCompactEpistemicHeader } from '../epistemic-header';

type Input = {
  date?: string;
  planId?: string;
};

type WorkoutSlice = {
  id: string;
  name: string | null;
  status: string;
  sportType: string;
  scheduledDate: string | null;
  dayOfWeek: string | null;
  dayOffset?: number;
  relativeDay?: RelativeDayAnchorLabel;
  weekIndex: number | null;
  dayIndex: number | null;
  expectedLoad: number | null;
};

type Output = {
  kind: 'plan_execution_context';
  workoutMatching: WorkoutMatchingReview[];
  factHash: string;
  contextId: string | null;
  contextHeadEventSeq: number | null;
  plan: {
    id: string;
    title: string | null;
    goal: string | null;
    status: string;
  } | null;
  day: {
    date: string;
    dayOfWeek: string | null;
    completionState: string;
    plannedWorkouts: WorkoutSlice[];
  };
  tomorrow: {
    date: string;
    dayOfWeek: string | null;
    plannedWorkouts: WorkoutSlice[];
  };
  nextWorkouts: WorkoutSlice[];
  dateRange?: {
    from: string;
    to: string;
  };
  recentLoad: {
    tsb: number | null;
    ctl: number | null;
    atl: number | null;
  };
};

export const planExecutionContextTool: AiToolDef<Input, Output> = buildAiTool({
  name: 'plan.execution_context',
  aliases: ['plan_execution_context', 'plan.execution_facts'],
  description:
    'Read the current plan-execution fact snapshot for today and the next sessions: completion state, planned workouts, next workouts, and recent CTL/ATL/TSB. Use this instead of reconstructing execution facts from chat. Unresolved workoutMatching entries are not evidence of missed training: explain the uncertainty and ask the athlete to manually associate the activity; never choose a candidate or mark it completed without confirmation. This does not change the plan.',
  searchHint:
    'plan execution facts today tomorrow next workout tsb ctl atl completion',
  cost: 'low',
  applicableSkills: [
    ...PLAN_REVIEW_SKILLS,
    'readiness-check',
    'athlete-state',
    'period-review',
  ],
  isEnabled: async (ctx) => hasSignedInUser(ctx),
  maxResultChars: 12_000,
  parameters: {
    type: 'object',
    additionalProperties: false,
    properties: {
      date: {
        type: 'string',
        description:
          'Anchor date YYYY-MM-DD. Defaults to the user-local today.',
      },
      planId: {
        type: 'string',
        description: 'Optional plan id. Omit to use the ACTIVE plan.',
      },
    },
  },
  checkPermissions: async (ctx) => requireSignedInUser(ctx),
  summarizeForModel: ({ output }) => ({
    epistemic: buildCompactEpistemicHeader({
      tier: 'FACT_DB',
      source: 'PLAN_EXECUTION_SNAPSHOT',
      confidence: 'HIGH',
    }),
    ...output,
  }),
  execute: async (ctx, input) => {
    const userId = ctx.session.user.id;
    const context = await ctx.planExecutionContext.buildContext({
      userId,
      surface: 'COACH_CHAT',
      planId: input.planId?.trim() || undefined,
      anchorDate: input.date?.trim() || ctx.currentTurnCalendar?.date,
      timezone: ctx.currentTurnCalendar?.timezone,
    });
    const anchorDate = context.day.date;
    const dayWorkouts = context.day.plannedWorkouts.map((workout) =>
      compactWorkout(workout, anchorDate, context.day.date),
    );
    const tomorrowWorkouts = context.tomorrow.plannedWorkouts.map((workout) =>
      compactWorkout(workout, anchorDate, context.tomorrow.date),
    );
    const nextWorkouts = context.nextWorkouts.map((workout) =>
      compactWorkout(workout, anchorDate),
    );
    const allDates = [
      context.day.date,
      context.tomorrow.date,
      ...nextWorkouts
        .map((w) => w.scheduledDate)
        .filter((d): d is string => Boolean(d)),
    ]
      .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d))
      .sort();
    const dateRange =
      allDates.length > 0
        ? { from: allDates[0], to: allDates[allDates.length - 1] }
        : undefined;
    return {
      kind: 'plan_execution_context',
      workoutMatching: context.workoutMatching ?? [],
      factHash: context.factHash,
      contextId: context.contextId,
      contextHeadEventSeq: context.contextHeadEventSeq,
      plan: context.plan
        ? {
            id: context.plan.id,
            title: context.plan.title,
            goal: context.plan.goal,
            status: context.plan.status,
          }
        : null,
      day: {
        date: context.day.date,
        dayOfWeek: /^\d{4}-\d{2}-\d{2}$/.test(context.day.date)
          ? dayOfWeekLabel(context.day.date).dayOfWeek
          : null,
        completionState: context.day.completionState,
        plannedWorkouts: dayWorkouts,
      },
      tomorrow: {
        date: context.tomorrow.date,
        dayOfWeek: /^\d{4}-\d{2}-\d{2}$/.test(context.tomorrow.date)
          ? dayOfWeekLabel(context.tomorrow.date).dayOfWeek
          : null,
        plannedWorkouts: tomorrowWorkouts,
      },
      nextWorkouts,
      ...(dateRange ? { dateRange } : {}),
      recentLoad: {
        tsb: context.recentLoad.tsb,
        ctl: context.recentLoad.ctl,
        atl: context.recentLoad.atl,
      },
    };
  },
});

function compactWorkout(
  workout: {
    id: string;
    name: string | null;
    notes: string | null;
    text: string;
    status: string;
    sportType: string;
    scheduledDate?: string | null;
    dayOfWeek?: string | null;
    dayOffset?: number;
    relativeDay?: RelativeDayAnchorLabel;
    weekIndex: number | null;
    dayIndex: number | null;
    expectedLoad: number | null;
  },
  anchorDate: string,
  fallbackDate?: string,
): WorkoutSlice {
  const scheduledDate =
    typeof workout.scheduledDate === 'string' &&
    /^\d{4}-\d{2}-\d{2}$/.test(workout.scheduledDate)
      ? workout.scheduledDate
      : fallbackDate && /^\d{4}-\d{2}-\d{2}$/.test(fallbackDate)
        ? fallbackDate
        : null;
  const dayOfWeek =
    workout.dayOfWeek ??
    (scheduledDate ? dayOfWeekLabel(scheduledDate).dayOfWeek : null);
  const anchor =
    scheduledDate && /^\d{4}-\d{2}-\d{2}$/.test(anchorDate)
      ? relativeDayAnchor(scheduledDate, anchorDate)
      : null;
  const dayOffset = workout.dayOffset ?? anchor?.dayOffset;
  const relativeDay = workout.relativeDay ?? anchor?.relativeDay;
  return {
    id: workout.id,
    name: workout.name || workout.notes || workout.text,
    status: workout.status,
    sportType: workout.sportType,
    scheduledDate,
    dayOfWeek,
    ...(dayOffset !== undefined ? { dayOffset } : {}),
    ...(relativeDay !== undefined ? { relativeDay } : {}),
    weekIndex: workout.weekIndex,
    dayIndex: workout.dayIndex,
    expectedLoad: workout.expectedLoad,
  };
}
