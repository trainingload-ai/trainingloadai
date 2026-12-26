import type { TodaySuggestionConstraintProjection } from './today-suggestion.types';

export function makeBaseProjection(
  overrides: Partial<TodaySuggestionConstraintProjection> = {},
): TodaySuggestionConstraintProjection {
  return {
    userId: 'user-1',
    locale: 'en',
    date: '2026-12-24',
    timezone: 'Asia/Shanghai',
    edition: 'self-host',
    allowAi: true,
    featureAllowed: true,
    accessState: 'ENABLED',
    factHash: 'whitelist-hash-1',
    whitelistTriggerHash: 'whitelist-hash-1',
    activityTriggerHash: 'act-hash-1',
    planTriggerHash: 'plan-hash-1',
    isSyncing: false,
    constraintHash: 'constraint-1',
    continuityHash: 'continuity-1',
    validUntil: new Date('2026-12-24T15:59:59.000Z'),
    localTime: '09:30',
    minutesUntilDayEnd: 870,
    constraints: [],
    requiredToolNames: [],
    activePlan: {
      id: 'plan-default-shell',
      title: 'Training Plan',
      goal: null,
      currentWeekIndex: 1,
    },
    todayWorkouts: [],
    tomorrowWorkouts: [],
    dayMarkers: [],
    pendingCalendarDraft: null,
    latestActivityId: null,
    latestActivityAt: null,
    activityEvidence: {
      kind: 'activity_evidence',
      asOf: '2026-12-24T01:30:00.000Z',
      window: { days: 35, since: '2026-11-19T01:30:00.000Z' },
      activities: {
        readyCount: 0,
        latestReadyAt: null,
        processing: [],
        bySource: [],
      },
    } as TodaySuggestionConstraintProjection['activityEvidence'],
    coachState: {
      decisionReadStatus: 'AVAILABLE',
      assessmentReadStatus: 'AVAILABLE',
      assessmentCoverage: 'CURRENT',
      decisions: [],
      recentReviews: [],
      athleteState: null,
    },
    pendingInquiry: null,
    activeDecisionId: null,
    highConcern: false,
    userFeedback: null,
    weatherImpact: { status: 'unavailable' },
    weatherAttribution: null,
    lightContext: {
      activityCoverage: { readyCount: 0, daysSinceLatestReady: null },
      planCompletionState: 'REST_DAY',
      sharedFacts: {
        memory: { markdown: '' },
        training: {
          facts: {
            plan: { id: 'plan-default-shell', title: 'Training Plan' },
            day: { completionState: 'REST_DAY' },
            currentWeek: {
              days: [{ date: '2026-12-23', state: 'REST_MARKER' }],
            },
          },
        },
      },
    },
    ...overrides,
  };
}
