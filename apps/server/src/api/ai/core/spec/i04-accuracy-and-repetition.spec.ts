import { describe, expect, it, jest } from '@jest/globals';
import type { ChatCompletionMessageParam } from 'openai/resources/chat/completions';
import {
  buildProjectedScheduleSummary,
  buildWeekDayLookup,
  computeActivityStreakSummary,
  dayOfWeekLabel,
} from '../calendar-facts.util';
import { coachCalendarWeekPromptLines } from '../athlete-relative-day';
import { buildCoachSystemPrompt } from '../coach.prompt';
import { COACH_DELIVERY_SUMMARY_INSTRUCTION } from '../coach-delivery';
import { SCHEDULE_MUTATION_CONTRACT } from '../prompt-contracts/schedule-mutation.contract';
import { compactMessagesForBudget } from '../context-window';
import { planCalendarEditTool } from '../tools/planCalendarEdit.tool';
import { buildTodaySuggestionSeedContext } from '../../today-suggestion/today-suggestion-agent.service';
import { TrainingInsightQueryService } from '@/training-insights/training-insight-query.service';
import { PlanCalendarDraftService } from '@/api/plan/application/plan-calendar-draft.service';
import type { AiToolContext } from '../tool.types';
import type { TodaySuggestionConstraintProjection } from '../../today-suggestion/today-suggestion.types';

describe('I-04 deterministic facts, schedule summaries, same-day guardrails, anti-repetition, and safe compaction', () => {
  it('P0-1: computes 5-day consecutive run streak accurately (reproducing u_0ab0aeecbcd0)', () => {
    const fiveConsecutiveRuns = [
      { sportType: 'RUN', startTime: '2026-12-23T01:30:00.000Z' },
      { sportType: 'RUN', startTime: '2026-12-22T01:30:00.000Z' },
      { sportType: 'RUN', startTime: '2026-12-21T01:30:00.000Z' },
      { sportType: 'RUN', startTime: '2026-12-20T01:30:00.000Z' },
      { sportType: 'RUN', startTime: '2026-12-19T01:30:00.000Z' },
    ];

    const sameDay = computeActivityStreakSummary(
      fiveConsecutiveRuns,
      '2026-12-23',
      'Asia/Shanghai',
    );
    expect(sameDay.consecutiveActiveDays).toEqual({
      days: 5,
      from: '2026-12-19',
      to: '2026-12-23',
      includesToday: true,
    });
    expect(sameDay.consecutiveSportDays.RUN).toEqual({
      days: 5,
      from: '2026-12-19',
      to: '2026-12-23',
      includesToday: true,
    });
    expect(sameDay.last7dBySport).toEqual({ RUN: 5 });

    // Morning rollover on Dec 24 before today's run still surfaces the 5-day streak ending yesterday.
    const nextMorning = computeActivityStreakSummary(
      fiveConsecutiveRuns,
      '2026-12-24',
      'Asia/Shanghai',
    );
    expect(nextMorning.consecutiveSportDays.RUN).toEqual({
      days: 5,
      from: '2026-12-19',
      to: '2026-12-23',
      includesToday: false,
    });
  });

  it('P0-1: TodaySuggestion seed context exposes 5-day recentTrainingStreak and localDate/dayOfWeek without truncating at 3', () => {
    const recentActivities = [
      { hashId: 'r5', sportType: 'RUN', startTime: '2026-12-23T01:00:00.000Z', durationMinutes: 40 },
      { hashId: 'r4', sportType: 'RUN', startTime: '2026-12-22T01:00:00.000Z', durationMinutes: 35 },
      { hashId: 'r3', sportType: 'RUN', startTime: '2026-12-21T01:00:00.000Z', durationMinutes: 45 },
      { hashId: 'r2', sportType: 'RUN', startTime: '2026-12-20T01:00:00.000Z', durationMinutes: 50 },
      { hashId: 'r1', sportType: 'RUN', startTime: '2026-12-19T01:00:00.000Z', durationMinutes: 30 },
    ];
    const projection = {
      userId: 'u_0ab0aeecbcd0',
      locale: 'en',
      date: '2026-12-23',
      timezone: 'Asia/Shanghai',
      localTime: '10:30',
      minutesUntilDayEnd: 810,
      constraints: [],
      dayMarkers: [],
      todayWorkouts: [],
      tomorrowWorkouts: [],
      lightContext: {
        todayActivities: [recentActivities[0]],
        recentActivities,
      },
    } as unknown as TodaySuggestionConstraintProjection;

    const seed = buildTodaySuggestionSeedContext(projection, 'ACTIVITY_SYNCED');
    expect(seed.baseContext.recentTrainingStreak?.consecutiveSportDays.RUN).toEqual({
      days: 5,
      from: '2026-12-19',
      to: '2026-12-23',
      includesToday: true,
    });
    const latest = seed.triggerEvent.latestActivities as Array<{
      hashId: string;
      localDate?: string;
      dayOfWeek?: string;
    }>;
    expect(latest).toHaveLength(5);
    expect(latest[0]).toMatchObject({
      hashId: 'r5',
      localDate: '2026-12-23',
      dayOfWeek: 'Wednesday',
    });
  });

  it('P0-1: TrainingInsightQueryService.getSnapshot fetches 20 activities for streak calculation and returns activityDate + dayOfWeek', async () => {
    const getRecentActivitiesForAi = jest.fn(async () => [
      { hashId: 'r5', sportType: 'RUN', startTime: new Date('2026-12-23T01:00:00Z'), timerTime: 2400 },
      { hashId: 'r4', sportType: 'RUN', startTime: new Date('2026-12-22T01:00:00Z'), timerTime: 2100 },
      { hashId: 'r3', sportType: 'RUN', startTime: new Date('2026-12-21T01:00:00Z'), timerTime: 2700 },
      { hashId: 'r2', sportType: 'RUN', startTime: new Date('2026-12-20T01:00:00Z'), timerTime: 3000 },
      { hashId: 'r1', sportType: 'RUN', startTime: new Date('2026-12-19T01:00:00Z'), timerTime: 1800 },
    ]);
    const service = new TrainingInsightQueryService(
      { listRange: jest.fn(async () => []) } as never,
      { getRecentActivitiesForAi } as never,
      { listWorkoutsForMcp: jest.fn(async () => []) } as never,
      {
        bodyMetrics: () => ({
          findFirst: jest.fn(async () => ({ value: 'Asia/Shanghai' })),
        }),
        getPreferredTimezone: jest.fn(async () => 'Asia/Shanghai'),
        getPreferredCalendarWeekStart: jest.fn(async () => 'monday'),
      } as never,
    );

    const snapshot = await service.getSnapshot({
      userId: 'u_0ab0aeecbcd0',
      asOf: '2026-12-23',
    });

    expect(getRecentActivitiesForAi).toHaveBeenCalledWith(
      expect.objectContaining({ limit: 20 }),
    );
    expect(snapshot.activityStreak.consecutiveSportDays.RUN).toEqual({
      days: 5,
      from: '2026-12-19',
      to: '2026-12-23',
      includesToday: true,
    });
    expect(snapshot.recentActivities[0]).toMatchObject({
      hashId: 'r5',
      activityDate: '2026-12-23',
      dayOfWeek: 'Wednesday',
    });
  });

  it('P0-1: coachCalendarWeekPromptLines includes compact 14-day date-to-weekday lookup', () => {
    const lines = coachCalendarWeekPromptLines({
      timezone: 'Asia/Shanghai',
      athleteLocalToday: '2026-12-24',
      generatedAt: '2026-12-24T09:00:00.000Z',
      calendarWeekStart: 'monday',
    });
    const lookupLine = lines.find((line) =>
      line.includes('Date-to-weekday lookup'),
    );
    expect(lookupLine).toBeDefined();
    expect(lookupLine).toContain('2026-12-21(Mon)');
    expect(lookupLine).toContain('2026-12-27(Sun)');
    expect(buildWeekDayLookup('2026-12-14', '2026-12-20')).toContain(
      '2026-12-19(Sat), 2026-12-20(Sun)',
    );
  });

  it('P0-2: projectedScheduleSummary accurately counts Mon-Fri + Sun 6 swims and marks Saturday empty (reproducing u_af159569340b)', () => {
    const workouts = [
      { date: '2026-12-14', state: 'PUBLISHED', name: 'Swim Mon', sportType: 'SWIM', durationMinutes: 60 },
      { date: '2026-12-15', state: 'PUBLISHED', name: 'Swim Tue', sportType: 'SWIM', durationMinutes: 60 },
      { date: '2026-12-16', state: 'PENDING_ADD', name: 'Swim Wed', sportType: 'SWIM', durationMinutes: 60 },
      { date: '2026-12-17', state: 'PENDING_ADD', name: 'Swim Thu', sportType: 'SWIM', durationMinutes: 60 },
      { date: '2026-12-18', state: 'PENDING_ADD', name: 'Swim Fri', sportType: 'SWIM', durationMinutes: 60 },
      { date: '2026-12-20', state: 'PENDING_ADD', name: 'Swim Sun', sportType: 'SWIM', durationMinutes: 60 },
    ];
    const summary = buildProjectedScheduleSummary(
      workouts,
      '2026-12-14',
      '2026-12-20',
      'monday',
    );
    expect(summary.weeks).toHaveLength(1);
    expect(summary.weeks[0]).toMatchObject({
      from: '2026-12-14',
      to: '2026-12-20',
      totalSessions: 6,
      bySport: { SWIM: 6 },
      emptyDays: ['2026-12-19 (Saturday)'],
      multiSessionDays: [],
    });
    const sunday = summary.days.find((d) => d.date === '2026-12-20');
    expect(sunday?.dayOfWeek).toBe('Sunday');
    expect(sunday?.sessions).toHaveLength(1);
    expect(dayOfWeekLabel('2026-12-19').dayOfWeek).toBe('Saturday');
  });

  it('P0-2: computeLoadPreview emits SAME_DAY_DOUBLE_IMPACT for 2 beginner walk/jogs on 1/17 and SAME_DAY_MULTIPLE_SESSIONS for mixed double days (reproducing u_b1d22ac317de)', async () => {
    const service = new PlanCalendarDraftService(
      {} as never,
      {} as never,
      {
        workingDraftTimeContext: jest.fn(async () => ({
          date: '2027-01-10',
          timeZone: 'Asia/Shanghai',
          refreshAt: '2027-01-11T00:00:00Z',
        })),
      } as never,
      {} as never,
      {} as never,
      {} as never,
      {
        estimateForViewerWorkouts: jest.fn(async (_u: string, items: unknown[]) =>
          items.map(() => ({ estimatedLoad: 18 })),
        ),
      } as never,
    );

    const doubleRunDraft = {
      id: 'draft-knee',
      planId: 'plan-1',
      title: 'Plan',
      revision: 2,
      stage: 'READY',
      progress: { completed: 2, total: 2 },
      updatedAt: '2027-01-10T01:00:00Z',
      timeContext: {
        date: '2027-01-10',
        timeZone: 'Asia/Shanghai',
        refreshAt: '2027-01-11T00:00:00Z',
      },
      workouts: {},
      afterWorkouts: {
        'run-am': {
          name: 'Morning Walk/Jog',
          sportType: 'RUN',
          plannedDurationSeconds: 1200,
          estimatedLoad: 18,
        },
        'run-pm': {
          name: 'Afternoon Walk/Jog',
          sportType: 'RUN',
          plannedDurationSeconds: 1200,
          estimatedLoad: 18,
        },
        'swim-am': {
          name: 'Morning Swim',
          sportType: 'SWIM',
          plannedDurationSeconds: 1800,
          estimatedLoad: 25,
        },
        'bike-pm': {
          name: 'Evening Spin',
          sportType: 'CYCLING',
          plannedDurationSeconds: 1800,
          estimatedLoad: 25,
        },
      },
      edits: [
        {
          kind: 'ADD',
          candidateKey: 'run-am',
          targetDate: '2027-01-17',
          workout: { sportType: 'RUN', name: 'Morning Walk/Jog' },
        },
        {
          kind: 'ADD',
          candidateKey: 'run-pm',
          targetDate: '2027-01-17',
          workout: { sportType: 'RUN', name: 'Afternoon Walk/Jog' },
        },
        {
          kind: 'ADD',
          candidateKey: 'swim-am',
          targetDate: '2027-01-18',
          workout: { sportType: 'SWIM', name: 'Morning Swim' },
        },
        {
          kind: 'ADD',
          candidateKey: 'bike-pm',
          targetDate: '2027-01-18',
          workout: { sportType: 'CYCLING', name: 'Evening Spin' },
        },
      ],
    };

    const preview = await (
      service as unknown as {
        computeLoadPreview: (
          u: string,
          planId: string,
          d: unknown,
          published: unknown[],
        ) => Promise<{
          loadGuardrailWarnings: Array<{
            code: string;
            date?: string;
            dayOfWeek?: string;
            sessionCount?: number;
            sports?: string[];
            workoutNames?: string[];
          }>;
        }>;
      }
    ).computeLoadPreview('user-1', 'plan-1', doubleRunDraft, []);

    expect(preview.loadGuardrailWarnings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          code: 'SAME_DAY_DOUBLE_IMPACT',
          date: '2027-01-17',
          dayOfWeek: 'Sunday',
          sessionCount: 2,
          sports: ['RUN', 'RUN'],
          workoutNames: ['Morning Walk/Jog', 'Afternoon Walk/Jog'],
        }),
        expect.objectContaining({
          code: 'SAME_DAY_MULTIPLE_SESSIONS',
          date: '2027-01-18',
          dayOfWeek: 'Monday',
          sessionCount: 2,
          sports: ['SWIM', 'CYCLING'],
        }),
      ]),
    );
  });

  it('P0-3: eliminates four-layer verbatim closing boilerplate and enforces server-computed grounding & single-table rules', () => {
    const systemPrompt = buildCoachSystemPrompt('zh', null);
    expect(systemPrompt).toContain('projectedScheduleSummary');
    expect(systemPrompt).toContain('never hand-calculate them');
    expect(systemPrompt).toContain('at most ONE day-by-day schedule per reply');
    expect(systemPrompt).toContain('without repeating prior closing boilerplate');

    expect(SCHEDULE_MUTATION_CONTRACT).toContain('never repeat across refinement turns');
    expect(SCHEDULE_MUTATION_CONTRACT).toContain('SAME_DAY_DOUBLE_IMPACT');
    expect(COACH_DELIVERY_SUMMARY_INSTRUCTION).toContain('projectedScheduleSummary');
    expect(COACH_DELIVERY_SUMMARY_INSTRUCTION).toContain(
      'already stated earlier in the same conversation',
    );

    const summarized = planCalendarEditTool.summarizeForModel!({
      ctx: {} as AiToolContext,
      input: { action: 'EDIT' },
      output: {
        id: 'd1',
        planId: 'p1',
        title: 'Plan',
        revision: 4,
        stage: 'READY',
        edits: [],
        workouts: {},
        progress: { completed: 0, total: 0 },
        updatedAt: '2026-12-24T00:00:00Z',
        requestedAction: 'EDIT',
      },
      maxChars: 10_000,
    }) as { instruction: string };
    expect(summarized.instruction).toContain('projectedScheduleSummary');
    expect(summarized.instruction).toContain('without repeating prior disclaimers');
  });

  it('P1: context-window compacts older plan.schedule_view / plan.calendar_edit tool results into superseded marker instead of slicing mid-week days', () => {
    const oldSchedulePayload = JSON.stringify({
      from: '2026-12-14',
      to: '2026-12-20',
      workouts: Array.from({ length: 40 }, (_, i) => ({
        date: `2026-12-${String(14 + (i % 7)).padStart(2, '0')}`,
        name: `Workout ${i} ${'detail '.repeat(80)}`,
      })),
    });
    const messages: ChatCompletionMessageParam[] = [
      { role: 'system', content: 'system prompt' },
      { role: 'user', content: 'Check my schedule' },
      {
        role: 'assistant',
        content: '',
        tool_calls: [
          {
            id: 'call-sched-1',
            type: 'function',
            function: { name: 'plan_schedule_view', arguments: '{}' },
          },
        ],
      },
      {
        role: 'tool',
        tool_call_id: 'call-sched-1',
        content: oldSchedulePayload,
      },
      { role: 'assistant', content: 'Here is your schedule.' },
      { role: 'user', content: 'Move Thursday to Friday' },
      { role: 'assistant', content: 'Done.' },
    ];

    const prevWindow = process.env.AI_COACH_CONTEXT_WINDOW_TOKENS;
    const prevReserved = process.env.AI_COACH_RESERVED_OUTPUT_TOKENS;
    const prevRatio = process.env.AI_COACH_COMPRESSION_THRESHOLD_RATIO;
    process.env.AI_COACH_CONTEXT_WINDOW_TOKENS = '16000';
    process.env.AI_COACH_RESERVED_OUTPUT_TOKENS = '12000';
    process.env.AI_COACH_COMPRESSION_THRESHOLD_RATIO = '0.5';
    try {
      const result = compactMessagesForBudget({
        model: 'gpt-5',
        messages,
        tools: [],
      });
      expect(result.compressed).toBe(true);
      const compactedToolMsg = result.messages.find(
        (m) => m.role === 'tool' && m.tool_call_id === 'call-sched-1',
      );
      expect(compactedToolMsg).toBeDefined();
      const parsed = JSON.parse(String(compactedToolMsg?.content));
      expect(parsed).toMatchObject({
        compacted: true,
        superseded: true,
        tool: 'plan_schedule_view',
      });
      expect(String(compactedToolMsg?.content)).not.toContain('…');
    } finally {
      if (prevWindow === undefined) delete process.env.AI_COACH_CONTEXT_WINDOW_TOKENS;
      else process.env.AI_COACH_CONTEXT_WINDOW_TOKENS = prevWindow;
      if (prevReserved === undefined) delete process.env.AI_COACH_RESERVED_OUTPUT_TOKENS;
      else process.env.AI_COACH_RESERVED_OUTPUT_TOKENS = prevReserved;
      if (prevRatio === undefined) delete process.env.AI_COACH_COMPRESSION_THRESHOLD_RATIO;
      else process.env.AI_COACH_COMPRESSION_THRESHOLD_RATIO = prevRatio;
    }
  });
});
