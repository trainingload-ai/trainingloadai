import { ConflictException } from '@nestjs/common';
import { CalendarDayMarkerType } from '@prisma/client';
import { previewCalendar } from './calendar-preview.query';
import { PlanStartRepository } from '../persistence/plan-start.repository';
import { PlanStartService } from './plan-start.service';

describe('approved calendar edits & preview weekly load / markers', () => {
  it('computes weeklyLoad deltas and validates markerEdits in previewCalendar', async () => {
    const db = {
      plan: {
        findFirst: jest.fn().mockResolvedValue({
          id: 'plan-1',
          startDate: new Date('2026-12-14T00:00:00.000Z'),
          planningMode: 'FIXED',
          periodWeeks: 4,
          generationMetadata: null,
          activationTimezone: 'UTC',
          supersededBy: null,
        }),
      },
      planWorkout: {
        findMany: jest.fn().mockResolvedValue([
          {
            id: 'w1',
            name: '6x800m',
            planId: 'plan-1',
            scheduledDate: new Date('2026-12-17T00:00:00.000Z'),
            sessionIndex: 1,
            revision: 4,
            status: 'PLANNED',
            sportType: 'RUN',
            plannedDurationSeconds: 3600,
            dayOffset: 3,
            links: [],
          },
          {
            id: 'w2',
            name: 'Easy Run',
            planId: 'plan-1',
            scheduledDate: new Date('2026-12-21T00:00:00.000Z'),
            sessionIndex: 1,
            revision: 1,
            status: 'PLANNED',
            sportType: 'RUN',
            plannedDurationSeconds: 1800,
            dayOffset: 7,
            links: [],
          },
        ]),
      },
      $queryRaw: jest.fn().mockResolvedValue([]),
      calendarDayMarker: {
        findMany: jest
          .fn()
          .mockResolvedValueOnce([]) // blocking markers
          .mockResolvedValueOnce([
            {
              date: new Date('2026-12-19T00:00:00.000Z'),
              type: CalendarDayMarkerType.AVAILABILITY,
            },
          ]),
      },
      competitionEvent: { findMany: jest.fn().mockResolvedValue([]) },
      activity: { findMany: jest.fn().mockResolvedValue([]) },
    };

    const result = await previewCalendar(db as never, 'user-1', {
      asOf: new Date('2026-12-16T12:00:00.000Z'),
      markers: true,
      competitions: true,
      activities: false,
      edits: [
        {
          type: 'move',
          workoutId: 'w1',
          expectedRevision: 4,
          toDate: '2026-12-22',
        },
      ],
      markerEdits: [
        // Vacated Thursday -> REST allowed (no workout left on 2026-12-17)
        {
          date: '2026-12-17',
          expectedType: null,
          nextType: CalendarDayMarkerType.REST,
        },
        // Mismatch expectedType on 2026-12-19 (currently AVAILABILITY)
        {
          date: '2026-12-19',
          expectedType: null,
          nextType: CalendarDayMarkerType.REST,
        },
        // Conflict on 2026-12-22 where w1 is moving to
        {
          date: '2026-12-22',
          expectedType: null,
          nextType: CalendarDayMarkerType.REST,
        },
      ],
    });

    expect(result.planId).toBe('plan-1');
    expect(result.weeklyLoad).toEqual([
      {
        weekStart: '2026-12-14',
        beforeDurationSeconds: 3600,
        afterDurationSeconds: 0,
        deltaDurationSeconds: -3600,
        beforeCount: 1,
        afterCount: 0,
      },
      {
        weekStart: '2026-12-21',
        beforeDurationSeconds: 1800,
        afterDurationSeconds: 5400,
        deltaDurationSeconds: 3600,
        beforeCount: 1,
        afterCount: 2,
      },
    ]);
    expect(result.markerResults[0].blockers).toEqual([]);
    expect(result.markerResults[1].blockers).toContain('MARKER_MISMATCH');
    expect(result.markerResults[2].blockers).toContain('MARKER_CONFLICT');
  });

  it('rejects cross-midnight STALE_PREVIEW and active PlanCalendarDraft conflicts before mutating', async () => {
    const tx = {
      $executeRaw: jest.fn().mockResolvedValue(1),
      plan: {
        findFirst: jest.fn().mockResolvedValue({
          id: 'plan-1',
          startDate: new Date('2026-12-14T00:00:00.000Z'),
          activationTimezone: 'UTC',
          generationMetadata: null,
        }),
      },
      planCalendarDraft: {
        findFirst: jest.fn().mockResolvedValue({
          data: {
            stage: 'EDITING',
            edits: [{ workoutId: 'w1', targetDate: '2026-12-18' }],
          },
        }),
      },
    };
    const storage = new PlanStartRepository({} as never);
    const service = new PlanStartService(
      {} as never,
      {} as never,
      { getPreferredTimezone: jest.fn().mockResolvedValue('UTC') } as never,
      {} as never,
      {} as never,
      {} as never,
      storage,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
    );

    // 1. Cross-midnight expectedToday mismatch -> STALE_PREVIEW
    await expect(
      service.applyApprovedCalendarEdits(
        'user-1',
        {
          adjustmentId: 'adj-1',
          expectedToday: '1999-01-01',
          workoutEdits: [
            {
              kind: 'UPDATE',
              workoutId: 'w1',
              expectedRevision: 1,
              targetDate: '2026-12-18',
            },
          ],
        },
        tx as never,
      ),
    ).rejects.toThrow(ConflictException);

    // 2. Overlapping active Coach working draft -> DRAFT_CONFLICT
    const today = new Date().toISOString().slice(0, 10);
    await expect(
      service.applyApprovedCalendarEdits(
        'user-1',
        {
          adjustmentId: 'adj-2',
          expectedToday: today,
          workoutEdits: [
            {
              kind: 'UPDATE',
              workoutId: 'w1',
              expectedRevision: 1,
              targetDate: '2026-12-18',
            },
          ],
        },
        tx as never,
      ),
    ).rejects.toThrow('DRAFT_CONFLICT');
  });

  it('applies day markers atomically with expectedType verification and rejects MARKER_CONFLICT', async () => {
    const upsert = jest.fn().mockResolvedValue({
      id: 'mk-1',
      type: CalendarDayMarkerType.REST,
    });
    const tx = {
      $executeRaw: jest.fn().mockResolvedValue(1),
      plan: {
        findFirst: jest.fn().mockResolvedValue({
          id: 'plan-1',
          startDate: new Date('2026-12-14T00:00:00.000Z'),
          activationTimezone: 'UTC',
          generationMetadata: null,
        }),
      },
      calendarDayMarker: {
        findMany: jest.fn().mockResolvedValue([]),
        upsert,
        deleteMany: jest.fn(),
      },
      planWorkout: {
        findFirst: jest
          .fn()
          .mockResolvedValueOnce(null)
          .mockResolvedValueOnce({ id: 'w-existing' }),
      },
    };
    const storage = new PlanStartRepository({} as never);
    const service = new PlanStartService(
      {} as never,
      {} as never,
      { getPreferredTimezone: jest.fn().mockResolvedValue('UTC') } as never,
      {} as never,
      {} as never,
      {} as never,
      storage,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
    );
    const future = new Date(Date.now() + 3 * 86400_000)
      .toISOString()
      .slice(0, 10);

    const res = await service.applyApprovedCalendarEdits(
      'user-1',
      {
        adjustmentId: 'adj-mk-1',
        workoutEdits: [],
        markerEdits: [
          {
            date: future,
            expectedType: null,
            nextType: CalendarDayMarkerType.REST,
            note: 'travel day',
          },
        ],
      },
      tx as never,
    );
    expect(res.markerChanges).toEqual([
      {
        date: future,
        beforeType: null,
        afterType: CalendarDayMarkerType.REST,
        markerId: 'mk-1',
      },
    ]);
    expect(upsert).toHaveBeenCalledTimes(1);

    // Blocking marker when workout exists on date -> MARKER_CONFLICT
    await expect(
      service.applyApprovedCalendarEdits(
        'user-1',
        {
          adjustmentId: 'adj-mk-2',
          workoutEdits: [],
          markerEdits: [
            {
              date: future,
              expectedType: null,
              nextType: CalendarDayMarkerType.REST,
            },
          ],
        },
        tx as never,
      ),
    ).rejects.toThrow('MARKER_CONFLICT');
  });

  it('blocks non-EXTERNAL_AI workouts in previewCalendar and applyApprovedCalendarEdits for EXTERNAL_AI actors', async () => {
    const db = {
      plan: {
        findFirst: jest.fn().mockResolvedValue({
          id: 'plan-1',
          startDate: new Date('2026-12-14T00:00:00.000Z'),
          planningMode: 'FIXED',
          periodWeeks: 4,
          generationMetadata: null,
          activationTimezone: 'UTC',
          supersededBy: null,
        }),
      },
      planWorkout: {
        findMany: jest.fn().mockResolvedValue([
          {
            id: 'w-site',
            name: 'Coach Tempo',
            planId: 'plan-1',
            scheduledDate: new Date('2026-12-17T00:00:00.000Z'),
            sessionIndex: 1,
            revision: 2,
            origin: 'TRAININGLOADAI',
            status: 'PLANNED',
            sportType: 'RUN',
            plannedDurationSeconds: 3000,
            dayOffset: 3,
            links: [],
          },
          {
            id: 'w-ext',
            name: 'AI Easy Run',
            planId: 'plan-1',
            scheduledDate: new Date('2026-12-18T00:00:00.000Z'),
            sessionIndex: 1,
            revision: 1,
            origin: 'EXTERNAL_AI',
            status: 'PLANNED',
            sportType: 'RUN',
            plannedDurationSeconds: 1800,
            dayOffset: 4,
            links: [],
          },
        ]),
      },
      $queryRaw: jest.fn().mockResolvedValue([]),
      calendarDayMarker: { findMany: jest.fn().mockResolvedValue([]) },
      competitionEvent: { findMany: jest.fn().mockResolvedValue([]) },
      activity: { findMany: jest.fn().mockResolvedValue([]) },
    };

    const preview = await previewCalendar(db as never, 'user-1', {
      asOf: new Date('2026-12-16T12:00:00.000Z'),
      markers: true,
      competitions: true,
      activities: false,
      actorOrigin: 'EXTERNAL_AI',
      edits: [
        {
          type: 'move',
          workoutId: 'w-site',
          expectedRevision: 2,
          toDate: '2026-12-20',
        },
        {
          type: 'delete',
          workoutId: 'w-ext',
          expectedRevision: 1,
        },
      ],
    });
    expect(preview.edits[0].before?.origin).toBe('TRAININGLOADAI');
    expect(preview.edits[0].blockers).toContain('WORKOUT_READ_ONLY_ORIGIN');
    expect(preview.edits[1].before?.origin).toBe('EXTERNAL_AI');
    expect(preview.edits[1].blockers).not.toContain('WORKOUT_READ_ONLY_ORIGIN');

    const tx = {
      $executeRaw: jest.fn().mockResolvedValue(1),
      plan: {
        findFirst: jest.fn().mockResolvedValue({
          id: 'plan-1',
          startDate: new Date('2026-12-14T00:00:00.000Z'),
          activationTimezone: 'UTC',
          generationMetadata: null,
        }),
      },
      planWorkout: {
        findMany: jest.fn().mockResolvedValue([
          { id: 'w-site', origin: 'TRAININGLOADAI' },
          { id: 'w-ext', origin: 'EXTERNAL_AI' },
        ]),
      },
      planCalendarDraft: { findFirst: jest.fn().mockResolvedValue(null) },
    };
    const storage = new PlanStartRepository({} as never);
    const service = new PlanStartService(
      {} as never,
      {} as never,
      { getPreferredTimezone: jest.fn().mockResolvedValue('UTC') } as never,
      {} as never,
      {} as never,
      {} as never,
      storage,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
    );
    await expect(
      service.applyApprovedCalendarEdits(
        'user-1',
        {
          adjustmentId: 'adj-origin-reject',
          actorOrigin: 'EXTERNAL_AI',
          workoutEdits: [
            {
              kind: 'UPDATE',
              workoutId: 'w-ext',
              expectedRevision: 1,
              targetDate: '2026-12-20',
            },
            {
              kind: 'DELETE',
              workoutId: 'w-site',
              expectedRevision: 2,
            },
          ],
        },
        tx as never,
      ),
    ).rejects.toThrow('WORKOUT_READ_ONLY_ORIGIN');
  });
});
