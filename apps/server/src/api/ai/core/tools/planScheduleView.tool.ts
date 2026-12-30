import dayjs = require('dayjs');
import { calendarWeekContext } from '@shared/calendar-week';
import type { CalendarDateContext } from '@shared/plan-calendar-draft';
import {
  buildAiTool,
  hasSignedInUser,
  requireSignedInUser,
  type AiToolDef,
} from '../tool.types';
import {
  loadProjectedSchedule,
  summarizeProjectedWorkoutForModel,
  type ProjectedScheduleRules,
  type ProjectedScheduleWorkout,
  type UpcomingScheduledTestSummary,
} from './plan-schedule-view.shared';
import { buildProjectedScheduleSummary } from '../calendar-facts.util';

type ScheduleViewPreset =
  | 'current_week_and_next'
  | 'current_month'
  | 'next_30_days';

type Input = {
  /** Start date YYYY-MM-DD (inclusive). Defaults to currentWeek.from (start of athlete's current calendar week). */
  from?: string;
  /** End date YYYY-MM-DD (inclusive). Defaults to nextWeek.to (end of next calendar week). */
  to?: string;
  /** Optional shortcut preset for common windows. Explicit from/to override the preset boundaries. */
  preset?: ScheduleViewPreset;
  /** Optional plan id; defaults to the athlete's single ACTIVE primary plan. */
  planId?: string;
  /** Attach/open the calendar workspace panel when the athlete explicitly asks to open or view their calendar. */
  showCalendar?: boolean;
};

export type PlanScheduleViewToolOutput = {
  kind: 'plan_schedule_view';
  from: string;
  to: string;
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
  scheduleRules?: ProjectedScheduleRules;
  workouts: ProjectedScheduleWorkout[];
  upcomingScheduledTests?: UpcomingScheduledTestSummary[];
  dayMarkers: CalendarDateContext['markers'];
  competitions: CalendarDateContext['competitions'];
  calendarContext?: CalendarDateContext;
};

export const planScheduleViewTool: AiToolDef<Input, PlanScheduleViewToolOutput> =
  buildAiTool({
    name: 'plan.schedule_view',
    aliases: ['plan_schedule_view', 'plan_schedule'],
    description:
      'Unified projected schedule view across a date range (default: currentWeek.from through nextWeek.to — full current calendar week including earlier completed/missed days + next full calendar week; supports preset: "current_week_and_next" | "current_month" | "next_30_days"). Merges PUBLISHED workouts (with workoutId, revision, mutable, estimatedLoad, status, linkedActivityCount) and current shared draft items (PENDING_ADD with draftItemId and estimatedLoad, PENDING_UPDATE, PENDING_DELETE) plus dayMarkers and competitions in that window. Always call this before editing, moving, or generating workouts.',
    cost: 'low',
    searchHint:
      'plan schedule range view workouts pending draft day markers competitions planning window current month current week',
    isEnabled: async (ctx) => hasSignedInUser(ctx),
    maxResultChars: 18_000,
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        from: {
          type: 'string',
          pattern: '^\\d{4}-\\d{2}-\\d{2}$',
          description:
            'Inclusive start date YYYY-MM-DD in athlete-local calendar sense. Defaults to currentWeek.from (start of current calendar week), or currentMonth.from when preset is "current_month".',
        },
        to: {
          type: 'string',
          pattern: '^\\d{4}-\\d{2}-\\d{2}$',
          description:
            'Inclusive end date YYYY-MM-DD in athlete-local calendar sense. Defaults to nextWeek.to (end of next calendar week), or currentMonth.to when preset is "current_month".',
        },
        preset: {
          type: 'string',
          enum: ['current_week_and_next', 'current_month', 'next_30_days'],
          description:
            'Optional shortcut range: "current_week_and_next" (default: start of this week through end of next week), "current_month" (full current calendar month), or "next_30_days" (today through today + 30 days).',
        },
        planId: {
          type: 'string',
          description:
            'Optional plan id. Omit to use the athlete’s single ACTIVE primary plan.',
        },
        showCalendar: {
          type: 'boolean',
          description:
            'Set to true when the athlete explicitly asks to open, show, or display their training calendar panel.',
        },
      },
    },
    checkPermissions: async (ctx) => requireSignedInUser(ctx),
    summarizeForModel: ({ ctx, output }) => ({
      from: output.from,
      to: output.to,
      plan: output.plan
        ? { id: output.plan.id, title: output.plan.title, status: output.plan.status }
        : null,
      draft: output.draft,
      ...(output.scheduleRules ? { scheduleRules: output.scheduleRules } : {}),
      projectedScheduleSummary: buildProjectedScheduleSummary(
        output.workouts,
        output.from,
        output.to,
        ctx?.calendarWeekStart,
        42,
        ctx?.currentTurnCalendar?.date,
      ),
      workouts: output.workouts.map((workout) =>
        summarizeProjectedWorkoutForModel(
          workout,
          ctx?.currentTurnCalendar?.date,
        ),
      ),
      ...(output.upcomingScheduledTests?.length
        ? { upcomingScheduledTests: output.upcomingScheduledTests }
        : {}),
      dayMarkers: output.dayMarkers,
      competitions: output.competitions,
      calendarContext: output.calendarContext,
    }),
    execute: async (ctx, input) => {
      const todayDayjs = dayjs(ctx.currentTurnCalendar?.date).startOf('day');
      const todayYmd = (
        todayDayjs.isValid() ? todayDayjs : dayjs().startOf('day')
      ).format('YYYY-MM-DD');
      const calendar = calendarWeekContext(todayYmd, ctx.calendarWeekStart);
      const presetWindow =
        input.preset === 'current_month'
          ? { from: calendar.currentMonth.from, to: calendar.currentMonth.to }
          : input.preset === 'next_30_days'
            ? {
                from: todayYmd,
                to: dayjs(todayYmd).add(30, 'day').format('YYYY-MM-DD'),
              }
            : { from: calendar.currentWeek.from, to: calendar.nextWeek.to };
      const from =
        input.from && dayjs(input.from).isValid()
          ? dayjs(input.from).format('YYYY-MM-DD')
          : presetWindow.from;
      const to =
        input.to && dayjs(input.to).isValid()
          ? dayjs(input.to).format('YYYY-MM-DD')
          : presetWindow.to >= from
            ? presetWindow.to
            : from;
      const safeTo = to < from ? from : to;

      const isTodaySuggestion =
        ctx.backgroundTask?.taskType === 'TODAY_SUGGESTION';
      const snapshot = await loadProjectedSchedule({
        ctx,
        from,
        to: safeTo,
        planId: input.planId,
        includePendingDraft: !isTodaySuggestion,
      });

      if (isTodaySuggestion) {
        return {
          kind: 'plan_schedule_view',
          ...snapshot,
          plan: null,
          draft: null,
        };
      }

      return {
        kind: 'plan_schedule_view',
        ...snapshot,
      };
    },
  });
