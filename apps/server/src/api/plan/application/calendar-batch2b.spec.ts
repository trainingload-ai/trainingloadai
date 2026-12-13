jest.mock('@/oauth/oauth-hybrid-auth.guard', () => ({
  OAuthHybridAuthGuard: class {},
}));

import { BadRequestException, ConflictException } from '@nestjs/common';
import { CalendarDayMarkerType } from '@prisma/client';
import { PlanCalendarDraftService } from './plan-calendar-draft.service';
import { prepareCalendarDraftOperation } from './calendar-draft-operations';
import {
  CalendarMarkersController,
  MAX_CALENDAR_MARKER_BATCH_DAYS,
} from '../controllers/calendar-markers.controller';
import { PlanStartService } from './plan-start.service';
import { PlanWriteSupport } from './plan-write.support';

function makeDraftRow(data: Record<string, unknown>, revision = 1) {
  return {
    id: 'draft-1',
    userId: 'user-1',
    planId: 'plan-1',
    revision,
    current: true,
    updatedAt: new Date('2026-12-13T00:00:00.000Z'),
    data,
  };
}

describe('Calendar & Draft Server Batch 2B (Spec:S06, Spec:S08, C01, C02, C04, C05, C10, CB01, CB02)', () => {
  describe('C01 + C04 + C05 + Spec:S08: PlanCalendarDraftService', () => {
    function createDraftHarness(args: {
      row: ReturnType<typeof makeDraftRow>;
      workouts: Array<Record<string, unknown>>;
      todayYmd?: string;
      timeZone?: string;
      reviewFail?: boolean;
    }) {
      let currentRow = { ...args.row, data: structuredClone(args.row.data) };
      const reviewCalls: any[] = [];
      const prisma: any = {
        $executeRaw: jest.fn().mockResolvedValue(1),
        $transaction: async (fn: (tx: any) => Promise<any>) => fn(prisma),
        planCalendarDraft: {
          findMany: async () => [currentRow],
          findFirst: async () => currentRow,
          findUniqueOrThrow: async () => ({ userId: currentRow.userId }),
          update: async ({ data }: any) => {
            currentRow = {
              ...currentRow,
              revision: currentRow.revision + (data.revision?.increment ?? 0),
              data: structuredClone(data.data),
            };
            return currentRow;
          },
        },
        planProposalPreview: {
          updateMany: async () => ({ count: 1 }),
        },
        calendarDayMarker: { findMany: async () => [] },
        competitionEvent: { findMany: async () => [] },
      };
      const storage: any = {
        calendarDateContext: async () => ({ markers: [], competitions: [] }),
        source: async () => ({
          id: 'plan-1',
          userId: 'user-1',
          title: 'Primary Plan',
          status: 'ACTIVE',
          startDate: new Date('2026-12-01T00:00:00.000Z'),
          activationTimezone: null,
          generationMetadata: null,
          supersededBy: null,
          workouts: args.workouts,
        }),
      };
      const starts: any = {
        workingDraftTimeContext: async () => ({
          date: args.todayYmd ?? '2026-12-13',
          timeZone: args.timeZone ?? 'America/Los_Angeles',
        }),
        reviewWorkingCalendarDraft: async (...callArgs: any[]) => {
          reviewCalls.push(callArgs);
          if (args.reviewFail) {
            throw new Error('Review failed');
          }
          return { state: 'READY' };
        },
      };
      const mapper: any = {
        workoutService: {
          parse: () => ({ steps: [], summary: { durationSeconds: 1800 } }),
          buildPlanBlocksFromWorkoutSteps: () => [],
        },
        workoutDefinitionService: {
          resolve: (def: any) => ({
            kind: 'ENDURANCE',
            version: 1,
            text: def?.text ?? 'easy 30m',
            structure: {},
            summary: { durationSeconds: 1800 },
          }),
          fromPersistedWorkout: () => ({
            kind: 'ENDURANCE',
            version: 1,
            text: 'easy 30m',
            structure: {},
            summary: { durationSeconds: 1800 },
          }),
        },
        workoutPersistence: {
          hydratePersistedSteps: () => [],
        },
      };
      const service = new PlanCalendarDraftService(
        prisma,
        storage,
        starts,
        mapper.workoutService,
        mapper.workoutDefinitionService,
        mapper.workoutPersistence,
      );
      return { service, getRow: () => currentRow, reviewCalls };
    }

    it('Spec:S08: midnight rollover clears stale load/warnings and auto-reviews non-empty remaining draft to READY', async () => {
      const h = createDraftHarness({
        todayYmd: '2026-12-14',
        row: makeDraftRow(
          {
            title: 'Primary',
            stage: 'READY',
            edits: [
              {
                kind: 'UPDATE',
                workoutId: 'w-past',
                expectedRevision: 1,
                targetDate: '2026-12-13',
              },
              {
                kind: 'UPDATE',
                workoutId: 'w-future',
                expectedRevision: 1,
                targetDate: '2026-12-22',
              },
            ],
            workouts: {
              'w-past': { id: 'w-past', scheduledDate: '2026-12-13', revision: 1 },
              'w-future': { id: 'w-future', scheduledDate: '2026-12-20', revision: 1 },
            },
            loadPreview: { estimatedLoadDelta: 999, weeklyLoads: [], projectedPmc: null, loadGuardrailWarnings: [] },
            warnings: [{ code: 'SIMILAR_PENDING_ADD_EXISTS', draftItemId: 'x', existingDraftItemId: 'y', existingDate: '2026-12-13', targetDate: '2026-12-13', name: 'old', sportType: 'RUN', message: 'old' }],
            progress: { completed: 2, total: 2 },
          },
          5,
        ),
        workouts: [
          { id: 'w-future', scheduledDate: new Date('2026-12-20T00:00:00.000Z'), status: 'PLANNED', sportType: 'RUN', revision: 1, links: [] },
        ],
      });

      const current = await h.service.current('user-1', 'plan-1');
      expect(current?.edits).toHaveLength(1);
      expect(current?.edits[0]).toMatchObject({ workoutId: 'w-future' });
      expect(current?.warnings).toBeUndefined();
      expect(current?.stage).toBe('READY');
      expect(h.reviewCalls).toHaveLength(1);
    });

    it('C01: repeated DELETE without expectedRevision pins original draft snapshot revision and rejects stale v8', async () => {
      const h = createDraftHarness({
        todayYmd: '2026-12-13',
        row: makeDraftRow(
          {
            title: 'Primary',
            stage: 'EDITING',
            edits: [
              {
                kind: 'UPDATE',
                workoutId: 'w-1',
                expectedRevision: 7,
                targetDate: '2026-12-18',
              },
            ],
            workouts: {
              'w-1': { id: 'w-1', scheduledDate: '2026-12-16', revision: 7, name: 'Easy 30m' },
            },
            progress: { completed: 1, total: 1 },
          },
          2,
        ),
        workouts: [
          {
            id: 'w-1',
            scheduledDate: new Date('2026-12-19T00:00:00.000Z'),
            status: 'PLANNED',
            sportType: 'RUN',
            revision: 8,
            name: 'New long 90m',
            links: [],
          },
        ],
      });

      await expect(
        h.service.patch('user-1', 'plan-1', 'draft-1', 2, [
          { kind: 'DELETE', workoutId: 'w-1' } as any,
        ]),
      ).rejects.toThrow(ConflictException);
    });

    it('C04: same-batch MOVE then UPDATE (omitting date) preserves moved targetDate', async () => {
      const h = createDraftHarness({
        todayYmd: '2026-12-13',
        row: makeDraftRow(
          {
            title: 'Primary',
            stage: 'EDITING',
            edits: [],
            workouts: {},
            progress: { completed: 0, total: 0 },
          },
          1,
        ),
        workouts: [
          {
            id: 'w-1',
            scheduledDate: new Date('2026-12-16T00:00:00.000Z'),
            status: 'PLANNED',
            sportType: 'RUN',
            revision: 3,
            name: 'Easy 30m',
            links: [],
          },
        ],
      });

      const updated = await h.service.patch(
        'user-1',
        'plan-1',
        'draft-1',
        1,
        [
          {
            kind: 'UPDATE',
            workoutId: 'w-1',
            expectedRevision: 3,
            targetDate: '2026-12-18',
          },
          {
            kind: 'UPDATE',
            workoutId: 'w-1',
            expectedRevision: 3,
            targetDate: '',
            workout: {
              sportType: 'RUN',
              name: 'Easy 45m',
              notes: '',
              definition: { kind: 'ENDURANCE', version: 1, source: 'TEXT', text: 'easy 45m' } as any,
            },
          },
        ],
        { skipLoadPreview: true },
      );
      expect(updated.edits).toHaveLength(1);
      expect(updated.edits[0]).toMatchObject({
        kind: 'UPDATE',
        workoutId: 'w-1',
        targetDate: '2026-12-18',
      });
      expect((updated.afterWorkouts?.['w-1'] as any)?.scheduledDate).toBe(
        '2026-12-18',
      );
      expect((updated.afterWorkouts?.['w-1'] as any)?.name).toBe('Easy 45m');
    });

    it('C05: bulk postpone uses athlete local timezone clock when activationTimezone is null', async () => {
      const h = createDraftHarness({
        todayYmd: '2026-12-12',
        timeZone: 'America/Los_Angeles',
        row: makeDraftRow(
          {
            title: 'Primary',
            stage: 'EDITING',
            edits: [],
            workouts: {},
            progress: { completed: 0, total: 0 },
          },
          1,
        ),
        workouts: [
          {
            id: 'w-12',
            scheduledDate: new Date('2026-12-12T00:00:00.000Z'),
            status: 'PLANNED',
            sportType: 'RUN',
            revision: 1,
            links: [],
          },
          {
            id: 'w-13',
            scheduledDate: new Date('2026-12-13T00:00:00.000Z'),
            status: 'PLANNED',
            sportType: 'RUN',
            revision: 1,
            links: [],
          },
        ],
      });

      const res = await h.service.operate('user-1', 'plan-1', 'draft-1', 1, 'op-1', {
        kind: 'POSTPONE',
        days: 1,
        selection: { from: '2026-12-12', to: '2026-12-13' },
      });
      expect(res.edits).toHaveLength(2);
      expect(res.edits.map((e: any) => e.targetDate).sort()).toEqual([
        '2026-12-13',
        '2026-12-14',
      ]);
    });
  });

  describe('CB02: bulk sportType filter uses projected draft sportType and exposes protected workouts', () => {
    it('excludes RUN course changed to CYCLING in draft and reports protected DONE workout', () => {
      const op = prepareCalendarDraftOperation(
        [
          { id: 'w-tue', revision: 1, date: '2026-12-15', sportType: 'RUN', mutable: true },
          {
            id: 'w-wed',
            revision: 1,
            date: '2026-12-16',
            sportType: 'RUN',
            mutable: false,
            immutabilityReason: 'ALREADY_DONE',
          },
          { id: 'w-thu', revision: 1, date: '2026-12-17', sportType: 'RUN', mutable: true },
        ],
        [
          {
            kind: 'UPDATE',
            workoutId: 'w-tue',
            expectedRevision: 1,
            targetDate: '2026-12-15',
            workout: {
              sportType: 'CYCLING',
              name: 'Bike',
              notes: '',
              definition: {} as any,
            },
          },
        ],
        {
          kind: 'POSTPONE',
          days: 1,
          selection: { from: '2026-12-15', to: '2026-12-18', sportTypes: ['RUN'] },
        },
        {
          start: '2026-12-01',
          today: '2026-12-14',
          fixedRestWeekdays: [],
          unavailableDates: [],
        },
      );
      expect(op.edits.map((e: any) => e.workoutId)).toEqual(['w-thu']);
      expect(op.protected).toBe(1);
      expect(op.protectedCourses).toEqual([
        { workoutId: 'w-wed', date: '2026-12-16', reason: 'ALREADY_DONE' },
      ]);
    });
  });

  describe('C02 + C10: atomic day-marker range replace and 60-day shared cap', () => {
    it('rolls back delete if upsert fails inside replace transaction and rejects >60 days', async () => {
      const store = new Map<string, { id: string; date: Date; type: CalendarDayMarkerType; note: string | null; source: string }>([
        [
          '2027-01-01',
          {
            id: 'm1',
            date: new Date('2027-01-01T00:00:00.000Z'),
            type: CalendarDayMarkerType.REST,
            note: 'old',
            source: 'MANUAL',
          },
        ],
      ]);
      let failUpsert = true;
      const prisma: any = {
        $executeRaw: jest.fn(),
        $transaction: async (fn: (tx: any) => Promise<any>) => {
          const snapshot = new Map(store);
          try {
            return await fn({
              $executeRaw: jest.fn(),
              calendarDayMarker: {
                findMany: async ({ where }: any) =>
                  where.date.in
                    .map((d: Date) => store.get(d.toISOString().slice(0, 10)))
                    .filter(Boolean),
                deleteMany: async ({ where }: any) => {
                  let count = 0;
                  for (const d of where.date.in as Date[]) {
                    if (store.delete(d.toISOString().slice(0, 10))) count += 1;
                  }
                  return { count };
                },
                createManyAndReturn: async ({ data }: any) => {
                  if (failUpsert) throw new Error('DB_WRITE_FAILED');
                  return data.map((row: any, i: number) => {
                    const key = row.date.toISOString().slice(0, 10);
                    const rec = { id: `new-${i}`, ...row };
                    store.set(key, rec);
                    return rec;
                  });
                },
                updateManyAndReturn: async () => [],
              },
            });
          } catch (error) {
            store.clear();
            for (const [k, v] of snapshot) store.set(k, v);
            throw error;
          }
        },
      };
      const controller = new CalendarMarkersController(prisma, {} as any);

      // Failure preserves original 2027-01-01 REST marker atomically
      await expect(
        controller.replaceDayMarkersRange('user-1', {
          previousDates: ['2027-01-01'],
          previousType: CalendarDayMarkerType.REST,
          dates: ['2027-01-11'],
          type: CalendarDayMarkerType.REST,
        }),
      ).rejects.toThrow('DB_WRITE_FAILED');
      expect(store.has('2027-01-01')).toBe(true);
      expect(store.has('2027-01-11')).toBe(false);

      // Stale previousType precondition is rejected with 409 Conflict
      await expect(
        controller.replaceDayMarkersRange('user-1', {
          previousDates: ['2027-01-01'],
          previousType: CalendarDayMarkerType.INJURED,
          dates: ['2027-01-11'],
          type: CalendarDayMarkerType.INJURED,
        }),
      ).rejects.toThrow(ConflictException);

      // Success moves marker atomically
      failUpsert = false;
      const moved = await controller.replaceDayMarkersRange('user-1', {
        previousDates: ['2027-01-01'],
        previousType: CalendarDayMarkerType.REST,
        dates: ['2027-01-11'],
        type: CalendarDayMarkerType.REST,
      });
      expect(moved.cleared).toBe(1);
      expect(moved.markers.map((m) => m.date)).toEqual(['2027-01-11']);
      expect(store.has('2027-01-01')).toBe(false);

      // C10: >60 days rejected
      const tooMany = Array.from({ length: MAX_CALENDAR_MARKER_BATCH_DAYS + 1 }, (_, i) => {
        const d = new Date(Date.UTC(2027, 0, 1 + i));
        return d.toISOString().slice(0, 10);
      });
      await expect(
        controller.upsertDayMarkersBatch('user-1', {
          dates: tooMany,
          type: CalendarDayMarkerType.REST,
        }),
      ).rejects.toThrow(BadRequestException);
    });
  });

  describe('CB01: manual discardCalendarAdjustment rejects active working draft', () => {
    it('throws ConflictException when discarding an active working draft via manual adjustment API', async () => {
      const tx: any = {
        planCalendarDraft: {
          findFirst: jest.fn().mockResolvedValue({ id: 'draft-1' }),
        },
      };
      const service = Object.create(PlanStartService.prototype) as any;
      service.calendarTransaction = (_userId: string, fn: (t: any) => Promise<any>) => fn(tx);

      await expect(
        service.discardCalendarAdjustment('user-1', 'plan-1', 'draft-1', 'ver-1'),
      ).rejects.toThrow(ConflictException);
    });
  });

  describe('Spec:S06: narrow reschedule and swim poolLength preservation in PlanWriteSupport.updateWorkout', () => {
    it('narrow reschedule updates only date/sessionIndex/revision without touching swim poolLength or prescription', async () => {
      const updateCalls: any[] = [];
      const support = Object.create(PlanWriteSupport.prototype) as any;
      support.prisma = {
        $transaction: async (fn: (tx: any) => Promise<any>) => fn({ $executeRaw: jest.fn() }),
      };
      support.workouts = {
        lockForUpdate: jest.fn(),
        update: jest.fn(async (args: any) => {
          updateCalls.push(args);
          return args;
        }),
        findUnique: jest.fn(async () => ({
          id: 'w-swim',
          sportType: 'SWIM',
          poolLength: 25,
          poolLengthUnit: 'YARD',
          revision: 8,
          steps: [],
          strengthExercises: [],
          links: [],
        })),
      };
      support.assertStoredScheduleConstraints = jest.fn();
      support.attachActualLoadToWorkout = jest.fn();
      support.coachContext = { appendEvent: jest.fn() };
      support.normalizePlanWorkoutRow = (row: any) => row;
      support.emitDraftChanged = jest.fn();
      support.emitWorkoutsChanged = jest.fn();
      support.assertWorkoutOwnership = jest.fn().mockResolvedValue({
        id: 'w-swim',
        userId: 'user-1',
        planId: 'plan-1',
        revision: 7,
        dayOffset: 1,
        sessionIndex: 1,
        status: 'PLANNED',
        sportType: 'SWIM',
        poolLength: 25,
        poolLengthUnit: 'YARD',
        structureKind: 'ENDURANCE',
        plan: {
          status: 'ACTIVE',
          planningMode: 'ROLLING',
          periodWeeks: 52,
          startDate: new Date('2026-12-01T00:00:00.000Z'),
        },
      });
      support.assertWorkoutMutable = jest.fn().mockResolvedValue({});
      support.assertDestinationMutable = jest.fn();
      support.assertWorkoutHasNoActivityLink = jest.fn();
      support.nextSessionIndexOnDay = jest.fn().mockResolvedValue(1);
      support.markExternalMappings = jest.fn();
      support.refreshChangedWorkoutEstimates = jest.fn();
      support.getPlanDetail = jest.fn().mockResolvedValue({ id: 'plan-1' });
      support.toDayOffset = (w: number, d: number) => (w - 1) * 7 + (d - 1);
      support.addDays = (start: Date, offset: number) =>
        new Date(start.getTime() + offset * 86400000);

      await support.updateWorkout('user-1', 'plan-1', 'w-swim', {
        weekIndex: 1,
        dayIndex: 3,
        expectedRevision: 7,
        rescheduleOnly: true,
      });

      expect(updateCalls).toHaveLength(1);
      expect(updateCalls[0].data).toEqual({
        dayOffset: 2,
        scheduledDate: new Date('2026-12-03T00:00:00.000Z'),
        sessionIndex: 1,
        revision: { increment: 1 },
      });
      expect(updateCalls[0].data.poolLength).toBeUndefined();
      expect(updateCalls[0].data.text).toBeUndefined();
    });
  });
});
