import { describe, expect, it, jest } from '@jest/globals';
import { CoachReviewContextService } from '../coach-review-context.service';
import { serializePlanReviewJudgmentContext } from '@/api/ai/core/prompt-contracts/plan-review-judgment.contract';

function makeService(
  profilesBySport: Record<string, Record<string, unknown> | null>,
) {
  return new CoachReviewContextService(
    {
      findReviewWindowWorkouts: jest.fn(async () => [
        {
          id: 'w-run',
          scheduledDate: new Date('2026-08-25T00:00:00.000Z'),
          dayOffset: 6,
          sessionIndex: 1,
          sportType: 'RUN',
          status: 'DONE',
          name: 'Threshold Run',
          notes: 'Hold threshold.',
          text: 'work 20m',
          structureKind: 'ENDURANCE',
          dslVersion: 1,
          plannedDurationSeconds: 1200,
          plannedSessionRpe: 6,
          estimatedLoad: 30,
          links: [],
        },
        {
          id: 'w-swim',
          scheduledDate: new Date('2026-08-25T00:00:00.000Z'),
          dayOffset: 6,
          sessionIndex: 2,
          sportType: 'SWIM',
          status: 'DONE',
          name: 'Threshold Swim',
          notes: 'Steady 100m reps.',
          text: 'work 1000meters freestyle',
          structureKind: 'ENDURANCE',
          dslVersion: 1,
          plannedDurationSeconds: 1200,
          plannedSessionRpe: 6,
          estimatedLoad: 25,
          links: [],
        },
        {
          id: 'w-bike',
          scheduledDate: new Date('2026-08-25T00:00:00.000Z'),
          dayOffset: 6,
          sessionIndex: 3,
          sportType: 'CYCLING',
          status: 'DONE',
          name: 'Endurance Ride',
          notes: 'Easy spin.',
          text: 'work 45m',
          structureKind: 'ENDURANCE',
          dslVersion: 1,
          plannedDurationSeconds: 2700,
          plannedSessionRpe: 4,
          estimatedLoad: 35,
          links: [],
        },
      ]),
    } as never,
    { findMany: jest.fn(async () => []) } as never,
    { batchGetActualLoad: jest.fn(async () => new Map()) } as never,
    {
      getStoredSliceAsOf: jest.fn(async () => ({ latest: null, daily: [] })),
    } as never,
    {
      getComposedUserProfile: jest.fn(
        async (_userId: string, sportType: string) =>
          profilesBySport[sportType] ?? null,
      ),
    } as never,
    { get: jest.fn(() => undefined) } as never,
  );
}

const baseBuildArgs = {
  userId: 'user-1',
  lang: 'en',
  scale: 'daily' as const,
  periodStart: new Date('2026-08-25T00:00:00.000Z'),
  periodEnd: new Date('2026-08-26T00:00:00.000Z'),
  context: {
    anchor: { anchorDate: '2026-08-25', timezone: 'UTC' },
    plan: { id: 'plan-1', title: 'Tri Base', goal: 'Tri', status: 'ACTIVE' },
    tomorrow: {
      plannedWorkouts: [
        {
          id: 'w-next-run',
          scheduledDate: '2026-08-26',
          weekIndex: 2,
          dayIndex: 1,
          sessionIndex: 1,
          sportType: 'RUN',
          status: 'PLANNED',
          name: 'Easy Run',
          notes: 'Keep it relaxed.',
          text: 'work 30m',
          structureKind: 'ENDURANCE',
          dslVersion: 1,
          plannedDurationSeconds: 1800,
          plannedSessionRpe: null,
          expectedLoad: 30,
          linkedActivities: [],
        },
        {
          id: 'w-next-swim',
          scheduledDate: '2026-08-26',
          weekIndex: 2,
          dayIndex: 1,
          sessionIndex: 2,
          sportType: 'SWIM',
          status: 'PLANNED',
          name: 'Technique Swim',
          notes: 'Smooth strokes.',
          text: 'work 1000meters freestyle',
          structureKind: 'ENDURANCE',
          dslVersion: 1,
          plannedDurationSeconds: 1500,
          plannedSessionRpe: null,
          expectedLoad: 25,
          linkedActivities: [],
        },
      ],
    },
    nextWorkouts: [
      {
        id: 'w-next-bike',
        scheduledDate: '2026-08-27',
        weekIndex: 2,
        dayIndex: 2,
        sessionIndex: 1,
        sportType: 'CYCLING',
        status: 'PLANNED',
        name: 'Endurance Ride',
        notes: 'Steady cadence.',
        text: 'work 60m',
        structureKind: 'ENDURANCE',
        dslVersion: 1,
        plannedDurationSeconds: 3600,
        plannedSessionRpe: null,
        expectedLoad: 50,
        linkedActivities: [],
      },
    ],
    recentLoad: {
      ctl: 45,
      atl: 42,
      tsb: 3,
      currentWeekLoad: 120,
      previousWeekLoad: 110,
      dailyLoadLast7d: [],
      restDaysLast14d: 2,
    },
    competitionContext: { status: 'UNAVAILABLE' },
    recentEvents: [],
  } as never,
};

describe('CoachReviewContextService threshold pace unit conversion (D-P0-2)', () => {
  it('converts RUN m/s to sec/km, SWIM m/s to sec/100m, omits pace for CYCLING, and serializes cleanly', async () => {
    const service = makeService({
      RUN: { maxHeartRate: 192, lthr: 174, tp: 3.57, vo2max: 54 },
      SWIM: { maxHeartRate: 185, cs: 1.0, tp: 1.0 },
      CYCLING: { maxHeartRate: 190, ftp: 265, cp: 270, tp: 8.5 },
    });

    const reviewContext = await service.build(baseBuildArgs);
    const bySport = Object.fromEntries(
      reviewContext.athlete.sportProfiles.map((p) => [p.sportType, p]),
    );

    expect(bySport.RUN).toMatchObject({
      sportType: 'RUN',
      thresholdSpeedMps: 3.57,
      thresholdPaceSecPerKm: 280,
      thresholdPaceFormatted: '4:40/km',
    });
    expect(bySport.RUN).not.toHaveProperty('thresholdPaceSecPer100m');
    expect(bySport.RUN).not.toHaveProperty('thresholdPace');

    expect(bySport.SWIM).toMatchObject({
      sportType: 'SWIM',
      thresholdSpeedMps: 1,
      thresholdPaceSecPer100m: 100,
      thresholdPaceFormatted: '1:40/100m',
    });
    expect(bySport.SWIM).not.toHaveProperty('thresholdPaceSecPerKm');
    expect(bySport.SWIM).not.toHaveProperty('thresholdPace');

    expect(bySport.CYCLING).toMatchObject({
      sportType: 'CYCLING',
      ftp: 265,
      thresholdSpeedMps: 8.5,
    });
    expect(bySport.CYCLING).not.toHaveProperty('thresholdPaceSecPerKm');
    expect(bySport.CYCLING).not.toHaveProperty('thresholdPaceSecPer100m');
    expect(bySport.CYCLING).not.toHaveProperty('thresholdPaceFormatted');

    const serialized = serializePlanReviewJudgmentContext(reviewContext);
    expect(serialized).toContain('"thresholdSpeedMetersPerSecond":3.57');
    expect(serialized).toContain('"thresholdPaceSecPerKm":280');
    expect(serialized).toContain('"thresholdPaceFormatted":"4:40/km"');
    expect(serialized).toContain('"thresholdPaceSecPer100m":100');
    expect(serialized).toContain('"thresholdPaceFormatted":"1:40/100m"');
    expect(serialized).not.toContain('thresholdPaceSecondsPerKilometer');
  });

  it('guards against zero, negative, NaN, and null threshold speeds', async () => {
    const service = makeService({
      RUN: { tp: 0 },
      SWIM: { tp: -1.2 },
      CYCLING: { tp: Number.NaN },
    });

    const reviewContext = await service.build(baseBuildArgs);
    const bySport = Object.fromEntries(
      reviewContext.athlete.sportProfiles.map((p) => [p.sportType, p]),
    );

    expect(bySport.RUN).toMatchObject({
      thresholdSpeedMps: null,
      thresholdPaceSecPerKm: null,
      thresholdPaceFormatted: null,
    });
    expect(bySport.SWIM).toMatchObject({
      thresholdSpeedMps: null,
      thresholdPaceSecPer100m: null,
      thresholdPaceFormatted: null,
    });
    expect(bySport.CYCLING).toMatchObject({
      thresholdSpeedMps: null,
    });
  });
});
