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
      kind: 'TRAIN' as const,
      durationMinutes: 30,
      intensity: 'EASY' as const,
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

  it('validates proactiveSignal shape and script while allowing slim kind-only signals', () => {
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

  it('keeps natural coaching prose untouched without regex policing or sentence stripping', () => {
    const summary =
      'Plane Erholung ein. In den letzten sieben Tagen waren es rund 458 Punkte. Der 28-Tage-Durchschnitt liegt bei 51 Punkten.';
    const result = validateTodaySuggestionDraftForProjection(
      {
        ...valid,
        summary,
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
    expect(result.summary).toBe(summary);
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

  it('treats coachDecisionHandling as optional and keeps valid entries without rejecting omissions', () => {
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
    expect(
      validateTodaySuggestionDraftForProjection(valid, withDecision)
        .recommendation.kind,
    ).toBe('TRAIN');
    expect(
      validateTodaySuggestionDraftForProjection(
        {
          ...valid,
          coachDecisionHandling: [
            { decisionId: 'decision-1', handling: 'CONDITIONAL', reason: null },
          ],
        },
        withDecision,
      ).coachDecisionHandling,
    ).toEqual([
      { decisionId: 'decision-1', handling: 'CONDITIONAL', reason: null },
    ]);
  });

  it('allows CHECK_IN, SYNC_DATA, and flexible TRAIN recommendations without overly strict enum interlocks', () => {
    expect(
      validateTodaySuggestionDraftForProjection(
        {
          ...valid,
          recommendation: { kind: 'SYNC_DATA' },
          preferredIntent: 'OPEN_IMPORT',
        },
        {
          ...projection,
          constraints: [],
          activityEvidence: { activities: { readyCount: 10 } },
        } as TodaySuggestionConstraintProjection,
      ).recommendation.kind,
    ).toBe('SYNC_DATA');

    expect(
      validateTodaySuggestionDraftForProjection(
        {
          ...valid,
          recommendation: { kind: 'CHECK_IN' },
          preferredIntent: 'ASK_COACH',
        },
        { ...projection, latestActivityId: 'today-activity' },
      ).recommendation.kind,
    ).toBe('CHECK_IN');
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

  it('rejects drafts that conflict with hard safety redlines (HIGH_CONCERN and EXPLICIT_FEEDBACK)', () => {
    expect(() =>
      validateTodaySuggestionDraftForProjection(valid, {
        ...projection,
        highConcern: true,
      }),
    ).toThrow('TODAY_SUGGESTION_OUTPUT_REJECTED_HIGH_CONCERN');

    for (const feedback of [
      'REST_TODAY',
      'TRAINED_ELSEWHERE',
      'DATA_PENDING',
    ] as const) {
      expect(() =>
        validateTodaySuggestionDraftForProjection(valid, {
          ...projection,
          userFeedback: { feedback, recordedAt: '2026-12-24T08:00:00.000Z', quietUntil: null },
        }),
      ).toThrow('TODAY_SUGGESTION_OUTPUT_REJECTED_EXPLICIT_FEEDBACK');
    }

    expect(
      validateTodaySuggestionDraftForProjection(valid, {
        ...projection,
        pendingInquiry: { caseId: 'case-1', questionId: 'question-1' },
      }).recommendation.kind,
    ).toBe('TRAIN');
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

  it('does not reject TRAIN solely because minutesUntilDayEnd is small', () => {
    const sessions = ['IN_PROGRESS', 'PLANNED'].map((status, index) => ({
      ...movedProjection.tomorrowWorkouts[0],
      id: `course-${index}`,
      scheduledDate: movedProjection.date,
      status,
    }));
    expect(
      validateTodaySuggestionDraftForProjection(
        {
          ...valid,
          preferredIntent: 'OPEN_TODAY_WORKOUT',
          trainingBasis: { kind: 'SCHEDULED', workoutId: 'course-1' },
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

  it('passes tomorrow workout quotes containing segment durations ("轻松跑 25 分钟 + 走 5 分钟", 30m/35m) without rejecting or stripping sentences', () => {
    const planChangedProjection: TodaySuggestionConstraintProjection = {
      ...projection,
      locale: 'zh',
      date: '2026-12-24',
      constraints: [],
      todayWorkouts: [],
      tomorrowWorkouts: [
        {
          id: 'w-tomorrow-run-walk',
          planId: 'plan-1',
          scheduledDate: '2026-12-25',
          name: '轻松跑 25 分钟 + 走 5 分钟',
          sportType: 'RUN',
          status: 'PLANNED',
          plannedDurationSeconds: 2100,
          linkedActivityCount: 0,
        },
      ],
    };

    const summary =
      '明天给你排了「轻松跑 25 分钟 + 走 5 分钟」，先轻松适应一下节奏。核心约 30 分钟、含热身冷身共 35 分钟，跑起来不喘就好。';
    const result = validateTodaySuggestionDraftForProjection(
      {
        ...valid,
        headline: '明天首课已排好',
        summary,
        proactiveSignal: { kind: 'PLAN_UPDATE' },
        recommendation: { kind: 'RECOVER' },
        trainingBasis: undefined,
        preferredIntent: 'ASK_COACH',
      },
      planChangedProjection,
    );

    expect(result.headline).toBe('明天首课已排好');
    expect(result.summary).toBe(summary);
  });
});
