import { todayCoachingFactScopes } from './today-suggestion-fact-scopes';

it('keeps a precise matching question independent of sleep while invalidating broad daily advice', () => {
  const projection: any = {
    date: '2026-11-18',
    allowAi: true,
    featureAllowed: true,
    todayWorkouts: [],
    tomorrowWorkouts: [],
    lightContext: {
      sharedFacts: { revision: 'r1', health: { sleep: 10800 } },
      workoutMatching: [{ activityHashId: 'run', candidates: ['a', 'b'] }],
    },
  };
  const before = todayCoachingFactScopes(projection);
  projection.lightContext.sharedFacts.health.sleep = 25200;
  const after = todayCoachingFactScopes(projection);
  expect(after.find((scope) => scope.topic === 'workout-match:run')).toEqual(
    before.find((scope) => scope.topic === 'workout-match:run'),
  );
  expect(after.find((scope) => scope.topic === 'today:2026-11-18')).not.toEqual(
    before.find((scope) => scope.topic === 'today:2026-11-18'),
  );
});

it('invalidates a broad discussion when a competing course in another plan changes', () => {
  const projection: any = {
    date: '2026-11-18',
    allowAi: true,
    featureAllowed: true,
    todayWorkouts: [],
    tomorrowWorkouts: [],
    lightContext: {
      sharedFacts: { revision: 'r1' },
      workoutMatching: [
        {
          activityHashId: 'run',
          candidates: ['plan-a-course', 'plan-b-course'],
        },
      ],
    },
  };
  const before = todayCoachingFactScopes(projection);
  projection.lightContext.workoutMatching[0].candidates.pop();
  expect(
    todayCoachingFactScopes(projection).find(
      (scope) => scope.topic === 'today:2026-11-18',
    ),
  ).not.toEqual(before.find((scope) => scope.topic === 'today:2026-11-18'));
});

it('decouples today scope revision from soft memory, pending calendar drafts, and user feedback', () => {
  const projection: any = {
    date: '2026-12-11',
    timezone: 'Asia/Shanghai',
    allowAi: true,
    featureAllowed: true,
    todayWorkouts: [],
    tomorrowWorkouts: [],
    dayMarkers: [],
    pendingCalendarDraft: null,
    userFeedback: null,
    lightContext: {
      sharedFacts: {
        revision: 'r1',
        status: 'AVAILABLE',
        memory: { semanticRevision: 'mem-v1', disabled: false },
      },
      workoutMatching: [],
    },
  };
  const before = todayCoachingFactScopes(projection).find(
    (scope) => scope.topic === 'today:2026-12-11',
  );
  projection.lightContext.sharedFacts.memory.semanticRevision = 'mem-v2';
  projection.pendingCalendarDraft = {
    draftId: 'draft-1',
    revision: 3,
    stage: 'READY',
    totalEditCount: 2,
    affectingTodayOrTomorrow: [],
  };
  projection.userFeedback = {
    feedback: 'LATER',
    createdAt: '2026-12-11T08:00:00Z',
  };
  const after = todayCoachingFactScopes(projection).find(
    (scope) => scope.topic === 'today:2026-12-11',
  );
  expect(after).toEqual(before);
});

it('reflects activity intensityFacts changes inside the today coaching fact scope', () => {
  const projection: any = {
    date: '2026-12-30',
    timezone: 'Asia/Shanghai',
    allowAi: true,
    featureAllowed: true,
    todayWorkouts: [],
    tomorrowWorkouts: [],
    dayMarkers: [],
    lightContext: {
      sharedFacts: { revision: 'r1', status: 'AVAILABLE' },
      workoutMatching: [],
      recentActivities: [
        {
          hashId: 'act-1',
          durationMinutes: 65,
          avgHeartRate: 146,
        },
      ],
    },
  };
  const before = todayCoachingFactScopes(projection).find(
    (scope) => scope.topic === 'today:2026-12-30',
  );
  projection.lightContext.recentActivities[0].intensityFacts = {
    maxHr: 167,
    lthr: 166,
    intensityFactor: 0.95,
    recoveryHours: 49,
    zoneMinutes: { hrZ4Plus: 21, hrZ4PlusPct: 33 },
    peaks: { hr10m: { value: 164, windowMin: '54-64m' } },
  };
  const after = todayCoachingFactScopes(projection).find(
    (scope) => scope.topic === 'today:2026-12-30',
  );
  expect(after).not.toEqual(before);
});
