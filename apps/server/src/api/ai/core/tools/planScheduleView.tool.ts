import dayjs = require('dayjs');
import { defaultPlanningWindow } from '@shared/calendar-week';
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
  type ProjectedScheduleWorkout,
} from './plan-schedule-view.shared';

type Input = {
  /** Start date YYYY-MM-DD (inclusive). Defaults to athlete-local today. */
  from?: string;
  /** End date YYYY-MM-DD (inclusive). Defaults to end of defaultPlanningWindow (end of next calendar week). */
  to?: string;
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
  workouts: ProjectedScheduleWorkout[];
  dayMarkers: CalendarDateContext['markers'];
  competitions: CalendarDateContext['competitions'];
  calendarContext?: CalendarDateContext;
};

export const planScheduleViewTool: AiToolDef<Input, PlanScheduleViewToolOutput> =
  buildAiTool({
    name: 'plan.schedule_view',
    aliases: ['plan_schedule_view', 'plan_schedule'],
    description:
      'Unified projected schedule view across a date range (default: defaultPlanningWindow — remaining days of this week + next full calendar week). Merges PUBLISHED workouts (with workoutId, revision, mutable) and current shared draft items (PENDING_ADD with draftItemId, PENDING_UPDATE, PENDING_DELETE) plus dayMarkers and competitions in that window. Always call this before editing, moving, or generating workouts.',
    cost: 'low',
    searchHint:
      'plan schedule range view workouts pending draft day markers competitions planning window',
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
            'Inclusive start date YYYY-MM-DD in athlete-local calendar sense. Defaults to today (start of defaultPlanningWindow).',
        },
        to: {
          type: 'string',
          pattern: '^\\d{4}-\\d{2}-\\d{2}$',
          description:
            'Inclusive end date YYYY-MM-DD in athlete-local calendar sense. Defaults to end of next calendar week (end of defaultPlanningWindow).',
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
    summarizeForModel: ({ output }) => ({
      from: output.from,
      to: output.to,
      plan: output.plan
        ? { id: output.plan.id, title: output.plan.title, status: output.plan.status }
        : null,
      draft: output.draft,
      workouts: output.workouts.map(summarizeProjectedWorkoutForModel),
      dayMarkers: output.dayMarkers,
      competitions: output.competitions,
      calendarContext: output.calendarContext,
    }),
    execute: async (ctx, input) => {
      const todayDayjs = dayjs(ctx.currentTurnCalendar?.date).startOf('day');
      const todayYmd = (
        todayDayjs.isValid() ? todayDayjs : dayjs().startOf('day')
      ).format('YYYY-MM-DD');
      const window = defaultPlanningWindow(todayYmd, ctx.calendarWeekStart);
      const from =
        input.from && dayjs(input.from).isValid()
          ? dayjs(input.from).format('YYYY-MM-DD')
          : window.from;
      const to =
        input.to && dayjs(input.to).isValid()
          ? dayjs(input.to).format('YYYY-MM-DD')
          : window.to >= from
            ? window.to
            : from;
      const safeTo = to < from ? from : to;

      const snapshot = await loadProjectedSchedule({
        ctx,
        from,
        to: safeTo,
        planId: input.planId,
      });

      return {
        kind: 'plan_schedule_view',
        ...snapshot,
      };
    },
  });
