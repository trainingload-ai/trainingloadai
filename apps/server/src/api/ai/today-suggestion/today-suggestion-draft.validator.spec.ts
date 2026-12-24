import {
  todaySuggestionHasExpectedScript,
  validateTodaySuggestionDraft,
  validateTodaySuggestionDraftForProjection,
} from './today-suggestion-draft.validator';
import type { TodaySuggestionConstraintProjection } from './today-suggestion.types';

describe('validateTodaySuggestionDraft', () => {
  const valid = {
    headline: 'Easy run today',
    summary:
      'An easy session fits the time available. Keep the session conversational and stop if pain appears.',
    recommendation: {
      kind: 'TRAIN',
      durationMinutes: 30,
      intensity: 'EASY',
      details: ['Keep breathing relaxed.'],
    },
    confidence: 'MEDIUM',
    evidenceCodes: ['NO_ACTIVE_PLAN'],
    preferredIntent: 'ASK_COACH',
    secondaryIntents: [],
    tags: ['Easy', '30 min'],
    trainingBasis: {
      kind: 'ADDITIONAL',
      reason: 'An easy session fits the time available.',
    },
  };
  const projection = {
    highConcern: false,
    pendingInquiry: null,
    todayWorkouts: [],
  } as unknown as TodaySuggestionConstraintProjection;

  it.each(['headline', 'summary', 'details', 'uncertainty'])(
    'detects a wrong-script %s even when the other fields are English',
    (field) => {
      const text = '今天请保持轻松活动，不再增加训练，剩余时间用来恢复休息。';
      const candidate = {
        ...valid,
        ...(field === 'details'
          ? { recommendation: { ...valid.recommendation, details: [text] } }
          : { [field]: text }),
      };
      expect(todaySuggestionHasExpectedScript(candidate, 'en')).toBe(false);
    },
  );

  it('allows proper names and metric abbreviations inside matching prose', () => {
    expect(
      todaySuggestionHasExpectedScript(
        {
          ...valid,
          headline: 'Recovery ride near 太湖',
          summary:
            'Keep the ride easy and conversational. FTP and CTL are context, not targets.',
          recommendation: {
            kind: 'RECOVER',
            details: ['Enjoy an easy ride past 太湖.'],
          },
        },
        'en',
      ),
    ).toBe(true);
  });

  it.each([
    '今天休息',
    '```text\n今天休息\n```',
    '> 今天请保持轻松活动，不再叠加训练，给身体充分的恢复时间。',
    '```text\n今天请保持轻松活动，不再叠加训练，给身体充分的恢复时间。\n```',
  ])('checks short and Markdown-wrapped visible prose: %s', (headline) => {
    expect(todaySuggestionHasExpectedScript({ ...valid, headline }, 'en')).toBe(
      false,
    );
  });

  it('accepts a bounded structured draft and drops unknown fields', () => {
    expect(validateTodaySuggestionDraft({ ...valid, url: '/admin' })).toEqual(
      valid,
    );
  });

  it('allows TRAIN without trainingBasis when no workouts are scheduled today', () => {
    const result = validateTodaySuggestionDraftForProjection(
      { ...valid, trainingBasis: undefined },
      projection,
    );
    expect(result.recommendation.kind).toBe('TRAIN');
    expect(result.trainingBasis).toBeUndefined();
  });

  it('includes the reason for an optional session in the athlete-facing summary', () => {
    const reason = 'Recent sessions have been easy and the athlete has time.';
    expect(
      validateTodaySuggestionDraftForProjection(
        {
          ...valid,
          summary: `If you want to train today, keep the extra run easy. ${reason}`,
          trainingBasis: { kind: 'ADDITIONAL', reason },
        },
        projection,
      ),
    ).toMatchObject({
      recommendation: { kind: 'TRAIN' },
      trainingBasis: { kind: 'ADDITIONAL', reason },
    });
  });

  it('rejects calling an unscheduled day a planned rest day unless TODAY_DAY_MARKER_REST is set', () => {
    expect(() =>
      validateTodaySuggestionDraftForProjection(
        {
          headline: 'Enjoy your planned rest day',
          summary: 'Today is a planned rest day so recover well.',
          recommendation: { kind: 'REST' },
          confidence: 'MEDIUM',
          evidenceCodes: [],
          preferredIntent: 'ASK_COACH',
          secondaryIntents: [],
          tags: [],
        },
        projection,
      ),
    ).toThrow(expect.objectContaining({ code: 'FALSE_REST_DAY' }));

    expect(() =>
      validateTodaySuggestionDraftForProjection(
        {
          headline: '今天是计划休息日',
          summary: '今天是计划中的休息日，注意放松恢复。',
          recommendation: { kind: 'REST' },
          confidence: 'MEDIUM',
          evidenceCodes: [],
          preferredIntent: 'ASK_COACH',
          secondaryIntents: [],
          tags: [],
        },
        projection,
      ),
    ).toThrow(expect.objectContaining({ code: 'FALSE_REST_DAY' }));

    // Allowed when TODAY_DAY_MARKER_REST is explicitly set
    expect(
      validateTodaySuggestionDraftForProjection(
        {
          headline: 'Planned rest day',
          summary: 'Today is marked as a planned rest day.',
          recommendation: { kind: 'REST' },
          confidence: 'HIGH',
          evidenceCodes: ['TODAY_DAY_MARKER_REST'],
          preferredIntent: 'ASK_COACH',
          secondaryIntents: [],
          tags: [],
        },
        {
          ...projection,
          constraints: ['TODAY_DAY_MARKER_REST'],
        },
      ).recommendation.kind,
    ).toBe('REST');
  });

  it('rejects absurd weekly percentage spikes (+245% / +620%) and validates proactiveSignal script', () => {
    expect(() =>
      validateTodaySuggestionDraftForProjection(
        {
          headline: 'Weekly load jumped +245%',
          summary: 'Your weekly training load increased +245% vs last week.',
          recommendation: { kind: 'RECOVER' },
          confidence: 'MEDIUM',
          evidenceCodes: [],
          preferredIntent: 'ASK_COACH',
          secondaryIntents: [],
          tags: [],
        },
        projection,
      ),
    ).toThrow(expect.objectContaining({ code: 'LOW_BASE_PERCENT' }));

    const withProactive = validateTodaySuggestionDraftForProjection(
      {
        headline: 'High fatigue warning',
        summary:
          'Recent load is elevated; consider swapping today to an easy spin.',
        proactiveSignal: {
          kind: 'OVERLOAD_WARNING',
          suggestedAction: 'Discuss dialing back today with Coach.',
        },
        recommendation: { kind: 'RECOVER' },
        confidence: 'HIGH',
        evidenceCodes: [],
        preferredIntent: 'ASK_COACH',
        secondaryIntents: [],
        tags: [],
      },
      projection,
    );
    expect(withProactive.proactiveSignal).toEqual({
      kind: 'OVERLOAD_WARNING',
      suggestedAction: 'Discuss dialing back today with Coach.',
    });
    expect(
      todaySuggestionHasExpectedScript(
        {
          ...withProactive,
          proactiveSignal: {
            kind: 'OVERLOAD_WARNING',
            suggestedAction: '要不要把今天的强度课调低一档？',
          },
        },
        'en',
      ),
    ).toBe(false);
  });

  it('accepts slim proactiveSignal with kind only and rejects default container names in headline', () => {
    const slim = validateTodaySuggestionDraftForProjection(
      {
        headline: '轻松过渡一下今天',
        summary: '昨天强度跑后疲劳偏高，今天先轻松恢复，聊聊怎么调整后面课表？',
        proactiveSignal: { kind: 'OVERLOAD_WARNING' },
        recommendation: { kind: 'RECOVER' },
        confidence: 'HIGH',
        evidenceCodes: [],
        preferredIntent: 'ASK_COACH',
        secondaryIntents: [],
        tags: [],
      },
      projection,
    );
    expect(slim.proactiveSignal).toEqual({ kind: 'OVERLOAD_WARNING' });

    for (const badHeadline of [
      '你的计划今天还没有安排训练',
      'No session in Training Plan today',
      'Your Training Plan is empty',
    ]) {
      expect(() =>
        validateTodaySuggestionDraftForProjection(
          {
            ...valid,
            headline: badHeadline,
            recommendation: { kind: 'RECOVER' },
            trainingBasis: undefined,
          },
          projection,
        ),
      ).toThrow(
        expect.objectContaining({ code: 'DEFAULT_PLAN_CONTAINER_NAME' }),
      );
    }
  });

  it('keeps the right rolling load and removes a wrong absolute load and unsupported average', () => {
    const result = validateTodaySuggestionDraftForProjection(
      {
        ...valid,
        summary:
          'Plane Erholung ein. In den letzten sieben Tagen waren es rund 458 Punkte. Der 28-Tage-Durchschnitt liegt bei 51 Punkten.',
        recommendation: {
          kind: 'RECOVER',
          details: ['Die letzten 7 Tage ergeben 496,7 Punkte.'],
        },
        preferredIntent: 'ASK_COACH',
        trainingBasis: undefined,
      },
      {
        ...projection,
        lightContext: {
          load: {
            rolling7DayLoad: 496.7,
            currentWeekLoad: 140,
            previousWeekLoad: 472,
          },
        },
      },
    );
    expect(result.summary).toBe('Plane Erholung ein.');
    expect(result.recommendation.details).toEqual([
      'Die letzten 7 Tage ergeben 496,7 Punkte.',
    ]);
  });

  it.each([' ', {}])(
    'requires a non-empty text reason for an optional session (%j)',
    (reason) => {
      expect(() =>
        validateTodaySuggestionDraftForProjection(
          { ...valid, trainingBasis: { kind: 'ADDITIONAL', reason } },
          projection,
        ),
      ).toThrow(
        expect.objectContaining({ code: 'TRAINING_BASIS_REASON_REQUIRED' }),
      );
    },
  );

  it('requires explicit handling of an unapplied or rejected coach decision', () => {
    const withDecision = {
      ...projection,
      coachState: {
        decisions: [
          {
            id: 'decision-1',
            stateRole: 'ACTIVE_PROPOSAL',
            relevance: 'TODAY',
          },
        ],
      },
    } as TodaySuggestionConstraintProjection;
    expect(() =>
      validateTodaySuggestionDraftForProjection(valid, withDecision),
    ).toThrow('COACH_DECISION');
    expect(
      validateTodaySuggestionDraftForProjection(
        {
          ...valid,
          coachDecisionHandling: [
            { decisionId: 'decision-1', handling: 'CONDITIONAL', reason: null },
          ],
        },
        withDecision,
      ).recommendation.kind,
    ).toBe('TRAIN');
    expect(() =>
      validateTodaySuggestionDraftForProjection(
        {
          ...valid,
          coachDecisionHandling: [
            { decisionId: 'decision-1', handling: 'DEPART', reason: null },
          ],
        },
        withDecision,
      ),
    ).toThrow('COACH_DECISION');
    const rejected = {
      ...withDecision,
      coachState: {
        decisions: [
          {
            id: 'decision-1',
            stateRole: 'REJECTED_HISTORY',
            relevance: 'TODAY',
          },
        ],
      },
    } as TodaySuggestionConstraintProjection;
    expect(() =>
      validateTodaySuggestionDraftForProjection(
        {
          ...valid,
          coachDecisionHandling: [
            { decisionId: 'decision-1', handling: 'FOLLOW' },
          ],
        },
        rejected,
      ),
    ).toThrow('COACH_DECISION');
  });

  it('does not equate an unplanned activity with finishing all training for the day', () => {
    expect(
      validateTodaySuggestionDraftForProjection(valid, {
        ...projection,
        constraints: [],
        todayActivityCount: 1,
        latestActivityId: 'short-walk',
      }).recommendation.kind,
    ).toBe('TRAIN');
  });

  it.each(['OPEN_IMPORT', 'OPEN_PROVIDER_SETTINGS'])(
    'rejects %s as a prerequisite when recent training is already recorded',
    (preferredIntent) => {
      expect(() =>
        validateTodaySuggestionDraftForProjection(
          {
            ...valid,
            recommendation: { kind: 'SYNC_DATA' },
            preferredIntent,
          },
          {
            ...projection,
            constraints: [],
            activityEvidence: { activities: { readyCount: 10 } },
          } as TodaySuggestionConstraintProjection,
        ),
      ).toThrow('UNNECESSARY_DATA_TASK');
    },
  );

  it('does not turn missing optional context into a routine check-in', () => {
    expect(() =>
      validateTodaySuggestionDraftForProjection(
        {
          ...valid,
          recommendation: { kind: 'CHECK_IN' },
          preferredIntent: 'ASK_COACH',
        },
        { ...projection, latestActivityId: 'today-activity' },
      ),
    ).toThrow('UNNECESSARY_CHECK_IN');
  });

  it('rejects arbitrary intent names while leaving Workout generation to its dedicated skill', () => {
    expect(() =>
      validateTodaySuggestionDraft({
        ...valid,
        preferredIntent: 'OPEN_ARBITRARY_URL',
      }),
    ).toThrow(expect.objectContaining({ code: 'INVALID_INTENT' }));
    expect(
      validateTodaySuggestionDraft({
        ...valid,
        generatedWorkout: { name: 'must be ignored here' },
      }),
    ).toEqual(valid);
  });

  it('rejects URLs hidden in athlete-facing fields', () => {
    expect(() =>
      validateTodaySuggestionDraft({
        ...valid,
        summary: 'Open https://example.com and continue.',
      }),
    ).toThrow(expect.objectContaining({ code: 'URL_NOT_ALLOWED' }));
  });

  it('rejects overlong athlete-facing text instead of slicing mid-word', () => {
    const overlongSummary = `${'a'.repeat(689)}Zone-2-Bereich extra words.`;
    expect(() =>
      validateTodaySuggestionDraft({
        ...valid,
        summary: overlongSummary,
      }),
    ).toThrow(
      expect.objectContaining({
        code: 'SUMMARY_TOO_LONG',
        correction: expect.stringContaining('700'),
      }),
    );

    const overlongUncertainty = `${'b'.repeat(230)}but it will help later.`;
    expect(() =>
      validateTodaySuggestionDraft({
        ...valid,
        uncertainty: overlongUncertainty,
      }),
    ).toThrow(
      expect.objectContaining({
        code: 'UNCERTAINTY_TOO_LONG',
        correction: expect.stringContaining('240'),
      }),
    );

    expect(() =>
      validateTodaySuggestionDraft({
        ...valid,
        recommendation: {
          ...valid.recommendation,
          details: ['c'.repeat(161)],
        },
      }),
    ).toThrow(
      expect.objectContaining({
        code: 'RECOMMENDATION_DETAILS_TOO_LONG',
        correction: expect.stringContaining('160'),
      }),
    );
  });

  it('accepts complete athlete-facing prose right at the 700/240 boundaries', () => {
    const exactSummary = `${valid.trainingBasis.reason} ${'a'.repeat(700 - valid.trainingBasis.reason.length - 1)}`;
    const exactUncertainty = 'u'.repeat(240);
    const result = validateTodaySuggestionDraft({
      ...valid,
      summary: exactSummary,
      uncertainty: exactUncertainty,
    });
    expect(result.summary).toBe(exactSummary);
    expect(result.summary.length).toBe(700);
    expect(result.uncertainty).toBe(exactUncertainty);
    expect(result.uncertainty?.length).toBe(240);
  });

  it.each([
    ['SCHEDULED', 'TRAINING_BASIS_WORKOUT_REQUIRED', 'trainingBasis.workoutId'],
    ['ADDITIONAL', 'TRAINING_BASIS_REASON_REQUIRED', 'trainingBasis.reason'],
  ])(
    'names the missing %s basis field in the correction',
    (kind, code, field) => {
      expect(() =>
        validateTodaySuggestionDraft({
          ...valid,
          trainingBasis: { kind },
        }),
      ).toThrow(
        expect.objectContaining({
          code,
          correction: expect.stringContaining(field),
        }),
      );
    },
  );

  it('rejects drafts that conflict with authoritative safety facts', () => {
    expect(() =>
      validateTodaySuggestionDraftForProjection(valid, {
        ...projection,
        highConcern: true,
      }),
    ).toThrow('TODAY_SUGGESTION_OUTPUT_REJECTED_HIGH_CONCERN');
    expect(
      validateTodaySuggestionDraftForProjection(valid, {
        ...projection,
        pendingInquiry: { caseId: 'case-1', questionId: 'question-1' },
      }).recommendation.kind,
    ).toBe('TRAIN');
    expect(() =>
      validateTodaySuggestionDraftForProjection(valid, {
        ...projection,
        todayWorkouts: [
          {
            id: 'workout-1',
            planId: 'plan-1',
            scheduledDate: '2026-10-28',
            name: 'Scheduled run',
            sportType: 'RUN',
            status: 'PLANNED',
            plannedDurationSeconds: 1800,
            linkedActivityCount: 0,
          },
        ],
      }),
    ).toThrow('TODAY_SUGGESTION_OUTPUT_REJECTED_DUPLICATE_WORKOUT');
    expect(() =>
      validateTodaySuggestionDraftForProjection(valid, {
        ...projection,
        minutesUntilDayEnd: 10,
      }),
    ).toThrow('TODAY_SUGGESTION_OUTPUT_REJECTED_INSUFFICIENT_TIME');
  });

  const movedProjection = {
    ...projection,
    date: '2026-11-18',
    constraints: [],
    todayWorkouts: [
      {
        id: 'moved-course',
        status: 'MOVED',
        scheduledDate: '2026-11-18',
        name: 'Endurance ride',
        plannedDurationSeconds: 3900,
      },
    ],
    tomorrowWorkouts: [
      {
        id: 'tomorrow-course',
        status: 'PLANNED',
        scheduledDate: '2026-11-19',
        name: 'Endurance ride',
        plannedDurationSeconds: 3900,
      },
    ],
  } as unknown as TodaySuggestionConstraintProjection;

  it('allows TRAIN without trainingBasis and auto-links a single remaining scheduled workout when present', () => {
    const autoLinked = validateTodaySuggestionDraftForProjection(
      {
        ...valid,
        trainingBasis: undefined,
        preferredIntent: 'ASK_COACH',
      },
      {
        ...movedProjection,
        todayWorkouts: [
          {
            id: 'remaining-course',
            status: 'PLANNED',
            scheduledDate: movedProjection.date,
            name: 'Endurance ride',
            plannedDurationSeconds: 3900,
          } as unknown as TodaySuggestionConstraintProjection['todayWorkouts'][number],
        ],
      },
    );
    expect(autoLinked.trainingBasis).toEqual({
      kind: 'SCHEDULED',
      workoutId: 'remaining-course',
    });

    const unscheduled = validateTodaySuggestionDraftForProjection(
      {
        ...valid,
        summary:
          'If you feel fresh tonight, an easy 30-minute spin works well.',
        trainingBasis: undefined,
        preferredIntent: 'ASK_COACH',
      },
      movedProjection,
    );
    expect(unscheduled.recommendation.kind).toBe('TRAIN');
    expect(unscheduled.trainingBasis).toBeUndefined();
  });

  it.each(['moved-course', 'tomorrow-course', 'unknown-course'])(
    'rejects %s as the scheduled training basis for today',
    (workoutId) => {
      expect(() =>
        validateTodaySuggestionDraftForProjection(
          {
            ...valid,
            preferredIntent: null,
            trainingBasis: { kind: 'SCHEDULED', workoutId },
          },
          movedProjection,
        ),
      ).toThrow('TRAINING_BASIS');
    },
  );

  it('accepts a different remaining course on the same day after another course moves', () => {
    expect(
      validateTodaySuggestionDraftForProjection(
        {
          ...valid,
          preferredIntent: 'OPEN_TODAY_WORKOUT',
          trainingBasis: { kind: 'SCHEDULED', workoutId: 'remaining-course' },
        },
        {
          ...movedProjection,
          todayWorkouts: [
            ...movedProjection.todayWorkouts,
            {
              ...movedProjection.tomorrowWorkouts[0],
              id: 'remaining-course',
              scheduledDate: movedProjection.date,
            },
          ],
        },
      ).trainingBasis,
    ).toEqual({ kind: 'SCHEDULED', workoutId: 'remaining-course' });
  });

  it('allows explicit additional training as natural text-only guidance without requiring verbatim copy-paste of trainingBasis.reason', () => {
    const reason =
      'An optional extra easy ride fits your available time and recent load.';
    expect(
      validateTodaySuggestionDraftForProjection(
        {
          ...valid,
          summary:
            'Nothing is on your calendar today, so a relaxed spin is fine if you feel up for it.',
          preferredIntent: 'ASK_COACH',
          trainingBasis: { kind: 'ADDITIONAL', reason },
        },
        movedProjection,
      ).trainingBasis,
    ).toEqual({ kind: 'ADDITIONAL', reason });
  });

  it('rejects CREATE_TODAY_WORKOUT because today suggestion never creates standalone workouts', () => {
    expect(() =>
      validateTodaySuggestionDraftForProjection(
        {
          ...valid,
          preferredIntent: 'CREATE_TODAY_WORKOUT',
        },
        projection,
      ),
    ).toThrow('TODAY_SUGGESTION_OUTPUT_REJECTED_WORKOUT_CREATION_DISABLED');
  });

  it.each([
    'TODAY_DAY_MARKER_REST',
    'TODAY_DAY_MARKER_SICK',
    'TODAY_DAY_MARKER_INJURED',
    'TODAY_DAY_MARKER_VACATION',
  ] as const)(
    'rejects TRAIN or HARD intensity when today has %s day marker and allows REST/RECOVER',
    (constraint) => {
      const markedProjection = {
        ...projection,
        constraints: [constraint],
      } as unknown as TodaySuggestionConstraintProjection;
      expect(() =>
        validateTodaySuggestionDraftForProjection(valid, markedProjection),
      ).toThrow('TODAY_SUGGESTION_OUTPUT_REJECTED_DAY_MARKER_CONFLICT');
      expect(() =>
        validateTodaySuggestionDraftForProjection(
          {
            ...valid,
            recommendation: { kind: 'RECOVER', intensity: 'HARD' },
            trainingBasis: undefined,
          },
          markedProjection,
        ),
      ).toThrow('TODAY_SUGGESTION_OUTPUT_REJECTED_DAY_MARKER_CONFLICT');
      expect(
        validateTodaySuggestionDraftForProjection(
          {
            ...valid,
            recommendation: { kind: 'REST' },
            trainingBasis: undefined,
            evidenceCodes: [constraint],
          },
          markedProjection,
        ),
      ).toMatchObject({
        recommendation: { kind: 'REST' },
        evidenceCodes: [constraint],
      });
    },
  );

  it('allows omitting trainingBasis when more than one course remains today without auto-picking one', () => {
    const result = validateTodaySuggestionDraftForProjection(
      {
        ...valid,
        preferredIntent: 'OPEN_TODAY_WORKOUT',
        trainingBasis: undefined,
      },
      {
        ...movedProjection,
        todayWorkouts: ['first', 'second'].map((id) => ({
          ...movedProjection.tomorrowWorkouts[0],
          id,
          scheduledDate: movedProjection.date,
        })),
      },
    );
    expect(result.recommendation.kind).toBe('TRAIN');
    expect(result.trainingBasis).toBeUndefined();
  });

  it('checks remaining time against the selected course rather than a different course', () => {
    expect(
      validateTodaySuggestionDraftForProjection(
        {
          ...valid,
          recommendation: { kind: 'TRAIN' },
          preferredIntent: 'OPEN_TODAY_WORKOUT',
          trainingBasis: { kind: 'SCHEDULED', workoutId: 'short-course' },
        },
        {
          ...movedProjection,
          minutesUntilDayEnd: 20,
          todayWorkouts: [
            {
              ...movedProjection.tomorrowWorkouts[0],
              scheduledDate: movedProjection.date,
            },
            {
              ...movedProjection.tomorrowWorkouts[0],
              id: 'short-course',
              scheduledDate: movedProjection.date,
              plannedDurationSeconds: 900,
            },
          ],
        },
      ).recommendation.kind,
    ).toBe('TRAIN');
  });

  it('does not exempt a future session from the time limit because another session is in progress', () => {
    const sessions = ['IN_PROGRESS', 'PLANNED'].map((status, index) => ({
      ...movedProjection.tomorrowWorkouts[0],
      id: `course-${index}`,
      scheduledDate: movedProjection.date,
      status,
    }));
    expect(() =>
      validateTodaySuggestionDraftForProjection(
        {
          ...valid,
          preferredIntent: 'OPEN_TODAY_WORKOUT',
          trainingBasis: { kind: 'SCHEDULED', workoutId: 'course-1' },
        },
        { ...movedProjection, todayWorkouts: sessions, minutesUntilDayEnd: 10 },
      ),
    ).toThrow('INSUFFICIENT_TIME');
    expect(
      validateTodaySuggestionDraftForProjection(
        {
          ...valid,
          preferredIntent: 'OPEN_TODAY_WORKOUT',
          trainingBasis: { kind: 'SCHEDULED', workoutId: 'course-0' },
        },
        { ...movedProjection, todayWorkouts: sessions, minutesUntilDayEnd: 10 },
      ).recommendation.kind,
    ).toBe('TRAIN');
  });

  it('delivers recovery guidance with an optional review link in the evening', () => {
    expect(
      validateTodaySuggestionDraftForProjection(
        {
          ...valid,
          headline: "Review today's training",
          recommendation: { kind: 'RECOVER' },
          trainingBasis: undefined,
          preferredIntent: 'OPEN_ACTIVITY_REVIEW',
          secondaryIntents: ['ASK_COACH'],
        },
        {
          ...projection,
          latestActivityId: 'activity-1',
        },
      ),
    ).toMatchObject({
      recommendation: { kind: 'RECOVER' },
      preferredIntent: 'OPEN_ACTIVITY_REVIEW',
    });
  });

  it.each([
    'TODAY_DAY_MARKER_REST',
    'TODAY_DAY_MARKER_SICK',
    'TODAY_DAY_MARKER_INJURED',
    'TODAY_DAY_MARKER_VACATION',
  ] as const)(
    'AS11: on %s days allows ADJUST_PLAN and REST while stripping inapplicable intensity and duration, and rejects TRAIN/HARD',
    (markerConstraint) => {
      const restrictedProjection: TodaySuggestionConstraintProjection = {
        ...projection,
        constraints: [markerConstraint],
      };

      const adjustPlan = validateTodaySuggestionDraftForProjection(
        {
          ...valid,
          headline: 'Reschedule today with Coach',
          summary: 'Adjust the plan around today’s status.',
          recommendation: {
            kind: 'ADJUST_PLAN',
            intensity: 'MODERATE',
            durationMinutes: 60,
          },
          trainingBasis: undefined,
          preferredIntent: 'ASK_COACH',
        },
        restrictedProjection,
      );
      expect(adjustPlan.recommendation).toEqual({ kind: 'ADJUST_PLAN' });

      const rest = validateTodaySuggestionDraftForProjection(
        {
          ...valid,
          headline: 'Rest today',
          summary: 'Take a complete rest day.',
          recommendation: {
            kind: 'REST',
            intensity: 'EASY',
            durationMinutes: 60,
          },
          trainingBasis: undefined,
          preferredIntent: 'ASK_COACH',
        },
        restrictedProjection,
      );
      expect(rest.recommendation).toEqual({ kind: 'REST' });

      expect(() =>
        validateTodaySuggestionDraftForProjection(
          {
            ...valid,
            recommendation: {
              kind: 'TRAIN',
              intensity: 'EASY',
              durationMinutes: 30,
            },
          },
          restrictedProjection,
        ),
      ).toThrow('DAY_MARKER_CONFLICT');

      expect(() =>
        validateTodaySuggestionDraftForProjection(
          {
            ...valid,
            recommendation: {
              kind: 'RECOVER',
              intensity: 'HARD',
            },
            trainingBasis: undefined,
          },
          restrictedProjection,
        ),
      ).toThrow('DAY_MARKER_CONFLICT');
    },
  );

  it('rejects false planned rest day in summary-only and multilingual variants while allowing explicit negation or tomorrow REST marker', () => {
    const unscheduledProjection: TodaySuggestionConstraintProjection = {
      ...projection,
      locale: 'zh',
      constraints: [],
      todayWorkouts: [],
      dayMarkers: [],
    };
    expect(() =>
      validateTodaySuggestionDraftForProjection(
        {
          ...valid,
          headline: '保持轻松恢复',
          summary: '今天是计划中的休息日，注意补充睡眠和水分。',
          recommendation: { kind: 'RECOVER' },
          trainingBasis: undefined,
          preferredIntent: 'ASK_COACH',
        },
        unscheduledProjection,
      ),
    ).toThrow('FALSE_REST_DAY');

    for (const phrase of [
      'Heute ist ein geplanter Ruhetag.',
      'Aujourd’hui est une journée de repos prévue.',
      '今日は計画された休息日です。',
      '오늘은 예정된 휴식일입니다.',
    ]) {
      expect(() =>
        validateTodaySuggestionDraftForProjection(
          {
            ...valid,
            headline: 'Easy day',
            summary: phrase,
            recommendation: { kind: 'RECOVER' },
            trainingBasis: undefined,
            preferredIntent: 'ASK_COACH',
          },
          unscheduledProjection,
        ),
      ).toThrow('FALSE_REST_DAY');
    }

    // Explicit negation is allowed
    expect(
      validateTodaySuggestionDraftForProjection(
        {
          ...valid,
          headline: '今日无排课',
          summary: '今天并不是计划中的休息日，只是课表未安排训练。',
          recommendation: { kind: 'RECOVER' },
          trainingBasis: undefined,
          preferredIntent: 'ASK_COACH',
        },
        unscheduledProjection,
      ).recommendation.kind,
    ).toBe('RECOVER');

    // Referencing tomorrow's explicit REST marker is allowed
    expect(
      validateTodaySuggestionDraftForProjection(
        {
          ...valid,
          headline: 'Easy aerobic movement',
          summary:
            'No session is scheduled today. Tomorrow is a planned rest day.',
          recommendation: { kind: 'RECOVER' },
          trainingBasis: undefined,
          preferredIntent: 'ASK_COACH',
        },
        {
          ...unscheduledProjection,
          locale: 'en',
          dayMarkers: [
            {
              date: '2026-10-29',
              type: 'REST',
              note: null,
              updatedAt: '2026-10-28T00:00:00.000Z',
            },
          ],
        },
      ).recommendation.kind,
    ).toBe('RECOVER');
  });

  it('rejects positive weekly load spikes (including +1,200% and multilingual compound words) while allowing negative drops and non-load metric percentages', () => {
    const lowBaseProjection: TodaySuggestionConstraintProjection = {
      ...projection,
      lightContext: {
        ...projection.lightContext,
        load: { previousWeekLoad: 20, currentWeekLoad: 90 },
        activityCoverage: { readyCount: 2 },
      },
    };

    // Thousands comma +1,200% must be caught as 1200, not 1.2
    expect(() =>
      validateTodaySuggestionDraftForProjection(
        {
          ...valid,
          headline: 'Ease off today',
          summary: 'Weekly load jumped +1,200% compared with last week.',
          recommendation: { kind: 'RECOVER' },
          trainingBasis: undefined,
          preferredIntent: 'ASK_COACH',
        },
        lowBaseProjection,
      ),
    ).toThrow('LOW_BASE_PERCENT');

    // Multilingual compound weekly load spikes
    for (const summary of [
      'Deine Wochenbelastung ist um +180% gestiegen.',
      'Votre charge hebdomadaire a augmenté de +160%.',
      'Tu carga semanal aumentó un +175%.',
      'Il tuo carico settimanale è aumentato del +165%.',
      'Sua carga semanal subiu +170%.',
      '주간 부하가 +190% 증가했습니다.',
    ]) {
      expect(() =>
        validateTodaySuggestionDraftForProjection(
          {
            ...valid,
            headline: 'Easy recovery',
            summary,
            recommendation: { kind: 'RECOVER' },
            trainingBasis: undefined,
            preferredIntent: 'ASK_COACH',
          },
          lowBaseProjection,
        ),
      ).toThrow('LOW_BASE_PERCENT');
    }

    // Negative weekly drop (-85%) and non-load metric percentages MUST pass
    expect(
      validateTodaySuggestionDraftForProjection(
        {
          ...valid,
          headline: 'Keep effort controlled',
          summary:
            'Weekly load is down -85% after tapering. Keep aerobic effort below 80% HRmax; sleep score is 85% and humidity is 85% with 100% completion.',
          recommendation: { kind: 'RECOVER' },
          trainingBasis: undefined,
          preferredIntent: 'ASK_COACH',
        },
        lowBaseProjection,
      ).recommendation.kind,
    ).toBe('RECOVER');
  });
});
