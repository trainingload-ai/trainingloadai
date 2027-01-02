import { buildAiTool, type AiToolDef } from '../tool.types';

type Input = Record<string, never>;

type Output = {
  calendarWeekStart: 'monday' | 'sunday';
  currentWeek: { from: string; to: string };
  previousWeek: { from: string; to: string };
  nextWeek: { from: string; to: string };
  unixMs: number;
  athleteTimezone: string;
  athleteLocalToday: string;
  serverTimezone: string;
  server: {
    iso: string;
    date: string;
    time: string;
    weekday: string;
    offset: string;
  };
  userTimezone: string | null;
  user: {
    iso: string;
    date: string;
    time: string;
    weekday: string;
    offset: string;
  } | null;
};

export const currentTimeTool: AiToolDef<Input, Output> = buildAiTool({
  name: 'time.current',
  description:
    'Get the athlete-local current date, time and account calendar week boundaries. Use localDate (and athleteLocalToday / user.date) for relative days, and currentWeek/previousWeek/nextWeek for calendar-relative planning and review.',
  cost: 'low',
  searchHint: 'current date today now local time timezone',
  maxResultChars: 2_500,
  parameters: {
    type: 'object',
    additionalProperties: false,
    properties: {},
  },
  summarizeForModel: ({ output }) => {
    const {
      server: _omittedServer,
      serverTimezone: _omittedServerTz,
      ...rest
    } = output;
    void _omittedServer;
    void _omittedServerTz;
    return {
      ...rest,
      localDate: output.athleteLocalToday,
    };
  },
  execute: async (ctx) => ctx.coachTools.currentTime(ctx),
});
