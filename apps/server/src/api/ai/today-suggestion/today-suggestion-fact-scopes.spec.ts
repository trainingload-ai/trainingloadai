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
  projection.userFeedback = { feedback: 'LATER', createdAt: '2026-12-11T08:00:00Z' };
  const after = todayCoachingFactScopes(projection).find(
    (scope) => scope.topic === 'today:2026-12-11',
  );
  expect(after).toEqual(before);
});
