import { describe, expect, it, jest } from '@jest/globals';
import { planDayViewTool } from '../planDayView.tool';
import { planScheduleViewTool } from '../planScheduleView.tool';
import { planCalendarEditTool } from '../planCalendarEdit.tool';
import { buildCoachSystemPrompt } from '../../coach.prompt';
import { appendAmbientMemory } from '../../tool-loop-agent.runtime';
import {
  readCurrentCourseChanges,
  currentCourseChangesPrompt,
} from '../../coach-course-change-context';
import { prepareCalendarDraftOperation } from '@/api/plan/application/calendar-draft-operations';
import { PlanCalendarDraftService } from '@/api/plan/application/plan-calendar-draft.service';
import type { AiToolContext } from '../../tool.types';
import type { CalendarWorkingDraft } from '@shared/plan-calendar-draft';

const WED_ADD_ID = 'a84c14f5-1098-49bf-afeb-15db12c175b3';
const THU_ADD_ID = 'b84c14f5-1098-49bf-afeb-15db12c175b4';
const SAT_ADD_ID = 'c84c14f5-1098-49bf-afeb-15db12c175b5';

const ENDURANCE_15M = {
  kind: 'ENDURANCE' as const,
  version: 1 as const,
  source: 'TEXT' as const,
  text: 'work 15m',
};

function makeDraftState(): CalendarWorkingDraft {
  return {
    id: 'draft-1',
    planId: 'plan-1',
    title: 'Primary Plan',
    revision: 2,
    stage: 'READY',
    updatedAt: '2026-12-09T08:00:00Z',
    edits: [
      {
        kind: 'ADD',
        candidateKey: WED_ADD_ID,
        targetDate: '2026-12-09',
        workout: {
          sportType: 'STRETCHING',
          name: '足底恢复活动',
          definition: ENDURANCE_15M,
        },
      },
    ],
    workouts: {},
    afterWorkouts: {
      [WED_ADD_ID]: {
        id: WED_ADD_ID,
        name: '足底恢复活动',
        sportType: 'STRETCHING',
        scheduledDate: '2026-12-09',
        summary: { durationSeconds: 900 },
        text: 'work 15m',
      },
    },
    progress: { completed: 1, total: 1 },
  };
}

describe('Single Primary Plan P0 End-to-End Scenarios (G1-G3, G6)', () => {
  it('G1: plan.day_view & plan.schedule_view merge PUBLISHED, PENDING_ADD, PENDING_UPDATE, PENDING_DELETE, dayMarkers & competitions', async () => {
    const draft: CalendarWorkingDraft = {
      ...makeDraftState(),
      edits: [
        ...makeDraftState().edits,
        {
          kind: 'UPDATE',
          intent: 'MOVE',
          workoutId: 'w-thu',
          expectedRevision: 1,
          targetDate: '2026-12-11',
        },
        {
          kind: 'DELETE',
          workoutId: 'w-fri-del',
          expectedRevision: 2,
        },
      ],
    };

    const publishedWorkouts = [
      {
        id: 'w-tue-done',
        revision: 1,
        dayOffset: 1,
        sessionIndex: 1,
        scheduledDate: '2026-12-08',
        sportType: 'RUN',
        name: 'Tuesday Easy Run',
        status: 'DONE',
        plannedDurationSeconds: 2400,
        links: [{ id: 'link-1' }],
      },
      {
        id: 'w-thu',
        revision: 1,
        dayOffset: 3,
        sessionIndex: 1,
        scheduledDate: '2026-12-10',
        sportType: 'RUN',
        name: 'Thursday Aerobic',
        status: 'PLANNED',
        plannedDurationSeconds: 2700,
        links: [],
      },
      {
        id: 'w-fri-del',
        revision: 2,
        dayOffset: 4,
        sessionIndex: 1,
        scheduledDate: '2026-12-11',
        sportType: 'RUN',
        name: 'Friday Tempo',
        status: 'PLANNED',
        plannedDurationSeconds: 3000,
        links: [],
      },
      {
        id: 'w-fri-keep',
        revision: 1,
        dayOffset: 4,
        sessionIndex: 2,
        scheduledDate: '2026-12-11',
        sportType: 'STRENGTH',
        name: 'Friday Strength',
        status: 'PLANNED',
        plannedDurationSeconds: 1800,
        links: [],
      },
    ];

    const markers = [
      {
        id: 'm-sat',
        date: '2026-12-12',
        type: 'REST',
        note: null,
        updatedAt: '2026-12-01T00:00:00Z',
      },
    ];
    const competitions = [
      {
        id: 'c-sun',
        title: 'Half Marathon',
        startDate: '2026-12-20',
        endDate: '2026-12-20',
        importance: 'A',
        version: 1,
      },
    ];

    const ctx = {
      session: { user: { id: 'athlete' } },
      currentTurnCalendar: { date: '2026-12-09', timezone: 'Asia/Shanghai' },
      calendarWeekStart: 'monday' as const,
      planQuery: {
        findCoachPlanSnapshot: jest.fn(async () => ({
          id: 'plan-1',
          title: 'Primary Plan',
          status: 'ACTIVE',
          periodWeeks: 4,
          startDate: '2026-12-07',
          workouts: publishedWorkouts,
        })),
      },
      planService: {
        getPlanDetail: jest.fn(async () => ({
          plan: { id: 'plan-1', workouts: publishedWorkouts },
        })),
      },
      calendarDrafts: {
        current: jest.fn(async () => draft),
        dateContext: jest.fn(async () => ({
          markers,
          competitions,
          conflicts: [{ date: '2026-12-12', kind: 'REST' as const }],
        })),
      },
    } as unknown as AiToolContext;

    // Single day_view on Wednesday 2026-12-09 MUST include PENDING_ADD even though published Wednesday is empty
    const wedView = await planDayViewTool.execute(ctx, { date: '2026-12-09' });
    expect(wedView.workouts).toHaveLength(1);
    expect(wedView.workouts[0]).toMatchObject({
      state: 'PENDING_ADD',
      draftItemId: WED_ADD_ID,
      name: '足底恢复活动',
      sportType: 'STRETCHING',
      durationMinutes: 15,
      targetDate: '2026-12-09',
    });

    // Range schedule_view without from/to defaults to currentWeek.from..nextWeek.to (2026-12-07..2026-12-20)
    const rangeView = await planScheduleViewTool.execute(ctx, {});
    expect(rangeView.from).toBe('2026-12-07');
    expect(rangeView.to).toBe('2026-12-20');
    expect(rangeView.dayMarkers).toEqual(markers);
    expect(rangeView.competitions).toEqual(competitions);
    expect(rangeView.workouts.map((w) => [w.state, w.name])).toEqual([
      ['PUBLISHED', 'Tuesday Easy Run'],
      ['PENDING_ADD', '足底恢复活动'],
      ['PENDING_UPDATE', 'Thursday Aerobic'],
      ['PENDING_DELETE', 'Friday Tempo'],
      ['PUBLISHED', 'Friday Strength'],
    ]);
    const publishedStrength = rangeView.workouts.find(
      (w) => w.workoutId === 'w-fri-keep',
    );
    expect(publishedStrength).toMatchObject({
      state: 'PUBLISHED',
      workoutId: 'w-fri-keep',
      revision: 1,
      mutable: true,
      durationMinutes: 30,
    });
    const movedThu = rangeView.workouts.find((w) => w.workoutId === 'w-thu');
    expect(movedThu).toMatchObject({
      state: 'PENDING_UPDATE',
      originalDate: '2026-12-10',
      targetDate: '2026-12-11',
    });

    // Check historical/DONE workout immutability when queried on Tuesday 2026-12-08
    const tueView = await planDayViewTool.execute(ctx, { date: '2026-12-08' });
    expect(tueView.workouts[0]).toMatchObject({
      state: 'PUBLISHED',
      workoutId: 'w-tue-done',
      mutable: false,
    });
  });

  it('E01 & E03: moving a PENDING_ADD in place keeps 1 item with REST conflict, stage=READY, and warns on duplicate ADD', async () => {
    // Build a real in-memory transactional PlanCalendarDraftService mock to verify real patch() logic!
    let storedRow = {
      id: 'draft-1',
      userId: 'athlete',
      planId: 'plan-1',
      revision: 2,
      current: true,
      updatedAt: new Date('2026-12-09T08:00:00Z'),
      data: makeDraftState() as unknown,
    };

    const tx = {
      $executeRaw: jest.fn(async () => 0),
      independentWorkoutDraft: { findMany: jest.fn(async () => []) },
      planCalendarDraft: {
        findMany: jest.fn(async () => [storedRow]),
        findFirst: jest.fn(async () => storedRow),
        findUniqueOrThrow: jest.fn(async () => storedRow),
        update: jest.fn(async ({ data }: { data: { data: unknown } }) => {
          storedRow = {
            ...storedRow,
            revision: storedRow.revision + 1,
            data: data.data,
            updatedAt: new Date('2026-12-09T08:01:00Z'),
          };
          return storedRow;
        }),
      },
      planProposalPreview: { updateMany: jest.fn(async () => ({ count: 0 })) },
      coachRunAttempt: { findFirst: jest.fn(async () => null) },
    };

    const prisma = {
      $transaction: jest.fn(async (cb: (client: typeof tx) => Promise<unknown>) =>
        cb(tx),
      ),
      ...tx,
    };

    const storage = {
      source: jest.fn(async () => ({
        id: 'plan-1',
        userId: 'athlete',
        status: 'ACTIVE',
        startDate: new Date('2026-12-07'),
        workouts: [],
      })),
      calendarDateContext: jest.fn(async () => ({
        markers: [
          {
            id: 'm-sat',
            date: new Date('2026-12-12T00:00:00Z'),
            type: 'REST',
            note: null,
            updatedAt: new Date('2026-12-01T00:00:00Z'),
          },
        ],
        competitions: [],
      })),
    };

    const starts = {
      workingDraftTimeContext: jest.fn(async () => ({
        date: '2026-12-09',
        timeZone: 'Asia/Shanghai',
        refreshAt: '2026-12-09T16:00:00Z',
      })),
      reviewWorkingCalendarDraft: jest.fn(async () => undefined),
    };

    const workoutDefinitionService = {
      resolve: jest.fn((def: { text?: string; kind?: string }) => ({
        kind: def.kind ?? 'ENDURANCE',
        version: 1,
        text: def.text ?? 'work 15m',
        structure: {},
        summary: {
          durationSeconds: def.text?.includes('40m') ? 2400 : 900,
        },
      })),
    };

    const draftService = new PlanCalendarDraftService(
      prisma as never,
      storage as never,
      starts as never,
      {} as never,
      workoutDefinitionService as never,
      {} as never,
    );

    const ctx = {
      session: { user: { id: 'athlete' } },
      currentTurnCalendar: { date: '2026-12-09', timezone: 'Asia/Shanghai' },
      planService: {
        getPrimaryPlanId: jest.fn(async () => 'plan-1'),
      },
      calendarDrafts: draftService,
    } as unknown as AiToolContext;

    // E01: MOVE Wednesday PENDING_ADD to Saturday REST day
    const moved = await planCalendarEditTool.execute(ctx, {
      action: 'EDIT',
      planId: 'plan-1',
      draftId: 'draft-1',
      revision: 2,
      edits: [
        {
          kind: 'MOVE',
          draftItemId: WED_ADD_ID,
          targetDate: '2026-12-12',
        },
      ],
    });

    expect(moved.edits).toHaveLength(1);
    expect(moved.edits[0]).toMatchObject({
      kind: 'ADD',
      candidateKey: WED_ADD_ID,
      targetDate: '2026-12-12',
    });
    expect(moved.stage).toBe('READY');
    expect(moved.calendarContext?.conflicts).toEqual([
      { date: '2026-12-12', kind: 'REST' },
    ]);

    const modelSummary = planCalendarEditTool.summarizeForModel!({
      ctx,
      input: { action: 'EDIT', planId: 'plan-1' },
      output: moved,
      maxChars: 10_000,
    }) as { edits: Array<Record<string, unknown>>; instruction: string };
    expect(modelSummary.edits).toHaveLength(1);
    expect(modelSummary.edits[0]).toMatchObject({
      draftItemId: WED_ADD_ID,
      name: '足底恢复活动',
      sportType: 'STRETCHING',
      targetDate: '2026-12-12',
      durationMinutes: 15,
      conflicts: [{ date: '2026-12-12', kind: 'REST' }],
    });
    expect(modelSummary.instruction).not.toContain('SECOND explicit');

    // E03: UPDATE prescription in place on same draftItemId (omitting targetDate keeps Saturday!)
    const revised = await planCalendarEditTool.execute(ctx, {
      action: 'EDIT',
      planId: 'plan-1',
      draftId: 'draft-1',
      revision: moved.revision,
      edits: [
        {
          kind: 'UPDATE',
          draftItemId: WED_ADD_ID,
          workout: {
            sportType: 'STRETCHING',
            name: '足底恢复活动',
            definition: {
              kind: 'ENDURANCE',
              version: 1,
              source: 'TEXT',
              text: 'work 40m',
            },
          },
        },
      ],
    });
    expect(revised.edits).toHaveLength(1);
    expect(revised.edits[0]).toMatchObject({
      kind: 'ADD',
      candidateKey: WED_ADD_ID,
      targetDate: '2026-12-12',
    });
    expect(revised.stage).toBe('READY');

    // Cross-day recurring ADD with the same name must NOT trigger SIMILAR_PENDING_ADD_EXISTS
    const crossDay = await planCalendarEditTool.execute(ctx, {
      action: 'EDIT',
      planId: 'plan-1',
      draftId: 'draft-1',
      revision: revised.revision,
      edits: [
        {
          kind: 'ADD',
          candidateKey: 'd84c14f5-1098-49bf-afeb-15db12c175b6',
          targetDate: '2026-12-19',
          workout: {
            sportType: 'STRETCHING',
            name: '足底恢复活动',
            definition: ENDURANCE_15M,
          },
        },
      ],
    });
    expect(crossDay.warnings).toBeUndefined();
    expect(crossDay.stage).toBe('READY');
    // Remove cross-day test item before testing same-day duplicate warning
    const afterCrossDayRemoved = await planCalendarEditTool.execute(ctx, {
      action: 'CANCEL_DRAFT_ITEM',
      planId: 'plan-1',
      draftId: 'draft-1',
      revision: crossDay.revision,
      draftItemId: 'd84c14f5-1098-49bf-afeb-15db12c175b6',
    });

    // Duplicate ADD detection warning: adding another '足底恢复活动' (STRETCHING) on the SAME date warns
    const duplicated = await planCalendarEditTool.execute(ctx, {
      action: 'EDIT',
      planId: 'plan-1',
      draftId: 'draft-1',
      revision: afterCrossDayRemoved.revision,
      edits: [
        {
          kind: 'ADD',
          candidateKey: SAT_ADD_ID,
          targetDate: '2026-12-12',
          workout: {
            sportType: 'STRETCHING',
            name: '足底恢复活动',
            definition: ENDURANCE_15M,
          },
        },
      ],
    });
    expect(duplicated.warnings).toEqual([
      expect.objectContaining({
        code: 'SIMILAR_PENDING_ADD_EXISTS',
        draftItemId: SAT_ADD_ID,
        existingDraftItemId: WED_ADD_ID,
        existingDate: '2026-12-12',
        targetDate: '2026-12-12',
      }),
    ]);

    // READY delivery instruction must stay primary even when soft duplicate warning is present
    const duplicatedSummary = planCalendarEditTool.summarizeForModel!({
      ctx,
      input: { action: 'EDIT', planId: 'plan-1' },
      output: duplicated,
      maxChars: 10_000,
    }) as { instruction: string };
    expect(duplicatedSummary.instruction).toContain('Draft READY');
    expect(duplicatedSummary.instruction).not.toMatch(/^WARNING:/);

    // E02: Cancel only the duplicate item via CANCEL_DRAFT_ITEM, keeping original and clearing warning
    const cancelled = await planCalendarEditTool.execute(ctx, {
      action: 'CANCEL_DRAFT_ITEM',
      planId: 'plan-1',
      draftId: 'draft-1',
      revision: duplicated.revision,
      draftItemId: SAT_ADD_ID,
    });
    expect(cancelled.edits).toHaveLength(1);
    expect(cancelled.edits[0]).toMatchObject({ candidateKey: WED_ADD_ID });
    expect(cancelled.warnings).toBeUndefined();
    expect(cancelled.stage).toBe('READY');
  });

  it('E04: System prompt injects defaultPlanningWindow and UI-only confirmation rules', () => {
    const prompt = buildCoachSystemPrompt('zh', null, {
      timezone: 'Asia/Shanghai',
      athleteLocalToday: '2026-12-09',
      generatedAt: '2026-12-09T07:00:00Z',
      calendarWeekStart: 'monday',
    });
    expect(prompt).toContain(
      'Default planning window (defaultPlanningWindow): 2026-12-09 through 2026-12-20, inclusive',
    );
    expect(prompt).toContain('UI-only confirmation rule');
    expect(prompt).toContain('never create/start/pause/switch to a second plan');
  });

  it('E10: batch postpone protects DONE/activity-linked workouts while moving PLANNED ones', () => {
    const courses = [
      { id: 'tue-done', revision: 1, date: '2026-12-08', sportType: 'RUN', mutable: false },
      { id: 'thu-run', revision: 1, date: '2026-12-10', sportType: 'RUN', mutable: true },
      { id: 'sat-run', revision: 1, date: '2026-12-12', sportType: 'RUN', mutable: true },
    ];
    const result = prepareCalendarDraftOperation(
      courses,
      [],
      {
        kind: 'POSTPONE',
        selection: { from: '2026-12-07', to: '2026-12-13', sportTypes: ['RUN'] },
        days: 1,
      },
      {
        start: '2026-12-07',
        today: '2026-12-09',
        fixedRestWeekdays: [],
        unavailableDates: [],
      },
    );
    expect(result.selected).toBe(3);
    expect(result.protected).toBe(1);
    expect(result.edits).toEqual([
      {
        kind: 'UPDATE',
        intent: 'POSTPONE',
        workoutId: 'thu-run',
        expectedRevision: 1,
        targetDate: '2026-12-11',
      },
      {
        kind: 'UPDATE',
        intent: 'POSTPONE',
        workoutId: 'sat-run',
        expectedRevision: 1,
        targetDate: '2026-12-13',
      },
    ]);
  });

  it('G3: appendAmbientMemory injects athlete.md only once when facts already includes memory', () => {
    const markdown = '## Preferences\nPrefers Tuesday/Thursday/Saturday runs.';
    const combined = appendAmbientMemory(
      'BASE_SYSTEM_PROMPT',
      {
        markdown,
        unavailable: false,
      } as never,
      {
        date: '2026-12-09',
        timezone: 'Asia/Shanghai',
        revision: 'rev-1',
        status: 'AVAILABLE',
        health: null,
        training: null,
        memory: { markdown, unavailable: false },
        limitations: [],
      } as never,
    );
    expect(combined).toContain('COACH_FACT_CONTEXT_BEGIN');
    expect(combined).not.toContain('ATHLETE_MEMORY_DATA_BEGIN');
    expect(combined.split('Prefers Tuesday/Thursday/Saturday runs.')).toHaveLength(2);

    // Fallback: when facts is absent, ambient memory is still injected once
    const ambientOnly = appendAmbientMemory('BASE_SYSTEM_PROMPT', {
      markdown,
      unavailable: false,
    } as never);
    expect(ambientOnly).toContain('ATHLETE_MEMORY_DATA_BEGIN');
    expect(ambientOnly.split('Prefers Tuesday/Thursday/Saturday runs.')).toHaveLength(2);
  });

  it('G3: readCurrentCourseChanges exposes readable PENDING_ADD details & conflicts for model context', async () => {
    const draft: CalendarWorkingDraft = {
      ...makeDraftState(),
      edits: [
        {
          kind: 'ADD',
          candidateKey: THU_ADD_ID,
          targetDate: '2026-12-12',
          workout: {
            sportType: 'STRETCHING',
            name: '足底恢复活动',
            definition: ENDURANCE_15M,
          },
        },
      ],
      afterWorkouts: {
        [THU_ADD_ID]: {
          id: THU_ADD_ID,
          name: '足底恢复活动',
          sportType: 'STRETCHING',
          scheduledDate: '2026-12-12',
          summary: { durationSeconds: 900 },
        },
      },
      calendarContext: {
        markers: [],
        competitions: [],
        conflicts: [{ date: '2026-12-12', kind: 'REST' }],
      },
    };
    const ctx = {
      session: { user: { id: 'athlete' } },
      planService: {
        getPrimaryPlanId: async () => 'plan-1',
        listIndependentWorkoutDrafts: async () => [],
      },
      calendarDrafts: { current: async () => draft },
      coachBranching: { listPendingDecisions: async () => ({ decisions: [] }) },
    } as unknown as AiToolContext;

    const snapshot = await readCurrentCourseChanges(ctx);
    expect(snapshot?.sharedDraft?.edits[0]).toMatchObject({
      kind: 'ADD',
      itemId: THU_ADD_ID,
      draftItemId: THU_ADD_ID,
      name: '足底恢复活动',
      sportType: 'STRETCHING',
      targetDate: '2026-12-12',
      durationMinutes: 15,
      conflicts: [{ date: '2026-12-12', kind: 'REST' }],
    });
    const promptBlock = currentCourseChangesPrompt(snapshot);
    expect(promptBlock).toContain('CURRENT_COURSE_CHANGES_BEGIN');
    expect(promptBlock).toContain('sharedDraft.id/revision');
    expect(promptBlock).not.toContain('pendingAdditions');
    expect(promptBlock).not.toContain('pendingDecisions');
  });
});
