import { CoachTrainingFactContextService } from '../coach-training-fact-context.service';
import { TrainingDataCoverageQueryService } from '../training-data-coverage-query.service';

it('invalidates an older activity correction even when the displayed recent twelve and stored load are unchanged', async () => {
  const rows = Array.from({ length: 13 }, (_, i) => ({
    hashId: `run-${i}`,
    activityName: 'Run',
    sportType: 'RUN',
    timerTime: 1800,
    distance: 5000,
    avgHeartRate: 140,
    avgPower: null,
    sessionRpe: 4,
    startTime: new Date(Date.UTC(2026, 10, 17 - i)),
    updatedAt: new Date(),
    readyAt: new Date(),
  }));
  const coverage = new TrainingDataCoverageQueryService(
    {
      findMany: async ({ take }: { take: number }) => rows.slice(0, take),
    } as never,
    {} as never,
    {} as never,
  );
  const service = new CoachTrainingFactContextService(
    {
      buildContext: async () => ({
        plan: null,
        day: {},
        tomorrow: {},
        nextWorkouts: [],
        recentLoad: { atl: 30 },
        workoutMatching: [],
      }),
    } as never,
    coverage,
    { findMany: async () => [] } as never,
  );
  const before = await service.build('athlete', '2026-11-18', 'UTC');
  rows[12].distance = 10000;
  const after = await service.build('athlete', '2026-11-18', 'UTC');
  expect(after.facts).toEqual(before.facts);
  expect(after.activityRevision).not.toBe(before.activityRevision);
  expect(after.truncated).toBe(false);
});

it('keeps coaching facts stable when identical analysis only refreshes readiness timestamps', async () => {
  const rows = [
    {
      hashId: 'run',
      sportType: 'RUN',
      activityName: 'Run',
      timerTime: 1800,
      distance: 5000,
      startTime: new Date('2026-11-17T10:00:00Z'),
      updatedAt: new Date(),
      readyAt: new Date(),
    },
  ];
  const coverage = new TrainingDataCoverageQueryService(
    { findMany: async () => rows } as never,
    {} as never,
    {} as never,
  );
  const service = new CoachTrainingFactContextService(
    {
      buildContext: async () => ({
        day: {},
        tomorrow: {},
        nextWorkouts: [],
        recentLoad: { atl: 30 },
      }),
    } as never,
    coverage,
    { findMany: async () => [] } as never,
  );
  const before = await service.build('user', '2026-11-18', 'UTC');
  rows[0].updatedAt = new Date('2026-11-18T12:00:00Z');
  rows[0].readyAt = rows[0].updatedAt;
  expect(await service.build('user', '2026-11-18', 'UTC')).toEqual(before);
  rows[0].distance = 10000;
  expect(
    (await service.build('user', '2026-11-18', 'UTC')).activityRevision,
  ).not.toBe(before.activityRevision);
});

it('includes resolved user loadSources priority in training facts when UserQueryService is available (I-26 A)', async () => {
  const coverage = new TrainingDataCoverageQueryService(
    { findMany: async () => [] } as never,
    {} as never,
    {} as never,
  );
  const service = new CoachTrainingFactContextService(
    {
      buildContext: async () => ({
        plan: null,
        day: {},
        tomorrow: {},
        nextWorkouts: [],
        recentLoad: { atl: 20 },
      }),
    } as never,
    coverage,
    { findMany: async () => [] } as never,
    {
      profiles: () => ({
        findUnique: async () => ({ loadSources: null }),
      }),
    } as never,
  );

  const result = await service.build('u_633debbed630', '2026-12-30', 'UTC');
  expect((result.facts as { loadSources?: string[] }).loadSources).toEqual([
    'HEART_RATE',
    'POWER',
    'PACE',
    'SESSIONRPE',
  ]);
});

it('emits activitiesScope with 90d per-sport load stats and inline weekday on independent workouts (I-27B & I-28)', async () => {
  const rows = [
    ...Array.from({ length: 12 }, (_, i) => ({
      id: i + 1,
      hashId: `run-${i}`,
      activityName: `Run ${i}`,
      sportType: 'RUN',
      timerTime: 3300,
      distance: 9000,
      avgHeartRate: 138,
      startTime: new Date(Date.UTC(2026, 11, 29 - i, 8, 0, 0)),
      timezone: 'Europe/Zurich',
      updatedAt: new Date(),
      readyAt: new Date(),
      fitnessMetricsSnapshot: {
        resolutionVersion: 4,
        actualLoad: i % 2 === 0 ? 61 : 76,
        actualLoadSource: 'TRIMP',
      },
    })),
    {
      id: 13,
      hashId: 'ride-1',
      activityName: 'Uetliberg',
      sportType: 'CYCLING',
      timerTime: 5772,
      distance: 24000,
      avgHeartRate: 115,
      startTime: new Date('2026-12-05T10:00:00Z'),
      timezone: 'Europe/Zurich',
      updatedAt: new Date(),
      readyAt: new Date(),
      fitnessMetricsSnapshot: {
        resolutionVersion: 4,
        actualLoad: 118.4,
        actualLoadSource: 'TRIMP',
      },
    },
    {
      id: 14,
      hashId: 'ride-2',
      activityName: 'Uetliberg Long',
      sportType: 'CYCLING',
      timerTime: 7200,
      distance: 31000,
      avgHeartRate: 122,
      startTime: new Date('2026-11-15T10:00:00Z'),
      timezone: 'Europe/Zurich',
      updatedAt: new Date(),
      readyAt: new Date(),
      fitnessMetricsSnapshot: {
        resolutionVersion: 4,
        actualLoad: 230.9,
        actualLoadSource: 'TRIMP',
      },
    },
  ];
  const coverage = new TrainingDataCoverageQueryService(
    { findMany: async () => rows } as never,
    {} as never,
    {} as never,
  );
  const service = new CoachTrainingFactContextService(
    {
      buildContext: async () => ({
        plan: null,
        day: { date: '2026-12-30', dayOfWeek: 'Wednesday' },
        tomorrow: { date: '2026-12-31', dayOfWeek: 'Thursday' },
        nextWorkouts: [],
        recentLoad: { atl: 40 },
        workoutMatching: [],
      }),
    } as never,
    coverage,
    {
      findMany: async () => [
        {
          id: 'ind-1',
          revision: 1,
          name: 'Saturday Long Run',
          sportType: 'RUN',
          status: 'PLANNED',
          scheduledDate: new Date('2027-01-02T00:00:00.000Z'),
          plannedDurationSeconds: 3900,
        },
      ],
    } as never,
  );

  const result = await service.build(
    'u_633debbed630',
    '2026-12-30',
    'Europe/Zurich',
  );
  const facts = result.facts as {
    activities: unknown[];
    activitiesScope: {
      previewCount: number;
      totalInWindow: number;
      windowDays: number;
      hasMoreInWindow: boolean;
      olderHistoryNotIncluded: boolean;
      bySportInWindow: Record<
        string,
        {
          count: number;
          avgLoad: number | null;
          minLoad: number | null;
          maxLoad: number | null;
        }
      >;
    };
    independent: Array<{
      scheduledDate: string;
      dayOfWeek: string;
      dayOffset: number;
      relativeDay: string;
    }>;
  };

  expect(facts.activities).toHaveLength(12);
  expect(facts.activitiesScope).toEqual({
    previewCount: 12,
    totalInWindow: 14,
    windowDays: 90,
    hasMoreInWindow: true,
    olderHistoryNotIncluded: true,
    bySportInWindow: {
      CYCLING: { count: 2, avgLoad: 174.7, minLoad: 118.4, maxLoad: 230.9 },
      RUN: { count: 12, avgLoad: 68.5, minLoad: 61, maxLoad: 76 },
    },
  });
  expect(facts.independent[0]).toMatchObject({
    scheduledDate: '2027-01-02',
    dayOfWeek: 'Saturday',
    dayOffset: 3,
    relativeDay: 'in_3_days',
  });
});

it('attaches shared SSOT intensityFacts to the latest <=3 preview activities when ActivityIntensityEvidenceService is provided', async () => {
  const rows = Array.from({ length: 5 }, (_, i) => ({
    hashId: `run-${i + 1}`,
    activityName: `Run ${i + 1}`,
    sportType: 'RUN',
    timerTime: 3600,
    distance: 12000,
    avgHeartRate: 146,
    avgPower: null,
    sessionRpe: 6,
    startTime: new Date(Date.UTC(2026, 11, 30 - i)),
    updatedAt: new Date(),
    readyAt: new Date(),
  }));
  const coverage = new TrainingDataCoverageQueryService(
    { findMany: async () => rows } as never,
    {} as never,
    {} as never,
  );
  const loadFactsForActivities = jest.fn(
    async () =>
      new Map([
        [
          'run-1',
          {
            avgPacePerKm: '5:00/km',
            maxHr: 167,
            lthr: 166,
            intensityFactor: 0.95,
            recoveryHours: 49,
            zoneMinutes: { hrZ4Plus: 21, hrZ4PlusPct: 33 },
          },
        ],
      ]),
  );
  const service = new CoachTrainingFactContextService(
    {
      buildContext: async () => ({
        plan: null,
        day: {},
        tomorrow: {},
        nextWorkouts: [],
        recentLoad: { atl: 40 },
        workoutMatching: [],
      }),
    } as never,
    coverage,
    { findMany: async () => [] } as never,
    undefined,
    { loadFactsForActivities } as never,
  );

  const result = await service.build('u_4d8525db78c4', '2026-12-30', 'UTC');
  expect(loadFactsForActivities).toHaveBeenCalledWith(
    'u_4d8525db78c4',
    expect.any(Array),
    3,
    expect.objectContaining({
      athleteTimezone: 'UTC',
      anchorLocalDate: '2026-12-30',
    }),
  );
  const factsActivities = (
    result.facts as { activities: Array<Record<string, unknown>> }
  ).activities;
  expect(factsActivities[0]?.intensityFacts).toMatchObject({
    maxHr: 167,
    lthr: 166,
    intensityFactor: 0.95,
  });
  expect(factsActivities[3]).not.toHaveProperty('intensityFacts');
});
