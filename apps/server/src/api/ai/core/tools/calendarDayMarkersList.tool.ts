import dayjs = require('dayjs');
import { defaultPlanningWindow } from '@shared/calendar-week';
import {
  aiToolError,
  buildAiTool,
  hasSignedInUser,
  requireSignedInUser,
  type AiToolDef,
} from '../tool.types';

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function isRealYmd(raw: string): boolean {
  if (!ISO_DATE_RE.test(raw)) return false;
  const parsed = new Date(`${raw}T00:00:00.000Z`);
  return (
    Number.isFinite(parsed.getTime()) &&
    parsed.toISOString().slice(0, 10) === raw
  );
}

type Input = {
  from?: string;
  to?: string;
};

export type CalendarDayMarkerItem = {
  id?: string;
  date: string;
  type: 'REST' | 'SICK' | 'INJURED' | 'VACATION' | 'NOTE';
  note: string | null;
  source?: string;
};

export type CalendarDayMarkersListOutput = {
  kind: 'calendar_day_markers_list';
  from: string;
  to: string;
  markers: CalendarDayMarkerItem[];
};

export const calendarDayMarkersListTool: AiToolDef<
  Input,
  CalendarDayMarkersListOutput
> = buildAiTool({
  name: 'calendar.day_markers.list',
  aliases: ['calendar_day_markers_list', 'day_markers.list'],
  description:
    'Read calendar day markers (REST, SICK, INJURED, VACATION, NOTE) across a date range (default: defaultPlanningWindow). Use to inspect existing rest days, injury/illness periods, vacations, and notes before scheduling or proposing marker updates. Never infer markers from workout names.',
  searchHint: 'calendar day markers rest sick injured vacation note list read',
  cost: 'low',
  isReadOnly: true,
  isEnabled: async (ctx) => hasSignedInUser(ctx),
  checkPermissions: async (ctx) => requireSignedInUser(ctx),
  parameters: {
    type: 'object',
    additionalProperties: false,
    properties: {
      from: {
        type: 'string',
        pattern: '^\\d{4}-\\d{2}-\\d{2}$',
        description:
          'Inclusive start date YYYY-MM-DD. Defaults to start of defaultPlanningWindow (athlete-local today).',
      },
      to: {
        type: 'string',
        pattern: '^\\d{4}-\\d{2}-\\d{2}$',
        description:
          'Inclusive end date YYYY-MM-DD. Defaults to end of defaultPlanningWindow (end of next calendar week).',
      },
    },
  },
  validateInput: async (_ctx, input) => {
    if (input?.from !== undefined && !isRealYmd(String(input.from))) {
      return aiToolError(
        'from must be a real YYYY-MM-DD calendar date',
        'INVALID_INPUT',
      );
    }
    if (input?.to !== undefined && !isRealYmd(String(input.to))) {
      return aiToolError(
        'to must be a real YYYY-MM-DD calendar date',
        'INVALID_INPUT',
      );
    }
    if (input?.from && input?.to && input.to < input.from) {
      return aiToolError('to must be on or after from', 'INVALID_INPUT');
    }
    return { ok: true };
  },
  execute: async (ctx, input) => {
    const userId = ctx.session.user.id;
    const todayDayjs = dayjs(ctx.currentTurnCalendar?.date).startOf('day');
    const todayYmd = (
      todayDayjs.isValid() ? todayDayjs : dayjs().startOf('day')
    ).format('YYYY-MM-DD');
    const window = defaultPlanningWindow(todayYmd, ctx.calendarWeekStart);
    const from = input.from ?? window.from;
    const to = input.to ?? (window.to >= from ? window.to : from);

    const rows = await ctx.prisma.calendarDayMarker.findMany({
      where: {
        userId,
        date: {
          gte: new Date(`${from}T00:00:00.000Z`),
          lte: new Date(`${to}T00:00:00.000Z`),
        },
      },
      orderBy: { date: 'asc' },
    });

    return {
      kind: 'calendar_day_markers_list',
      from,
      to,
      markers: rows.map((row) => ({
        id: row.id,
        date: row.date.toISOString().slice(0, 10),
        type: row.type as CalendarDayMarkerItem['type'],
        note: row.note ?? null,
        source: row.source,
      })),
    };
  },
});
