import dayjs = require('dayjs');
import {
  buildAiTool,
  hasSignedInUser,
  requireSignedInUser,
  type AiToolDef,
} from '../tool.types';
import { getPlanAnchorDayIndex } from './plan-snapshot.shared';
import type { CalendarDateContext } from '@shared/plan-calendar-draft';
import {
  loadProjectedSchedule,
  summarizeProjectedWorkoutForModel,
  type ProjectedScheduleWorkout,
} from './plan-schedule-view.shared';

type Input = {
  /** 视图锚点日期 YYYY-MM-DD（默认今日） */
  date?: string;
  /** 可选：指定计划 id；缺省则使用当前 ACTIVE 计划 */
  planId?: string;
  /** Set true only when explicitly displaying a day-view card to the athlete. */
  presentCard?: boolean;
};

export type PlanDayViewToolOutput = {
  kind: 'plan_day_view';
  date: string;
  plan: null | {
    id: string;
    title: string;
    status: string;
    periodWeeks: number;
    startDate: string | null;
  };
  draft: null | {
    id: string;
    revision: number;
    stage: string;
    pendingCount: number;
  };
  weekIndex: number | null;
  dayIndex: number | null;
  dayOffset: number | null;
  /** 所选日期落在计划起止范围之外 */
  outsidePlanRange: boolean;
  workouts: ProjectedScheduleWorkout[];
  dayMarkers: CalendarDateContext['markers'];
  competitions: CalendarDateContext['competitions'];
  calendarContext?: CalendarDateContext;
};

export const planDayViewTool: AiToolDef<Input, PlanDayViewToolOutput> =
  buildAiTool({
    name: 'plan.day_view',
    aliases: ['plan_day_view', 'plan_day', 'tomorrow_plan_day'],
    description:
      'Single-calendar-day unified projected view of the athlete’s primary training plan (default today). Merges PUBLISHED workouts and current shared draft items (PENDING_ADD with draftItemId, PENDING_UPDATE, PENDING_DELETE) plus dayMarkers and competitions. For multi-day ranges or default 2-week planning, use plan.schedule_view.',
    cost: 'low',
    searchHint:
      'plan day tomorrow schedule workouts calendar single day active plan pending draft',
    isEnabled: async (ctx) => hasSignedInUser(ctx),
    maxResultChars: 14_000,
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        date: {
          type: 'string',
          description:
            'Anchor date YYYY-MM-DD in user-local calendar sense (server parses as calendar date). Defaults to today.',
        },
        planId: {
          type: 'string',
          description:
            'Optional specific plan id. Omit to use the latest ACTIVE plan.',
        },
        presentCard: {
          type: 'boolean',
          description:
            'Set true ONLY when the athlete explicitly asks to view that day’s workout card. Omit or set false for silent background lookups.',
        },
      },
    },
    checkPermissions: async (ctx) => requireSignedInUser(ctx),
    summarizeForModel: ({ ctx, output }) => ({
      date: output.date,
      planTitle: output.plan?.title,
      planId: output.plan?.id ?? null,
      draft: output.draft,
      weekIndex: output.weekIndex,
      dayIndex: output.dayIndex,
      outsidePlanRange: output.outsidePlanRange,
      workouts: output.workouts.map((workout) =>
        summarizeProjectedWorkoutForModel(
          workout,
          ctx?.currentTurnCalendar?.date,
        ),
      ),
      dayMarkers: output.dayMarkers,
      competitions: output.competitions,
      calendarContext: output.calendarContext,
    }),
    execute: async (ctx, input) => {
      const today = dayjs(ctx.currentTurnCalendar?.date).startOf('day');
      const anchor = input.date ? dayjs(input.date).startOf('day') : today;
      const safeAnchor = anchor.isValid() ? anchor : today;
      const dateStr = safeAnchor.format('YYYY-MM-DD');

      const snapshot = await loadProjectedSchedule({
        ctx,
        from: dateStr,
        to: dateStr,
        planId: input.planId,
      });

      if (!snapshot.plan) {
        return {
          kind: 'plan_day_view',
          date: dateStr,
          plan: null,
          draft: null,
          weekIndex: null,
          dayIndex: null,
          dayOffset: null,
          outsidePlanRange: true,
          workouts: [],
          dayMarkers: snapshot.dayMarkers,
          competitions: snapshot.competitions,
          calendarContext: snapshot.calendarContext,
        };
      }

      const idx = getPlanAnchorDayIndex(
        {
          startDate: snapshot.plan.startDate,
          periodWeeks: snapshot.plan.periodWeeks,
        },
        safeAnchor,
      );

      return {
        kind: 'plan_day_view',
        date: dateStr,
        plan: snapshot.plan,
        draft: snapshot.draft,
        weekIndex: idx.weekIndex,
        dayIndex: idx.dayIndex,
        dayOffset: idx.dayOffset,
        outsidePlanRange: idx.dayOffset == null,
        workouts: snapshot.workouts,
        dayMarkers: snapshot.dayMarkers,
        competitions: snapshot.competitions,
        calendarContext: snapshot.calendarContext,
      };
    },
  });
